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
        "You pay additional registration tax at pickup.",
        "You’ll pay extra state taxes at registration.",
        "Buyer must cover additional title fees.",
        "Buyer is responsible for extra tax.",
        "You’ll have to also pay the registration fee at pickup.",
        "We won't pay additional sales tax at pickup.",
        "You pay an additional $300 in registration tax at pickup.",
        "The buyer pays an extra 1% county tax.",
        "You have to pay a separate title fee when you register.",
        "You still owe an additional fee.",
        "You’ll owe more for title and tags.",
        "Extra DMV fees at pickup.",
        "Additional sales tax at registration.",
        "An extra registration fee on delivery.",
        "An additional tax is due on pickup.",
        "You will need to pay sales tax when you pick up the car.",
        "The customer pays the extra use tax.",
        "Sales tax is still due at pickup.",
        "You pay extra on site for registration.",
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
        "This total excludes our dealer market adjustment.",
        "Freight: extra.",
        "Registration: not included.",
        "An additional dealer markup will be collected at delivery.",
        "The installed accessories must be purchased separately.",
        "Out-of-state buyers pay their own local sales tax and title at the DMV.",
        "Registration will be handled by the buyer.",
        "Title and plates are handled directly by you.",
        "You take care of your own registration.",
        "Please be aware that tax and title are not included.",
        "TTL to be handled in purchaser’s home state.",
        "All applicable tax, title, and license are customer responsibility.",
        "Tax, tag and title at your local DMV.",
        "Taxes based on ZIP 77500 and subject to change.",
        "Numbers are based on your registration address and may change.",
        "The above tag fees do not include title transfer.",
        "OTD is an approximation based on our local tax rates.",
        "Tax and registration are approximate and subject to final calculation.",
        "Sales tax will be recalculated based on actual address.",
        "Out-of-state customers must pay use tax when registering the vehicle.",
        "Plus required dealer fees and taxes.",
        "Title and registration not covered.",
        "Cost of the new plates will be in addition to this figure.",
        "Price excludes D&H of 1,095.00.",
        "D&H   1,095.00 to be paid separately.",
        "Dealer service charge 995.00 to be collected at delivery.",
        "Retail prep 1,299.00 not included in total.",
        "Required connected services are $40/mo over the 36-month ownership contract.",
        "Mandatory roadside assistance at $39.95 per month for 36 months.",
        "An extra $250 per month for the tracking service.",
        "An additional $19.99/mo for GPS.",
        "Plus $45 a month for a vehicle protection plan.",
        "Another $25/month for the service contract.",
        "GPS will cost an extra $19.99 per month.",
        "A 24-month $59/month tire protection plan must be purchased.",
        "All buyers must purchase 3 years of connected car service at $55/mo.",
        "A 3.5% bank transfer fee applies to this cash sale.",
        "OTD before 4% service charge.",
        "Plus 2% dealer admin fee.",
        "Payments by cash or check are subject to an additional 4%.",
        "We charge 3.00% on all cash deals.",
        "There’s a 3.75% charge on outside financing.",
        "Delivery and handling is 3% of the price above.",
        "All out-of-state purchases add 3% for administrative costs.",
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
        "If you’re paying cash it’s 750 more.",
        "When you pay cash, it's $1,200 extra.",
        "It will be 800 more if you pay cash.",
        "Paying cash would be $425.00 more.",
        "If you're paying cash, you'd pay an extra $750.",
        "Paying cash? That's 500 dollars more.",
        "It's $900 higher when paying cash.",
        "If you go with your own bank it is $500 more.",
        "That's the number when you do the loan through us here, if you're paying cash it's 750 more.",
        "If you're paying cash it's 750 more, that's the price when you take a loan from us.",
        "An extra 750 if paying cash.",
        "If you're paying cash, you're looking at 750 more.",
        "You'd be paying 750 more for cash.",
        "Paying cash is 750 more.",
        "Pay cash and it's 750 extra.",
        "Paying cash? Add 750.",
        "Pay cash and add 750.",
        "If you're paying cash, add 750.",
        "It's 750 more to pay cash.",
        "With cash it's another 750.",
        "Cash will run you 750 more.",
        "Cash is 750 extra.",
        "It's another 750 if you don't finance here.",
        "It'll be 750 extra if you pay in cash.",
        "The number is 750 higher for cash.",
        "Cash buyers lose 750.",
        "You'll lose 750 if paying cash.",
        "750 higher if you pay cash.",
        "Cash? 750 more.",
        "Pay by check? Add 750.",
        "It's 750 more with your credit union.",
        "If you bring your own financing it's an extra 750.",
        "If you want to pay cash it's 750 higher.",
        "Outside lender? Add 750.",
        "The total goes up if you pay in cash.",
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
        "Without dealer financing the price goes up.",
        "The price goes up without dealer financing.",
        "Your total increases by $500 without in-house financing.",
        "The price is higher without financing or a trade-in.",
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
        "If you're paying cash, it's the same price.",
        "If you're paying cash it's not $750 more.",
        "It's $50 more per month when you take out a loan with us.",
        "If you pay cash you'll have $750 more in savings.",
        "If paying cash you avoid spending 750 more on interest.",
        "It is $750 more in interest than paying cash.",
        "Paying cash will save you $250 in interest.",
        "You'd pay $250 more in interest than cash.",
        "It would be $250 more per month to finance for 3 years.",
        "If you're paying cash it's 750 more in savings.",
        "It would cost $250 more in interest to finance.",
        "We do not charge $250 more for cash.",
        "The total will not be $250 higher for cash.",
        "The total doesn't go up if you're paying cash.",
        "No need to do the loan through us.",
        "You don't need to use one of our lenders.",
        "The same number is available if we do your loan.",
        "We can do a loan through us at the same price.",
        "If you take out a loan through us, here are the payment options.",
        "You will not pay 750 more for cash.",
        "You won't lose 750 if paying cash.",
        "It is not an extra 750 if you're paying cash.",
        "There's no extra 750 if you pay cash.",
        "You do not have to pay 750 more if you pay by check.",
        "Cash buyers don't lose anything.",
        "If you pay cash, add 750 to your savings.",
        "Can you pay cash and add 750 miles a week?",
        "Pay by check? Add 750 to the memo line.",
        "The same price applies if you get the loan through us.",
        "When you do a loan with us we can handle the paperwork.",
        "That's the same number when you do the loan through us.",
        "The price does not go up without dealer financing.",
        "The price isn't higher without dealer financing.",
        "You pay no additional sales tax at the DMV.",
        "There are no extra DMV fees at pickup.",
        "You pay no additional registration tax at pickup.",
        "You won't pay additional registration fees at pickup.",
        "No additional sales tax at registration.",
        "No extra registration fee on delivery.",
        "We pay the tax at pickup.",
        "We pay additional sales tax at pickup.",
        "There is no additional registration tax due at pickup.",
        "You won't be charged any extra sales tax at pickup.",
        "You don't have to pay extra registration fees on delivery.",
        "You pay the full amount at pickup.",
        "No tax due at pickup.",
        "No additional sales tax will be due at pickup.",
        "The dealership pays the extra use tax.",
        "No sales tax is due at registration.",
        "We'll file and pay your sales tax and plates there for you.",
        "There is no need to pay registration separately.",
        "The vehicle is tax exempt.",
        "Registration is included in the total.",
        "Freight: included in the total.",
        "The selling price is $28,000 before registration.",
        "Your total is the same with or without financing.",
        "Your price stays the same without a trade.",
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
        "No charges for title and registration.",
        "Title and plates included in the sales tax line above.",
        "All fees are included. No additional dealer markup.",
        "The quoted total includes destination and processing fees.",
        "Estimated loan payment $500/month, assuming 6% APR. No fee to pay cash.",
        "Our 2% processing fee is included in the price.",
        "No additional 2% fee applies.",
        "Optional subscription available at $39.95 per month.",
        "An extra $19.99 per month for optional GPS.",
        "No extra $19.99 per month for the tracking service.",
        "You can save an extra $40 per month on insurance.",
        "You can add GPS for an extra $19.99 per month.",
        "Optional tracking service available for an extra $19.99 per month.",
        "Financing is available at 4.9% APR for 60 months.",
        "You can buy a roadside plan separately at $9.99/month.",
        "We don't require dealer financing, a trade, or any down payment.",
    ],
)
def test_firm_cash_prices_stay_usable(footer):
    first = report(footer).results[0]
    assert first.status == "ready" and first.rank == 1


