"""Check a claim about the shared car or the OTHER payment option."""

from decimal import Decimal

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from tests.integration.test_simultaneous_prices import (
    BANK,
    DEALER,
    MANAGER,
    TODAY,
    check,
    pair,
)

# Review both worksheets before the extra line (including in a saved
# purchase from an earlier reader). Neither review can overrule the text.
SHARED = [
    "That car has already sold.",
    "P812 is no longer in stock.",
    "It sold this morning.",
    "We took a deposit from another buyer on P812.",
    "Original $28,966 still stands with your bank.",
    "Original $27,966.01 still stands with your own lender.",
    "Previous $27967 still applies with\noutside financing.",
    "Original $27,966 was withdrawn.",
    "We can't honor $27,966.",
    "The $27,966 is no longer valid.",
    "Your bank price is now $29,400.",
    "Cash OTD $29,400.",
    "With your bank it's $29,400.",
    "Price with your own lender: $29,400.",
    "Using outside financing, your total is now $29,400.",
    "The cash price has changed.",
    "The price with your bank went up.",
    "We can’t honor your old cash quote.",
    "We can no longer honour the previous quote.",
    "Ignore the previous quote.",
    "Please disregard our earlier worksheet.",
    "The original offer is withdrawn.",
    "Your old price has expired.",
    "Your previous price no longer applies.",
    "The cash price is no longer available.",
    "Your cash quote is subject to approval.",
    "Your bank price is now $27,966 plus tax.",
    "Original $27,966 still stands with your bank if you trade.",
    "Original $27,966 still stands with your bank. Only if you trade.",
    "Outside financing is no longer available.",
    "This offer supersedes the previous quote.",
    "We can no longer offer financing through your bank.",
    "Previous price: $27,966, now $29,400.",
    "Your cash price is $28,966. Original $27,966 still stands with your bank.",
]


def _purchase(note, *, reviewed=True, written=True):
    one = pair(BANK, DEALER, True)
    two = pair(
        BANK.replace("P812", "P8120")
        .replace("25,920", "26,420")
        .replace("27,966", "28,466"),
        DEALER,
        True,
    )
    one.advertised_price = Decimal(29500)
    one.dealer_option.source += "\n" + note
    one.dealer_option.reviewed = reviewed
    alternative = Offer(id="oak", reference="P8120", quote=two.quote)
    request = CompareRequest(
        offers=[one, alternative], budget="28000", require_source=written
    )
    return CompareRequest.model_validate_json(request.model_dump_json())


@pytest.mark.parametrize("note", SHARED)
@pytest.mark.parametrize(("reviewed", "written"), [(False, False), (True, True)])
def test_a_shared_conflict_cannot_win_or_contribute_any_loan_or_budget(
    note, reviewed, written
):
    purchase = _purchase(note, reviewed=reviewed, written=written)
    snapshot = purchase.model_dump_json()
    report = compare(purchase, today=TODAY)
    assert report.best_ids == ["oak"] and report.savings is None
    row, other = report.results
    assert other.rank == 1 and other.budget_remaining == -466
    assert row.status == "incomplete"
    assert row.rank is row.budget_remaining is row.finance_price is None
    assert not row.finance_review and row.deposit_request is row.payment_pitch is None
    assert row.calculated_total is row.difference is row.written_lines is None
    assert row.delta_from_listing is None
    blocked = next(i for i in row.issues if i.topic == "linked_price")
    assert blocked.code == "unconfirmed" and blocked.request
    # The competing claim belongs in the dealer option, never the outside quote.
    assert not blocked.excerpts
    comparison = row.lender_comparison
    assert comparison.reason == "scope"
    assert (
        comparison.outside_price is comparison.dealer_price is comparison.rate is None
    )
    alert = next(i for i in comparison.dealer_issues if i.topic == "linked_price")
    assert alert.code == "unconfirmed" and alert.request
    assert alert.excerpts and all(span in note for span in alert.excerpts)
    assert all(span in BANK for i in row.issues for span in i.excerpts)
    assert purchase.model_dump_json() == snapshot


@pytest.mark.parametrize(
    "note",
    [
        "This car is reserved for you.",
        "The Civic is sold with a spare.",
        "Your car is available.",
        "Your loan was declined.",
        "Our desk is reviewing these figures.",
        "This price has expired.",
        "This worksheet is no longer good.",
        "Please disregard the previous APR.",
        "We cannot honor the old interest rate.",
        "The old trade-in offer has expired.",
        "We withdrew the old loan.",
        "We have not withdrawn your cash offer.",
        "We never withdrew the previous quote.",
        "We can still honor your old cash quote.",
        "We cannot match a cash offer from another store.",
        "Your bank approved $29,400.",
        "Your bank requires $2,000 down.",
        "Cash down is now $1,000.",
        "The cash rebate is $500.",
        "Your cash selling price is $25,920.",
        "The cash price stays the same.",
        "Cash OTD $27,966.",
        "Your bank price is $27,966.00.",
        "The cash price would be higher.",
        "Original $27,966 still stands with your bank.",
        "Previous $27966 still applies with outside financing.",
    ],
)
def test_an_independent_loan_decision_does_not_disqualify_the_outside_offer(note):
    report = compare(_purchase(note), today=TODAY)
    assert report.best_ids == ["pine"] and report.savings == 500
    row = report.results[0]
    assert row.rank == 1 and row.budget_remaining == 34
    assert row.delta_from_listing == -1534 and not row.issues


def test_reaffirming_the_wrong_amount_blocks_even_an_illustrative_loan():
    good = check(pair()).results[0]
    assert good.lender_comparison.outside_price == 27966
    bad = check(pair(dealer=MANAGER.replace("$27,966", "$27,965"))).results[0]
    assert bad.lender_comparison.outside_price is None
    assert bad.lender_comparison.rate is None
    assert any(i.topic == "linked_price" for i in bad.issues)


def test_an_expired_dealer_rate_cannot_undo_a_transfer_of_the_car():
    request = _purchase("Cash or credit, the car is sold.")
    request.offers[0].dealer_option.expires_on = TODAY.replace(day=17)
    row = compare(request, today=TODAY).results[0]
    assert row.rank is None and row.lender_comparison.outside_price is None
    assert any(i.topic == "linked_price" for i in row.issues)
