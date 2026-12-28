"""A balanced worksheet can assume a credit, buyer cash or trade equity."""

from datetime import date

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

BASE = (
    "Selling price $24,500. Doc fee $225. Tax $2,400. No required add-ons.\n"
    "No financing or trade-in required. Your cash OTD is $27,125."
)


def checked(body: str):
    # Reproduce buyer-confirmed amounts when the original message has a footer
    # the buyer or a short model citation overlooked.
    quote = read_local(BASE).quote
    assert quote.terms == "cash"
    quote.source = body
    quote.reviewed = True
    return compare(
        CompareRequest(offers=[Offer(id="ours", quote=quote)], budget="28500"),
        today=date(2026, 12, 26),
    ).results[0]


@pytest.mark.parametrize(
    ("kind", "condition"),
    [
        ("trade", "Less trade allowance of $2,300."),
        ("trade", "Price includes $3,000 for your trade."),
        ("trade", "After a $2,500 trade allowance."),
        ("trade", "Our price includes $0 down and $2,000 trade allowance."),
        ("trade", "Price requires $2,000 in trade equity."),
        ("trade", "Based on a $5,000 trade-in."),
        ("trade", "Includes a $1,500 trade-in bonus."),
        ("trade", "Price good with $2500 trade-in."),
        ("trade", "OTD net of your trade allowance."),
        ("trade", "Trade allowance: −$2,000."),
        ("trade", "Contingent on trading in your current vehicle."),
        ("finance", "Price includes $1,000 finance savings."),
        ("finance", "Finance for at least 6 months to qualify."),
        ("finance", "Customer must take a loan through our bank."),
        ("finance", "Must finance $15,000 for this offer."),
        ("finance", "Outside financing adds $500 to this price."),
        ("finance", "If bringing your own financing, add $750."),
        ("finance", "This price is only for customers financing with our dealership."),
        ("other", "Price includes a conquest bonus."),
        ("other", "Price includes a first responder credit of $500."),
        ("other", "First‑responder discount: $500."),
        ("other", "Includes $1,200 new graduate bonus."),
        ("other", "Includes employee pricing."),
        ("other", "Price includes an additional $500 employee discount."),
        ("other", "Price after additional $750 military discount."),
        ("other", "Additional employee discount included in quoted amount."),
        ("other", "Price includes a $500 employee benefit."),
        ("other", "Includes our employee discount program."),
        ("other", "With $750 regional cash."),
        ("other", "Price assumes a Costco member discount."),
        ("other", "Customer must be a recent graduate."),
        ("other", "Price shown is for current owners only."),
        ("other", "Only for existing lessees."),
        ("other", "Discount for returning customers only."),
        ("other", "Pricing based on top tier credit."),
        ("other", "Subject to residency restrictions."),
        ("other", "Only available to residents of Texas."),
        ("other", "Must be a member to qualify."),
    ],
)
def test_eligibility_cannot_hide_in_the_advertised_discount(kind, condition):
    body = BASE + "\n* " + condition
    row = checked(body)
    assert row.rank is None and row.budget_remaining is None
    assert row.restrictions == [kind] and row.status == "conditional"
    detail = next(issue for issue in row.issues if issue.code == "conditional")
    assert detail.excerpts == [condition]
    assert detail.request and condition not in detail.request
    draft = read_local(body)
    assert draft.restrictions == [kind] and condition in draft.fine_print
    assert draft.quote.claimed_otd == 27125
    assert [line.amount for line in draft.quote.charges] == [225, 2400]


