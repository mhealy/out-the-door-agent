"""Search expectations are stated in #51 and #57 before implementing this slice."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from pydantic import ValidationError

from app.domain.dealer_search import Ad, Filters, Search, VehicleChoice
from app.services.dealer_search import budget_views, evaluate, search_ads

NOW = datetime(2026, 12, 23, 10, 15, tzinfo=UTC)
VIN = "1TEST2345T0000001"


def ad(**changes) -> Ad:
    return Ad.model_validate(
        {
            "listing_id": "7362",
            "dealer_id": "summit-west",
            "dealer": "Summit",
            "vin": VIN,
            "stock": "S-216",
            "year": 2026,
            "make": "Alder",
            "model": "Cove",
            "trim": "Touring",
            "condition": "new",
            "price": "29870",
            "price_terms": "unconditional",
            "distance_miles": 16.0,
            "distance_basis": "sample",
            "features": ["heated seats"],
            "updated_at": NOW - timedelta(hours=12),
            "availability": "listed",
        }
        | changes
    )


def filters(**changes) -> Filters:
    return Filters.model_validate(
        {
            "zip_code": "77002",
            "radius": 25,
            "condition": "new",
            "choices": [{"make": "Alder", "model": "Cove", "trim": "Touring"}],
            "price_limit": "31000",
            "required": ["heated seats"],
        }
        | changes
    )


@pytest.mark.parametrize(
    ("fields", "limits", "group"),
    [
        ({"distance_miles": 25, "price": "31000"}, {}, "match"),
        ({"price": "31000.01"}, {}, "outside"),
        ({"price": "31000"}, {"under_price": True}, "outside"),
        ({"price": "30999.99"}, {"under_price": True}, "match"),
        ({"distance_miles": 25}, {"under_radius": True}, "outside"),
        ({"distance_miles": 25.0000001}, {}, "outside"),
        ({"distance_miles": None, "distance_basis": None}, {}, "check"),
        ({"dealer": None}, {}, "check"),
        ({"stock": None}, {}, "match"),
        ({"stock": None, "vin": None}, {}, "check"),
        ({"features": []}, {}, "check"),
        ({"features": ["heated steering wheel"]}, {}, "check"),
        ({"features": [], "absent_features": ["heated seats"]}, {}, "outside"),
        ({"features": [], "distance_miles": 26}, {}, "outside"),
        ({"price": None, "msrp": "22000"}, {}, "check"),
        (
            {
                "price": "28900",
                "price_terms": "conditional",
                "price_note": "Trade required",
            },
            {},
            "check",
        ),
        ({"price": "28900", "price_terms": "unknown"}, {}, "check"),
        ({"price": "28900", "price_terms": "unknown"}, {"price_limit": None}, "match"),
        ({"price": "33000"}, {"price_basis": "otd"}, "check"),
        ({"price": "27999"}, {"price_basis": "otd"}, "check"),
        ({"trim": None}, {}, "check"),
        ({"trim": "Touring Plus"}, {}, "outside"),
        ({"mileage": 25_000}, {"max_mileage": 25_000}, "match"),
        ({"mileage": 25_001}, {"max_mileage": 25_000}, "outside"),
        ({"mileage": None}, {"max_mileage": 25_000}, "check"),
        ({"condition": "used", "certified": True}, {"condition": "used"}, "match"),
        ({"condition": "used", "certified": True}, {"condition": "cpo"}, "match"),
        ({"condition": "used", "certified": None}, {"condition": "cpo"}, "check"),
        ({"condition": "used", "certified": False}, {"condition": "cpo"}, "outside"),
        ({"condition": "new"}, {"condition": "cpo"}, "outside"),
        ({"availability": "sold"}, {}, "outside"),
        ({"availability": "removed"}, {}, "outside"),
        ({"availability": "in_transit"}, {}, "check"),
        ({"availability": "unknown"}, {}, "check"),
        ({"updated_at": None}, {}, "check"),
        ({"updated_at": NOW - timedelta(days=30)}, {}, "check"),
        ({"updated_at": NOW - timedelta(hours=48)}, {}, "check"),
        ({"updated_at": NOW + timedelta(hours=1)}, {}, "check"),
        ({"exterior": "Midnight Gray"}, {"exterior": "grey"}, "match"),
        ({"exterior": "Redwood"}, {"exterior": "red"}, "outside"),
        ({"interior": "Textured Black"}, {"avoid_interior": "red"}, "match"),
        ({"interior": None}, {"avoid_interior": "red"}, "check"),
        ({"interior": "Red/Black"}, {"avoid_interior": "red"}, "outside"),
        ({"exterior": "Blue"}, {"choices": [{"trim": "Blue"}]}, "outside"),
        ({"stock": "S-216"}, {"reference": "S-216"}, "match"),
        ({"stock": "S-216"}, {"reference": "216"}, "outside"),
        ({"stock": "S-216"}, {"reference": VIN}, "match"),
        ({"stock": VIN}, {"reference": VIN, "reference_kind": "stock"}, "match"),
        ({"stock": "S-216"}, {"reference": VIN, "reference_kind": "stock"}, "outside"),
        ({"stock": None}, {"reference": "S-216"}, "check"),
        ({"stock": VIN, "vin": None}, {"reference": VIN}, "check"),
        ({"stock": VIN, "vin": "1TEST2345T0000002"}, {"reference": VIN}, "outside"),
        ({"stock": None}, {"reference": VIN.lower(), "reference_kind": "vin"}, "match"),
        ({"body": "SUV"}, {"body": "SUV"}, "match"),
        ({"body": "Sedan"}, {"body": "SUV"}, "outside"),
        ({"body": None}, {"body": "SUV"}, "check"),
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
            {
                "min_year": 2025,
                "max_year": 2025,
                "make": "Alder",
                "model": "Cove",
                "trim": "Limited",
            },
            {
                "min_year": 2026,
                "max_year": 2026,
                "make": "Alder",
                "model": "Cove",
                "trim": "SEL Convenience",
            },
            {"make": "Briar", "model": "Coast"},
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


@pytest.mark.parametrize(
    ("choice", "required"),
    [
        ({"trim": "SEL"}, "trim SEL"),
        ({"model": "Cove Plus"}, "model Cove Plus"),
        ({"make": "Briar"}, "make Briar"),
        ({"min_year": 2027, "max_year": 2027}, "model year 2027"),
        ({"min_year": 2027}, "model year 2027 or newer"),
        ({"max_year": 2024}, "model year 2024 or older"),
        ({"min_year": 2023, "max_year": 2024}, "model year 2023–2024"),
        ({"max_year": 2024, "trim": "SEL"}, "model year 2024 or older and trim SEL"),
    ],
)
def test_rule_out_explains_only_the_incompatible_parts_of_a_choice(choice, required):
    row = evaluate(ad(), filters(choices=[choice]), NOW)
    assert row.conflicts == [f"You asked for {required}."]


def test_choice_explanations_do_not_mix_paired_alternatives_or_unknowns():
    f = filters(choices=[{"max_year": 2025, "trim": "Touring"}, {"trim": "Limited"}])
    row = evaluate(ad(), f, NOW)
    assert row.conflicts == [
        "Choice 1 requires model year 2025 or older. Choice 2 requires trim Limited."
    ]
    uncertain = evaluate(ad(trim=None), f, NOW)
    assert not uncertain.conflicts and uncertain.missing == ["Confirm trim."]
    f = filters(choices=[{"max_year": 2025}, {"trim": "Limited"}])
    unknown = evaluate(ad(year=None, trim=None), f, NOW)
    assert "Confirm year for choice 1 or trim for choice 2." in unknown.missing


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
            example_total=Decimal(31000),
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
    totals = {"S": Decimal(30970), "W": Decimal(30795), "B": Decimal(32040)}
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
        {"price": "30400"},
        {"listing_id": "another", "price": "30400"},
        {"vin": "1TEST2345T0000002", "stock": "S-217"},
        {"vin": "1TEST2345T0000002", "listing_id": "new-id"},
        {"availability": "sold"},
        {"dealer": "Summit North"},
    ],
)
def test_conflicting_seller_evidence_never_picks_cheapest_or_most_recent(changes):
    report = search_ads([ad(), ad(**changes)], filters(), NOW)
    assert len(report.rows) == 2
    assert all(
        r.group != "match" and not r.reviewable and r.conflicting_ads
        for r in report.rows
    )


def test_each_equipment_request_has_a_separate_observation_even_with_unknown_listing_status():
    row = evaluate(
        ad(
            features=["all wheel drive"],
            absent_features=["Sunroof"],
            updated_at=None,
            availability="unknown",
            price_terms="unknown",
        ),
        filters(
            required=["Heated seats"],
            preferred=["AWD", "Third row"],
            avoided=["Sunroof"],
        ),
        NOW,
    )
    assert row.equipment == {
        "Heated seats": "unknown",
        "AWD": "listed",
        "Third row": "unknown",
        "Sunroof": "absent",
    }
    assert "price" in row.missing[0] and "Heated seats" in row.missing[1]
    assert any("update time" in gap for gap in row.missing)
    assert any("status unknown" in gap for gap in row.missing)


@pytest.mark.parametrize("terms", ["conditional", "unknown"])
@pytest.mark.parametrize(
    ("amount", "strict", "over"),
    [
        ("30999.99", True, False),
        ("31000", False, False),
        ("31000", True, True),
        ("31000.01", False, True),
    ],
)
def test_ad_ceiling_applies_to_the_posted_amount_even_when_eligibility_is_unknown(
    terms, amount, strict, over
):
    advertised, final = budget_views(
        [ad(price_terms=terms, price=amount)], filters(under_price=strict), NOW
    )
    row = advertised.rows[0]
    assert row.group == ("outside" if over else "check")
    assert row.reviewable is not over
    assert advertised.counts == {
        "outside": int(over),
        "match": 0,
        "check": int(not over),
    }
    assert "Ad fits" not in row.confirmed
    assert any("without a trade" in gap for gap in row.missing)
    if over:
        assert ("strict" if strict else "$0.01 over") in row.conflicts[0]
    assert final and final.basis == "otd" and final.rows[0].group == "check"
    assert final.rows[0].reviewable and not final.rows[0].conflicts
    assert "written" in final.rows[0].missing[0]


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


@pytest.mark.parametrize(("absent", "wanted"), [("vin", VIN), ("stock", "S-216")])
def test_a_missing_requested_reference_is_not_an_exact_car(absent, wanted):
    actual = evaluate(ad(**{absent: None}), filters(reference=wanted), NOW)
    assert actual.group == "check" and not actual.reviewable
    assert absent in " ".join(actual.missing).casefold()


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
        {"reference_kind": "vin"},
        {"reference_kind": "vin", "reference": "S-216"},
        {"reference_kind": "vin", "reference": "1TEST2345T000000I"},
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


def test_equipment_looks_at_every_distinct_lead_without_inventing_missing_evidence():
    rows = [
        ad(dealer_id=f"dealer-{i}", distance_miles=i / 10, features=["heated seats"])
        for i in range(65)
    ]
    # Both extremes are beyond the display limit. Count aliases once per ad.
    special = ad(
        dealer_id="last",
        features=["heated seats", "All-wheel drive", "AWD", "Custom dealer wording"],
        absent_features=["sunroof"],
    )
    rows.extend(
        [
            special,
            special,
            ad(dealer_id="other", features=["sunroof"], absent_features=["AWD"]),
            ad(dealer_id="sold", availability="sold", features=["AWD", "sunroof"]),
            ad(dealer_id="far", distance_miles=26, features=["AWD"]),
        ]
    )
    result = search_ads(rows, filters(), NOW)
    assert result.counts == {"match": 66, "check": 1, "outside": 2}
    assert len(result.rows) == 63 and all(row.ad != special for row in result.rows)
    by_name = {item.name: item for item in result.coverage}
    assert "Custom dealer wording" not in by_name
    assert len(by_name) == len(result.coverage)
    for name, counts in {
        "AWD": (1, 1, 65),
        "Sunroof": (1, 1, 65),
        "Heated seats": (66, 0, 1),
        "Heated front seats": (0, 0, 67),
        "Third row": (0, 0, 67),
    }.items():
        item = by_name[name]
        assert (item.listed, item.absent, item.unknown) == counts
    assert all(
        item.listed + item.absent + item.unknown == 67 for item in result.coverage
    )
    assert not search_ads([], filters(), NOW).coverage
    assert not search_ads([ad(availability="sold")], filters(), NOW).coverage
    assert not search_ads([ad()], filters(reference=VIN), NOW).coverage
    assert not search_ads([ad()], filters(), NOW, reviewing=ad()).coverage


def test_exact_vin_is_visible_even_when_unknown_ids_and_other_stock_fill_the_screen():
    missing = [ad(dealer_id=f"D{i}", vin=None, distance_miles=1) for i in range(70)]
    others = [
        ad(dealer_id=f"S{i}", vin="1TEST2345T0000002", distance_miles=1)
        for i in range(70)
    ]
    target = ad(features=[], price=None)
    sold = ad(dealer_id="second", availability="sold", distance_miles=127, year=2024)
    rows = missing + others + [target, target, sold]
    result = search_ads(rows, filters(reference=VIN.lower()), NOW)
    assert result.rows[0].ad == target
    assert result.rows[60].ad == sold
    assert result.rows[60].reference_fit == "exact"
    assert result.rows[1].reference_fit == "unreported"
    assert not result.rows[1].reviewable
    assert result.rows[61].reference_fit == "different"
    assert result.reference.kind == "vin"
    assert result.reference.counts == {"match": 0, "check": 1, "outside": 1}
    assert result.reference.sellers == 2
    assert result.reference.inactive == 1
    assert result.reference.unreported == 70
    assert result.repeated == 1
    assert result.counts == {"match": 0, "check": 71, "outside": 71}


def test_stock_belongs_to_the_seller_and_cannot_be_combined_with_vin_evidence():
    rows = [
        ad(stock=VIN.lower()),
        ad(dealer_id="b", vin=None, stock=VIN),
        ad(dealer_id="c", stock=None),
        ad(dealer_id="d", stock="R-2"),
    ]
    result = search_ads(rows, filters(reference=VIN, reference_kind="stock"), NOW)
    assert result.reference.kind == "stock"
    assert result.reference.counts == {"match": 2, "check": 0, "outside": 0}
    assert result.reference.sellers == 2 and result.reference.unreported == 1
    absent = search_ads(rows, filters(reference="R-1"), NOW)
    assert not sum(absent.reference.counts.values())
    assert absent.reference.unreported == 1
    assert search_ads([], filters(reference=VIN), NOW).reference.sellers == 0
    assert search_ads(rows, filters(), NOW).reference is None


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
        {"features": ["Apple CarPlay"], "absent_features": ["CARPLAY"]},
        {"features": ["!?"]},
        {"features": [], "absent_features": ["___"]},
        {"features": [None], "absent_features": ["AWD"]},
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
