"""Compare each suggested single edit with an independent full rescreen."""

from datetime import UTC, datetime
from decimal import Decimal
from itertools import product

import pytest

from app.domain.dealer_search import Ad, Filters, Lookup, VehicleChoice
from app.providers.practice_market import PracticeMarket
from app.services.dealer_search import search_ads

NOW = datetime(2026, 12, 21, 14, tzinfo=UTC)


def criteria(**overrides):
    return Filters.model_validate(
        {
            "zip_code": "77002",
            "radius": 25,
            "required": ["Heated seats"],
            "price_limit": "31000",
            "choices": [
                {
                    "make": "Alder",
                    "model": "Cove",
                    "trim": "Touring",
                    "min_year": 2026,
                    "max_year": 2026,
                }
            ],
        }
        | overrides
    )


def car(index, **overrides):
    return Ad.model_validate(
        {
            "listing_id": str(index),
            "dealer_id": "example",
            "dealer": "Example",
            "stock": "S-" + str(index),
            "year": 2026,
            "make": "Alder",
            "model": "Cove",
            "trim": "Touring",
            "price": "29000",
            "price_terms": "unconditional",
            "features": ["Heated seats"],
            "distance_miles": 15,
            "distance_basis": "zip",
            "availability": "listed",
            "updated_at": NOW,
        }
        | overrides
    )


def predictions(report):
    return {
        (option.kind, option.value): (option.matches, option.checks)
        for option in report.alternatives
    }


async def test_price_stays_fixed_show_two_different_paths_to_one_known_match():
    market = PracticeMarket(now=lambda: NOW)
    rows = (await market.search(Lookup(zip_code="77002", radius=25))).ads
    limits = criteria(price_basis="otd", condition="new")
    original = limits.model_dump()
    report = search_ads(rows, limits, NOW, example_totals=market.example_totals)
    assert predictions(report) == {
        ("radius", 28): (1, 2),
        ("prefer", "Heated seats"): (1, 1),
    }
    for option in report.alternatives:
        row = report.rows[option.example]
        assert row.ad.dealer == ("Willow" if option.kind == "radius" else "Summit")
        assert option.example_group == "match"
    assert original == limits.model_dump()
    assert report.counts["match"] == 0


def test_show_only_single_edits_with_proof_and_conservative_strict_distance():
    rows = [
        car(1),
        car(2, features=[]),
        car(3, features=[], absent_features=["Heated seats"]),
        car(4, year=2025),
        car(5, year=2024),
        car(6, year=2025, trim="Sport"),
        car(7, distance_miles=25),
        car(8, distance_miles=25.1),
        car(9, distance_miles=26),
        car(10, distance_miles=25.2, availability="unknown"),
        car(11, distance_miles=25, features=[], absent_features=["Heated seats"]),
        car(12, year=2025, price="31000"),
        car(13, year=2025, features=[]),
        car(14, distance_miles=37, availability="sold"),
    ]
    limits = criteria(under_radius=True, under_price=True)
    report = search_ads(rows + rows, limits, NOW)
    assert report.counts == {"match": 1, "check": 1, "outside": 12}
    assert predictions(report) == {
        ("radius", 26): (3, 2),
        ("prefer", "Heated seats"): (3, 0),
        ("year", 2025): (2, 2),
    }
    assert report.repeated == len(rows)
    assert report.extend_to == 26 and report.extend_count == 2


def test_a_closer_unverified_car_does_not_hide_a_confirmed_option():
    rows = [
        car(1, distance_miles=25.1, features=[]),
        car(2, distance_miles=30),
        car(3, distance_miles=29, availability="sold"),
        car(4, distance_miles=35),
    ]
    report = search_ads(rows, criteria(), NOW)
    assert predictions(report) == {("radius", 30): (1, 1)}
    assert report.rows[report.alternatives[0].example].ad.stock == "S-2"
    pending = search_ads(rows, criteria(price_basis="otd"), NOW)
    assert predictions(pending) == {("radius", 26): (0, 1)}
    assert (
        pending.extend_to is None and pending.alternatives[0].example_group == "check"
    )


def test_never_propose_relaxing_exclusions_cost_or_multiple_rules():
    rows = [
        car(1, features=["Heated seats", "Sunroof"]),
        car(2, price="31000"),
        car(3, year=2025, price="41000"),
        car(4, distance_miles=501),
        car(5, year=2025, distance_miles=32),
        car(6, price="35000", features=[]),
        car(7, year=2025, trim="Other"),
        car(8, distance_miles=26, availability="removed"),
    ]
    assert not search_ads(
        rows, criteria(under_price=True, avoided=["Sunroof"]), NOW
    ).alternatives
    paired = criteria(choices=[{"min_year": 2026}, {"min_year": 2024, "trim": "Sport"}])
    assert not search_ads([car(1, year=2025)], paired, NOW).alternatives
    full = criteria(preferred=["Feature " + str(i) for i in range(10)])
    assert not search_ads([car(1, features=[])], full, NOW).alternatives


def test_count_beyond_display_cap_and_never_cite_a_different_row():
    rows = [car(i, distance_miles=27) for i in range(90)]
    report = search_ads(rows, criteria(), NOW)
    assert len(report.rows) == 60
    assert predictions(report) == {("radius", 27): (90, 0)}
    assert report.alternatives[0].example in range(60)
    hidden = search_ads(
        [car(i, trim="Other") for i in range(70)] + [car(99, distance_miles=27)],
        criteria(),
        NOW,
    )
    assert hidden.alternatives[0].example is None


@pytest.mark.parametrize(
    ("strict", "price_basis", "min_year"),
    list(product([False, True], ["otd", "ad"], [None, 2026])),
)
def test_show_the_same_counts_as_full_reruns_in_a_mixed_market(
    strict, price_basis, min_year
):
    rows = [
        car(
            i,
            year=year,
            features=features,
            absent_features=absent,
            distance_miles=distance,
            availability=availability,
            price=price,
        )
        for i, (year, (features, absent), distance, availability, price) in enumerate(
            product(
                [2025, 2026, None],
                [
                    (["Heated seats", "AWD"], []),
                    ([], []),
                    ([], ["Heated seats"]),
                    (["All-wheel drive"], []),
                ],
                [25, 26.2, 31],
                ["listed", "unknown", "sold"],
                ["29800", "31000", "31200"],
            )
        )
    ]
    limits = criteria(
        choices=[VehicleChoice(make="Alder", min_year=min_year)],
        required=["Heated seats", "AWD"],
        under_radius=strict,
        under_price=strict,
        price_basis=price_basis,
    )
    totals = {r.listing_id: Decimal(30900) for r in rows[::2]}
    result = search_ads(rows, limits, NOW, example_totals=totals)
    assert result.alternatives
    for option in result.alternatives:
        edited = limits.model_dump()
        if option.kind == "radius":
            edited["radius"] = option.value
        elif option.kind == "prefer":
            edited["required"].remove(option.value)
            edited["preferred"].append(option.value)
        else:
            assert option.kind == "year" and option.value == min_year - 1
            edited["choices"][0]["min_year"] = option.value
        after = search_ads(
            rows, Filters.model_validate(edited), NOW, example_totals=totals
        )
        assert (option.matches, option.checks) == (
            after.counts["match"],
            after.counts["check"],
        )
        assert option.matches >= result.counts["match"]
        assert (
            option.matches + option.checks
            >= result.counts["match"] + result.counts["check"]
        )
