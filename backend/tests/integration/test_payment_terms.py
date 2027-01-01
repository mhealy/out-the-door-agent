"""A past decision cannot turn a conditional payment method into a cash price."""

from datetime import date

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

TODAY = date(2027, 1, 1)
BODY = (
    "Stock P812. Selling price $25,920. Doc fee $699. "
    "Tax, title and registration $1,347. OTD $27,966. No required add-ons."
)
CASH = "No trade or dealer financing required."
LOAN = "Dealer financing required."
OTHER = (
    BODY.replace("P812", "P813").replace("25,920", "26,420").replace("27,966", "28,466")
)


def compare_saved(text, *, checked=True, entered=None):
    lower = read_local(text).quote
    lower.reviewed = checked
    if entered:
        lower.terms = entered
    higher = read_local(OTHER + " " + CASH).quote
    higher.reviewed = True
    request = CompareRequest(
        offers=[Offer(id="west", quote=lower), Offer(id="east", quote=higher)],
        require_source=True,
        budget="28000",
    )
    report = compare(
        CompareRequest.model_validate_json(request.model_dump_json()), today=TODAY
    )
    assert report.results[1].budget_remaining == -466
    return report, report.results[0]


def assert_held(report, row):
    assert report.best_ids == ["east"] and report.savings is None
    assert row.rank is row.budget_remaining is row.finance_price is None
    assert not row.finance_review


UNSPECIFIED = [
    "This price is for a financed purchase only.",
    "The offer is only for a financed deal.",
    "Price available on a financed transaction only.",
    "This is a finance-only offer.",
    "This is a finance only price.",
    "This is a financing-only deal.",
    "This is a financed offer only.",
    "Financing-only price.",
    "Financing only price.",
    "This is a finance-only price for the vehicle.",
    "This offer is finance-only.",
    "Financed buyers only.",
    "Financed purchase only.",
    "This is only for buyers who finance.",
    "This is only for financed buyers.",
    "Price assumes you finance.",
    "Financing is needed for this price.",
    "Financing is now needed for this price.",
    "Financing is now required.",
    "Financing is no longer optional.",
    "Financing now mandatory.",
    "Offer requires financing, any bank is fine.",
]

INCREASES = [
    "The cash price would be higher.",
    "The cash price is higher.",
    "The cash price will be higher.",
    "Paying cash would increase the total.",
    "If you pay cash, the total would go up.",
    "With outside financing, the total will go up.",
    "The total goes up if you bring your own financing.",
    "If you bring your own financing, the total is higher.",
    "It costs more with your bank.",
    "The price goes up if you finance through your own bank.",
    "The total is higher if you use your own lender.",
    "Cash OTD is $500 higher.",
    "Paying cash adds $500.",
    "The cash price would be $500 more.",
    "Cash buyers would pay an extra $500.",
    "The total would be higher with your own financing.",
    "You pay more if you bring your own financing.",
    "Using a credit union costs more.",
    "The price is higher if you use an outside lender.",
    "Paying cash increases the price.",
    "Cash buyers will pay extra.",
    "With your credit union, the price goes up.",
    "Outside financing raises the price.",
    "The price is higher for cash buyers.",
    "Without dealer financing, the price would be higher.",
]


@pytest.mark.parametrize("sentence", UNSPECIFIED + INCREASES)
def test_an_unspecified_lender_or_increase_never_sets_a_price(sentence):
    for initial, entered, checked in (
        ("", None, False),
        (CASH, "cash", True),
        (LOAN, "finance", True),
    ):
        report, row = compare_saved(
            f"{BODY} {initial}\n{sentence}", checked=checked, entered=entered
        )
        assert_held(report, row)
        issue = next(i for i in row.issues if i.code == "conditional")
        assert sentence in issue.excerpts and "cash" in issue.request.lower()
        if sentence in UNSPECIFIED:
            assert issue.topic == "lender" and "lender" in issue.request
            if initial != LOAN:
                assert (
                    row.restrictions == ["other"]
                    and "dealer financing" not in issue.detail
                )
        else:
            assert issue.topic == "lender"
            assert "increase" in issue.detail and "surcharge" in issue.request
            assert "own lender" in issue.request


