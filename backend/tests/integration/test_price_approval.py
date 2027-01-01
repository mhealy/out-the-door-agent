"""The only price that adds up may still be waiting for a decision."""

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local
from tests.integration.test_included_costs import BASE, DAY, checked_pair, row

PENDING = [
    "The manager must approve the loan application for this price.",
    "The manager must approve the loan application.",
    "Our price depends on manager approval.",
    "Our price depends on approval from my manager.",
    "The deal depends on my sales manager signing off.",
    "This price needs my manager’s sign-off.",
    "My manager needs to sign off on the price.",
    "The dealer must approve the quote.",
    "Price is dependent on my manager approving it.",
    "This price depends upon the GM's final approval.",
    "The quoted price is contingent upon approval by my manager.",
    "My boss still has to sign off on these numbers.",
    "The sales manager has to approve this price.",
    "The dealer will have to approve the cash offer.",
    "My manager has yet to sign off on this offer.",
    "Price subject to my manager’s signoff.",
    "All prices are subject to management sign off.",
    "These figures depend on the owner’s approval.",
    "The total is subject to management approving this deal.",
    "The quote still requires final sign-off.",
    "Final price awaits the dealer’s approval.",
    "I still need my manager to approve the price.",
    "We need our GM to sign off on the deal.",
    "I need approval from my manager on this price.",
    "This price requires approval from our general manager.",
    "The dealer must sign off on the quoted cash price.",
    "I need the dealer's sign-off before I can confirm that price.",
    "Price pending management signoff.",
    "My manager hasn't signed off on the price.",
    "My manager has not approved it.",
    "The sales desk hasn't approved this yet.",
    "My boss hasn’t signed off on that.",
    "Management has not yet signed off.",
    "The GM declined it.",
    "Our manager rejected that.",
    "My manager hasn't approved that price.",
    "Our general manager must still approve the total.",
    "This OTD is pending the manager’s approval.",
    "We can honor the price if my manager approves it.",
    "I can only do this price if management signs off.",
    "If approved by the sales manager, this is our cash price.",
    "The price will stand if my manager signs off.",
]


@pytest.mark.parametrize("clause", PENDING)
def test_check_an_explicit_approval_requirement_before_using_any_figures(clause):
    for s in [BASE + "\n" + clause, clause + "\n" + BASE]:
        for typed in [False, True]:
            r = row(s, typed=typed)
            assert r.rank is r.finance_price is r.budget_remaining is None
            issue = next(i for i in r.issues if i.code == "unconfirmed")
            assert clause in issue.excerpts
            assert "approved" in issue.request


@pytest.mark.parametrize(
    "clause",
    [
        "The price does not depend on manager approval.",
        "This price doesn’t depend on my manager signing off.",
        "No need to get manager approval.",
        "No manager approval required.",
        "The deal isn't contingent on approval by the manager.",
        "This price doesn't require another sign-off.",
        "The dealer has approved the quote.",
        "My manager has now approved it.",
        "Management has not approved this service appointment.",
        "My manager hasn't signed off on that warranty.",
        "Our manager declined a service appointment.",
        "My boss rejected it for the free service appointment.",
        "The bank has not approved it.",
        "If approved, we can do the optional repair on Friday.",
        "We can offer optional financing if approved.",
        "We can do $30,500 OTD. If approved, your bank can send the funds.",
        "We received final approval from the manager.",
        "The manager already signed off on these numbers.",
        "The manager and I approved the price.",
        "The quote has my manager’s sign-off.",
        "These figures have the manager's approval.",
        "This price is approved. The dealer will sign off on the paperwork at pickup.",
        "We just got approval for the price.",
        "No need for anyone to approve this deal.",
        "Our cash price is final. Financing depends on credit approval.",
        "The loan is subject to bank approval.",
        "The warranty depends on manager approval.",
        "The extended warranty needs the manager’s sign-off.",
        "The manager needs to approve your service appointment.",
        "The manager must approve the optional loan application.",
        "My manager must sign off on the loan.",
        "No manager approval is pending.",
        "This deal does not need the manager’s sign-off.",
        "The sales manager signed off on our quote.",
        "We can arrange a test drive if my manager approves it.",
    ],
)
def test_the_decision_must_still_be_open_and_must_concern_the_purchase_price(clause):
    checked_pair(BASE + "\n" + clause)


def test_a_cheaper_conditional_quote_cannot_reappear_after_typing_and_review():
    west = read_local(BASE).quote
    west.reviewed = True
    west.source += "\nThe selling price still needs the manager’s sign-off."
    east = read_local(
        BASE.replace("28,320", "28,820").replace("30,500", "31,000")
    ).quote
    east.reviewed = True
    offers = [
        Offer(id="west", reference="QT-17", quote=west),
        Offer(id="east", reference="QT-17", quote=east),
    ]
    result = compare(
        CompareRequest(offers=offers, budget="31500", require_source=True), today=DAY
    )
    first, second = result.results
    assert first.rank is first.budget_remaining is None
    assert second.rank == 1 and second.budget_remaining == 500


def test_buyer_can_tell_which_decision_is_still_open():
    result = row(BASE + "\nMy manager needs to sign off on the price.")
    issue = next(i for i in result.issues if i.code == "unconfirmed")
    assert "approval" in issue.detail and "declined" not in issue.detail
    assert "approved" in issue.request
