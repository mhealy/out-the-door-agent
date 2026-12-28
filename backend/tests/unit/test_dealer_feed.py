import csv
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest

from app.dealer_feed import main
from app.domain.dealer_search import Filters, Lookup
from app.providers.dealer_feed import COLUMNS, DealerFeed
from app.providers.practice_market import PracticeMarket
from app.services.dealer_search import search_ads
from app.services.zip_distance import distance_miles, zip_point

NOW = datetime(2026, 11, 30, 12, 30, 15, tzinfo=UTC)
AREA = Lookup(zip_code="77002", radius=25)


def row(**overrides):
    return {
        "dealer_id": "id-north",
        "dealer": "North, LLC",
        "city": "Houston",
        "state": "TX",
        "dealer_zip": "77005",
        "listing_id": "north-1",
        "year": "2025",
        "make": "Alder",
        "model": "Cove",
        "trim": "Limited",
        "stock": "A-172",
        "condition": "Used",
        "certified": "true",
        "body": "SUV",
        "mileage": "5532",
        "price": "30200.25",
        "price_terms": "conditional",
        "price_note": "With trade, $1000 down",
        "msrp": "32123.00",
        "features": "AWD|heated seats",
        "absent_features": "sunroof",
        "exterior": "Gray Pearl",
        "interior": "Black",
        "availability": "listed",
        "updated_at": "2026-11-30T06:00:12-06:00",
        "url": "https://example.test/cove",
    } | overrides


def write_feed(path, *rows, columns=COLUMNS):
    with path.open("w", newline="", encoding="utf-8-sig") as file:
        writer = csv.DictWriter(file, fieldnames=columns)
        writer.writeheader()
        writer.writerows(rows)


def test_coordinates_are_public_area_points_and_distance_is_not_an_odometer():
    assert zip_point("00601") == (18.1806, -66.75)
    assert zip_point("00000") is None
    assert zip_point("77001") is None
    assert distance_miles("77002", "77005") == pytest.approx(4.37, abs=0.03)
    assert distance_miles("77005", "77002") == distance_miles("77002", "77005")
    assert distance_miles("77002", "77002") == 0
    assert distance_miles("77001", "77002") is None
    assert distance_miles("77002", None) is None


async def test_direct_snapshot_has_fresh_observation_and_separate_source_fields(
    tmp_path,
):
    path = tmp_path / "dealer.csv"
    write_feed(path, row())
    batch = await DealerFeed(path, now=lambda: NOW).search(AREA)
    assert batch.status == "ok" and batch.observed_at == NOW
    assert batch.pages == batch.total == len(batch.ads) == 1
    ad = batch.ads[0]
    assert ad.updated_at == datetime(2026, 11, 30, 12, 0, 12, tzinfo=UTC)
    assert ad.dealer == "North, LLC" and ad.dealer_id == "id-north"
    assert ad.vin is None and ad.stock == "A-172"
    assert ad.price == Decimal("30200.25") and ad.msrp == 32123
    assert ad.price_note == "With trade, $1000 down" and ad.price_terms == "conditional"
    assert ad.distance_miles == pytest.approx(4.37, abs=0.03)
    assert ad.distance_basis == "zip"
    assert ad.mileage == 5532 and ad.condition == "used" and ad.certified
    assert ad.absent_features == ["sunroof"] and ad.features == ["AWD", "heated seats"]
    assert ad.url == "https://example.test/cove"


async def test_missing_values_cannot_be_silently_filled_in(tmp_path):
    path = tmp_path / "partial.csv"
    write_feed(
        path,
        row(
            dealer_zip="77001",
            updated_at="",
            price="0",
            price_note="",
            price_terms="",
            availability="",
            trim="n/a",
            mileage="unknown",
            certified="",
            condition="",
            stock="",
            vin="",
            dealer="",
        ),
    )
    ad = (await DealerFeed(path).search(AREA)).ads[0]
    assert ad.msrp == 32123 and ad.price is None and ad.price_terms == "unknown"
    assert ad.mileage is None and ad.updated_at is None and ad.trim is None
    assert not ad.vin and not ad.stock and not ad.dealer
    assert ad.condition is ad.certified is ad.distance_miles is None
    assert ad.availability == "unknown"


