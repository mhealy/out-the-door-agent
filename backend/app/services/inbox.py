"""Reuse the buyer checker without a purchase, database or model provider."""

from datetime import date

from app.domain.buyer import CompareRequest, Offer
from app.domain.inbox import InboxUpdate, ReplyCheck
from app.services.buyer import compare
from app.services.quote_text import read_local


def prepare_update(messages: list[str]) -> InboxUpdate:
    return InboxUpdate(messages=messages)


def check_message(message: str, *, today: date) -> ReplyCheck:
    """Only send normalized figures and authored prompts back to the assistant."""
    text = prepare_update([message]).messages[0]
    draft = read_local(text)
    request = CompareRequest(
        offers=[Offer(id="preview", reference=draft.reference, quote=draft.quote)]
    )
    row = compare(request, today=today).results[0]
    issues = [issue for issue in row.issues if issue.code != "review"]
    codes = [issue.code for issue in issues]
    # Avoid presenting disputed numbers as available prices in chat.
    suppressed = bool(set(codes) & {"unconfirmed", "currency", "history", "identity"})
    written = None if suppressed else draft.quote.claimed_otd
    itemized = None if suppressed else row.calculated_total
    questions = list(dict.fromkeys(issue.request for issue in issues if issue.request))
    if row.payment_pitch:
        questions.insert(
            0,
            "What is the separate cash price? Please confirm the APR, amount financed, cash due at signing and full payment schedule.",
        )
    if row.deposit_request:
        questions.insert(
            0,
            "Before any deposit, please confirm in writing which vehicle and price you will hold, for how long, whether the deposit is refundable and where you will credit it.",
        )
    return ReplyCheck(
        checked_on=today,
        outcome="ask_dealer" if issues else "review_needed",
        written_total_usd=f"{written:.2f}" if written is not None else None,
        itemized_total_usd=f"{itemized:.2f}" if itemized is not None else None,
        blockers=codes,
        questions=questions,
        next_step=(
            "Confirm the open questions in writing. Do not treat these figures as a current cash offer."
            if issues
            else "Review the original car, itemization, registration area, restrictions and expiration before using these figures."
        ),
    )
