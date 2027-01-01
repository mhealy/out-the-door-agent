"""A buyer must ask for inventory and approve a fresh, identifiable listing."""

import csv
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.domain.dealer_search import InventoryPage
from app.main import create_app
from app.persistence.db import build_engine, create_schema
from app.providers.autodev import AutoDev
from app.providers.dealer_feed import COLUMNS

FILTERS = {
    "zip_code": "77002",
    "radius": 25,
    "condition": "new",
    "choices": [{"make": "Alder", "model": "Cove", "trim": "Touring"}],
    "price_basis": "ad",
    "price_limit": "31000",
    "required": ["heated seats"],
}
SEARCH = {"source": "dealer", "filters": FILTERS}
NOW = datetime.now(UTC) - timedelta(minutes=30)


def current(**changes):
    return {
        "listing_id": "row-1",
        "dealer_id": "sum",
        "dealer": "Summit",
        "dealer_zip": "77005",
        "vin": "1TEST2345T0000001",
        "stock": "S-216",
        "year": "2026",
        "make": "Alder",
        "model": "Cove",
        "trim": "Touring",
        "condition": "new",
        "mileage": "7",
        "price": "29870",
        "price_terms": "unconditional",
        "updated_at": NOW.isoformat(),
        "availability": "listed",
        "features": "AWD",
        "url": "https://dealer.example.test/cove",
    } | changes


@pytest.fixture
def market(tmp_path):
    path = tmp_path / "private-test-name.csv"
    app = create_app()
    config = Settings(
        _env_file=None,
        inventory_csv=str(path),
        inventory_allow_save=True,
        autodev_enabled=False,
        autodev_api_key="invented-example",
        autodev_monthly_limit=0,
    )
    app.dependency_overrides[get_settings] = lambda: config

    def write(*records):
        with path.open("w", newline="") as out:
            writer = csv.DictWriter(out, fieldnames=COLUMNS)
            writer.writeheader()
            writer.writerows(records)

    write(current())
    with TestClient(app) as client:
        yield client, config, write


def post(client, search=SEARCH):
    response = client.post("/inventory/search", json=search)
    assert response.headers["cache-control"] == "no-store"
    assert response.status_code == 200
    return response.json()


def first(client, search=SEARCH):
    return post(client, search)["results"]["rows"][0]["ad"]


def fleet(n=129):
    return [
        current(
            listing_id=f"L{i:03}",
            stock=f"S-{i:03}",
            vin=f"1TEST2345T{i:07}",
            price=str(30_000 - i),
            mileage=str(300 - i),
            dealer_zip="77002" if i == 0 else "77005",
            features="Heated seats|AWD" if i < 120 else "Heated seats",
            updated_at=(NOW + timedelta(seconds=i)).isoformat(),
        )
        for i in range(n)
    ]


def browse(client, result, **changes):
    response = client.post(
        "/inventory/browse",
        json={
            "filters": FILTERS | {"preferred": ["AWD"]},
            "revision": result["revision"],
            "section": "leads",
            "order": "best",
            "page": 1,
        }
        | changes,
    )
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    return response.json()


BROAD = SEARCH | {"filters": FILTERS | {"preferred": ["AWD"]}}


@pytest.mark.parametrize(
    "order,first_stock",
    [
        ("best", "S-000"),
        ("price", "S-128"),
        ("nearest", "S-000"),
        ("mileage", "S-128"),
        ("recent", "S-128"),
    ],
)
def test_every_listing_is_reachable_in_full_file_order(market, order, first_stock):
    client, _, write = market
    cars = fleet()
    write(*cars, cars[-1])
    result = post(client, BROAD)
    initial = result["results"]["rows"]
    assert len(initial) == 60 and result["results"]["repeated"] == 1
    assert not any(row["ad"]["stock"] == "S-128" for row in initial)
    assert len(result["revision"]) == 64
    pages = [browse(client, result, order=order, page=p) for p in (1, 2, 3)]
    assert [len(p["rows"]) for p in pages] == [60, 60, 9]
    for n, page in enumerate(pages, 1):
        assert page["state"] == "ok" and page["total"] == 129
        assert page["section"] == "leads" and page["order"] == order
        assert page["page"] == n and page["revision"] == result["revision"]
    stocks = [r["ad"]["stock"] for page in pages for r in page["rows"]]
    assert stocks[0] == first_stock and len(set(stocks)) == 129
    if order == "best":
        assert pages[0]["rows"] == initial
    if order in {"price", "mileage", "recent"}:
        assert stocks == [row["stock"] for row in reversed(cars)]
    assert browse(client, result, order=order, page=2) == pages[1]
    assert browse(client, result, page=4)["state"] == "invalid"


