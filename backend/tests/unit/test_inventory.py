from decimal import Decimal

import pytest

from app.domain.criteria import VehicleSearchCriteria
from app.domain.vehicle import VehicleListing
from app.providers.inventory import FixtureInventoryProvider
from app.services.inventory import filter_candidates, shortlist_candidates


def criteria(**overrides: object) -> VehicleSearchCriteria:
    values: dict[str, object] = {
        "make": "Hyundai",
        "model": "Tucson Hybrid",
        "trims": ["Limited"],
        "condition": "new",
        "years": [2025, 2026],
        "home_location": "Houston, TX",
        "max_distance_miles": 40,
        "max_advertised_price": "40000",
        "required_features": ["AWD"],
        "excluded_features": ["damage"],
        "excluded_exterior_colors": ["Black"],
        "preferred_exterior_colors": ["Blue"],
    }
    values.update(overrides)
    return VehicleSearchCriteria(**values)


def listing(**overrides: object) -> VehicleListing:
    values: dict[str, object] = {
        "id": "candidate",
        "vin": "KM8JCDD10SU000001",
        "year": 2025,
        "make": "Hyundai",
        "model": "Tucson Hybrid",
        "trim": "Limited",
        "condition": "new",
        "mileage": 8,
        "advertised_price": "38500",
        "msrp": "42000",
        "exterior_color": "Blue",
        "interior_color": "Gray",
        "features": ["AWD", "panoramic roof"],
        # The standard test search rules out damage. Give it independent
        # evidence so the boundary tests isolate only the field under test.
        "absent_features": ["damage"],
        "dealer_id": "dealer",
        "dealer_name": "Dealer",
        "distance_miles": 20,
        "source_url": "https://example.test/candidate",
        "source_provider": "fixture",
    }
    values.update(overrides)
    return VehicleListing(**values)


@pytest.mark.parametrize(
    ("change", "value"),
    [
        ("year", 2024),
        ("advertised_price", "40000.01"),
        ("distance_miles", 40.01),
        ("trim", "SEL"),
    ],
)
def test_filter_candidates_excludes_each_hard_constraint(
    change: str, value: object
) -> None:
    candidate = listing(**{change: value})

    assert filter_candidates(criteria(), [candidate]) == []


def test_filter_candidates_rejects_wrong_make() -> None:
    assert filter_candidates(criteria(), [listing(make="Toyota")]) == []


def test_filter_candidates_rejects_wrong_model() -> None:
    assert filter_candidates(criteria(), [listing(model="Santa Fe Hybrid")]) == []


def test_filter_candidates_rejects_wrong_condition() -> None:
    assert filter_candidates(criteria(), [listing(condition="used")]) == []


def test_filter_candidates_enforces_required_features() -> None:
    assert filter_candidates(criteria(), [listing(features=["heated seats"])]) == []


def test_filter_candidates_enforces_excluded_features() -> None:
    assert filter_candidates(criteria(), [listing(features=["AWD", "damage"])]) == []


def test_filter_candidates_enforces_excluded_exterior_colors() -> None:
    assert filter_candidates(criteria(), [listing(exterior_color="Black Pearl")]) == []


def test_filter_candidates_includes_boundaries_and_does_not_require_preferences() -> (
    None
):
    candidate = listing(
        advertised_price="40000",
        distance_miles=40,
        exterior_color="White",
    )

    assert filter_candidates(criteria(), [candidate]) == [candidate]


def test_filter_candidates_accepts_exact_and_rejects_above_price_boundary() -> None:
    exact = listing(id="exact", advertised_price="40000")
    above = listing(id="above", advertised_price="40000.01")

    assert filter_candidates(criteria(), [exact, above]) == [exact]


def test_filter_candidates_accepts_exact_and_rejects_above_distance_boundary() -> None:
    exact = listing(id="exact", distance_miles=40)
    above = listing(id="above", distance_miles=40.01)

    assert filter_candidates(criteria(), [exact, above]) == [exact]


def test_filter_candidates_enforces_excluded_interior_color() -> None:
    candidate = listing(interior_color="Black leather")

    assert (
        filter_candidates(criteria(excluded_interior_colors=["Black"]), [candidate])
        == []
    )


def test_shortlist_orders_preference_then_price_then_distance_then_id() -> None:
    candidates = [
        listing(id="far", distance_miles=30),
        listing(id="cheap-white", exterior_color="White", advertised_price="37000"),
        listing(id="blue", advertised_price="39000"),
        listing(id="z-tie", advertised_price="39000"),
        listing(id="a-tie", advertised_price="39000"),
    ]
    result = shortlist_candidates(criteria(), candidates)

    assert [item.id for item in result] == [
        "far",
        "a-tie",
        "blue",
        "z-tie",
        "cheap-white",
    ]


def test_shortlist_honors_interior_preference_without_excluding_nonmatches() -> None:
    preferred = listing(
        id="preferred", interior_color="Black", advertised_price="39000"
    )
    cheaper = listing(id="cheaper", interior_color="Gray", advertised_price="37000")

    result = shortlist_candidates(
        criteria(preferred_interior_colors=["Black"]), [cheaper, preferred]
    )

    assert [item.id for item in result] == ["preferred", "cheaper"]


async def test_fixture_provider_normalizes_records() -> None:
    results = await FixtureInventoryProvider().search(criteria())

    assert len(results) >= 3
    assert all(isinstance(item, VehicleListing) for item in results)
    assert all(item.source_provider == "fixture" for item in results)
    assert all(isinstance(item.advertised_price, Decimal) for item in results)


