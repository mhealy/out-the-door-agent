"""A dealer's own written restrictions trump the buyer's cash checkbox."""

from datetime import date

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

BASE = (
    "Selling price $28,000. Doc fee $250. Tax $1,850. "
    "No add-ons, financing or trade required. OTD $30,100."
)
TODAY = date(2026, 9, 1)


def examine(footer):
    body = BASE + "\n* " + footer
    quote = read_local(BASE).quote
    quote.source = body
    quote.reviewed = True
    assert quote.terms == "cash"
    return compare(
        CompareRequest(offers=[Offer(id="checked", quote=quote)], budget="31000"),
        today=TODAY,
    ).results[0]


def support(row, code):
    issue = next(item for item in row.issues if item.code == code)
    assert issue.request
    assert issue.excerpts
    return issue.excerpts


@pytest.mark.parametrize(
    ("terms", "clause"),
    [
        ("finance", "Dealer financing only."),
        ("finance", "You must use the dealer’s preferred lender."),
        ("finance", "To qualify you must use a participating lender."),
        ("finance", "Only with dealer-arranged financing."),
        ("finance", "Must use our preferred bank."),
        ("finance", "Must use in-house financing."),
        ("finance", "This price is not valid without dealer financing."),
        ("finance", "Price if paid in cash is $1,500 higher."),
        ("finance", "Cash price is $1,500 more."),
        ("finance", "If paying cash add $1,200."),
        ("finance", "Price excludes cash buyers."),
        ("trade", "This price is not available without a trade-in."),
        ("finance", "Pricing based on financing with one of our preferred lenders."),
        ("finance", "Includes $750 for financing with our bank."),
        ("finance", "Pricing contingent upon dealer-arranged financing."),
        ("finance", "Must obtain financing through dealer."),
        ("finance", "Not available on cash purchases."),
        ("finance", "Finance with ABC Bank for this price."),
        ("finance", "Requires a $15,000 minimum amount financed."),
        ("finance", "Subject to credit approval."),
        ("finance", "Customer must\nfinance through our dealership to qualify."),
        ("trade", "Offer assumes a 2019 or newer trade-in."),
        ("trade", "Includes $2,000 trade assist."),
        ("trade", "Buyers without a trade pay $1,500 more."),
        ("trade", "Requires a qualifying trade‑in."),
        ("other", "Must own a 2018 or newer Honda to qualify."),
        ("other", "Price for well-qualified buyers only."),
        ("other", "Active duty personnel only."),
        ("other", "Discount for recent college graduates only."),
        ("other", "Fleet customers only."),
    ],
)
def test_balanced_price_requires_these_conditions(terms, clause):
    row = examine(clause)
    assert row.status == "conditional" and row.rank is None
    assert row.effective_terms == terms
    assert row.budget_remaining is None
    assert support(row, "conditional") == [clause]
    draft = read_local(BASE + "\n* " + clause)
    assert draft.quote.terms == terms
    assert clause in draft.fine_print


@pytest.mark.parametrize(
    "clause",
    [
        "Prices exclude state and local taxes, tag, title and processing fees.",
        "Does not include $695 destination charge.",
        "Buyer pays sales tax separately.",
        "Price advertised before state and local taxes.",
        "Buyer also pays for dealer-installed GPS.",
        "$350 destination fee due on delivery.",
        "Plus $600 doc. fee.",
        "$500 will be added for wheel locks.",
        "Price is net of $500 cash down.",
        "Plus dealer installed options.",
        "Final sales tax TBD.",
        "A $400 admin fee will be added at signing.",
        "Required $999 protection package not included.",
        "Estimated only. Subject to change.",
        "OTD is based on a $2,500 deposit.",
        "Price reflects 10% down.",
        "Fees to be determined at delivery.",
    ],
)
def test_exclusions_and_deposits_cannot_masquerade_as_a_full_price(clause):
    row = examine(clause)
    assert row.rank is None
    assert all(excerpt in clause for excerpt in support(row, "partial_total"))


@pytest.mark.parametrize(
    "clause",
    [
        "Mandatory wheel locks $449.",
        "Paint protection: $899 (required).",
        "Factory protection package is required at delivery.",
        "Dealer-installed accessories are mandatory.",
    ],
)
def test_required_products_cannot_be_silently_omitted(clause):
    row = examine(clause)
    assert row.rank is None
    assert clause in support(row, "addons")


@pytest.mark.parametrize(
    ("clause", "code"),
    [
        ("Must be purchased by 8/31/2026.", "expired"),
        ("Offer valid to 08/31/26.", "expired"),
        ("Delivery must occur by August 31, 2026.", "expired"),
        ("Buyer must sign before 8/31/2026.", "expired"),
        ("Quote good for 48 hours from receipt.", "deadline"),
        ("Offer good for today only.", "deadline"),
        ("Valid until close of business.", "deadline"),
    ],
)
def test_reading_deadlines_keeps_the_dealers_exact_wording(clause, code):
    row = examine(clause)
    assert row.rank is None
    assert support(row, code) == [clause]