@pytest.mark.parametrize(
    "changes",
    [
        dict(updated_at="2026-01-01"),
        dict(updated_at="2026-12-20T10:00:10"),
        dict(updated_at="1700000000"),
        dict(mileage="-1"),
        dict(dealer_zip="9021"),
        dict(url="http://example.test"),
        dict(price="44,000"),
        dict(price="-2"),
        dict(condition="custom"),
        dict(price_terms="unconditional"),
        dict(certified="maybe"),
        dict(features="All-Wheel Drive|sunroof"),
        dict(vin="INVALID"),
        dict(dealer="Private\nDealer"),
        dict(dealer="=" * 121),
    ],
)
async def test_row_problem_marks_partial_and_cannot_leak_bad_input(tmp_path, changes):
    path = tmp_path / "inventory.csv"
    write_feed(path, row(), row(listing_id="Secret", **changes))
    batch = await DealerFeed(path).search(AREA)
    assert batch.status == "partial" and batch.skipped == 1 and batch.total == 2
    assert len(batch.ads) == 1 and "Secret" not in batch.model_dump_json()
    write_feed(path, row(**changes))
    assert (await DealerFeed(path).search(AREA)).status == "invalid"


async def test_refresh_rereads_the_same_configured_file_and_never_reuses_old_ads(
    tmp_path,
):
    path = tmp_path / "stock.csv"
    feed = DealerFeed(path)
    assert (await feed.search(AREA)).status == "unavailable"
    write_feed(path, row())
    assert (await feed.search(AREA)).ads[0].price == Decimal("30200.25")
    write_feed(path, row(price="10025.33", availability="sold"))
    updated = (await feed.search(AREA)).ads[0]
    assert updated.price == Decimal("10025.33") and updated.availability == "sold"
    write_feed(path)
    empty = await feed.search(AREA)
    assert empty.status == "ok" and not empty.ads and empty.total == 0
    path.write_text("listing_id,listing_id\nFoo,Foo\n")
    assert (await feed.search(AREA)).status == "invalid"
    path.write_text("listing_id,unreviewed_terms\nFoo,Cash only\n")
    assert (await feed.search(AREA)).status == "invalid"
    path.write_bytes(b"\xff")
    assert (await feed.search(AREA)).status == "invalid"
    path.write_bytes(b"," * 4_194_305)
    assert (await feed.search(AREA)).status == "invalid"
    assert (
        await feed.search(Lookup(zip_code="00000", radius=50))
    ).status == "unsupported_area"


def test_check_command_reports_only_safe_diagnostics_and_finds_unusable_input(
    tmp_path, capsys
):
    path = tmp_path / "private-name.csv"
    assert main(["--template"]) == 0
    assert capsys.readouterr().out.strip() == ",".join(COLUMNS)
    write_feed(
        path, row(dealer="Secret seller", year="two thousand"), row(availability="sold")
    )
    assert main([str(path)]) != 0
    text = capsys.readouterr().out
    assert "row 2" in text.lower() and "year" in text
    assert "Secret" not in text and "private-name" not in text and "A-172" not in text
    write_feed(path, row())
    assert main([str(path)]) == 0


async def test_practice_cars_have_fixed_origin_and_use_the_same_screening_policy():
    provider = PracticeMarket(now=lambda: NOW)
    assert (
        await provider.search(Lookup(zip_code="10001", radius=50))
    ).status == "unsupported_area"
    page = await provider.search(AREA)
    assert page.status == "ok" and len(page.ads) >= 12
    assert all(ad.distance_basis in {"sample", None} for ad in page.ads)
    filters = Filters(
        zip_code="77002",
        radius=25,
        choices=[dict(make="Alder", model="Cove", trim="Touring")],
        condition="new",
        price_basis="otd",
        price_limit="31000",
        required=["heated seats"],
    )
    result = search_ads(page.ads, filters, NOW, example_totals=provider.example_totals)
    assert result.counts["match"] == 0
    assert {r.ad.stock for r in result.rows if r.group == "check"} == {"S-216", "C-322"}
    assert result.extend_to == 28
    assert next(
        r.example_total for r in result.rows if r.ad.stock == "B-114"
    ) == Decimal("32040")
    assert all(
        r.ad.updated_at <= NOW - timedelta(minutes=1)
        for r in result.rows
        if r.ad.updated_at
    )