async def test_fixture_provider_resolves_normalized_vehicle_by_id() -> None:
    provider = FixtureInventoryProvider()

    vehicle = await provider.get_by_id("baytown-blue")

    assert vehicle is not None
    assert vehicle.vin == "KM8JCDD10SU000001"
    assert vehicle.stock_number == "B1001"
    assert await provider.get_by_id("missing-vehicle") is None


@pytest.mark.parametrize(
    ("name", "eligible"),
    [
        ("Textured Black", True),
        ("Red/Black", False),
        ("DARK RED", False),
        ("Redwood", True),
        (None, False),
        (" ", False),
    ],
)
def test_color_exclusions_apply_to_words_and_need_color_evidence(
    name: str | None,
    eligible: bool,
) -> None:
    search = criteria(excluded_interior_colors=["red"], excluded_features=[])
    car = listing(interior_color=name)

    assert filter_candidates(search, [car]) == ([car] if eligible else [])


def test_color_preferences_reuse_the_word_rule_without_excluding() -> None:
    search = criteria(preferred_interior_colors=["Red"], excluded_features=[])
    red = listing(id="red", interior_color="Dark Red", advertised_price="39800")
    black = listing(
        id="black", interior_color="Textured Black", advertised_price="36800"
    )
    missing = listing(id="missing", interior_color=None, advertised_price="36801")

    qualified = filter_candidates(search, [black, missing, red])
    assert shortlist_candidates(search, qualified) == [red, black, missing]


def test_missing_equipment_is_not_proof_that_an_unwanted_feature_is_absent() -> None:
    search = criteria(required_features=[], excluded_features=["sunroof"])
    empty = listing(id="empty", features=[])
    unknown = listing(id="unknown", features=["AWD"])
    verified = listing(id="verified", absent_features=["SUNROOF"])
    conflict = listing(id="conflict", features=["sunroof"], absent_features=["sunroof"])

    assert filter_candidates(search, [empty, unknown, verified, conflict]) == [verified]


def test_out_the_door_limit_cannot_be_proved_by_a_lower_advertised_price() -> None:
    assert (
        filter_candidates(
            criteria(max_otd_price="50000", excluded_features=[]), [listing()]
        )
        == []
    )


@pytest.mark.parametrize("value", [None, "0", "0.00"])
def test_missing_or_zero_ad_is_never_a_free_car(value: str | None) -> None:
    missing = listing(id="missing", advertised_price=value)
    real = listing(id="real", advertised_price="39125")
    assert filter_candidates(criteria(), [missing]) == []
    search = criteria(max_advertised_price=None)
    assert shortlist_candidates(search, [missing, real]) == [real, missing]


@pytest.mark.parametrize(
    "value", ["Unknown", "Not stated", " N/A ", "Unspecified", "TBD", "--"]
)
def test_placeholder_interior_cannot_confirm_a_color_exclusion(value: str) -> None:
    from app.services.inventory import screen_candidates

    car = listing(interior_color=value)
    matches, pending = screen_candidates(
        criteria(excluded_interior_colors=["red"]), [car]
    )
    assert matches == []
    assert [row.questions for row in pending] == [["Confirm the interior color."]]


def test_equivalent_color_spellings_match_the_same_exclusion() -> None:
    car = listing(interior_color="Light Grey")
    assert filter_candidates(criteria(excluded_interior_colors=["gray"]), [car]) == []


def test_missing_and_conflicting_equipment_do_not_cancel_each_other() -> None:
    from app.services.inventory import screen_candidates

    good = listing(id="good", features=["AWD", " heated    seats "])
    missing = listing(id="missing", features=["AWD"])
    impossible = listing(id="impossible", features=["AWD"], absent_features=["AWD"])
    search = criteria(required_features=["heated seats", "AWD"])
    eligible, pending = screen_candidates(search, [impossible, missing, good])
    assert eligible == [good]
    assert [row.listing.id for row in pending] == ["missing"]


@pytest.mark.parametrize(
    ("vin", "stock"), [(None, None), ("", " "), ("N/A", "Unknown")]
)
def test_a_listing_needs_a_vehicle_reference_for_selection(
    vin: str | None, stock: str | None
) -> None:
    car = listing(vin=vin, stock_number=stock)
    assert filter_candidates(criteria(), [car]) == []
    for referenced in (
        listing(vin=None, stock_number="Q572"),
        listing(stock_number=None),
    ):
        assert filter_candidates(criteria(), [referenced]) == [referenced]


async def test_every_selectable_sample_car_has_a_matching_demo_reply() -> None:
    from app.providers.dealer_messages import (
        FixtureDealerMessageProvider,
        FixtureDealerResponseProvider,
    )

    source = FixtureInventoryProvider()
    replies = FixtureDealerResponseProvider(FixtureDealerMessageProvider())
    search = criteria(
        max_distance_miles=9999, excluded_features=[], excluded_exterior_colors=[]
    )
    eligible = filter_candidates(search, await source.search(search))
    assert len(eligible) == 3
    for candidate in eligible:
        reply = await replies.get_response(
            dealer_id=candidate.dealer_id, vehicle_id=candidate.id
        )
        assert reply.dealer_id == candidate.dealer_id
        assert reply.vehicle_id == candidate.id
