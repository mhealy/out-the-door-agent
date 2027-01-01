"""A parser warning about a price survives review, saving and later ranking."""

from datetime import date

import pytest

from app.domain.buyer import Charge, CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

BODY = (
    "Selling price $28,000. Doc fee $250. Tax, title and license $1,850. "
    "No add-ons, financing or trade required. OTD $30,100."
)


def written(footer):
    quote = read_local(BODY).quote
    quote.source += "\n" + footer
    quote.reviewed = True
    return quote


def checked(quote):
    return compare(
        CompareRequest(offers=[Offer(id="a", quote=quote)], budget="31000"),
        today=date(2026, 12, 27),
    ).results[0]


@pytest.mark.parametrize(
    "footer",
    [
        "Buyer agrees to purchase our dealer-installed package for $1,495.",
        "Our performance bundle costs $785.",
        "Express checkout $39.95.",
        "Executive processing pack $250.",
        "Protection package $1,250.",
        "Appearance coverage $250.",
        "Envirolok $1,850.",
        "Unaccounted item $30,100.",
        "Gate key $0.01.",
        "Balance booster · $800.",
        "Redwood Essential Plan $250.",
        "$293 Customer Care.",
        "Delivery Plus\n$249",
        "Electronic title service - $895.00",
        "Balance due on pickup for required equipment - $1,495.",
        "Mandatory setup - $995.00.",
        "Dealer-installed navigation - $1,295.00.",
        "Transport to your ZIP - $795.00.",
        "Title transfer - $135.00.",
        "State tax surcharge - $880.00 billed separately.",
        "New tires - $895 (required to purchase).",
        "Additional charge for Cashier’s Check - $600.",
        "Non-optional dealership charge - $1,495.",
        "Dealership closing cost - $899.00 additional.",
        "Extra state charge - $1,000.",
        "Mandatory shipping – $1,495.00",
        "Delivery Plus –$1,495.00",
        "Priority order — $120",
        "Premium plan - 1,299.00",
    ],
)
def test_omitted_price_is_a_question_even_when_the_worksheet_balances(footer):
    quote = written(footer)
    row = checked(quote)
    assert row.rank is row.budget_remaining is row.finance_price is None
    assert row.difference == 0
    issue = next(i for i in row.issues if i.code == "unassigned")
    assert issue.excerpts == [footer] and "$" in issue.detail
    assert issue.request and footer not in issue.request
    quote.source += "\nDealer financing required."
    row = checked(quote)
    assert row.finance_price is None and row.rank is None
    auto = read_local(quote.source).quote
    auto.reviewed = True
    assert checked(auto).finance_price is None


def test_unrecognized_text_is_a_reader_limit_even_when_the_page_shows_the_price():
    source = (
        "Stock TB7201\nSeling price 29,000.00\nDoc fee 246.00\n"
        "Title 40.00\nSales tax 1,670.75\nRegistration 115.25\n"
        "Out the door 31,072.00\nNo required add-ons, financing or trade required."
    )
    quote = read_local(source).quote
    quote.reviewed = True
    result = checked(quote)
    assert result.rank is result.budget_remaining is result.difference is None
    issue = next(i for i in result.issues if i.code == "unassigned")
    assert issue.excerpts == ["Seling price 29,000.00"]
    assert "We couldn’t match $29,000.00 to a price or item" in issue.detail
    assert "leaves out" not in issue.detail and "difference" not in issue.detail
    assert issue.request and "29,000" not in issue.request


def test_recognized_fee_has_the_specific_fee_warning_instead():
    q = written("Additional processing $250.")
    row = checked(q)
    assert row.rank is None and [issue.code for issue in row.issues] == ["source"]
    assert row.issues[0].excerpts == ["Additional processing $250."]


@pytest.mark.parametrize(
    "delivery",
    [
        "Optional home delivery is $995 if you need it.",
        "Transport to your home (optional) - $995.00.",
        "Optional delivery - $995.00.",
    ],
)
def test_optional_shipping_is_labeled_and_does_not_inflate_the_price(delivery):
    draft = read_local(BODY + "\n" + delivery)
    assert draft.quote.charges[-1].kind == "optional"
    assert draft.quote.charges[-1].amount == 995
    assert "$995" in draft.evidence["charges.2"]
    draft.quote.reviewed = True
    result = checked(draft.quote)
    assert result.rank == 1 and result.calculated_total == 30100
    assert result.subtotals.optional == 995


