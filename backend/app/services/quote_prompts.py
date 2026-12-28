"""Questions to ask before accepting a deposit request or payment pitch.

These observations are for a buyer to verify. They never supply a missing
worksheet amount or affect cash eligibility.
"""

import re
from decimal import Decimal

from app.domain.buyer import PaymentPitch
from app.services.quote_excerpts import DealerText

_DOLLARS = r"\$\s*(?:\d{1,3}(?:,\d{3}){1,2}|\d{1,8})(?:\.\d{1,2})?"
_HOLD = r"(?:deposit|(?:hold|reservation|booking) (?:payment|fee)|hold on (?:your |a |the )?(?:credit )?card)"
_DEPOSIT = re.compile(
    rf"\b{_HOLD}\b|"
    rf"\b(?:put|pay|send|charge) {_DOLLARS} (?:[\w-]+ ){{0,6}}"
    r"(?:lock in|hold|reserve|secure|take (?:the |this |it )?(?:car |vehicle )?off the market)\b",
    re.IGNORECASE,
)
_ASK = re.compile(
    r"\b(?:need|require[ds]?|take|reserve|place|request(?:ing)?|want|accept|send|pay|put down|"
    r"lock in|secure|hold|card|due(?: today| now)|to order|make|must be paid)\b",
    re.IGNORECASE,
)
# Scope refusals to the payment. “No refunds” or “no exceptions” are reasons
# to ask before paying. Neither cancels a request in the same sentence.
_PAID_OR_WAIVED = re.compile(
    rf"\b(?:no (?:obligation to pay )?(?:(?:a|any|refundable) )?{_HOLD}|"
    r"(?:doesn'?t|don'?t|do not|does not|never) (?:need|require|send|pay|request|take|place)|"
    r"not (?:required|needed|necessary)|unnecessary|waived?|received|"
    r"(?:already|previously|was|been|you) (?:paid|sent|made)|"
    r"deducted|returned|refunded|return of|nothing due)\b",
    re.IGNORECASE,
)


def deposit_request(text: str) -> str | None:
    """Cite one specific request. Never infer the amount or refund rights."""
    if not text:
        return None
    source = DealerText(text)
    for match in _DEPOSIT.finditer(source.normal):
        clause = source.excerpt(match)
        context = " ".join(clause.replace("’", "'").split())
        if _ASK.search(context) and not _PAID_OR_WAIVED.search(context):
            return clause
    return None


_PITCH = re.compile(
    rf"(?<![\w$−-])(?P<monthly>{_DOLLARS}) *(?:(?:a |per )month|/ *(?:month|mo)|monthly) *"
    rf"(?:with (?P<before>{_DOLLARS}) down )?"
    r"(?:for|over) (?P<months>[1-9]\d{0,2}) months?\b"
    rf"(?: with (?P<after>{_DOLLARS}) down\b)?",
    re.IGNORECASE,
)
_AMBIGUOUS = re.compile(
    r"\b(?:lease|leasing|rent|subscription|club|membership|protection|insurance|warranty|"
    r"service plan|balloon|except|last|final|first|deferred|introductory|intro|then|variable|"
    r"up to|as low as|from|starting|around|approximately|about|less than|under|"
    r"not|never|no longer|cannot|can'?t|won'?t|couldn'?t|only if|instead of|"
    r"trade|deposit|or|due at|at signing|biweekly|bi-weekly|weekly|cash back|"
    r"cad|eur|gbp|mxn)\b|[€£]",
    re.IGNORECASE,
)
_TERM = re.compile(r"\b\d+ *(?:months?|mos?)\b", re.IGNORECASE)


def _value(token: str) -> Decimal:
    return Decimal(token[1:].strip().replace(",", ""))


def payment_pitch(text: str) -> PaymentPitch | None:
    """Illustrate one short, explicit USD schedule, never solve for a cash price."""
    if not text or "$" not in text or len(text) > 600:
        return None
    source = DealerText(text)
    sentence = source.normal
    match = _PITCH.search(sentence)
    if not match or _AMBIGUOUS.search(sentence):
        return None
    down_text = match["before"] or match["after"]
    if (
        sentence.count("$") != (2 if down_text else 1)
        or len(_TERM.findall(sentence)) != 1
        or len(re.findall(r"\bdown\b", sentence, re.IGNORECASE)) != int(bool(down_text))
    ):
        return None
    monthly = _value(match["monthly"])
    months = int(match["months"])
    down = _value(down_text) if down_text else None
    if not (0 < monthly < 100_000 and months <= 120) or (down and down >= 100_000_000):
        return None
    # Cite exactly the words used for the arithmetic, including line breaks.
    start = source.original_at(match.start())
    stop = source.original_at(match.end() - 1) + 1
    if stop - start > 220:
        return None
    scheduled = monthly * months
    return PaymentPitch(
        evidence=text[start:stop],
        monthly=monthly,
        months=months,
        scheduled=scheduled,
        down=down,
        with_down=scheduled + down if down is not None else None,
    )
