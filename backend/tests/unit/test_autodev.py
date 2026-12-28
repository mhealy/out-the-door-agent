"""Synthetic retail contract cases for the read-only pilot. No live traffic."""

import asyncio
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import httpx
import pytest
from pydantic import SecretStr

from app.config import Settings
from app.domain.dealer_search import Filters, Lookup, Search
from app.persistence.db import build_engine, create_schema
from app.persistence.inventory_usage import calls_left, reserve_call
from app.providers.autodev import AutoDev
from app.services.dealer_search import search_ads

NOW = datetime(2026, 11, 30, 23, 59, 58, tzinfo=UTC)
KEY = SecretStr("invented-test-only")
AREA = Lookup(zip_code="77002", radius=25, make="Alder", model="Cove", condition="cpo")
VIN = "1TEST2345T0000001"


def listing(vin=VIN):
    return {
        "@id": "https://api.auto.dev/listings/" + vin,
        "vin": vin,
        "createdAt": "2025-01-01 10:00:00",
        "updatedAt": "2026-11-30 19:15:35",
        "online": True,
        "location": [-95.4236, 29.7184],
        "vehicle": {
            "vin": vin,
            "year": 2026,
            "make": "Alder",
            "model": "Cove",
            "bodyStyle": "SUV",
            "drivetrain": "AWD",
            "fuel": "Hybrid",
            "exteriorColor": "Gray",
            "baseMsrp": 32000,
        },
        "retailListing": {
            "price": 29870.55,
            "miles": 8537,
            "used": True,
            "cpo": True,
            "dealer": "Summit",
            "dealerId": "d_foo123",
            "state": "TX",
            "city": "Houston",
            "zip": "77005",
            "vdp": "https://dealer.example.test/car",
            "primaryImage": "https://tracking.example.test/image",
            "stockNumber": "S-216",
        },
        "history": {"irrelevant": "sensitive text"},
    }


def server(handler, reserve=lambda: None, **kwargs):
    return AutoDev(
        KEY,
        reserve,
        transport=httpx.MockTransport(handler),
        now=lambda: NOW,
        page_interval=0,
        **kwargs,
    )


def test_opt_in_requires_all_three_operator_settings_and_is_independent_of_demo():
    config = Settings(
        _env_file=None,
        autodev_api_key=KEY,
        autodev_enabled=True,
        autodev_monthly_limit=4,
    )
    assert config.autodev_available
    assert KEY.get_secret_value() not in repr(config)
    for changes in (
        {"autodev_enabled": False},
        {"autodev_api_key": None},
        {"autodev_api_key": SecretStr(" ")},
        {"autodev_monthly_limit": 0},
    ):
        assert not config.model_copy(update=changes).autodev_available
    assert not Settings(
        _env_file=None, autodev_enabled=False, demo_mode="live"
    ).autodev_available


async def test_request_is_bounded_minimal_and_normalizes_retail_evidence(caplog):
    requests = []

    def handle(request):
        requests.append(request)
        return httpx.Response(200, json={"data": [listing()], "total": 1})

    query = Search(
        source="autodev",
        filters=Filters(
            zip_code="77002",
            radius=25,
            choices=[{"make": "Alder", "model": "Cove", "trim": "Touring"}],
            condition="cpo",
            price_limit="39000",
            price_basis="otd",
            preferred=["heated seats"],
            max_mileage=10_000,
            reference="S-216",
        ),
    )
    batch = await server(handle).search(query.lookup())
    assert batch.status == "ok" and batch.pages == 1 and batch.total == 1
    assert batch.observed_at == NOW and len(requests) == 1
    request = requests[0]
    assert (
        request.method == "GET"
        and str(request.url).split("?")[0] == "https://api.auto.dev/listings"
    )
    assert request.headers["Authorization"] == f"Bearer {KEY.get_secret_value()}"
    assert request.headers["Accept-Encoding"] == "identity"
    assert dict(request.url.params) == {
        "zip": "77002",
        "distance": "25",
        "page": "1",
        "limit": "20",
        "includes": "total",
        "sort": "updatedAt.desc",
        "vehicle.make": "Alder",
        "vehicle.model": "Cove",
        "retailListing.cpo": "true",
        "includeUnpriced": "true",
        "includeNoVdp": "true",
        "includeNoPhotos": "true",
    }
    ad = batch.ads[0]
    assert ad.stock == "S-216" and ad.vin == VIN and ad.dealer_id == "d_foo123"
    assert ad.mileage == 8537 and ad.certified and ad.condition == "used"
    assert ad.price == Decimal("29870.55") and ad.price_terms == "unknown"
    assert ad.msrp == 32000 and ad.body == "SUV" and "AWD" in ad.features
    assert ad.distance_basis == "location" and ad.distance_miles == pytest.approx(
        4.37, abs=0.03
    )
    assert ad.availability == "listed" and ad.updated_at == datetime(
        2026, 11, 30, 19, 15, 35, tzinfo=UTC
    )
    assert ad.url == "https://dealer.example.test/car"
    for unwanted in [
        KEY.get_secret_value(),
        "tracking.example",
        "sensitive text",
        "39000",
    ]:
        assert unwanted not in batch.model_dump_json() + str(request.url) + caplog.text