def test_broad_page_validates_equipment_once_per_input_record(market, monkeypatch):
    from app.domain import dealer_search as domain
    from app.services import dealer_search as screening

    client, _, write = market
    cars = fleet(75)
    write(*cars)
    filters = {"zip_code": "77002", "radius": 25}
    result = post(client, SEARCH | {"filters": filters})
    calls = 0
    normalize = domain.feature_name

    def measure(text):
        nonlocal calls
        if text == "AWD":
            calls += 1
        return normalize(text)

    # Each row lists AWD once. A page with no equipment filter should not
    # normalize that label again while creating its intermediate models.
    monkeypatch.setattr(domain, "feature_name", measure)
    monkeypatch.setattr(screening, "feature_name", measure)
    page = browse(client, result, filters=filters, page=2)
    assert page["state"] == "ok" and len(page["rows"]) == 15
    assert page["rows"][0]["ad"]["features"] == ["Heated seats", "AWD"]
    assert calls <= len(cars)


def test_price_sort_keeps_evidence_groups_and_does_not_reward_missing_terms(market):
    client, _, write = market
    cars = fleet()
    cars[0].update(price="40000")
    cars[1].update(price="10000", price_terms="conditional", price_note="Trade only")
    cars[2].update(price="20000", features="")
    cars[3].update(price="")
    write(*cars)
    result = post(client, BROAD)
    last = browse(client, result, order="price", page=3)
    assert last["total"] == 128
    assert [row["ad"]["stock"] for row in last["rows"][-3:]] == [
        "S-002",
        "S-001",
        "S-003",
    ]
    for section, expected in (("match", 125), ("check", 3), ("outside", 1)):
        data = browse(client, result, order="price", section=section)
        assert data["total"] == expected
        assert {r["group"] for r in data["rows"]} == {section}
    assert browse(client, result, section="exact")["state"] == "invalid"


def test_browsing_exact_ids_keeps_inactive_and_conflicting_pairs_distinct(market):
    client, _, write = market
    cars = fleet(70)
    for n, car in enumerate(cars):
        car.update(dealer_id="location" + str(n), stock="Shared")
    cars[-1].update(availability="sold")
    write(*cars, cars[1] | {"price": "18000"}, current(stock=""))
    query = BROAD["filters"] | {"reference": "Shared"}
    original = post(client, SEARCH | {"filters": query})
    pages = [
        browse(client, original, filters=query, section="exact", page=n) for n in (1, 2)
    ]
    exact = [row for page in pages for row in page["rows"]]
    assert len(exact) == 71
    assert all(r["reference_fit"] == "exact" for r in exact)
    assert exact[-1]["ad"]["availability"] == "sold" and not exact[-1]["reviewable"]
    assert len([r for r in exact if r["conflicting_ads"] and not r["reviewable"]]) == 2
    assert browse(client, original, filters=query, section="all")["total"] == 72


def test_no_mixed_snapshots_when_an_unseen_car_or_permission_changes(market):
    client, config, write = market
    cars = fleet()
    write(*cars)
    result = post(client, BROAD)
    for changes in (
        {"filters": FILTERS},
        {"filters": BROAD["filters"] | {"price_limit": "31000.01"}},
    ):
        assert browse(client, result, **changes)["state"] == "changed"
    config.inventory_allow_save = False
    assert browse(client, result)["state"] == "changed"
    config.inventory_allow_save = True
    cars[-1].update(price="27500")
    write(*cars)
    changed = browse(client, result)
    assert changed["state"] == "changed" and not changed["rows"]
    assert "27500" not in str(changed)
    refreshed = post(client, BROAD)
    assert refreshed["revision"] != result["revision"]
    write(*cars, current(price="bad price"))
    assert browse(client, refreshed)["state"] == "changed"
    partial = post(client, BROAD)
    assert partial["status"] == "partial" and not partial["can_save"]
    assert browse(client, partial)["state"] == "ok"
    config.inventory_csv = ""
    assert browse(client, partial)["state"] == "unavailable"


