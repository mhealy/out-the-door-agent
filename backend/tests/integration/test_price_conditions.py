"""An omitted condition can reverse a buyer's decision without breaking the math."""

from datetime import date

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

BODY = (
    "Selling price $28,000. Doc fee $250. Sales tax $1,850. "
    "No add-ons, financing or trade required. OTD $30,100."
)


def report(footer):
    existing = read_local(BODY).quote
    existing.source = BODY + "\n* " + footer
    other = read_local(
        BODY.replace("28,000", "28,500").replace("30,100", "30,600")
    ).quote
    existing.reviewed = other.reviewed = True
    return compare(
        CompareRequest(
            offers=[Offer(id="a", quote=existing), Offer(id="b", quote=other)],
            budget="31000",
        ),
        today=date(2026, 12, 27),
    )


def verify(footer, code):
    result = report(footer)
    first = result.results[0]
    assert result.best_ids == ["b"] and result.savings is None
    assert first.rank is None and first.budget_remaining is None
    assert first.difference == 0  # the app must never silently add a disputed amount
    issue = next(i for i in first.issues if i.code == code)
    assert issue.request and "$" not in issue.request
    assert footer in issue.excerpts
    assert footer in read_local(BODY + "\n* " + footer).fine_print
    return first


@pytest.mark.parametrize(
    "footer",
    [
        "Buyer responsible for title and registration.",
        "You are responsible for your own sales tax.",
        "You’ll pay title and registration separately at the DMV.",
        "Sales tax to be collected by DMV in your home state.",
        "The DMV will collect sales tax.",
        "Additional government fees may apply.",
        "Final amount subject to change once we have your registration county.",
        "Actual tax may vary with ZIP code.",
        "All prices are estimates.",
        "All taxes and fees are estimates.",
        "Estimated OTD shown above.",
        "Estimated total only.",
        "Title and plate fees are separate.",
        "Tag and license payable at DMV.",
        "A $1,200 delivery charge is payable separately.",
        "Our destination charge of $1,395 will be billed separately.",
        "This amount does not include dealer installed extras.",
        "Plus applicable taxes.",
        "We estimate taxes using your home ZIP.",
        "Registration to be paid by customer.",
        "Taxes and DMV fees TBD.",
        "All state fees may vary.",
        "Additional dealer fees may apply.",
        "Customer responsible for all applicable taxes.",
        "County taxes are your responsibility.",
        "Tax, title and license to be paid separately.",
        "Title and plates are extra.",
        "Price subject to final registration fees.",
        "Excludes state registration fees.",
        "Plus tags and taxes.",
        "Price does not include taxes or registration.",
        "Your final drive-away total may change.",
        "This quote is subject to change.",
        "All prices are estimates pending registration.",
        "Registration and title are not included in these figures.",
        "TTL is extra.",
        "A non-optional $799 vehicle prep charge will be added.",
        "Mandatory $2,500 market adjustment in addition to the amount above.",
        "Non-negotiable $1,200 transportation surcharge.",
        "$900 insurance fee is mandatory to purchase the vehicle.",
        "A mandatory acquisition fee will be added at signing.",
        "All vehicles have a $1,995 dealer protection package added at delivery.",
        "Roof rack will be added at signing.",
        "Tracking system $699 is extra.",
        "An additional $900 will be charged at delivery.",
    ],
)
def test_excluded_deferred_and_estimated_costs(footer):
    row = verify(footer, "partial_total")
    assert row.finance_price is None
    with_financing = report("Dealer financing required. " + footer).results[0]
    assert (
        with_financing.restrictions == ["finance"]
        and with_financing.finance_price is None
    )
    assert next(
        i for i in with_financing.issues if i.code == "partial_total"
    ).excerpts == [footer]


@pytest.mark.parametrize(
    "footer",
    [
        "Cash purchases subject to a $1,000 surcharge.",
        "Price goes up $1,500 for cash purchases.",
        "Cash adds $1,000.",
        "Add $2,000 if you use your own bank.",
        "You lose $1,000 if you finance elsewhere.",
        "For cash buyers add $999.",
        "Cash buyers pay an extra $1,500.",
        "A $1,000 surcharge applies if you do not finance.",
        "Paying cash costs an additional 3%.",
        "Cash purchase price is $1,000 higher.",
        "Without financing the total increases by $500.",
        "Outside lender fee applies.",
    ],
)
def test_finance_only_handoff_requires_a_clear_price_without_ambiguous_surcharges(
    footer,
):
    row = verify(footer, "conditional")
    assert row.restrictions == ["finance"]
    assert row.finance_price is None


