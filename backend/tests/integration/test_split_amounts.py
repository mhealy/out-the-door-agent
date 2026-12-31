"""A transcript can include only part of a price. Never repair or reuse it."""

from datetime import date
from decimal import Decimal

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local, scan_source


def checked(quote):
    reviewed = quote.model_copy(update={"reviewed": True})
    request = CompareRequest(offers=[Offer(id="coast", quote=reviewed)])
    return compare(request, today=date(2027, 3, 1)).results[0]


TEXT = """Stock KA542
Selling price $28,000
Doc fee $225
Sales tax $1,680
Title $40
Out the door $29,945.50
No required add-ons. No dealer financing or trade-in required."""


@pytest.mark.parametrize(
    "printed",
    [
        "$29, 945.",
        "$\n29, 945.",
        "$ \r\n29,945. 50",
        "$29, 945.50",
        "$29 ,945.50",
        "$29 , 945.50",
        "$29 945.50",
        "$29\u2009945.50",
        "$29,\n945.50",
        "$29,945. 50",
        "$29,945 .50",
        "$29,945 . 50",
        "$29,945.5 0",
        "$29,945.\r\n50",
        "29, 945.50",
        "29 945.50",
        "29945. 50",
        "29,945.5 0",
    ],
)
def test_price_fragments_never_become_a_dollar_total_or_reusable_evidence(printed):
    text = TEXT.replace("$29,945.50", printed)
    draft = read_local(text)
    assert draft.quote.source == text
    assert draft.quote.claimed_otd is None
    assert draft.quote.selling_price == 28000
    assert {c.amount for c in draft.quote.charges} == {225, 1680, 40}
    assert "claimed_otd" not in draft.evidence
    assert any("separated" in note for note in draft.notes)
    row = checked(draft.quote)
    issue = next(i for i in row.issues if i.code == "split_amount")
    assert any(printed in x and x in text for x in issue.excerpts)
    assert row.written_lines is row.calculated_total is row.rank is None
    assert not any(i.code == "math" for i in row.issues)
    start = text.index(printed)
    assert not any(
        start <= hit.start < start + len(printed)
        for values in scan_source(text).amounts.values()
        for hit in values
    )


@pytest.mark.parametrize(
    ("original", "broken"),
    [
        ("Selling price $28,000", "Selling price $28, 000"),
        ("Doc fee $225", "Doc fee $225 .50"),
        ("Sales tax $1,680", "Sales tax $1, 680"),
        ("Title $40", "Title $40. 50"),
        ("Title $40", "Title $40\nAdditional discount -$1, 500"),
    ],
)
def test_damaged_line_does_not_become_a_charge_discount_or_math_dispute(
    original, broken
):
    text = TEXT.replace(original, broken)
    draft = read_local(text)
    assert draft.quote.claimed_otd == Decimal("29945.50")
    assert not any(broken in item for item in draft.evidence.values())
    assert not any(c.kind == "credit" for c in draft.quote.charges)
    row = checked(draft.quote)
    assert "split_amount" in {issue.code for issue in row.issues}
    assert "math" not in {issue.code for issue in row.issues}
    assert row.calculated_total is row.rank is row.written_lines is None


def test_old_saved_partial_number_cannot_be_confirmed_or_supply_a_gap():
    text = TEXT.replace("$29,945.50", "$29, 945.")
    prior = read_local(TEXT).quote.model_copy(
        update={"source": text, "claimed_otd": Decimal(29)}
    )
    row = checked(prior)
    assert "split_amount" in {issue.code for issue in row.issues}
    assert "claimed_otd" not in row.evidence
    assert row.rank is row.calculated_total is row.written_lines is None
    assert not any(i.code == "math" for i in row.issues)


@pytest.mark.parametrize(
    "control",
    [
        "Ask for quote 3, 2027 revision.",
        "Phone: 301 555 1234",
        "Trade-in allowed. Phone 301 555 1234",
        "Stock 42 512",
        "Phone 301 555-1234",
        "Financing available at 0%. 36 months",
        "Call 301.555.1234 about the price.",
        "Stock KA542, 2027 model.",
        "Offer date March 1, 2027",
        "Postal code 85201. 5 miles away.",
        "Phone: 312-555-0130",
        "Permit cost $40, 301-555-0134 for questions.",
        "Tax $40, 6% local.",
        "Amount $40. 12 months.",
        "Title $40. 3 days left.",
        "Title $40. 5% refundable.",
        "Options $40, $301.",
        "Dealer $40, 200 Doc fee.",
        "Doc fee $40. 500 miles.",
    ],
)
def test_other_numbers_do_not_imply_cents_or_broken_groups(control):
    # An identifier in the control should not introduce a second vehicle.
    text = (
        TEXT.removeprefix("Stock KA542\n").replace("$29,945.50", "$29,945.00")
        + "\n"
        + control
    )
    draft = read_local(text)
    assert draft.quote.claimed_otd == 29945
    assert not any(i.code == "split_amount" for i in checked(draft.quote).issues)


@pytest.mark.parametrize(
    "text",
    [
        "$29, 945.50 - Out the door price",
        "$1, 500 Sales tax",
        "$1, 500 title and registration",
        "1, 500 title and registration",
        "$40, 301.35 OTD",
        "29 945.50: Out the door",
        "-$1, 250.00 .... Additional discount",
        "$1, 250. 25 Sales tax",
        "$24, 910. 50 out the door",
    ],
)
def test_price_first_and_repeated_breaks_do_not_supply_evidence(text):
    draft = read_local(text)
    assert not draft.quote.charges
    assert draft.quote.claimed_otd is None
    assert not scan_source(text).amounts
    assert any(i.code == "split_amount" for i in checked(draft.quote).issues)


def test_corrected_original_still_accepts_a_real_forty_dollar_charge():
    draft = read_local(TEXT.replace("$29,945.50", "$29,945.00"))
    assert draft.quote.charges[-1].amount == 40
    assert draft.quote.claimed_otd == 29945
    assert checked(draft.quote).rank == 1
