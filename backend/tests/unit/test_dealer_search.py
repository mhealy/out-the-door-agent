"""Search expectations are stated in #51 and #57 before implementing this slice."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from pydantic import ValidationError

from app.domain.dealer_search import Ad, Filters, Search, VehicleChoice
from app.services.dealer_search import evaluate, search_ads

NOW = datetime(2026, 12, 23, 10, 15, tzinfo=UTC)
VIN = "1TEST2345T0000001"


def ad(**changes) -> Ad:
    return Ad.model_validate(
        dict(
            listing_id="7362",
            dealer_id="summit-west",
            dealer="Summit",
            vin=VIN,
            stock="S-216",
            year=2026,
            make="Alder",
            model="Cove",
            trim="Touring",
            condition="new",
            price="29870",
            price_terms="unconditional",
            distance_miles=16.0,
            distance_basis="sample",
            features=["heated seats"],
            updated_at=NOW - timedelta(hours=12),
            availability="listed",
        )
        | changes
    )


def filters(**changes) -> Filters:
    return Filters.model_validate(
        dict(
            zip_code="77002",
            radius=25,
            condition="new",
            choices=[dict(make="Alder", model="Cove", trim="Touring")],
            price_limit="31000",
            required=["heated seats"],
        )
        | changes
    )


@pytest.mark.parametrize(
    ("fields", "limits", "group"),
    [
        (dict(distance_miles=25, price="31000"), {}, "match"),
        (dict(price="31000.01"), {}, "outside"),
        (dict(price="31000"), dict(under_price=True), "outside"),
        (dict(price="30999.99"), dict(under_price=True), "match"),
        (dict(distance_miles=25), dict(under_radius=True), "outside"),
        (dict(distance_miles=25.0000001), {}, "outside"),
        (dict(distance_miles=None, distance_basis=None), {}, "check"),
        (dict(dealer=None), {}, "check"),
        (dict(stock=None), {}, "match"),
        (dict(stock=None, vin=None), {}, "check"),
        (dict(features=[]), {}, "check"),
        (dict(features=["heated steering wheel"]), {}, "check"),
        (dict(features=[], absent_features=["heated seats"]), {}, "outside"),
        (dict(features=[], distance_miles=26), {}, "outside"),
        (dict(price=None, msrp="22000"), {}, "check"),
        (
            dict(price="28900", price_terms="conditional", price_note="Trade required"),
            {},
            "check",
        ),
        (dict(price="28900", price_terms="unknown"), {}, "check"),
        (dict(price="28900", price_terms="unknown"), dict(price_limit=None), "match"),
        (dict(price="33000"), dict(price_basis="otd"), "check"),
        (dict(price="27999"), dict(price_basis="otd"), "check"),
        (dict(trim=None), {}, "check"),
        (dict(trim="Touring Plus"), {}, "outside"),
        (dict(mileage=25_000), dict(max_mileage=25_000), "match"),
        (dict(mileage=25_001), dict(max_mileage=25_000), "outside"),
        (dict(mileage=None), dict(max_mileage=25_000), "check"),
        (dict(condition="used", certified=True), dict(condition="used"), "match"),
        (dict(condition="used", certified=True), dict(condition="cpo"), "match"),
        (dict(condition="used", certified=None), dict(condition="cpo"), "check"),
        (dict(condition="used", certified=False), dict(condition="cpo"), "outside"),
        (dict(condition="new"), dict(condition="cpo"), "outside"),
        (dict(availability="sold"), {}, "outside"),
        (dict(availability="removed"), {}, "outside"),
        (dict(availability="in_transit"), {}, "check"),
        (dict(availability="unknown"), {}, "check"),
        (dict(updated_at=None), {}, "check"),
        (dict(updated_at=NOW - timedelta(days=30)), {}, "check"),
        (dict(updated_at=NOW - timedelta(hours=48)), {}, "check"),
        (dict(updated_at=NOW + timedelta(hours=1)), {}, "check"),
        (dict(exterior="Midnight Gray"), dict(exterior="grey"), "match"),
        (dict(exterior="Redwood"), dict(exterior="red"), "outside"),
        (dict(interior="Textured Black"), dict(avoid_interior="red"), "match"),
        (dict(interior=None), dict(avoid_interior="red"), "check"),
        (dict(interior="Red/Black"), dict(avoid_interior="red"), "outside"),
        (dict(exterior="Blue"), dict(choices=[dict(trim="Blue")]), "outside"),
        (dict(stock="S-216"), dict(reference="S-216"), "match"),
        (dict(stock="S-216"), dict(reference="216"), "outside"),
        (dict(stock="S-216"), dict(reference=VIN), "match"),
        (dict(body="SUV"), dict(body="SUV"), "match"),
        (dict(body="Sedan"), dict(body="SUV"), "outside"),
        (dict(body=None), dict(body="SUV"), "check"),
    ],
)
def test_evidence_boundaries(fields, limits, group):
    result = evaluate(ad(**fields), filters(**limits), NOW)
    assert result.group == group
    if group == "outside":
        assert result.conflicts
    elif group == "check":
        assert result.missing and not result.conflicts
    else:
        assert result.confirmed and not result.conflicts and not result.missing


def test_alternatives_are_not_a_cartesian_product():
    criteria = filters(
        choices=[
            dict(
                min_year=2025, max_year=2025, make="Alder", model="Cove", trim="Limited"
            ),
            dict(
                min_year=2026,
                max_year=2026,
                make="Alder",
                model="Cove",
                trim="SEL Convenience",
            ),
            dict(make="Briar", model="Coast"),
        ]
    )
    for year, trim, expected in [
        (2025, "Limited", "match"),
        (2026, "sel  Convenience", "match"),
        (2026, "Limited", "outside"),
        (2025, "SEL Convenience", "outside"),
        (2025, None, "check"),
        (2024, None, "outside"),
    ]:
        assert evaluate(ad(year=year, trim=trim), criteria, NOW).group == expected
    assert evaluate(ad(make="Briar"), criteria, NOW).group == "outside"
    assert evaluate(ad(make="Briar", model="Coast"), criteria, NOW).group == "match"


def test_absence_needs_direct_evidence_and_features_use_word_aliases():
    f = filters(required=["AWD"], avoided=["sunroof"], preferred=["Apple CarPlay"])
    row = ad(features=["All-wheel drive", "CarPlay"])
    result = evaluate(row, f, NOW)
    assert result.group == "check" and "sunroof" in " ".join(result.missing)
    assert result.preferences == ["Apple CarPlay"]
    assert (
        evaluate(ad(features=["AWD"], absent_features=["Sunroof"]), f, NOW).group
        == "match"
    )
    assert evaluate(ad(features=["AWD", "sunroof"]), f, NOW).group == "outside"
    assert (
        evaluate(ad(features=["4WD"], absent_features=["sunroof"]), f, NOW).group
        == "check"
    )


def test_ad_and_example_total_are_independent_and_money_keeps_its_cents():
    row = ad(price="30200")
    total = Decimal("32040.01")
    result = evaluate(row, filters(), NOW, example_total=total)
    assert result.group == "match"
    assert result.example_total == total
    final = evaluate(row, filters(price_basis="otd"), NOW, example_total=total)
    assert final.group == "outside"
    assert "$1,040.01" in " ".join(final.conflicts)
    assert (
        evaluate(
            row,
            filters(price_basis="otd", under_price=True),
            NOW,
            example_total=Decimal("31000"),
        ).group
        == "outside"
    )


@pytest.mark.parametrize(
    ("price_basis", "required", "radius", "matches", "check", "outside"),
    [
        ("ad", True, 25, "B", "SC", "W"),
        ("ad", True, 30, "BW", "SC", ""),
        ("ad", False, 25, "BS", "C", "W"),
        ("ad", False, 30, "BWS", "C", ""),
        ("otd", True, 25, "", "SC", "BW"),
        ("otd", True, 30, "W", "SC", "B"),
        ("otd", False, 25, "S", "C", "BW"),
        ("otd", False, 30, "WS", "C", "B"),
    ],
)
def test_four_seller_exercise(price_basis, required, radius, matches, check, outside):
    ads = [
        ad(
            listing_id=name,
            dealer_id=name,
            vin=None,
            dealer=name,
            stock=name,
            price=amount,
            price_terms="conditional" if name == "C" else "unconditional",
            price_note="Trade required" if name == "C" else None,
            distance_miles=d,
            features=[] if name == "S" else ["heated seats"],
        )
        for name, amount, d in [
            ("S", "29870", 16),
            ("W", "29940", 28),
            ("C", "28900", 22),
            ("B", "30200", 8),
        ]
    ]
    plan = filters(
        price_basis=price_basis,
        radius=radius,
        required=["heated seats"] if required else [],
        preferred=[] if required else ["heated seats"],
    )
    totals = {"S": Decimal("30970"), "W": Decimal("30795"), "B": Decimal("32040")}
    report = search_ads(ads, plan, NOW, example_totals=totals)
    assert "".join(x.ad.dealer for x in report.rows if x.group == "match") == matches
    for group, names in [("check", check), ("outside", outside)]:
        assert {x.ad.dealer for x in report.rows if x.group == group} == set(names)
    if not matches:
        assert report.extend_to == 28


def test_repeated_rows_same_car_two_dealers_and_two_distinct_stock_namespaces():
    west = ad()
    east = ad(listing_id="other", dealer_id="east", dealer="East", price="29000")
    third = ad(dealer_id="third", dealer="Third", vin="1TEST2345T0000002")
    report = search_ads([west, east, west, third], filters(), NOW)
    assert len(report.rows) == 3 and report.repeated == 1
    assert report.distinct_vins == 2
    assert all(r.group == "match" for r in report.rows)
    assert {r.ad.dealer for r in report.rows if r.shared_vin} == {"Summit", "East"}
    assert all(r.reviewable for r in report.rows)


@pytest.mark.parametrize(
    "changes",
    [
        dict(price="30400"),
        dict(listing_id="another", price="30400"),
        dict(vin="1TEST2345T0000002", stock="S-217"),
        dict(vin="1TEST2345T0000002", listing_id="new-id"),
        dict(availability="sold"),
        dict(dealer="Summit North"),
    ],
)
def test_conflicting_seller_evidence_never_picks_cheapest_or_most_recent(changes):
    report = search_ads([ad(), ad(**changes)], filters(), NOW)
    assert len(report.rows) == 2
    assert all(
        r.group != "match" and not r.reviewable and r.conflicting_ads
        for r in report.rows
    )


def test_unknown_price_and_equipment_can_be_asked_about_but_not_a_stale_or_wrong_unit():
    assert evaluate(ad(features=[], price=None), filters(), NOW).reviewable
    for row in [
        ad(dealer_id=None),
        ad(dealer=None),
        ad(vin=None, stock=None),
        ad(updated_at=None),
        ad(updated_at=NOW - timedelta(days=5)),
        ad(availability="removed"),
        ad(trim="Sport"),
        ad(distance_miles=26),
    ]:
        assert not evaluate(row, filters(), NOW).reviewable


@pytest.mark.parametrize(
    "bad",
    [
        {"max_mileage": True},
        {"radius": 0},
        {"zip_code": "7700 "},
        {"zip_code": "１２３４５"},
        {"price_limit": "12.234"},
        {"price_limit": -100},
        {"price_basis": "monthly"},
        {"required": ["awd"], "avoided": ["all wheel drive"]},
        {"preferred": ["carplay"], "required": ["Apple CarPlay"]},
        {"choices": [{"min_year": 2027, "max_year": 2025}]},
        {"choices": [{}, {"make": "Alder"}]},
        {"choices": [{"model": "Cove", "trim": "  "}]},
        {"preferred": ["   "]},
        {"reference": ""},
        {"loan": "none"},
        {"price_limit": "Infinity"},
        {"price_limit": "31e3"},
        {"price_limit": 30000.50},
        {"price_limit": True},
    ],
)
def test_reject_ambiguous_limits_and_unknown_inputs(bad):
    with pytest.raises(ValidationError):
        filters(**bad)


def test_whole_market_explicitly_allowed_and_no_buyer_history_in_lookup():
    query = Search(
        source="autodev",
        filters=filters(choices=[], price_basis="otd", preferred=["sunroof"]),
    )
    assert not query.lookup().make and not query.lookup().model
    narrowed = Search(
        source="autodev",
        filters=filters(
            choices=[
                VehicleChoice(make="Alder", model="Cove", trim="Touring"),
                VehicleChoice(make="Alder", model="Cove", trim="Blue"),
            ]
        ),
    )
    assert narrowed.lookup().make == "Alder"
    assert narrowed.lookup().model == "Cove"
    assert set(query.lookup().model_fields_set).isdisjoint(
        {"price_limit", "required", "preferred", "trim", "loan", "reference"}
    )


def test_front_seat_requirement_needs_explicit_front_seat_evidence():
    result = evaluate(ad(), filters(required=["heated front seats"]), NOW)
    assert result.group == "check"


@pytest.mark.parametrize(
    "fields",
    [
        {"dealer": "   "},
        {"dealer": "A\u202e dealership"},
        {"vin": "UNKNOWN"},
        {"stock": "UNKNOWN"},
        {"price": "2e4"},
        {"features": ["AWD"], "absent_features": ["all-wheel drive"]},
        {"price_note": "Only with financing"},
        {"price": "0"},
        {"condition": "new", "certified": True},
        {"url": "javascript:void(0)"},
        {"url": "https://a:b@example.test/listing"},
        {"url": "https://dealer.test\\@example.test"},
        {"url": "https://dealer.test/a b"},
    ],
)
def test_reject_inconsistent_ads_at_boundary(fields):
    with pytest.raises(ValidationError):
        ad(**fields)
