"""Two revisions of one price cannot compete, including in a larger comparison."""

from datetime import date
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient

from app.domain.buyer import CompareRequest
from app.main import app
from app.services.buyer import compare


def item(key, reference, selling_price=27100, **overrides):
    quote = {
        "selling_price": str(selling_price),
        "claimed_otd": str(selling_price + 2400),
        "terms": "cash",
        "addons": "none",
        "reviewed": True,
        "charges": [
            {"kind": "dealer", "name": "Doc", "amount": "175"},
            {"kind": "government", "name": "TTL", "amount": "2225"},
        ],
    }
    return {"id": key, "reference": reference, "quote": quote | overrides}


def checked(*offers):
    return compare(
        CompareRequest(offers=offers, budget="30200"), today=date(2026, 12, 27)
    )


@pytest.mark.parametrize("terms", ["cash", "finance"])
def test_possible_revisions_hold_only_the_affected_prices_out_of_all_decisions(terms):
    offers = [
        item("older", "PS415"),
        item("alternative", "MM158", 27700),
        item("newer", "PS415", 28100, terms=terms),
    ]
    response = TestClient(app).post(
        "/buyer/compare",
        json={
            "offers": offers,
            "budget": "30200",
            "possible_revisions": ["newer", "older"],
        },
    )
    assert response.status_code == 200
    data = response.json()
    assert data["best_ids"] == ["alternative"]
    assert data["savings"] is None
    first, alternative, last = data["results"]
    assert alternative["budget_remaining"] == "100"
    assert alternative["rank"] == 1
    for row, price in [(first, "29500"), (last, "30500")]:
        assert row["calculated_total"] == price  # preserve the worksheet
        assert row["rank"] is row["finance_price"] is row["budget_remaining"] is None
        assert row["status"] == "mismatch"
        assert row["issues"][0]["code"] == "duplicate"
        assert row["issues"][0]["request"] is None


def test_full_vin_in_text_or_field_blocks_all_active_copies_even_if_unreviewed():
    body = "VIN 1HGCM82633A004352. Selling price $27,100. Doc $175. Tax $2,225. OTD $29,500."
    items = [
        item("a", "PS415", source=body),
        item("b", "VIN 1HGCM82633A004352", 28100),
        item("c", "1hgcm82633a004352", 27200, reviewed=False),
    ]
    blocked = checked(*items)
    assert not blocked.best_ids
    assert all(
        any(issue.code == "duplicate" for issue in row.issues)
        for row in blocked.results
    )
    assert all(row.budget_remaining is None for row in blocked.results)
    assert checked(items[0]).best_ids == ["a"]
    assert checked(
        items[0], {"id": "bookmark", "reference": items[1]["reference"]}
    ).best_ids == ["a"]


def test_stock_identifiers_alone_are_dealer_specific_and_do_not_block_clean_offers():
    report = checked(item("first", "PS415"), item("second", "PS415", 27700))
    assert report.best_ids == ["first"]
    assert report.savings == Decimal(600)


@pytest.mark.parametrize(
    "refs", [["a"], ["a", "a"], ["a", "unknown"], ["a", "bookmark"], "ab", [1, 2]]
)
def test_only_distinct_current_quote_ids_are_valid_possible_revisions(refs):
    response = TestClient(app).post(
        "/buyer/compare",
        json={
            "offers": [item("a", ""), item("b", ""), {"id": "bookmark"}],
            "possible_revisions": refs,
        },
    )
    assert response.status_code == 422
    assert "27100" not in response.text