@pytest.mark.parametrize(
    "sentence",
    [
        "Dealer financing is necessary for this price.",
        "Dealer financing is needed for this price.",
        "Dealer financing needed.",
        "In-house financing is needed.",
        "Financing with us is necessary.",
        "Requires a loan from our dealership.",
        "You need to finance through us.",
    ],
)
def test_a_specific_dealer_requirement_only_allows_separate_loan_review(sentence):
    text = BODY + "\n" + sentence
    for reviewed in (False, True):
        report, row = compare_saved(text, checked=reviewed, entered="cash")
        assert report.best_ids == ["east"] and report.savings is None
        assert row.rank is row.budget_remaining is None
        assert row.restrictions == ["finance"]
        assert (row.finance_price == 27966) is reviewed
        assert row.finance_review is not reviewed
        issue = next(i for i in row.issues if i.code == "conditional")
        assert issue.excerpts == [sentence]


@pytest.mark.parametrize(
    "sentence",
    [
        "The price is before any trade-in credit.",
        "Your total is before your trade-in credit.",
        "The price is before trade-in credit.",
        "A trade-in credit is optional.",
        "No trade-in credit has been applied.",
        "Your trade-in credit is not included.",
        "We did not deduct your trade-in credit.",
        "We have not subtracted your trade-in credit.",
        "We have not deducted your deposit.",
        "You can ask for a separate trade appraisal.",
        "This total does not include a trade-in credit.",
        "You could apply any trade credit afterwards.",
        "The same price applies for financed and cash purchases.",
        "This price is good for cash or a financed purchase.",
        "A higher loan rate could cost more.",
        "Outside financing does not increase this price.",
        "The cash price is not higher.",
        "Price does not increase for cash buyers.",
        "No higher price for using an outside lender.",
        "Our loan may cost more with your bank handling the paperwork.",
        "Cash buyers will not pay extra.",
        "The cash price is the same with outside financing.",
        "It's not a finance-only offer.",
        "The cash price wouldn't be higher.",
        "Price will not increase with your own financing.",
        "We can also show you a finance-only price if you like.",
        "We can also show you a\nfinance-only price if you like.",
        "Your own lender is fine, the price stays the same.",
        "Price is the same for cash customers and financed buyers.",
        "Dealer financing isn't necessary.",
        "Dealer financing is not necessary.",
        "Dealer financing isn't needed for this price.",
        "This is not a financing-only deal.",
    ],
)
def test_a_choice_without_a_condition_still_compares(sentence):
    report, row = compare_saved(f"{BODY} {CASH}\n{sentence}")
    assert row.rank == 1 and row.budget_remaining == 34
    assert report.best_ids == ["west"] and report.savings == 500
    assert not row.issues


@pytest.mark.parametrize(
    "sentence",
    [
        "The price is after applying your trade-in credit.",
        "Fees shown are after applying your trade-in credit.",
        "This price includes your trade credit.",
        "This is after a $2,000 cash down payment.",
        "The price includes a $2,000 trade-in credit.",
        "A trade-in credit was already subtracted.",
        "We have deducted your trade allowance.",
        "We have deducted your trade-in credit.",
        "We subtracted your $2,000 trade-in credit.",
        "We subtracted your deposit.",
        "Your trade-in credit is included in this total.",
    ],
)
def test_price_after_a_contribution_cannot_use_an_unrelated_gross_control(sentence):
    for initial in (CASH, LOAN):
        report, row = compare_saved(
            f"{BODY} {initial}\nThe estimate was before trade-in credit.\n{sentence}"
        )
        assert_held(report, row)
        issue = next(i for i in row.issues if i.code == "partial_total")
        assert sentence in issue.excerpts and issue.request


