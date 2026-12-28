"""Model discovery for a buyer starting with use, equipment or budget."""

from datetime import UTC, datetime

from app.domain.dealer_search import Ad, Filters
from app.services.dealer_search import search_ads

NOW = datetime(2026, 12, 10, tzinfo=UTC)


def listing(i, **changes):
    return Ad.model_validate(
        {
            "dealer": "Seller",
            "dealer_id": "shop",
            "listing_id": str(i),
            "stock": str(i),
            "make": "Alder",
            "model": "Cove",
            "year": 2026,
            "trim": "Touring",
            "distance_miles": 10,
            "distance_basis": "zip",
            "availability": "listed",
            "updated_at": NOW,
            "price": "27000",
            "price_terms": "unconditional",
        }
        | changes
    )


def search(rows, **limits):
    return search_ads(
        rows, Filters(zip_code="77002", radius=25, price_limit="28000", **limits), NOW
    )


def test_catalog_counts_only_in_scope_ads_preserving_exact_year_trim_combinations():
    rows = [
        listing(1),
        listing(2, make="alder", model="COVE", trim="touring"),
        listing(3, year=2025, trim="Blue", price_terms="unknown", price="19000"),
        listing(4, trim="Sport", price="29000"),
        listing(5, trim=None),
        listing(6, model="Mesa", price_terms="conditional", price="13000"),
        listing(7, model="Mesa", year=None, price=None),
        listing(8, model="Mesa", distance_miles=30),
        listing(9, model="Old", availability="sold"),
        listing(10, model="Gone", availability="removed"),
        listing(11, make=None),
        listing(12, model=None),
    ]
    result = search(rows + rows[:3])
    catalog = result.catalog
    assert catalog.models == 2 and catalog.unnamed == 2
    assert len(catalog.items) == 2
    cove, mesa = catalog.items
    assert cove.make.casefold() == "alder" and cove.model.casefold() == "cove"
    assert (cove.matches, cove.checks) == (3, 1)
    assert cove.variants == 2
    assert {(v.year, v.trim.casefold(), v.matches, v.checks) for v in cove.options} == {
        (2026, "touring", 2, 0),
        (2025, "blue", 0, 1),
    }
    assert (mesa.model, mesa.matches, mesa.checks) == ("Mesa", 0, 2)
    assert len(mesa.options) == 1
    assert sum(
        item.matches + item.checks for item in catalog.items
    ) + catalog.unnamed == (result.counts["match"] + result.counts["check"])
    assert "Seller" not in catalog.model_dump_json()


def test_grouping_happens_before_display_limit_and_inventory_bounds_are_explicit():
    rows = [listing(i, trim="Trim " + str(i)) for i in range(70)]
    rows += [listing(i, model="Other " + str(i)) for i in range(100, 220)]
    report = search(rows)
    assert len(report.rows) == 60
    catalog = report.catalog
    assert catalog.models == 121 and len(catalog.items) == 100
    favorite = catalog.items[0]
    assert favorite.model == "Cove" and favorite.matches == 70
    assert favorite.variants == 70 and len(favorite.options) == 12
    assert search(rows[::-1]).catalog == catalog


def test_never_suggest_replacing_existing_choices_or_ids_and_never_invent_year_trim_pairs():
    rows = [listing(1, year=None), listing(2, trim=None)]
    model = search(rows).catalog.items[0]
    # A missing year always needs proof. A missing trim only matters
    # when the buyer actually specified one.
    assert model.matches == model.checks == 1
    assert model.variants == 0 and not model.options
    assert search(rows, choices=[{"make": "Alder"}]).catalog is None
    assert search(rows, reference="1").catalog is None


def test_year_only_search_can_narrow_to_models_within_the_same_range():
    rows = [
        listing(1),
        listing(2, year=2025),
        listing(3, year=2024),
        listing(4, year=None),
    ]
    scoped = search(rows, choices=[{"min_year": 2025, "max_year": 2026}])
    assert scoped.catalog.items[0].matches == 2
    assert scoped.catalog.items[0].checks == 1
    assert {x.year for x in scoped.catalog.items[0].options} == {2025, 2026}
    assert (
        search(rows, choices=[{"min_year": 2025}, {"max_year": 2023}]).catalog is None
    )
