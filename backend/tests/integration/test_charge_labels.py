"""Two matching category subtotals do not establish the individual charges."""

import pytest

from app.services.buyer import amount_evidence
from app.services.evidence_validation import EvidenceValidationError
from app.services.quote_reader import from_extraction
from app.services.quote_text import read_local, scan_source
from tests.integration.test_inbox_citations import check, worksheet
from tests.integration.test_worksheet_totals import BASE

SPLIT = BASE.replace("Title and registration $185", "Title $45\nRegistration $140")


@pytest.mark.parametrize(
    "text,first,second",
    [
        (BASE, 1, 2),
        (SPLIT, 1, 2),
        (SPLIT, 2, 3),
        (SPLIT.replace("Registration $140", "Plates $140"), 2, 3),
        (SPLIT.replace("Sales tax", "State sales tax"), 1, 3),
        (SPLIT.replace("Title $45", "Title fee $45"), 1, 2),
    ],
)
@pytest.mark.parametrize("finance", [False, True])
def test_balanced_but_swapped_rows_cannot_establish_a_cash_or_loan_price(
    text, first, second, finance
):
    if finance:
        text = text.replace(
            "No dealer financing or trade-in required.", "Dealer financing required."
        )
    quote = read_local(text).quote
    a, b = quote.charges[first], quote.charges[second]
    assert a.kind == b.kind == "government"
    a.amount, b.amount = b.amount, a.amount
    for reviewed in (True, False):
        result = check(quote, reviewed=reviewed)
        assert result.rank is result.finance_price is None
        assert not result.finance_review
        assert (
            result.calculated_total is result.difference is result.written_lines is None
        )
        issue = next(i for i in result.issues if i.code == "charge_label")
        assert issue.request is None
        for part in [first, second]:
            key = f"charges.{part}"
            assert any(
                result.evidence[key] in row and row in text for row in issue.excerpts
            )
            assert text[result.evidence_locations[key].start :].startswith(
                result.evidence[key]
            )


@pytest.mark.parametrize(
    "labels",
    [
        ("Tax", "Title fee", "Tags"),
        ("State sales tax", "Title", "Plates"),
        ("Tax", "Title", "Registration & plates"),
        ("Government A", "Agency fees", "Government C"),
    ],
)
def test_consistent_or_less_specific_names_can_be_entered_in_a_different_order(labels):
    quote = read_local(SPLIT).quote
    for charge, name in zip(quote.charges[1:], labels, strict=True):
        charge.name = name
    quote.charges.reverse()
    result = check(quote)
    assert result.rank == 1 and result.calculated_total == 30500, result.issues


def test_equal_amounts_use_the_right_occurrence_even_after_a_rename():
    text = SPLIT.replace("$45", "$140").replace("$30,500", "$30,595")
    quote = read_local(text).quote
    quote.charges[2].name = "Title fee"
    quote.charges[3].name = "Plate fee"
    quote.charges.reverse()
    proof = amount_evidence(quote, scan_source(text))
    assert proof["charges.0"].start == text.rindex("$140")
    assert proof["charges.1"].start == text.index("$140")
    assert check(quote).rank == 1


def test_a_combined_tax_and_registration_cost_cannot_be_used_as_sales_tax_alone():
    text = BASE.replace(
        "Sales tax $1,770\nTitle and registration $185",
        "Tax, title and registration $1,955",
    )
    quote = read_local(text).quote
    assert check(quote).rank == 1
    quote.charges[-1].name = "Sales tax"
    result = check(quote)
    assert result.rank is None
    assert any(i.code == "charge_label" for i in result.issues)


@pytest.mark.parametrize("cropped", [False, True])
def test_an_extractor_cannot_use_the_correct_digits_with_the_wrong_names(cropped):
    message, output = worksheet("Selling price {}", "Out the door {}")
    tax, title = output.extraction.government_fees
    tax.name, title.name = "Title", "Sales tax"
    if cropped:
        output.evidence[2].excerpt = "2,325.00"
        output.evidence[3].excerpt = "150.00"
    with pytest.raises(EvidenceValidationError):
        from_extraction(message, output)
    draft = from_extraction(message, output, keep_supported_fields=True)
    assert draft.quote.selling_price == 26700 and draft.quote.claimed_otd == 29400
    assert not any(c.kind == "government" for c in draft.quote.charges)
    assert check(draft.quote).rank is None


@pytest.mark.parametrize("code", ["FL", "AZ", "OR"])
@pytest.mark.parametrize("currency", ["", "$"])
def test_state_code_does_not_shift_a_column_or_turn_the_total_into_a_title_fee(
    code, currency
):
    rows = f"{currency}1,770.00 {code} sales tax\n{currency}185.00 tag & title\n$30,500 OTD"
    text = BASE.replace(
        "Sales tax $1,770\nTitle and registration $185\nOut the door $30,500", rows
    )
    draft = read_local(text)
    assert draft.quote.claimed_otd == 30500
    assert [c.amount for c in draft.quote.charges] == [225, 1770, 185]
    for key, line in zip(
        ["charges.1", "charges.2", "claimed_otd"], rows.splitlines(), strict=True
    ):
        assert draft.evidence[key] == line
    assert any(i.code == "tax_registration" for i in check(draft.quote).issues)


@pytest.mark.parametrize(
    "charge",
    [
        "$935.00 fee for new registration (5%)",
        "$935.00 unfamiliar fee for registration (5%)",
        "$935.00 for your registration",
    ],
)
def test_an_unknown_charge_cannot_take_the_next_rows_title_amount(charge):
    text = BASE.replace(
        "Title and registration $185", charge + "\n$45 title\n$140 registration"
    )
    draft = read_local(text)
    for price, name in [(45, "title"), (140, "registration")]:
        item = next(c for c in draft.quote.charges if c.amount == price)
        assert item.name.casefold() == name
    assert check(draft.quote).rank is None


@pytest.mark.parametrize(
    "row", ["Title & New Plate", "Title and new plates", "Title and plates"]
)
def test_plate_modifiers_do_not_imply_that_the_buyer_swapped_fees(row):
    quote = read_local(BASE.replace("Title and registration", row)).quote
    assert quote.charges[-1].name == row
    quote.charges[-1].name = "Title and registration"
    assert check(quote).rank == 1
