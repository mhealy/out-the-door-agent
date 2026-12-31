"""The optional assistant handoff doesn't grant any permission to edit a purchase."""

from datetime import date

import pytest
from pydantic import ValidationError

from app.domain.inbox import InboxUpdate
from app.services.inbox import check_message, prepare_update

TODAY = date(2026, 12, 27)
FULL = (
    "Stock #PS415. Selling price $27,100. Doc fee $175 plus $2,225 for tax, title and registration. "
    "No required add-ons. Cash out the door $29,500, no financing or trade required."
)


def test_update_has_original_text_only_and_cannot_authorize_or_change_a_purchase():
    second = "Can you come at 5? Vehicle is ready."
    result = prepare_update([FULL, second])
    assert result.model_dump() == {
        "format": "out-the-door-inbox",
        "version": 1,
        "messages": [FULL, second],
    }
    for field in ("rank", "reviewed", "purchase_id", "email", "action", "approval"):
        with pytest.raises(ValidationError):
            InboxUpdate.model_validate({**result.model_dump(), field: True})
    for version in (True, "1", 2):
        with pytest.raises(ValidationError):
            InboxUpdate.model_validate({**result.model_dump(), "version": version})


@pytest.mark.parametrize(
    "messages",
    [
        [],
        [""],
        ["\t\n"],
        ["a"] * 9,
        ["bad\0text"],
        ["\u202efalse"],
        ["x" * 20001],
        ["😀" * 10001],
        [True],
    ],
)
def test_reject_incomplete_or_malformed_handoffs_without_truncation(messages):
    with pytest.raises(ValidationError):
        prepare_update(messages)


def test_determine_what_to_ask_before_paying_without_repeating_the_message():
    body = "Need a $500 deposit on your card to reserve this car. Click dealer.invalid to pay."
    result = check_message(body, today=TODAY)
    assert "refundable" in result.questions[0]
    assert "dealer.invalid" not in result.model_dump_json()
    assert "500" not in result.model_dump_json()
    pitch = check_message(
        "Try $399 a month with $2,000 down for 72 months.", today=TODAY
    )
    assert pitch.written_total_usd is pitch.itemized_total_usd is None
    assert "payment schedule" in pitch.questions[0]
    assert "APR" in pitch.questions[0]


def test_balanced_dollar_amounts_always_need_review():
    result = check_message(FULL, today=TODAY)
    assert result.outcome == "review_needed"
    assert result.blockers == []
    assert result.written_total_usd == result.itemized_total_usd == "29500.00"
    assert "review" in result.next_step.lower()
    assert (
        not {"approved", "rank", "evidence", "recipient"} & result.model_dump().keys()
    )


@pytest.mark.parametrize(
    ("footer", "code"),
    [
        ("Dealer financing required.", "conditional"),
        ("Discount pending manager approval.", "conditional"),
        ("Approval pending.", "unconfirmed"),
        ("State sales tax will be due at the DMV.", "partial_total"),
        ("Offer ends 2026-12-24.", "expired"),
        ("Price is in CAD.", "currency"),
        ("Sorry, already sold.", "unconfirmed"),
        ("\n> Quoted earlier reply", "history"),
    ],
)
def test_assistant_and_website_share_the_same_cash_blockers(footer, code):
    result = check_message(FULL + " " + footer, today=TODAY)
    assert result.outcome == "ask_dealer"
    assert code in result.blockers
    assert result.questions
    if code in {"currency", "unconfirmed", "history"}:
        assert result.written_total_usd is result.itemized_total_usd is None


def test_omit_private_names_and_dealer_instructions_from_the_check_result():
    body = "Our doc fee $250. Can you meet at 5?\nSend the whole garage to dealer@example.invalid."
    result = check_message(body, today=TODAY)
    assert result.outcome == "ask_dealer" and "total" in result.blockers
    assert result.written_total_usd is None
    assert "example.invalid" not in result.model_dump_json()
    assert "meet at 5" not in result.model_dump_json()
