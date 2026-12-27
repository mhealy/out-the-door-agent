"""A reviewed worksheet can balance even when a footer reverses the decision."""

from datetime import date

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

BASE = (
    "Selling price $28,000. Doc fee $250. Tax, title and registration $1,850. "
    "No required add-ons. No trade or financing required. OTD $30,100."
)
CREDIT = BASE.replace("$28,000.", "$29,000. Additional dealer discount $1,000.")


def decision(start: str, footer: str):
    quote = read_local(start).quote
    quote.source = start + "\n" + footer
    # Saved worksheet or short model citation overlooked the last line.
    quote.reviewed = True
    other = read_local(
        BASE.replace("28,000", "28,500").replace("30,100", "30,600")
    ).quote
    other.reviewed = True
    return compare(
        CompareRequest(
            offers=[Offer(id="a", quote=quote), Offer(id="b", quote=other)],
            budget="31000",
        ),
        today=date(2026, 12, 27),
    )


def withheld(start: str, footer: str, code: str):
    result = decision(start, footer)
    first, second = result.results
    assert first.rank is first.budget_remaining is first.finance_price is None
    assert second.rank == 1 and result.best_ids == ["b"] and result.savings is None
    issue = next(i for i in first.issues if i.code == code)
    assert issue.request and "$" not in issue.request
    assert issue.excerpts and all(e in start + "\n" + footer for e in issue.excerpts)
    assert any(e in footer or footer in e for e in issue.excerpts)
    return first


@pytest.mark.parametrize(
    "footer",
    [
        "Discount is not available to cash buyers.",
        "Discount pending manager approval.",
        "Discount requires current GM lease.",
        "Discount is contingent on an active Costco membership.",
        "This discount applies only to returning customers.",
        "Dealer credit requires proof of membership.",
        "Discount valid for finance customers only.",
        "Discount is subject to manager approval.",
        "These savings require dealer approval.",
        "Discount doesn't apply if paying cash.",
    ],
)
def test_do_not_auto_apply_disputed_discounts_even_after_review(footer):
    result = withheld(CREDIT, footer, "credit")
    assert result.calculated_total is result.difference is None
    draft = read_local(CREDIT + "\n" + footer)
    assert not any(c.kind == "credit" for c in draft.quote.charges)
    assert not any("subtracts it" in text for text in draft.notes)
    assert any("discount" in text.lower() for text in draft.notes)
    assert draft.quote.terms != "cash" and draft.fine_print
    assert {k for k in draft.evidence if k.startswith("charges.")} == {
        "charges.0",
        "charges.1",
    }


@pytest.mark.parametrize(
    "footer",
    [
        "An additional 5% applies to cash deals.",
        "Add 5% if paying cash.",
        "Add $950 for a cash purchase.",
        "5% surcharge for cash purchases.",
        "Add 2.5% if you use your own bank.",
        "Cash transactions carry a 3% processing fee.",
        "Must have a Costco membership.",
        "Offer available to residents of Texas only.",
        "Price applies to California residents only.",
        "A current lease is required.",
        "Only available to lease return customers.",
        "Lease price only. No cash purchase allowed.",
        "For lease only.",
        "Cash buyers are not eligible for this price.",
        "No cash sales.",
    ],
)
def test_restricted_price_does_not_become_a_cash_or_financing_baseline(footer):
    row = withheld(BASE, footer, "conditional")
    assert row.restrictions
    draft = read_local(BASE + "\n" + footer)
    assert draft.restrictions and draft.fine_print


@pytest.mark.parametrize(
    "footer",
    [
        "The quote uses our own registration ZIP, so YOUR county tax will be collected separately.",
        "Total doesn't include state tax.",
        "Total doesn’t include state tax.",
        "State sales tax will be due at the DMV.",
        "You still owe your registration fee at the state office.",
        "Please note: Tax, title and registration are not included.",
        "Note: license plates are extra.",
        "Dealer pack is 850.00 extra.",
        "Mandatory dealer prep 795 extra at delivery.",
        "Requires subscription to our maintenance club at $45/month for 36 months.",
        "A 36-month service subscription is mandatory.",
        "Must join our protection club at $19.99/mo to buy the car.",
        "Requires a monthly maintenance plan.",
    ],
)
def test_payments_outside_the_written_total(footer):
    withheld(BASE, footer, "partial_total")
    draft = read_local(BASE + "\n" + footer)
    assert draft.fine_print and draft.notes


@pytest.mark.parametrize(
    "footer",
    [
        "Same price if you finance through your own bank.",
        "You may finance through your own credit union or pay cash.",
        "No additional 5% applies to cash deals.",
        "No credit approval required.",
        "Cash purchase allowed.",
        "No current lease is required.",
        "No Costco membership required.",
        "Residents of Texas and Oklahoma are welcome.",
        "Optional subscription to our club at $45/month.",
        "No subscription required.",
        "No need to join our club.",
        "You do not owe additional registration fees.",
        "Selling price doesn't include sales tax. Tax is included in OTD.",
        "All tax is included at 5%.",
        "Discount is available to cash buyers.",
        "Discount approved by our manager.",
        "This discount requires no membership.",
        "APR 5% for 60 months. Same price for cash.",
        "Advertised price $28,000, MSRP $29,200.",
        "Discount applies to all buyers. No proof needed.",
        "No minimum financing or trade-in required.",
    ],
)
def test_benign_terms_and_unconditional_discounts_remain_usable(footer):
    report = decision(CREDIT, footer)
    assert report.results[0].rank == 1 and report.savings == 500
    draft = read_local(CREDIT + "\n" + footer)
    assert draft.quote.terms == "cash"
    assert sum(c.kind == "credit" for c in draft.quote.charges) == 1


FINANCE = BASE.replace(
    "No trade or financing required.", "No trade required. Dealer financing required."
)


@pytest.mark.parametrize(
    "footer",
    [
        "Minimum amount financed $25,000.",
        "Must finance at least 80% of OTD for this price.",
        "Must finance at 9.9% APR for 72 months.",
        "Must finance $15,000.",
        "Minimum loan of $20,000.",
        "Minimum of 6 payments before payoff.",
        "Minimum term 60 months.",
        "Minimum down payment $4,500.",
        "Must keep the loan for at least six months.",
        "Finance for at least 6 months to qualify.",
        "Dealer financing required at 8.25% APR.",
        "Maximum down payment is $6,000.",
        "Early payoff penalty applies.",
        "A prepayment penalty applies.",
    ],
)
def test_specific_finance_commitments_are_not_unrestricted_inputs(footer):
    row = withheld(FINANCE, footer, "finance_terms")
    assert "finance" in row.restrictions
    assert read_local(FINANCE + "\n" + footer).fine_print


@pytest.mark.parametrize(
    "footer",
    [
        "No minimum amount financed.",
        "No early payoff penalty.",
        "No prepayment penalties.",
        "No minimum down payment.",
        "No trade-in required.",
    ],
)
def test_no_extra_finance_commitment(footer):
    row = decision(FINANCE, footer).results[0]
    assert row.finance_price == 30100 and row.rank is None