@pytest.mark.parametrize(
    "condition, value", [("new", "false"), ("used", "true"), ("any", None)]
)
async def test_single_condition_and_no_invented_search_terms(condition, value):
    def handle(request):
        assert request.url.params.get("retailListing.used") == value
        assert (
            "vehicle.make" not in request.url.params
            and "vehicle.model" not in request.url.params
        )
        return httpx.Response(200, json={"data": [], "total": 0})

    batch = await server(handle).search(
        Lookup(zip_code="00601", radius=25, condition=condition)
    )
    assert batch.status == "ok" and batch.total == 0 and not batch.ads


@pytest.mark.parametrize(
    "makes, models, expected",
    [
        (
            [" Hyundai", "Hyundai"],
            ["Santa Fe", "Santa   Fe"],
            {"vehicle.make": "Hyundai", "vehicle.model": "Santa Fe"},
        ),
        (
            ["Hyundai", "hyundai"],
            ["Santa Fe", "Santa Fe"],
            {"vehicle.model": "Santa Fe"},
        ),
        (
            ["Škoda"],
            ["Enyaq iV"],
            {"vehicle.make": "Škoda", "vehicle.model": "Enyaq iV"},
        ),
        (["Alder"], ["RX*"], {"vehicle.make": "Alder"}),
        (["Alder"], ["A,B"], {"vehicle.make": "Alder"}),
        ([VIN], [VIN.lower()], {}),
    ],
)
async def test_only_supported_names_in_the_consent_summary_leave_the_app(
    makes, models, expected
):
    requests = []

    def handle(request):
        requests.append(request)
        return httpx.Response(200, json={"data": [], "total": 0})

    query = Search(
        source="autodev",
        filters=Filters(
            zip_code="77002",
            radius=25,
            choices=[
                {"make": k, "model": m} for k, m in zip(makes, models, strict=True)
            ],
        ),
    )
    await server(handle).search(query.lookup())
    params = requests[0].url.params
    assert {k: v for k, v in params.items() if k.startswith("vehicle.")} == expected


async def test_missing_update_is_not_creation_time_or_observation_time():
    row = listing()
    for key in ["updatedAt", "online", "location"]:
        del row[key]
    row["retailListing"] = {"price": 0, "miles": 0}
    page = await server(
        lambda _: httpx.Response(200, json={"data": [row], "total": 1})
    ).search(AREA)
    ad = page.ads[0]
    assert ad.updated_at is None and ad.availability == "unknown"
    assert ad.price is None and ad.condition is None and ad.mileage == 0
    assert ad.distance_miles is None and ad.dealer is None and ad.url is None
    assert (
        search_ads(page.ads, Filters(zip_code="77002", radius=25), NOW).counts["check"]
        == 1
    )