def test_an_unknown_signed_amount_cannot_support_an_unrelated_written_total():
    quote = written("")
    quote.source = BODY.replace("OTD $30,100.", "Transport - $30,100.")
    assert "claimed_otd" not in checked(quote).evidence


def test_buyer_can_identify_an_unlabeled_amount_once_and_only_once():
    q = written("Roof rail $550.")
    q.addons = "listed"
    q.claimed_otd = 30650
    q.source = q.source.replace("30,100", "30,650").replace(
        "No add-ons, financing", "No financing"
    )
    q.charges.append(Charge(name="Roof rail", amount="550", kind="addon"))
    assert checked(q).rank == 1
    q.source += "\nVIP: $550."
    row = checked(q)
    assert row.rank is None
    assert next(i for i in row.issues if i.code == "unassigned").excerpts == [
        "VIP: $550."
    ]
    q.charges.append(Charge(name="VIP", amount="550", kind="optional"))
    assert checked(q).rank == 1


def test_omitted_product_with_no_written_status_needs_an_explicit_choice():
    q = written("Wheel locks $499.")
    assert not checked(q).rank
    q.charges.append(Charge(name="Wheel locks", amount="499", kind="optional"))
    assert checked(q).rank == 1


@pytest.mark.parametrize(
    "footer",
    [
        "MSRP $32,300.",
        "Optional warranty $1,895.",
        "Deposit $500.",
        "$1,000 down.",
        "No vehicle prep charge. Fuel $0.",
        "Our estimate is $550/mo for 60 months.",
        "Monthly payment $425 for 72 months.",
        "Trade allowance $1,200, for information only.",
        "Sales rep code 12345. Postal code 34567.",
        "Prepared 12/11/2026. Stock #10468.",
        "Your balance after your $2,000 down payment will be $28,100.",
        "Estimated payment after a $5,000 trade-in $399.",
        "Additional $250 employee discount is available separately.",
        "Optional cargo mat $199, sold separately.",
        "Optional home delivery is $995 if you need it.",
        "Transport to your home (optional) - $895.00.",
        "Clear shield $800 waived.",
        "Value of trade $2,800, separate from the quote.",
        "OTD total $30,100.",
        "Doc fee $250.",
        "Your amount financed will be $28,100.",
    ],
)
def test_separate_figures_or_recaps_do_not_manufacture_an_obligation(footer):
    assert checked(written(footer)).rank == 1


@pytest.mark.parametrize(
    "unrelated",
    [
        "You asked me to target $30,100.",
        "Outstanding loan amount $30,100.",
        "Our starting bid $30,100.",
        "Kelley Blue Book value $30,100.",
        "Your target of $30,100 is a little low.",
        "Trade payoff $30,100.",
        "Insurance value $30,100.",
        "Sticker $30,100.",
    ],
)
def test_bare_amount_fallback_never_promotes_a_known_non_offer_number(unrelated):
    q = written("")
    q.source = BODY.replace("OTD $30,100.", unrelated)
    row = checked(q)
    assert row.rank is None and "claimed_otd" not in row.evidence


@pytest.mark.parametrize(
    "fact",
    [
        "Offer expires 12/31/2027.",
        "Prepared December 20, 2027.",
        "Model year 2027.",
        "2027 Honda Civic.",
        "Vehicle mileage 2027.",
        "Stock: 2027.",
        "Reference number 2027.",
        "You may call 555-019-2027.",
    ],
)
def test_dates_ids_and_phone_numbers_cannot_supply_a_missing_price(fact):
    q = written(fact)
    q.charges[0].amount = 2027
    q.claimed_otd = 31877
    q.source = q.source.replace("Doc fee $250.", "").replace("30,100", "31,877")
    row = checked(q)
    assert row.rank is None and "charges.0" not in row.evidence
