"""A second copy or an explanatory breakdown is not a new charge."""

from datetime import date
from decimal import Decimal

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

DAY = date(2026, 12, 31)
BASE = """Stock QT-17. Registration ZIP 85004.
Selling price $28,320
Doc fee $225
Sales tax $1,770
Title and registration $185
Out the door $30,500
No required add-ons. No dealer financing or trade-in required."""


def add_row(line, before="Out the door"):
    return BASE.replace(before, line + "\n" + before)


def checked(text, *, typed=None, reviewed=True):
    quote = read_local(typed or text).quote
    quote.source = text
    quote.reviewed = reviewed
    offer = Offer(id="blue", reference="QT-17", quote=quote)
    request = CompareRequest(offers=[offer], require_source=True, budget="31000")
    saved = CompareRequest.model_validate_json(request.model_dump_json())
    return compare(saved, today=DAY).results[0]


@pytest.mark.parametrize(
    "text",
    [
        BASE + "\n\n" + BASE,
        add_row("Doc fee $225"),
        add_row("DOC FEE $225.00").replace("30,500", "30,725"),
        add_row("Title $15\nRegistration $170"),
        add_row("Title $15\nRegistration $170", "Title and registration"),
        add_row("Title $16\nRegistration $170"),
        add_row("Title $15\nRegistration $170").replace("30,500", "30,685"),
        add_row("Registration $170"),
    ],
)
def test_check_overlapping_lines_before_claiming_a_discrepancy(text):
    for reviewed in [False, True]:
        result = checked(text, reviewed=reviewed)
        issues = {i.code: i for i in result.issues}
        assert "charge_overlap" in issues
        assert "math" not in issues
        assert (
            result.difference is result.calculated_total is result.written_lines is None
        )
        assert result.rank is result.budget_remaining is result.finance_price is None
        assert issues["charge_overlap"].request is None
        assert len(issues["charge_overlap"].excerpts) >= 2
        assert all(phrase in text for phrase in issues["charge_overlap"].excerpts)


def test_a_buyer_can_correct_a_repeated_copy_without_throwing_out_the_source():
    text = BASE + "\n\n" + BASE
    result = checked(text, typed=BASE)
    assert result.rank == 1
    assert result.calculated_total == Decimal(30500)
    assert len(result.evidence_locations) == 5


@pytest.mark.parametrize(
    "line", ["DMV $225", "County tax $225", "Electronic filing fee $225"]
)
def test_two_different_charges_can_be_exactly_the_same_amount(line):
    text = add_row(line).replace("30,500", "30,725")
    result = checked(text)
    assert result.rank == 1
    assert result.calculated_total == Decimal(30725)
    assert len({item.start for item in result.evidence_locations.values()}) == 6
    assert checked(text, typed=BASE.replace("30,500", "30,725")).rank is None


@pytest.mark.parametrize(
    "written,delta",
    [("31,000", -500), ("30,725", -225), ("30,685", -185), ("30,000", 500)],
)
def test_a_true_difference_may_match_a_charge_or_go_in_either_direction(written, delta):
    result = checked(BASE.replace("30,500", written))
    assert result.difference == Decimal(delta)
    assert result.calculated_total == Decimal(30500)
    assert [i.code for i in result.issues] == ["math"]


def test_renaming_a_fee_after_an_import_cannot_clear_source_overlap():
    scanned = add_row("Title $15\nRegistration $170").replace("30,500", "30,685")
    entry = read_local(scanned).quote
    for i, line in enumerate(entry.charges):
        line.name = f"Item {i + 1}"
    entry.reviewed = True
    dealer = read_local(
        BASE.replace(
            "No dealer financing or trade-in required.", "Dealer financing required."
        )
    ).quote
    dealer.reviewed = True
    request = CompareRequest(
        offers=[Offer(id="new", reference="QT-17", quote=entry, dealer_option=dealer)],
        require_source=True,
    )
    row = compare(request, today=DAY).results[0]
    assert "charge_overlap" in {i.code for i in row.issues}
    assert (
        row.lender_comparison.outside_price
        is row.lender_comparison.dealer_price
        is None
    )
    assert row.rank is None