@pytest.mark.parametrize(
    "clause",
    [
        "OTD $27,125 after $2,000 down.",
        "Total after applying your $2,000 cash down payment.",
        "Price already reflects your deposit of $800.",
        "Less cash down $2,000.",
        "Down payment: -$2,000.00.",
        "Deposit ($1,000.00).",
        "We've deducted your $500 hold deposit.",
        "Your $500 deposit has been deducted from that price.",
        "Price based on a $1,200 cash deposit.",
        "Price assumes $2,000 customer cash down.",
        "Your down payment of $1,000 is already applied.",
        "I already reduced the selling price by your $1,500 deposit.",
        "Your $1,500 deposit is already reflected in these numbers.",
        "Your $1,500 deposit has been taken off the above total.",
        "Your $1,500 deposit was credited against the selling price.",
        "Selling price shown is after crediting the $1,500 deposit.",
        "I took your $1,500 down payment off the selling price.",
        "I already took off your $1,500 down payment.",
        "This figure reflects your initial $1,500 cash down.",
        "The price above accounts for your $1,500 down payment.",
        "Your $1,500 down is included in those numbers.",
        "We have already included your $1,500 cash down in the selling price.",
        "The $1,500 due today is separate from this amount and non-refundable.",
        "We need a $1,500 nonrefundable deposit in addition to this total.",
        "Listed price less the $500 deposit.",
        "The quoted total includes 15% cash down.",
        "The internet special is $27,125 with $2,000 down.",
        "Price calculated assuming your $750 deposit.",
        "Our selling price already assumes your payment of $2,000 down.",
        "This deal requires a $2,000 downpayment.",
        "Price requires $3,000 cash or trade.",
        "Price includes $0.01 down.",
        "Price after $0.50 cash down.",
        "Price includes $0 trade equity and $2,000 cash down.",
    ],
)
def test_prepaid_cash_is_not_a_discount(clause):
    body = BASE + "\n* " + clause
    row = checked(body)
    assert (
        row.rank is None and row.budget_remaining is None and row.finance_price is None
    )
    issue = next(i for i in row.issues if i.code == "partial_total")
    assert issue.excerpts == [clause]
    draft = read_local(body)
    assert clause in draft.fine_print
    assert any("down payment" in note for note in draft.notes)
    assert all(c.kind != "credit" for c in draft.quote.charges)
    assert row.restrictions == []  # Cash or trade allows either, not a forced trade-in.


@pytest.mark.parametrize(
    "extra",
    [
        "Balance after your $2,000 down payment will be $25,125.",
        "Monthly payment is $439 with $1,500 down.",
        "Your OTD price is before any deposit or trade.",
        "Your down payment will go toward your balance.",
        "Optional deposit $500. It is refundable.",
        "Pay a $250 deposit to hold this vehicle if you wish.",
        "Funds due to reserve this car $0.00.",
        "Our price assumes $0 down.",
        "Price includes $0.00 cash down.",
        "No down payment or deposit assumed.",
        "No dealer financing discount or trade-in credit included.",
        "No special incentives are assumed.",
        "Our cash price does not include trade equity.",
        "No trade allowance assumed.",
        "No trade-in bonus or deduction.",
        "Our trade offer is separate.",
        "Trade allowance $2,000, for information only.",
        "Example payment with $2,000 down is $460/mo.",
        "Estimated payment after a $5,000 trade-in $399.",
        "Monthly payment based on $3,000 trade equity.",
        "Price assumes $0 trade equity.",
        "Price assumes $0.00 trade-in.",
        "Trade-in allowance: -$0.00.",
        "Down payment: -$0.",
        "Your deposit was applied to the balance, after OTD.",
        "No employee pricing or conquest bonus taken.",
        "Price shown does not include a first responder credit of $500.",
        "May qualify for additional $500 military discount.",
        "Example if you finance for 60 months. Cash price unchanged.",
        "You can use your bank or pay cash.",
        "If you bring your own financing, there is no surcharge.",
        "No extra charge for outside financing.",
        "Financing is not required to keep this price.",
        "No membership required.",
        "No first responder discount included.",
        "This price does not assume a college graduate bonus.",
        "No military, loyalty or conquest incentives applied.",
        "You may also qualify for a further $500 first responder discount.",
        "Ask us about employee pricing.",
        "Additional conquest cash is available separately.",
        "Optional first responder discount is not included in this total.",
        "No residency restrictions.",
        "Military discounts available but not included.",
        "Trade equity, if any, is separate from the total above.",
        "No deposit has been deducted from the selling price.",
        "No down payment is applied to the price shown.",
        "No military or college discounts have been applied.",
        "Your deposit will be credited against the loan balance after purchase.",
        "Your trade equity has been applied only to the balance after OTD.",
        "Trade equity is applied to the loan. Cash price stays the same.",
        "The OTD is before trade-in. Trade allowance $9,500. Trade payoff $5,000.",
        "No trade allowance has been included in the price.",
        "Your deposit will be applied to the amount financed.",
        "The previous owner was an employee.",
        "Please send your current address for registration.",
    ],
)
def test_separate_payments_zeroes_and_unapplied_programs_do_not_block_a_cash_offer(
    extra,
):
    row = checked(BASE + "\n" + extra)
    assert row.status == "ready" and row.rank == 1
    assert row.budget_remaining == 1375 and row.calculated_total == 27125