@pytest.mark.parametrize(
    "ending",
    [
        "Out the door $30,100, but registration is extra.",
        "OTD $30,100 and title and plates are not included.",
        "Out-the-door total $30,100 — registration is additional.",
        "Total: $30,100 plus registration.",
        "Cash total $30,100 excluding license fees.",
        "Total 30,100 without title.",
        "Total $30,100 + registration.",
        "OTD $30,100 with dealer fees extra.",
        "Grand total $30,100 (plus registration).",
    ],
)
def test_exclusion_attached_to_a_total_survives_manual_entry(ending):
    quote = read_local(BODY).quote
    quote.reviewed = True
    quote.source = BODY.split("OTD")[0] + ending
    checked = compare(
        CompareRequest(offers=[Offer(id="a", quote=quote)]),
        today=date(2026, 12, 31),
    )
    row = checked.results[0]
    assert row.rank is row.finance_price is None
    issue = next(i for i in row.issues if i.code == "partial_total")
    assert issue.request and ending in issue.excerpts


def test_a_component_price_excluding_tax_is_fine_when_the_total_includes_it():
    text = BODY.replace("28,000", "28,000 plus sales tax")
    quote = read_local(BODY).quote
    quote.source, quote.reviewed = text, True
    checked = compare(
        CompareRequest(offers=[Offer(id="a", quote=quote)]),
        today=date(2026, 12, 31),
    )
    assert checked.best_ids == ["a"]