async def test_removed_is_not_proof_of_sale_and_a_zip_is_a_fallback_for_coordinates():
    row = listing()
    row.pop("location")
    row["removedAt"] = "2026-11-30 20:00:00"
    page = await server(
        lambda _: httpx.Response(200, json={"data": [row], "total": 1})
    ).search(AREA)
    assert page.ads[0].availability == "removed" and page.ads[0].distance_basis == "zip"


@pytest.mark.parametrize(
    "response, expected",
    [
        (httpx.Response(401), "access"),
        (httpx.Response(403), "access"),
        (httpx.Response(429), "rate_limited"),
        (httpx.Response(503), "unavailable"),
        (
            httpx.Response(302, headers={"Location": "https://another.test/private"}),
            "unavailable",
        ),
        (httpx.Response(200, text="secret html"), "invalid"),
        (httpx.Response(200, json={}), "invalid"),
        (httpx.Response(200, json={"data": "none"}), "invalid"),
        (httpx.Response(200, json={"data": [], "total": True}), "invalid"),
        (httpx.Response(200, json={"data": [], "total": -3}), "invalid"),
        (httpx.Response(200, json={"data": [listing()] * 21}), "invalid"),
        (httpx.Response(200, json={"data": [{"x": "x" * 1_100_000}]}), "invalid"),
        (httpx.Response(200, json={"data": [listing() | {"vin": "SHORT"}]}), "invalid"),
        (
            httpx.Response(
                200, json={"data": [listing() | {"vin": "1TEST2345T0000002"}]}
            ),
            "invalid",
        ),
        (
            httpx.Response(200, json={"data": [listing() | {"retailListing": None}]}),
            "invalid",
        ),
    ],
)
async def test_failures_and_malformed_pages_do_not_look_empty_or_follow_links(
    response, expected
):
    calls = []

    def handle(request):
        calls.append(request)
        return response

    page = await server(handle).search(AREA)
    assert page.status == expected and not page.ads and page.total is None
    assert len(calls) == 1 and "secret" not in page.model_dump_json()


async def test_dropped_rows_and_foreign_next_link_never_replace_actual_page_target():
    calls = []

    def handle(request):
        calls.append(request)
        assert str(request.url).startswith("https://api.auto.dev/listings?")
        assert request.url.params["page"] == str(len(calls))
        if len(calls) == 1:
            return httpx.Response(
                200,
                json={
                    "data": [listing(), None],
                    "total": 3,
                    "links": {"next": "https://bad.example/next"},
                },
            )
        return httpx.Response(
            200, json={"data": [listing("1TEST2345T0000002")], "total": 3}
        )

    page = await server(handle).search(AREA.model_copy(update={"pages": 3}))
    assert len(calls) == 2 and page.pages == 2 and page.status == "partial"
    assert len(page.ads) == 2 and page.skipped == 1 and page.total == 3


@pytest.mark.parametrize(
    "why", ["quota", "rate_limited", "unavailable", "invalid", "timeout", "cap"]
)
async def test_partial_coverage_retains_provenance_and_cost_bound(why):
    calls = []
    attempts = []

    def reserve():
        attempts.append(True)
        return "quota" if len(attempts) == 2 and why == "quota" else None

    def handle(request):
        calls.append(request)
        if len(calls) == 1 or why == "cap":
            return httpx.Response(200, json={"data": [listing()], "total": 500})
        if why == "timeout":
            raise httpx.ReadTimeout("private network detail")
        return httpx.Response(
            {"rate_limited": 429, "invalid": 200, "unavailable": 503}[why]
        )

    batch = await server(handle, reserve).search(AREA.model_copy(update={"pages": 3}))
    assert batch.status == "partial" and batch.total == 500 and batch.ads
    assert len(calls) == {"quota": 1, "cap": 3}.get(why, 2)
    assert batch.interrupted == {"timeout": "unavailable", "cap": None}.get(why, why)
    assert "private" not in batch.model_dump_json()