@pytest.mark.parametrize(
    "footer",
    [
        "After your $1,000 down payment.",
        "Includes applied deposit of $500.",
        "Assumes $1,500 due at signing.",
        "Includes your $500 non-refundable deposit.",
        "After your $750 refundable deposit.",
        "Reflects an initial payment of $1,000.",
        "Includes $3,000 cash due at delivery.",
        "Based on $1,000 down.",
    ],
)
def test_applied_cash_changes_the_meaning_of_the_total(footer):
    assert verify(footer, "partial_total").finance_price is None


@pytest.mark.parametrize(
    "footer",
    [
        "Requires a 2019 or newer vehicle to be traded in.",
        "Price reflects an additional $1,000 savings for trading your vehicle.",
        "Without a trade, price is $31,100.",
        "Without your trade-in, the total goes up $500.",
        "Assumes $2,000 trade equity.",
        "Must trade your car to qualify.",
        "Pricing is based on trading in your current vehicle.",
        "Includes an allowance for your trade-in.",
    ],
)
def test_trade_contingencies(footer):
    assert verify(footer, "conditional").restrictions == ["trade"]


@pytest.mark.parametrize(
    "footer",
    [
        "Pricing includes our $1,000 lender discount.",
        "Price includes a 5% lender discount.",
        "Financing through Toyota Financial Services is a condition of this price.",
        "Based on approved credit with Honda Financial.",
        "Financing with our dealership is required for this price.",
        "Requires financing through our preferred lender.",
        "Price only applies when financed through our partner.",
        "Must use dealer-arranged credit.",
    ],
)
def test_financing_contingencies(footer):
    assert verify(footer, "conditional").restrictions == ["finance"]


@pytest.mark.parametrize(
    "footer",
    [
        "Includes $7,500 EV tax credit transferred at point of sale.",
        "Includes $1,000 bonus cash for current Toyota owners.",
        "FL residents qualify for price shown.",
        "Price good for residents of TX.",
        "Limited to customers with a 720 or higher credit score.",
        "Requires credit score of 740 or above.",
        "Available to Costco members only.",
        "Pricing based on Texas registration only.",
        "Includes sales tax for Florida only.",
        "Price requires proof of residency.",
        "Pricing for existing customers only.",
        "Includes a credit for qualifying teachers.",
    ],
)
def test_eligibility_stays_out_of_ranked_prices(footer):
    assert verify(footer, "conditional").restrictions == ["other"]


@pytest.mark.parametrize(
    "footer",
    [
        "We prefer you finance with us but cash price is identical.",
        "We offer financing through Honda Financial.",
        "You can use your own bank.",
        "You may pay cash with no surcharge.",
        "No lender discount included.",
        "Cash buyers pay the same price.",
        "Cash price unchanged with or without a trade.",
        "No trade allowance is included.",
        "No allowance for your trade is included.",
        "Financing through our bank is not required.",
        "Illustrative monthly payment assumes $5,000 down.",
        "Estimated monthly payment based on approved credit.",
        "You may qualify for an additional lender discount.",
        "The loan amount includes trade equity. OTD is before trade.",
        "There is no minimum credit score required.",
        "No additional cost for paying cash.",
        "No surcharge for cash purchases.",
        "Prices include all taxes and fees.",
        "With or without a trade, price is the same.",
        "There is no charge for paying cash.",
        "No additional government fees apply.",
        "Price includes all applicable taxes, tags, title and plates.",
        "Dealer responsible for title and registration.",
        "We will collect your tax and registration at signing. They are included in the OTD price.",
        "Your lender may require proof of insurance.",
        "Address needed for registration.",
        "All taxes have been verified using your ZIP code.",
        "We can estimate your payments.",
        "Estimated balance after your $500 deposit is $29,600.",
        "Optional deposit of $500 to reserve the car.",
        "No additional costs at signing.",
        "No down payment due at signing.",
        "Sales tax included in the price.",
        "If available, optional extras are sold separately.",
        "No transportation surcharge.",
        "Vehicle prep is included in the selling price.",
        "Free roof rack included.",
        "No residency or credit score requirements.",
        "No EV tax credit included.",
        "Cannot be combined with 0% APR.",
        "We don't require dealer financing, a trade, or any down payment.",
    ],
)
def test_firm_cash_prices_stay_usable(footer):
    first = report(footer).results[0]
    assert first.status == "ready" and first.rank == 1