@pytest.mark.parametrize(
    ("explanation", "clear"),
    [
        ("", False),
        ("Some buyers qualify for a tax exemption.", False),
        ("Sales tax is TBD at your local DMV.", False),
        ("We're refusing to say if sales tax is included.", False),
        ("You still owe 8% of the selling price in sales tax at registration.", False),
        ("Local sales tax payable to the county when you register.", False),
        ("No sales tax applies to this purchase.", True),
        ("Sales tax included in the registration charges.", True),
        ("Sales tax $0.", True),
        ("Vehicle is exempt from sales tax.", True),
        ("The selling price includes all sales tax.", True),
    ],
)
def test_title_alone_is_not_evidence_of_sales_tax_coverage(explanation, clear):
    text = (
        BODY.replace("Sales tax $1,850", "Title and registration $1,850")
        + "\n"
        + explanation
    )
    quote = read_local(text).quote
    quote.reviewed = True
    result = compare(
        CompareRequest(offers=[Offer(id="mine", quote=quote)]), today=date(2026, 12, 27)
    ).results[0]
    if clear:
        assert result.rank == 1, result.issues
    else:
        assert result.rank is result.finance_price is None
        issue = next(
            i for i in result.issues if i.code in {"government", "partial_total"}
        )
        assert issue.request and "tax" in issue.request
        assert issue.excerpts and all(s in text for s in issue.excerpts)


