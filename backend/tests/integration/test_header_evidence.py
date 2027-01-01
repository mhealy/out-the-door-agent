"""A matching digit sequence in a vehicle description cannot support a cost."""

from datetime import date
from decimal import Decimal

import pytest

from app.domain.buyer import Charge, CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

BASE = """Stock LR557. ZIP 85004.
Doc fee $250
Sales tax $2100
Title and registration $75
Out the door $32425
No required add-ons. No dealer financing or trade-in required."""


def check(source, **edits):
    draft = read_local(source).quote.model_copy(update={"reviewed": True, **edits})
    return compare(
        CompareRequest(offers=[Offer(id="single", quote=draft)]),
        today=date(2027, 1, 2),
    ).results[0]


@pytest.mark.parametrize(
    "note",
    [
        "Odometer: 30,000 mi",
        "Odometer reading 30000",
        "30,000 miles",
        "Used car with 30,000 mi.",
        "2024 Alder Sport | 30,000 miles | blue",
        "2024 Ridge SUV Mileage: 30,000. New tires",
        "Mileage 30000",
        "30,000.00 miles shown",
        "30,000 mi • Title in hand",
        "30000 Main Drive, Mesa, AZ 85201",
        "600 Willow St., Green Hill, GA 30000",
        "Quote #30000 Date 01/03/2027",
        "Worksheet ID 30000",
        "Stock reference 30000",
        "Stock ref 30000",
        "Deal No. 30000",
        "Proposal number 30000    valid through 01/10/2027",
        "Buyer ref #30000, AM pickup",
        "Address: 30000 First Ave, Seattle, WA 98101",
    ],
)
def test_matching_non_price_cannot_promote_a_hand_entered_selling_price(note):
    row = check(note + "\n" + BASE, selling_price=Decimal(30000))
    assert row.rank is None
    assert "selling_price" not in row.evidence
    assert "selling price of $30,000.00" in next(
        issue.detail for issue in row.issues if issue.code == "source"
    )


@pytest.mark.parametrize("metadata", ["Quote #32425", "32,425 miles", "Deal ID: 32425"])
def test_a_missing_total_cannot_borrow_the_quote_number(metadata):
    source = BASE.replace("Out the door $32425", metadata)
    row = check("Selling price $30,000\n" + source, claimed_otd=Decimal(32425))
    assert row.rank is None
    assert "claimed_otd" not in row.evidence
    assert "out-the-door price of $32,425.00" in next(
        issue.detail for issue in row.issues if issue.code == "source"
    )


@pytest.mark.parametrize(
    "metadata",
    [
        "Odometer: 250",
        "Quote #250",
        "250 Main Street, Madison, WI 53703",
        "Stock number 250",
        "Cell (480) 555-0250",
        "Date: 01/20/2027    Buyer ID 250",
        "Order number: 250",
        "Call (250) 555-0123",
        "Phone (555) 250-2525",
        "Text 555-762-0250",
        "250 miles",
        "VIN #XX91825",
    ],
)
def test_an_ordinary_number_cannot_be_reused_as_an_invented_fee(metadata):
    # Test the fee alone, without triggering a second car as well.
    source = "Selling price $30,000\n" + BASE.replace("Stock LR557.", "").replace(
        "Doc fee $250", metadata
    )
    draft = read_local(source).quote
    row = check(
        source,
        charges=[*draft.charges, Charge(name="Filing", kind="dealer", amount="250")],
    )
    assert row.rank is None
    assert f"charges.{len(draft.charges)}" not in row.evidence
    assert "Filing" in next(
        issue.detail
        for issue in row.issues
        if issue.code == "source" and "$250.00" in issue.detail
    )


def test_a_second_stock_number_still_flags_both_vehicles():
    source = "Selling price $30,000\n" + BASE.replace(
        "Doc fee $250", "Stock number 250"
    )
    row = check(source, charges=[Charge(name="Filing", kind="dealer", amount="250")])
    assert row.rank is None
    assert "charges.0" not in row.evidence
    assert "identity" in {issue.code for issue in row.issues}


@pytest.mark.parametrize(
    "heading",
    [
        "Quote #30000 for a used vehicle with 30,000 miles.",
        "Odometer 30000",
        "30000 Main Street, Madison, WI 53703",
        "Order 0021 • Deal No. 30000",
    ],
)
def test_an_actual_equal_price_is_still_usable_at_its_own_location(heading):
    source = "🚙 Blue car\n" + heading + "\nSelling price $30,000\n" + BASE
    row = check(source)
    assert row.rank == 1
    assert row.evidence["selling_price"] == "$30,000"
    assert row.evidence_locations["selling_price"].start == source.index("$30,000")


@pytest.mark.parametrize(
    "line",
    [
        "Quote #27430. Cargo net $300",
        "30,000 miles, cargo net $300",
        "Call 555-234-5678. Cargo net $300",
        "Delivery 300 miles, additional cost $300",
        "Mileage fee $300",
    ],
)
def test_vehicle_information_never_hides_an_additional_amount_on_the_same_line(line):
    source = "Selling price $30,000\n" + BASE + "\n" + line
    row = check(source)
    assert row.rank is None
    assert any(i.code == "unassigned" and "$300" in i.detail for i in row.issues)
