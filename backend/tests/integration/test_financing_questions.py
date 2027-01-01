"""A question about using the dealer's lender is not a financing offer."""

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local
from tests.integration.test_request_answers import CASH, DAY, FIELD, SHEET, comparison

ASK = "Dealer financing required?"
NO = ASK + " No."
YES = ASK + " Yes."


def verify_no_loan(text: str):
    for typed in (True, False):
        row = comparison(text, typed=typed).results[0]
        assert row.rank is row.finance_price is row.budget_remaining is None
        assert not row.finance_review
    draft = read_local(text).quote
    row = compare(
        CompareRequest(offers=[Offer(id="west", quote=draft)]), today=DAY
    ).results[0]
    assert row.finance_price is None and not row.finance_review
    return next(i for i in row.issues if i.code == "conditional")


@pytest.mark.parametrize(
    "question",
    [
        ASK,
        "Is dealer financing required?",
        "Is financing with us required?",
        ASK + " Not sure.",
        ASK + " Maybe.",
        ASK + " Yes?",
        ASK + " Yes if you qualify.",
        ASK + " No?",
        ASK + " I can check.",
        ASK + "\nTrade-in required? No.",
        "Financing required (yes or no):",
        "Financing needed? TBD",
        "Dealer financing required:",
        "Dealer financing required: Yes or no?",
    ],
)
def test_an_unanswered_loan_question_is_not_a_finance_offer(question):
    issue = verify_no_loan(SHEET + question)
    assert issue.excerpts


@pytest.mark.parametrize("separator", [" ", "\n", "\r\n", "\n\n"])
@pytest.mark.parametrize(
    "denial, requirement",
    [
        (NO, YES),
        (NO, "Dealer financing is required."),
        ("Is financing required? No.", "Must finance with us."),
        (FIELD + "No.", "You must use our bank."),
        (CASH, YES),
        ("No financing required.", YES),
        (NO, "Dealer financing only."),
    ],
)
@pytest.mark.parametrize("reverse", [False, True])
def test_direct_answers_conflict_even_within_a_paragraph(
    denial, requirement, separator, reverse
):
    sentences = [denial, requirement]
    if reverse:
        sentences.reverse()
    text = SHEET + separator.join(sentences)
    issue = verify_no_loan(text)
    assert "conflicting" in issue.detail
    for phrase in sentences:
        assert any(phrase in q and q in text for q in issue.excerpts), issue.excerpts


@pytest.mark.parametrize(
    "answer",
    [
        YES,
        "Is dealer financing required? Yes.",
        ASK + "\nYes.",
        "Dealer financing required: Yes.",
    ],
)
def test_only_a_clear_single_loan_answer_can_supply_the_finance_price(answer):
    first = comparison(SHEET + answer, typed=False).results[0]
    assert first.rank is None
    assert first.finance_price == 30500
    quote = read_local(SHEET + answer).quote
    pending = compare(
        CompareRequest(offers=[Offer(id="west", quote=quote)]), today=DAY
    ).results[0]
    assert pending.finance_review and pending.finance_price is None


@pytest.mark.parametrize("separator", [" ", "\n", "\n\n"])
@pytest.mark.parametrize("reverse", [False, True])
@pytest.mark.parametrize(
    "changed",
    [
        "Price now requires dealer financing.",
        "Dealer financing is now required.",
        "Dealer financing now mandatory.",
        "Now dealer financing is required.",
        "In-house financing is no longer optional.",
        "Dealer financing is required now.",
        "You now have to use our lender.",
        "The price is now only available with dealer financing.",
    ],
)
def test_a_reversal_cannot_turn_a_cash_offer_into_a_verified_loan(
    changed, reverse, separator
):
    clauses = [CASH, changed]
    if reverse:
        clauses.reverse()
    text = SHEET + separator.join(clauses)
    issue = verify_no_loan(text)
    assert "conflicting" in issue.detail
    for clause in clauses:
        assert any(clause in line and line in text for line in issue.excerpts)


@pytest.mark.parametrize(
    "change",
    [
        "Dealer financing is now required.",
        "Dealer financing is now needed.",
        "Dealer financing is no longer optional.",
        "Dealer financing now mandatory.",
    ],
)
def test_an_unambiguous_new_financing_requirement_is_loan_only(change):
    row = comparison(SHEET + change, typed=False).results[0]
    assert row.rank is row.budget_remaining is None
    assert row.finance_price == 30500


@pytest.mark.parametrize(
    "change",
    [
        "Trade now required.",
        "A trade is now necessary.",
        "A trade-in is now mandatory.",
        "A trade is no longer optional.",
    ],
)
def test_a_new_trade_requirement_also_preserves_the_hold(change):
    issue = verify_no_loan(SHEET + CASH + " " + change)
    assert any(change in excerpt for excerpt in issue.excerpts)


@pytest.mark.parametrize(
    "plain",
    [
        "Dealer financing is not required now.",
        "No dealer financing is now required.",
        "No trade-in is now required.",
        "Dealer financing is no longer required.",
        "A trade-in is now optional.",
        "We can send your loan options now.",
        "Now available. Please confirm your ZIP.",
    ],
)
def test_a_non_requirement_does_not_become_a_new_loan(plain):
    for typed in (False, True):
        row = comparison(SHEET + CASH + " " + plain, typed=typed).results[0]
        assert row.rank == 1
        assert row.finance_price is None


@pytest.mark.parametrize(
    "changed",
    [
        "Dealer financing is no longer required.",
        "Dealer financing is now optional.",
        "We no longer require dealer financing.",
    ],
)
def test_a_relaxed_requirement_also_needs_a_current_price(changed):
    issue = verify_no_loan(SHEET + "Dealer financing required. " + changed)
    assert "conflicting" in issue.detail


@pytest.mark.parametrize(
    "question",
    ["Dealer financing now required?", "In-house financing is now required?"],
)
def test_a_question_about_a_change_is_not_a_verified_loan(question):
    verify_no_loan(SHEET + question)


@pytest.mark.parametrize(
    "answer",
    [
        "We may no longer require dealer financing.",
        "We're hoping dealer financing is now optional.",
        "We no longer require dealer financing?",
        "Dealer financing is no longer required?",
        "We no longer require dealer financing unless you live outside the county.",
        "Dealer financing is now optional.\nOnly for local buyers.",
        "A trade-in is now optional if you qualify.",
        "We may no longer require a trade.",
    ],
)
def test_a_tentative_change_cannot_establish_either_price(answer):
    non_conflicting = (
        "No dealer financing required. "
        if "trade" in answer
        else "No trade-in required. "
    )
    issue = verify_no_loan(SHEET + non_conflicting + answer)
    assert any(
        excerpt in answer or answer.splitlines()[0] in excerpt
        for excerpt in issue.excerpts
    )


@pytest.mark.parametrize(
    "answer",
    [
        "We no longer require dealer financing. No trade-in required.",
        "A trade-in is now optional. Dealer financing is no longer mandatory.",
        "Dealer financing is now optional. We no longer require a trade-in.",
    ],
)
def test_a_complete_answer_can_relax_both_terms(answer):
    row = comparison(SHEET + answer, typed=False).results[0]
    assert row.rank == 1 and row.finance_price is None
