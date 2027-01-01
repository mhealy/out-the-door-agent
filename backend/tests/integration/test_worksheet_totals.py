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


@pytest.mark.parametrize(
    "label,where",
    [
        ("Subtotal $28,545", "Sales tax"),
        ("Sub total 28,545.00", "Sales tax"),
        ("3. SUBTOTAL: $28,545", "Sales tax"),
        ("$28,545.00   Subtotal", "Sales tax"),
        ("Total taxable 28545", "Sales tax"),
        ("Taxable subtotal $28,320.00", "Out the door"),
        ("Taxable total $28,545.00", "Sales tax"),
        ("Total fees $2,180", "Out the door"),
        ("Total of fees $2,180", "Out the door"),
        ("Total taxes and fees $2,180", "Out the door"),
        ("Taxes & fees $2,180", "Out the door"),
        ("Total fees $410", "Out the door"),
        ("Total before tax: $28,730", "Out the door"),
        ("Total before tax: $28,730", "No required"),
    ],
)
def test_confirmed_summary_is_never_another_charge(label, where):
    text = add_row(label, where)
    draft = read_local(text)
    assert [c.amount for c in draft.quote.charges] == [225, 1770, 185]
    assert not any("left out" in note.lower() for note in draft.notes)
    for corrected in [None, BASE]:
        result = checked(text, typed=corrected)
        assert result.rank == 1, result.issues
        assert result.difference == 0
        assert result.calculated_total == 30500
        assert len(result.evidence_locations) == 5
        assert all(
            not text.index(label) <= where.start < text.index(label) + len(label)
            for where in result.evidence_locations.values()
        )


@pytest.mark.parametrize(
    "label",
    [
        "Subtotal $28,545.01",
        "Total taxable $28,535",
        "Total before tax: $28,730.01",
        "Total fees $2,179.99",
        "Total fees $411",
        "Total taxes and fees $410",
    ],
)
def test_a_mismatched_summary_blocks_both_workflows_without_a_made_up_gap(label):
    text = add_row(label, "Sales tax" if "28,5" in label else "No required")
    for corrected in [None, BASE]:
        result = checked(text, typed=corrected)
        assert result.rank is result.budget_remaining is result.finance_price is None
        assert result.calculated_total is result.difference is None
        issues = {issue.code: issue for issue in result.issues}
        assert "math" not in issues
        assert label in issues["subtotal"].excerpts
        assert result.written_lines is None


@pytest.mark.parametrize(
    "label",
    [
        "Total fees due at pickup $410",
        "Appearance plan $410",
        "Total fees plus tax $410",
    ],
)
def test_a_charge_equal_to_a_fee_summary_still_needs_its_own_evidence(label):
    text = add_row(label)
    assert checked(text).rank is None
    assert checked(text, typed=BASE).rank is None


def test_subtotal_does_not_hide_an_unpriced_charge_or_a_higher_total():
    text = add_row("Subtotal 28,545.00", "Sales tax")
    hidden = checked(text + "\nVehicle protection 599 (required)", typed=BASE)
    assert hidden.rank is None
    assert any("599" in issue.detail for issue in hidden.issues)
    result = checked(text.replace("30,500", "31,000"))
    assert result.difference == -500
    assert result.calculated_total == 30500
    assert [issue.code for issue in result.issues] == ["math"]


def test_the_tax_exclusion_must_be_a_separate_reconciled_row():
    text = add_row("Total before tax: $28,730")
    assert checked(text.replace("30,500", "31,000")).difference == -500
    for incomplete in [
        text + "\nThis price is before tax.",
        text + "\nRegistration is extra.",
        text.replace("Out the door $30,500", ""),
        text.replace("Sales tax $1,770", ""),
        text.replace("$28,730", "$30,500"),
        BASE.replace("Out the door $30,500", "Total before tax $30,500"),
        BASE + "\nYour total before tax is $28,730.",
    ]:
        result = checked(incomplete)
        assert result.rank is result.finance_price is None
        assert "math" not in {i.code for i in result.issues}


@pytest.mark.parametrize(
    "line",
    [
        "This price is before tax.",
        "Your quote is before fees.",
        "These prices are before sales tax.",
        "This total is plus registration.",
        "The total price is before tax.",
        "This is before sales tax.",
        "That amount is before sales tax.",
        "Our OTD is before tax.",
        "The price quoted here is before tax.",
        "That is our OTD price before tax.",
        "It’s before tax.",
        "Final price is before title and registration.",
        "Heads up, this amount is before tax.",
        "The above total is before tax.",
        "Subject: This price is before tax.",
        "Our figures are before sales tax.",
        "The price we sent you is before tax.",
        "These amounts exclude tax.",
        "The out the door figure is before sales tax.",
        "This is the quoted price before tax.",
    ],
)
def test_a_separate_price_exclusion_wins_over_a_balanced_subtotal(line):
    for source in [BASE, add_row("Total before tax: $28,730")]:
        for typed in [None, BASE]:
            result = checked(source + "\n" + line, typed=typed)
            assert (
                result.rank is result.budget_remaining is result.finance_price is None
            )
            issue = next(
                issue for issue in result.issues if issue.code == "partial_total"
            )
            assert any(line in quote for quote in issue.excerpts)


@pytest.mark.parametrize(
    "line",
    [
        "The vehicle price is before tax.",
        "Selling price is before tax. The cash OTD includes all tax.",
        "Our sale price is before registration.",
        "The sticker price is before sales tax.",
        "Vehicle base price is before title.",
        "All taxes are included in this price.",
        "This price is not before tax.",
        "The advertised price is before fees. These are in your OTD.",
        "The appointment is before tax season.",
        "The selling price we sent you is before tax.",
        "The sale amount excludes tax. It is in the OTD.",
        "Our numbers include all taxes.",
    ],
)
def test_an_exclusion_from_the_selling_price_is_not_an_exclusion_from_otd(line):
    assert checked(BASE + "\n" + line).rank == 1
