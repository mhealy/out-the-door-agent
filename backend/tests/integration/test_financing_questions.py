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