@pytest.mark.parametrize(
    "response",
    [
        {"data": [], "links": {"next": "/listings?page=2"}},
        {"data": [], "total": 0, "links": {"next": "/listings?page=2"}},
        {"data": [listing()], "total": 1, "links": {"next": "/next"}},
        {"data": [listing()], "total": 2, "links": {"next": None}},
        {"data": [listing()], "total": 1, "links": {"next": ["bad"]}},
        {"data": [listing()], "total": 0},
        {"data": [listing()], "links": {"next": None}},
    ],
)
async def test_unreliable_pagination_cannot_claim_coverage_or_spend_more(response):
    attempts = []
    batch = await server(
        lambda _: httpx.Response(200, json=response), lambda: attempts.append(True)
    ).search(AREA.model_copy(update={"pages": 3}))
    assert batch.status == "partial"
    assert batch.pages == len(attempts) == 1
    assert batch.total is None
    assert len(batch.ads) == len(response["data"])


@pytest.mark.parametrize("second_total", [1, 2, 3, None])
async def test_repeated_listing_or_changed_total_cannot_claim_complete_coverage(
    second_total,
):
    # A car moves between pages or another listing disappears during retrieval.
    def handle(request):
        first = request.url.params["page"] == "1"
        car = listing() if first or second_total == 2 else listing("1TEST2345T0000002")
        return httpx.Response(
            200, json={"data": [car], "total": 2 if first else second_total}
        )

    batch = await server(handle).search(AREA.model_copy(update={"pages": 3}))
    assert batch.pages == 2 and batch.status == "partial"
    assert len(batch.ads) == 2
    assert batch.total == (2 if second_total == 2 else None)


async def test_complete_last_page_with_absent_next_is_not_an_error():
    def handle(request):
        first = request.url.params["page"] == "1"
        links = {"next": "/listings?page=2"} if first else {"prev": "/listings"}
        car = listing() if first else listing("1TEST2345T0000002")
        return httpx.Response(200, json={"data": [car], "total": 2, "links": links})

    batch = await server(handle).search(AREA.model_copy(update={"pages": 3}))
    assert batch.pages == 2 and batch.status == "ok"
    assert len(batch.ads) == batch.total == 2


async def test_no_spend_on_unmappable_area_and_no_call_on_limit():
    def unreachable(_):
        pytest.fail("provider must not be called")

    assert (await server(unreachable, lambda: "quota").search(AREA)).status == "quota"
    agent = server(unreachable, lambda: pytest.fail("no reservation"))
    assert (
        await agent.search(Lookup(zip_code="00000", radius=25))
    ).status == "unsupported_area"


async def test_total_deadline_includes_the_stream():
    async def slow(_):
        await asyncio.Event().wait()

    page = await server(slow, deadline=0.03).search(AREA)
    assert page.status == "unavailable" and not page.ads


def test_quota_persists_across_sessions_and_is_atomic_and_fails_closed(tmp_path):
    url = "sqlite:///" + str(tmp_path / "quota.db")
    engine = build_engine(url)
    assert reserve_call(engine, 2, NOW) == "unavailable"
    assert calls_left(engine, 2, NOW) is None
    create_schema(engine)
    assert calls_left(engine, 2, NOW) == 2
    assert calls_left(engine, 2, NOW) == 2
    with ThreadPoolExecutor(max_workers=8) as pool:
        attempts = list(pool.map(lambda _: reserve_call(engine, 2, NOW), range(12)))
    assert attempts.count(None) == 1 and attempts.count("rate_limited") == 11
    assert calls_left(engine, 2, NOW) == 1
    assert reserve_call(engine, 2, NOW + timedelta(milliseconds=100)) == "rate_limited"
    engine.dispose()
    engine = build_engine(url)
    assert reserve_call(engine, 2, NOW + timedelta(milliseconds=300)) is None
    assert reserve_call(engine, 2, NOW + timedelta(seconds=1)) == "quota"
    assert calls_left(engine, 2, NOW) == 0
    assert calls_left(engine, 1, NOW) == 0
    assert calls_left(engine, 10, NOW) == 8
    assert calls_left(engine, 2, NOW + timedelta(seconds=3)) == 2
    assert reserve_call(engine, 2, NOW + timedelta(seconds=3)) is None
    assert reserve_call(engine, 0, NOW + timedelta(seconds=4)) == "quota"
    engine.dispose()