def test_crossing_freshness_boundary_invalidates_a_page(market, monkeypatch):
    client, _, write = market
    from app.providers.dealer_feed import DealerFeed

    clock = NOW + timedelta(minutes=30)
    monkeypatch.setattr(
        "app.api.inventory.DealerFeed", lambda path: DealerFeed(path, now=lambda: clock)
    )
    cars = fleet()
    cars[-1].update(
        updated_at=(clock - timedelta(hours=48) + timedelta(seconds=15)).isoformat()
    )
    write(*cars)
    result = post(client, BROAD)
    clock += timedelta(seconds=14)
    assert browse(client, result)["state"] == "ok"
    clock += timedelta(seconds=1)
    assert browse(client, result)["state"] == "changed"


def test_paging_has_no_commercial_path_and_never_accepts_an_arbitrary_index(
    market, monkeypatch
):
    client, config, write = market

    async def forbidden(*args):
        pytest.fail("paging attempted an external request")

    monkeypatch.setattr(AutoDev, "search", forbidden)
    config.autodev_enabled = True
    config.autodev_monthly_limit = 10
    assert not post(client).get("revision")
    assert not post(client, SEARCH | {"source": "sample"}).get("revision")
    write(*fleet())
    report = post(client, BROAD)
    for patch in (
        {"page": 0},
        {"page": True},
        {"page": 85},
        {"section": "other"},
        {"order": "link"},
        {"source": "autodev"},
        {"allow_external": True},
        {"revision": "invalid private value"},
    ):
        response = client.post(
            "/inventory/browse",
            json={
                "filters": BROAD["filters"],
                "revision": report["revision"],
                "section": "leads",
                "order": "price",
                "page": 1,
            }
            | patch,
        )
        assert response.status_code == 422
        assert (
            "private value" not in response.text
            and response.headers["cache-control"] == "no-store"
        )
    assert browse(client, report, page=2)["state"] == "ok"


def review(client, ad, search=SEARCH):
    response = client.post(
        "/inventory/recheck", json={"search": search, "previous": ad}
    )
    assert response.headers["cache-control"] == "no-store"
    assert response.status_code == 200
    return response.json()


def test_status_is_not_a_search_disabled_is_not_empty_and_samples_are_explicit(market):
    client, config, write = market
    info = client.get("/inventory/sources")
    assert info.status_code == 200 and info.headers["cache-control"] == "no-store"
    assert info.json() == {
        "dealer": True,
        "dealer_save": True,
        "autodev": False,
        "practice_zip": "77002",
    }
    assert "private-test-name" not in info.text and "invented" not in info.text
    write()
    assert post(client)["status"] == "ok" and post(client)["total"] == 0
    config.inventory_csv = ""
    for source in ("dealer", "autodev"):
        response = post(client, SEARCH | {"source": source, "allow_external": True})
        assert response["status"] == "disabled" and response["source"] == source
        assert response["results"]["rows"] == [] and response["total"] is None

    sample = SEARCH | {"source": "sample"}
    practice = post(client, sample)
    assert practice["source"] == "sample" and not practice["can_save"]
    assert practice["results"]["counts"]["match"] == 1
    ad = practice["results"]["rows"][0]["ad"]
    assert ad["stock"] == "B-114"
    answer = review(client, ad, sample)
    assert answer["state"] == "ready" and not answer["can_save"]
    assert "B-114" in answer["draft"] and "31,000" not in answer["draft"]
    assert review(client, ad)["state"] == "disabled"


@pytest.mark.parametrize("initial,other", [("ad", "otd"), ("otd", "ad")])
def test_alternate_budget_decisions_reuse_the_exact_ads_and_match_a_full_search(
    market, initial, other
):
    client, _, _ = market

    def run(basis):
        return post(
            client, {"source": "sample", "filters": FILTERS | {"price_basis": basis}}
        )

    snapshot = run(initial)
    original = snapshot["results"]
    expected = run(other)["results"]
    alternate = snapshot["alternate"]
    assert alternate.pop("basis") == other
    assert original["counts"] != expected["counts"]
    assert sorted(item["slot"] for item in alternate["rows"]) == list(range(15))
    restored = []
    for decision in alternate.pop("rows"):
        assert "ad" not in decision and "example_total" not in decision
        restored.append(original["rows"][decision.pop("slot")] | decision)
    assert alternate | {"rows": restored} == expected


