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
        "AMOUNT DUE DEALER 26850.00",
        "Due to dealer $26,850",
        "Balance due to the seller $26,850",
        "Total payable to dealer is $26,850",
        "Amount due to the dealership\n26,850.00",
        "$26,850 balance due dealer",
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


def test_payee_on_a_typed_or_scanned_worksheet_is_not_an_extra_dealer_fee():
    # A fee, a small government item and an excluded cost appear on either
    # side of an amount due. The price sent to the dealer isn't the full OTD.
    for label in ["AMOUNT DUE DEALER 29076.00", "Amount due to the dealer $29,076"]:
        text = (
            "CASH PRICE OF VEHICLE 28640.00\n"
            "BEDLINER, ADDED AT BUYERS REQUEST 450.00\n"
            "LESS HOLIDAY LOT DISCOUNT 500.00-\n"
            "DEALER ADMIN FEE 475.00\n"
            "30 DAY TEMP TAG 11.00\n"
            f"{label}\n"
            "Missouri sales tax and title fee are NOT in this figure."
        )
        draft = read_local(text)
        assert draft.quote.claimed_otd is None
        assert not any(c.amount == 29076 for c in draft.quote.charges)
        assert any(c.kind == "dealer" and c.amount == 475 for c in draft.quote.charges)
        assert any(
            c.kind == "government" and c.amount == 11 for c in draft.quote.charges
        )
        offer = Offer(
            id="sheet", quote=draft.quote.model_copy(update={"reviewed": True})
        )
        result = compare(
            CompareRequest(offers=[offer]), today=date(2027, 2, 5)
        ).results[0]
        assert result.rank is result.difference is result.budget_remaining is None
        assert result.subtotals.dealer == 475
        assert any(issue.code == "partial_total" for issue in result.issues)


@pytest.mark.parametrize(
    "fee",
    [
        "Dealer",
        "Dealer fee",
        "Dealer admin fee",
        "Required dealer fee",
        "Additional dealer fee",
    ],
)
@pytest.mark.parametrize("first", [True, False])
def test_a_real_dealer_fee_is_counted_once_even_when_the_amount_due_is_repeated(
    fee, first
):
    rows = [f"{fee} $175", "Amount due dealer $27,025"]
    if not first:
        rows.reverse()
    q, result = verified("\n".join([*rows, "OTD $27,025"]))
    assert [c.amount for c in q.charges] == [150, 1600, 100, 175]
    assert result.subtotals.dealer == 325
    assert result.rank == 1
    assert result.calculated_total == q.claimed_otd == 27025
    assert result.difference == 0
    # Typing the old, cheaper figures must not make this cost disappear.
    _, missing = verified("\n".join([*rows, "OTD $26,850"]), charges=q.charges[:-1])
    assert missing.rank is missing.budget_remaining is None


@pytest.mark.parametrize(
    "charge",
    [
        "Additional fee due to dealer $500",
        "Delivery payable to the dealer $500",
        "Amount due dealer fee $500",
        "Mandatory fee. Pay the dealer $500.",
        "Additional fee amount due dealer $500",
        "Sales tax: amount due to the dealer $500",
        "Doc fee, due to dealer $500",
        "Dealer fee, $500 due to dealer",
        "Title fee balance due to dealer $500",
        "Required installation, total payable to dealership $500",
        "Amount due to seller $500 extra",
        "Payable to dealer $500 in addition to the OTD",
        "Total due dealer $500 on top of the price",
        "Cash due dealer $500 for registration",
        "Due to dealer $500 in mandatory fees",
        "Balance due to dealer $500 payable separately",
        "Amount due dealer $500 additional",
        "Dealer fee: amount due dealer $500.",
        "Additional amount due to dealership $500",
        "Extra due to dealer $500",
        "An additional fee amount due $500",
        "Sales tax: total due $500",
        "Additional cash due at signing $500",
        "Doc fee, due at delivery $500",
        "Dealer fee | amount due $500",
        "Inspection fee, amount due today $500",
        "Amount due $500 extra",
        "Amount due $500 on top of the price",
        "Due at delivery $500 in addition to the OTD",
        "Total due today $500 separately",
        "Cash due at signing $500 for registration",
        "Balance due $500 in mandatory fees",
        "Additional amount due $1k",
        "Amount due dealer $1k on top of the OTD",
        "Tire tax, total due to dealership $500",
        "Trade balance due dealer $500",
        "Loan balance due to dealer $500",
        "Additional fee\nAmount due dealer $500",
        "Required fee\nTotal due today $500",
        "Mandatory tax.\nBalance payable to seller $500",
        "Destination. Amount due $500",
        "Processing fee. Due at delivery $500",
        "Required handling charge #1, Amount due to the dealer $500",
        "Mandatory charge 1  Total due today $500",
        "Amount due for required equipment\nAmount due dealer $500",
        "Registration, $500 due today",
        "Required equipment\n$500 due dealer",
        "$500 due today extra",
        "$500 total due today in addition to the OTD",
        "Amount due to dealer $500\npaid separately",
        "Amount due to dealer $500\nextra",
        "Cash due $500\nin addition to the total",
        "Amount due dealer $500. This is extra.",
        "$500 due to dealer\nrequired fee",
    ],
)
def test_a_fee_payable_to_the_dealer_is_not_a_payment_against_the_total(charge):
    for typed in (False, True):
        figures = {"charges": read_local(OFFER.format(line="")).quote.charges}
        _, result = verified("OTD $26,850\n" + charge, **(figures if typed else {}))
        assert result.rank is result.budget_remaining is None