@pytest.mark.parametrize(
    "clause",
    [
        "We deducted a $225 hold deposit.",
        "Includes $225 first responder credit.",
        "Includes $225 employee discount.",
        "Includes $225 regional cash.",
        "We've deducted the $225 customer cash down payment.",
    ],
)
def test_an_adjustment_cannot_support_an_unrelated_missing_fee(clause):
    body = BASE.replace("Doc fee $225. ", "") + "\n" + clause
    draft = read_local(body)
    assert not any("without a clear label" in note for note in draft.notes)
    row = checked(body)
    assert "charges.0" not in row.evidence
    assert "source" in {issue.code for issue in row.issues}


def test_multiple_conditions_do_not_prefill_a_finance_only_comparison():
    body = (
        BASE + "\nNo first responder incentives are assumed.\n"
        "Dealer financing only.\n"
        "Net of a $3,000 trade allowance.\n"
        "Includes $750 employee\npricing.\n"
        "Your $500 deposit has already been deducted."
    )
    row = checked(body)
    assert row.restrictions == ["trade", "finance", "other"]
    assert row.finance_price is None and row.rank is None
    issues = {item.code: item for item in row.issues}
    assert "partial_total" in issues
    assert all(excerpt in body for excerpt in issues["conditional"].excerpts)
    assert "Includes $750 employee\npricing." in issues["conditional"].excerpts
    assert not any("first responder" in text for text in issues["conditional"].excerpts)
    assert all(
        "$750" not in (item.request or "") and "$500" not in (item.request or "")
        for item in row.issues
    )


@pytest.mark.parametrize(
    "label",
    [
        "OTD $27,125 before down payment.",
        "OTD $27,125 before any deposit or trade-in.",
        "OTD $27,125 before any trade, deposit or down payment.",
        "$27,125 OTD before a deposit.",
        "OTD $27,125 with $0 down.",
        "OTD $27,125 with $0.00 cash down.",
        "OTD $27,125 including $0 deposit.",
        "OTD before any deposit or trade $27,125.",
        "OTD price before trade: $27,125.",
    ],
)
def test_confirmed_pre_contribution_price_remains_the_total(label):
    body = BASE.replace("Your cash OTD is $27,125.", label)
    draft = read_local(body)
    assert draft.quote.claimed_otd == 27125
    assert draft.evidence["claimed_otd"] in body
    assert checked(body).rank == 1


@pytest.mark.parametrize(
    "label",
    [
        "OTD $27,125 before tax.",
        "OTD $27,125 before registration.",
        "OTD $27,125 before down payment and title.",
        "OTD $27,125 before any deposit plus doc fee.",
        "OTD $27,125 with $0 down, plus tax.",
        "OTD $27,125 with $0.01 down.",
        "OTD $27,125 before $1,000.",
        "$27,125 OTD before TTL.",
    ],
)
def test_a_contribution_does_not_excuse_an_exclusion(label):
    body = BASE.replace("Your cash OTD is $27,125.", label)
    assert read_local(body).quote.claimed_otd is None
    assert checked(body).rank is None