def test_alternate_budget_is_bounded_and_never_changes_or_invents_a_dealer_price(
    market,
):
    client, _, write = market
    first_ad = current(features="Heated seats")
    write(first_ad, first_ad, current(dealer_id="B", dealer="Brookside", price="31500"))
    response = post(client)
    assert response["results"]["counts"] == {"match": 1, "check": 0, "outside": 1}
    other = response["alternate"]
    assert other["repeated"] == 1
    assert other["counts"] == {"match": 0, "check": 2, "outside": 0}
    assert all("out-the-door" in " ".join(row["missing"]) for row in other["rows"])
    assert all(row["example_total"] is None for row in response["results"]["rows"])
    no_limit = post(client, SEARCH | {"filters": FILTERS | {"price_limit": None}})
    assert no_limit["alternate"] is None
    write(*(current(dealer_id=str(i), dealer=f"D{i}") for i in range(60)))
    assert len(post(client)["alternate"]["rows"]) == 60
    write(*(current(dealer_id=str(i), dealer=f"D{i}") for i in range(61)))
    assert post(client)["alternate"] is None
    write()
    assert post(client)["alternate"] is None


def test_review_before_a_new_offer_no_quote_or_private_requirements_in_draft(market):
    client, _, _ = market
    search = SEARCH | {
        "filters": FILTERS
        | {
            "preferred": ["hybrid"],
            "price_basis": "otd",
            "price_limit": "30321.42",
            "avoided": ["sunroof"],
        }
    }
    page = post(client, search)
    assert page["source"] == "dealer" and page["status"] == "ok" and page["can_save"]
    row = page["results"]["rows"][0]
    assert row["group"] == "check" and row["example_total"] is None
    assert row["reviewable"] and "quote" not in row["ad"]
    answer = review(client, row["ad"], search)
    assert answer["state"] == "ready" and answer["can_save"]
    assert answer["candidate"] == row
    draft = answer["draft"].lower()
    for needed in (
        "summit",
        "2026 alder cove touring",
        "1test2345t0000001",
        "s-216",
        "still available",
        "heated seats",
        "sunroof",
        "itemized",
        "out-the-door",
        "trade",
        "financing",
        "tax",
    ):
        assert needed in draft
    for omitted in (
        "77002",
        "25 miles",
        "30321",
        "30,321",
        "hybrid",
        "budget",
        "https",
    ):
        assert omitted not in draft


@pytest.mark.parametrize(
    "change, state",
    [
        ({"price": "30400"}, "changed"),
        ({"price": "31500"}, "blocked"),
        ({"price": "31000.01", "price_terms": "unknown"}, "blocked"),
        (
            {
                "price": "31000.01",
                "price_terms": "conditional",
                "price_note": "Trade only",
            },
            "blocked",
        ),
        ({"price_terms": "conditional", "price_note": "Trade only"}, "changed"),
        ({"features": "AWD|heated seats"}, "changed"),
        ({"updated_at": (NOW + timedelta(minutes=1)).isoformat()}, "changed"),
        ({"availability": "sold"}, "removed"),
        ({"availability": "removed"}, "removed"),
        ({"updated_at": (NOW - timedelta(days=3)).isoformat()}, "blocked"),
        ({"dealer": "Summit South"}, "replaced"),
        ({"vin": "1TEST2345T0000003"}, "replaced"),
        ({"stock": "S-218"}, "replaced"),
        ({"vin": "", "stock": ""}, "replaced"),
        ({"trim": "Sport"}, "replaced"),
    ],
)
def test_recheck_never_approves_changed_inventory(market, change, state):
    client, _, write = market
    original = first(client)
    write(current(**change))
    reply = review(client, original)
    assert reply["state"] == state and not reply["can_save"] and reply["draft"] is None
    if state == "changed":
        assert reply["candidate"]["ad"] != original
        confirmed = review(client, reply["candidate"]["ad"])
        assert confirmed["state"] == "ready" and confirmed["can_save"]


def test_no_fallback_by_vin_after_relocation_or_under_partial_coverage(market):
    client, _, write = market
    original = first(client)
    write(current(dealer_id="second"))
    assert review(client, original)["state"] == "not_found"
    write(current(), current(listing_id="row-2", price="28000"))
    assert review(client, original)["state"] == "blocked"
    write(current(), current(listing_id="oops", year="unknown year"))
    page = post(client)
    assert page["status"] == "partial" and page["skipped"] == 1 and not page["can_save"]
    assert review(client, original)["state"] == "partial"
    write()
    assert review(client, original)["state"] == "not_found"