@pytest.mark.parametrize(
    "clause",
    [
        "Cash price includes all fees and taxes. Dealer financing is optional.",
        "Cash buyers pay the same.",
        "You may finance through us or pay cash.",
        "You may use outside financing or pay cash.",
        "No trade or finance discounts included.",
        "No rebate or deposit required.",
        "We do not require you to finance through us.",
        "You don't have to finance through us or trade in a car.",
        "No trade-in is needed and there is no dealer financing requirement.",
        "You do not need to trade. No dealer financing required.",
        "Financing available subject to credit approval. Cash price is unchanged.",
        "Optional wheel locks $449. They are not required.",
        "No required protection package.",
        "Selling price excludes tax. OTD includes all taxes and fees.",
        "No amount due today. No deposit required.",
        "No expiration date.",
        "No rebates assumed.",
        "No need to use a particular lender.",
        "You can use our preferred bank.",
        "You can pay with your own financing.",
        "Example balance due after $5,000 down is $25,100.",
        "With $2,000 down, you would finance $28,100.",
        "Your total includes state tax and dealer fees.",
        "Factory warranty good for 12 months after delivery.",
        "Selling price advertised before tax. OTD includes it.",
        "All good to go.",
        "You are good to drive off today.",
        "Cash or dealer financing only.",
        "With financing available if needed.",
        "We can arrange financing with us or a bank if you like.",
        "Pay cash or finance through a credit union.",
        "Finance through us or bring your own check.",
        "No need to finance with us or have a trade.",
        "You may finance with your bank.",
        "No minimum amount financed.",
        "No extra fees. No military or loyalty discounts required.",
        "This price is not contingent on dealer financing.",
        "No discount for financing with us.",
        "No trade-in allowance or dealer finance incentive is assumed.",
    ],
)
def test_a_denial_or_an_optional_offer_is_not_a_price_restriction(clause):
    row = examine(clause)
    assert row.rank == 1 and row.status == "ready"


@pytest.mark.parametrize(
    "suffix",
    [
        "** plus taxes.",
        "* (+ TTL).",
        "† excluding title fees.",
        ", net of $1,000 deposit.",
        " including $2,000 cash down.",
        " less your deposit.",
        " with $1,000 cash down.",
        " subject to additional dealer fees.",
        ", excluding a required documentation fee.",
    ],
)
def test_marks_or_parentheses_cannot_hide_a_limitation_on_a_total(suffix):
    quote = read_local(BASE).quote
    quote.source = BASE[:-1] + suffix
    quote.reviewed = True
    row = compare(
        CompareRequest(offers=[Offer(id="checked", quote=quote)]), today=TODAY
    ).results[0]
    assert row.rank is None
    assert "claimed_otd" not in row.evidence
    assert read_local(quote.source).quote.claimed_otd is None


def test_only_a_checked_finance_only_quote_can_prefill_the_what_if_tool():
    finance = examine("Dealer financing only.")
    assert finance.finance_price == 30100 and finance.rank is None
    for case in [
        "Dealer financing only. Must have a trade-in.",
        "Dealer financing only. Offer good for today only.",
        "Dealer financing only. Also available for $30,800 OTD.",
        "Dealer financing only. Excludes taxes.",
        "Financing available on request.",
        "Trade-in assistance required.",
    ]:
        assert examine(case).finance_price is None
    quote = read_local(BASE + " Dealer financing only.").quote
    row = compare(
        CompareRequest(offers=[Offer(id="unchecked", quote=quote)]), today=TODAY
    ).results[0]
    assert not quote.reviewed and row.finance_price is None


def test_manual_and_detected_restrictions_both_matter():
    quote = read_local(BASE + " Dealer financing only.").quote
    quote.terms = "trade"
    quote.reviewed = True
    row = compare(
        CompareRequest(offers=[Offer(id="checked", quote=quote)], budget="31000"),
        today=TODAY,
    ).results[0]
    assert row.restrictions == ["finance", "trade"]
    assert row.budget_remaining is None
    assert "dealer financing" in row.issues[0].detail
    assert "trade-in" in row.issues[0].detail


def test_source_unrelated_to_an_expired_override_is_never_cited_for_that_expiry():
    quote = read_local(BASE + " Valid through 12/30/2027.").quote
    quote.expires_on = date(2026, 8, 1)
    quote.reviewed = True
    row = compare(
        CompareRequest(offers=[Offer(id="checked", quote=quote)]), today=TODAY
    ).results[0]
    assert row.status == "expired"
    assert not row.issues[0].excerpts


def test_distinct_restrictions_survive_earlier_denials_and_are_never_sent_back():
    clauses = [
        "We don’t require you to finance through us.",
        "Offer assumes a 2019 or newer trade-in.",
        "Dealer financing only.",
        "Must be purchased by August 31, 2026.",
    ]
    row = examine("\n".join(clauses))
    assert row.status == "expired"
    assert row.effective_terms == "trade"
    assert row.restrictions == ["trade", "finance"]
    assert row.budget_remaining is None
    assert support(row, "conditional") == clauses[1:3]
    assert support(row, "expired") == clauses[-1:]
    question = next(i.request for i in row.issues if i.code == "conditional")
    assert "financing" in question and "trade-in" in question
    assert all(clause not in question for clause in clauses)


def test_excerpt_is_bounded_and_is_verbatim_even_in_noisy_multiline_text():
    body = (
        "Note:\t" + "Private text  " * 420 + "dealer\tfinancing only.\n" + "A\t" * 200
    )
    row = examine(body)
    excerpts = support(row, "conditional")
    assert all(excerpt in body and len(excerpt) <= 220 for excerpt in excerpts)
    assert "dealer\tfinancing only" in excerpts[0].lower()
    assert len(examine("Must finance here. " * 100).issues[0].excerpts) <= 3
