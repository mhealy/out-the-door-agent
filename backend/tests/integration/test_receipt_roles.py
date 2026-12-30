"""A due balance is not a delivery charge. A generic total is not cash proof."""

from datetime import date
from decimal import Decimal

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

OFFER = """Stock ZE331. ZIP 85201.
Selling price $25,000
Doc fee $150
Sales tax $1,600
Title and registration $100
{line}
No required add-ons. No dealer financing or trade-in required."""


def verified(line, **edits):
    draft = read_local(OFFER.format(line=line)).quote
    quote = draft.model_copy(update={"reviewed": True, **edits})
    result = compare(
        CompareRequest(offers=[Offer(id="candidate", quote=quote)]),
        today=date(2027, 2, 5),
    ).results[0]
    return quote, result


@pytest.mark.parametrize(
    "clause",
    [
        "Amount due on delivery $26,850",
        "Total due at delivery: $26,850.00",
        "BALANCE DUE ON DELIVERY 26,850.00",
        "Cash on delivery $26,850",
        "Payment upon delivery $26,850",
        "Balance at delivery $26,850",
        "Pay on delivery $26,850",
        "Total payable on delivery is $26,850",
        "Due before delivery $26,850",
        "Due on delivery\n$26,850",
        "Cash due on delivery $26,850 after a trade",
    ],
)
def test_a_balance_due_is_neither_a_delivery_fee_nor_evidence_of_a_full_price(clause):
    quote, result = verified(clause)
    assert quote.selling_price == 25_000
    assert quote.claimed_otd is None
    assert len(quote.charges) == 3
    assert result.subtotals.dealer == 150
    assert result.calculated_total in {None, 26_850}
    assert result.difference is result.rank is result.written_lines is None
    assert verified(clause, claimed_otd=Decimal(26850))[1].rank is None


@pytest.mark.parametrize(
    "clause",
    [
        "Delivery $175",
        "Delivery fee: $175",
        "Home delivery $175",
        "$175 delivery charge",
    ],
)
def test_a_separate_delivery_charge_remains_a_real_line_item(clause):
    quote, result = verified(clause + "\nOTD $27,025")
    assert any(c.kind == "dealer" and c.amount == 175 for c in quote.charges)
    assert result.subtotals.dealer == 325 and result.difference == 0


@pytest.mark.parametrize(
    "label", ["Grand total", "TOTAL", "Total price", "Total cash price"]
)
@pytest.mark.parametrize("amount", ["$26,850", "26,850.00", "26,850"])
def test_a_printed_total_is_available_to_check_but_does_not_claim_cash_terms(
    label, amount
):
    line = f"{label} {amount}"
    quote, result = verified(line)
    assert quote.claimed_otd is None
    assert quote.selling_price == 25_000
    assert result.written_lines.printed == 26_850
    assert result.written_lines.sum == 26_850
    assert result.written_lines.lines[-1].text == line
    assert result.rank is None
    issue = next(i for i in result.issues if i.code == "total")
    assert "no written" not in issue.detail.lower()
    # An explicit buyer mapping still has to pass the same source and cash checks.
    _, confirmed = verified(line, claimed_otd=Decimal(26850))
    assert confirmed.rank == 1
    assert confirmed.evidence["claimed_otd"].replace("$", "").startswith("26,850")
    assert verified(line, claimed_otd=Decimal(26851))[1].rank is None