def test_even_a_usable_feed_is_display_only_without_save_rights(market):
    client, config, _ = market
    config.inventory_allow_save = False
    assert not client.get("/inventory/sources").json()["dealer_save"]
    assert not post(client)["can_save"]
    answer = review(client, first(client))
    assert (
        answer["state"] == "display_only"
        and not answer["can_save"]
        and not answer["draft"]
    )


def test_validation_omits_private_input_and_does_not_reach_the_provider(
    market, monkeypatch
):
    client, config, _ = market
    config.autodev_enabled = True
    config.autodev_monthly_limit = 3
    calls = []

    async def provider(self, criteria):
        calls.append(criteria)
        return InventoryPage(status="rate_limited", observed_at=NOW)

    monkeypatch.setattr(AutoDev, "search", provider)
    query = SEARCH | {"source": "autodev"}
    assert client.get("/inventory/sources").json()["autodev"]
    assert review(client, first(client), query)["state"] == "display_only"
    bad = client.post(
        "/inventory/search",
        json=query
        | {
            "filters": FILTERS | {"zip_code": "secret address"},
            "allow_external": True,
        },
    )
    assert bad.status_code == 422 and bad.headers["cache-control"] == "no-store"
    assert "secret address" not in bad.text and "input" not in bad.text
    assert post(client, query)["status"] == "disabled" and not calls
    result = post(client, query | {"allow_external": True})
    assert len(calls) == 1 and result["status"] == "rate_limited"
    assert (
        "31000" not in calls[0].model_dump_json()
        and "Touring" not in calls[0].model_dump_json()
    )
    assert not result["can_save"]


def test_checking_the_local_budget_is_free_and_failed_requests_count(
    market, tmp_path, monkeypatch
):
    client, config, _ = market
    engine = build_engine("sqlite:///" + str(tmp_path / "calls.db"))
    monkeypatch.setattr("app.api.inventory.engine", engine)
    config.autodev_enabled = True
    config.autodev_monthly_limit = 1

    def remaining():
        response = client.get("/inventory/sources")
        assert response.headers["cache-control"] == "no-store"
        assert "invented-example" not in response.text
        return response.json().get("autodev_budget")

    assert remaining() is None
    create_schema(engine)
    assert remaining() == remaining() == {"limit": 1, "remaining": 1}
    query = SEARCH | {"source": "autodev", "allow_external": True}

    async def failure(self, criteria):
        return InventoryPage(status=self.reserve() or "unavailable", observed_at=NOW)

    monkeypatch.setattr(AutoDev, "search", failure)
    assert post(client, query)["status"] == "unavailable"
    assert remaining() == {"limit": 1, "remaining": 0}
    assert post(client, query)["status"] == "quota"
    config.autodev_enabled = False
    assert remaining() is None
    engine.dispose()


def test_display_cap_never_changes_counts_or_creates_a_different_offer(market):
    client, _, write = market
    write(
        *(
            current(dealer_id=str(i), stock=f"A{i}", vin="", dealer=f"Dealer {i}")
            for i in range(70)
        )
    )
    result = post(client)["results"]
    assert result["counts"]["check"] == 70 and len(result["rows"]) == 60
    selected = result["rows"][59]["ad"]
    assert review(client, selected)["candidate"]["ad"] == selected


@pytest.mark.parametrize(
    ("updated", "state"),
    [
        ({}, "ready"),
        ({"price": "30400"}, "changed"),
        ({"availability": "sold"}, "removed"),
    ],
)
def test_selected_seller_can_move_below_the_display_limit_on_refresh(
    market, updated, state
):
    client, _, write = market
    write(current())
    selected = post(client)["results"]["rows"][0]["ad"]
    write(
        *[
            current(
                dealer_id=str(i),
                dealer=f"Dealer {i}",
                vin="",
                stock=f"A{i}",
                price="29000",
                availability=updated.get("availability", "listed"),
            )
            for i in range(80)
        ],
        current(**updated),
    )
    assert all(r["ad"]["dealer_id"] != "sum" for r in post(client)["results"]["rows"])
    assert review(client, selected)["state"] == state