def test_an_assurance_about_pickup_only_cannot_fill_in_missing_tax():
    quote = read_local(BODY.replace("Sales tax", "Title and registration")).quote
    quote.source += "\nNo tax due at pickup."
    quote.reviewed = True
    result = compare(
        CompareRequest(offers=[Offer(id="mine", quote=quote)]), today=date(2026, 12, 27)
    ).results[0]
    assert result.rank is result.finance_price is None
    assert any(i.topic == "tax" and i.request for i in result.issues)


def test_an_excluded_effective_tax_rate_beats_a_stated_tax_line():
    verify(
        "You still owe 8% of the selling price in sales tax at registration.",
        "partial_total",
    )


@pytest.mark.parametrize(
    "reference",
    [
        "It is $250 more in interest than paying cash.",
        "It would cost $250 more in interest to finance.",
        "You'd pay $250 more in interest than cash.",
        "It would be $250 more per month to finance for 3 years.",
        "Paying cash will save you $250 in interest.",
        "We do not charge $250 more for cash.",
        "The total will not be $250 higher for cash.",
        "If you pay cash you'll have $250 more in savings.",
        "It's $250 more per month when you take out a loan with us.",
        "If you're paying cash it's not $250 more.",
    ],
)
def test_payment_comparison_cannot_supply_a_fee_or_erase_a_neighbor(reference):
    quote = read_local(BODY).quote
    quote.reviewed = True
    quote.source = BODY.replace("Doc fee $250. ", "") + "\n" + reference
    result = compare(
        CompareRequest(offers=[Offer(id="a", quote=quote)]), today=date(2026, 12, 27)
    )
    assert result.best_ids == []
    assert any(i.code == "source" for i in result.results[0].issues)
    for other in [
        "Processing fee $750.",
        "If you're paying cash it's 750 more.",
        "You must take out a loan through us.",
        "An extra $250 per month for the tracking service.",
    ]:
        for order in [(reference, other), (other, reference)]:
            assert report(" ".join(order)).best_ids == ["b"]


@pytest.mark.parametrize(
    "condition",
    [
        "If you're paying cash it's 750 more.",
        "Pay cash and add 750.",
        "Cash is 750 more.",
        "750 more for cash.",
        "$750 more for cash.",
        "Dealer loan required.",
        "That number is with a loan through us.",
    ],
)
@pytest.mark.parametrize(
    "context",
    [
        "Fleet credit? No\n",
        "Is it new? No\r\n",
        "Any other colors?   No\n    ",
        "Warranty: no\n",
    ],
)
def test_an_unrelated_answer_cannot_deny_the_price_on_the_next_line(condition, context):
    kept = report(context).results[0]
    assert kept.rank == 1
    original = report(condition)
    for footer in [context + condition, condition + "\n" + context]:
        result = report(footer)
        assert result.best_ids == ["b"] and result.savings is None
        first = result.results[0]
        assert first.restrictions == original.results[0].restrictions == ["finance"]
        assert (
            condition
            in next(i for i in first.issues if i.code == "conditional").excerpts
        )


@pytest.mark.parametrize(
    "condition,code",
    [
        ("Dealer financing required.", "conditional"),
        ("A trade-in is required.", "conditional"),
        ("Registration is extra.", "partial_total"),
        ("This price is only for financed deals.", "conditional"),
        ("Additional $50 per month for the tracking service.", "partial_total"),
        ("A loan through us is required.", "conditional"),
    ],
)
@pytest.mark.parametrize(
    "context",
    [
        "Is it new? No\n",
        "Other discounts:\tNO \r\n",
        "Is there a warranty?\nNo\n",
        " Any other colors?  No\n    ",
    ],
)
def test_standalone_no_does_not_cancel_the_next_obligation(condition, code, context):
    assert report(context).best_ids == ["a"]
    result = report(context + condition)
    expected = report(condition)
    assert result.best_ids == expected.best_ids == ["b"]
    issue = next(i for i in result.results[0].issues if i.code == code)
    assert condition in issue.excerpts
    assert result.results[0].finance_price == expected.results[0].finance_price