def test_a_gross_price_can_still_require_a_trade():
    report, row = compare_saved(
        f"{BODY} {CASH}\nThe price is before any trade-in credit. A trade-in is required."
    )
    assert_held(report, row)
    assert row.restrictions == ["trade"]
    issue = next(i for i in row.issues if i.code == "conditional")
    assert issue.excerpts == ["A trade-in is required."]


@pytest.mark.parametrize(
    "line",
    [
        "The price goes up without a trade-in.",
        "Without a trade the total would go up.",
    ],
)
def test_a_higher_price_without_a_trade_also_needs_a_gross_price(line):
    report, row = compare_saved(BODY + " " + CASH + "\n" + line)
    assert_held(report, row)
    item = next(i for i in row.issues if i.code == "conditional")
    assert item.topic == "trade_basis" and "before my trade" in item.request
    assert item.excerpts == [line]


@pytest.mark.parametrize(
    "sentence",
    [
        "Finance-only offer.",
        "Financing only price",
        "This is a finance only price.",
        "This offer is finance-only.",
        "This is a financed offer only.",
        "Financed buyers only.",
        "This is only for buyers who finance.",
    ],
)
@pytest.mark.parametrize("separator", ["\n", "\r\n* ", "\n• "])
def test_a_finance_only_line_does_not_need_terminal_punctuation(sentence, separator):
    text = BODY + " " + CASH.rstrip(".") + separator + sentence
    report, row = compare_saved(text, entered="cash")
    assert_held(report, row)
    assert row.restrictions == ["other"]
    item = next(i for i in row.issues if i.code == "conditional")
    assert item.topic == "lender" and any(
        sentence in excerpt for excerpt in item.excerpts
    )


@pytest.mark.parametrize(
    "line",
    [
        "The price is before any trade-in credit",
        "A trade-in credit is optional",
        "You could apply any trade credit afterwards",
    ],
)
def test_a_pre_trade_heading_stops_at_the_next_line_without_clearing_an_offset(line):
    text = f"{line}\n{BODY} {CASH}"
    report, row = compare_saved(text)
    assert not row.issues and report.best_ids == ["west"] and report.savings == 500
    report, row = compare_saved(text + "\nWe deducted your trade-in credit.")
    assert_held(report, row)
    item = next(i for i in row.issues if i.code == "partial_total")
    assert item.excerpts == ["We deducted your trade-in credit."]


@pytest.mark.parametrize(
    "heading",
    [
        "Finance price",
        "Financing price",
        "Financed total:",
        "Loan price",
        "Our finance quote",
        "With a loan",
    ],
)
@pytest.mark.parametrize(
    "line",
    [
        "TOTAL OUT THE DOOR (cash) ........ $27,966.00",
        "$27,966 total OTD",
        "OTD $27,966",
    ],
)
def test_a_price_under_a_loan_heading_is_not_a_verified_cash_offer(heading, line):
    text = (
        BODY.replace("OTD $27,966.", "\n" + heading + "\n" + line + "\n") + " " + CASH
    )
    report, result = compare_saved(text, entered="cash")
    assert_held(report, result)
    assert result.finance_price is None
    item = next(i for i in result.issues if i.code == "conditional")
    assert item.topic == "lender"
    assert any(heading.rstrip(":") in line for line in item.excerpts)


@pytest.mark.parametrize(
    "optional",
    [
        "A separate finance quote is available.",
        "Our finance price is the same as cash.",
        "We can send a loan price on request.",
        "With a loan you can choose monthly payments.",
    ],
)
def test_a_separate_loan_option_is_not_a_heading_for_the_written_cash_total(optional):
    report, result = compare_saved(optional + "\n" + BODY + " " + CASH)
    assert result.rank == 1 and report.savings == 500
