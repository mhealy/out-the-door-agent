"""Reconcile a written deposit and balance against the full purchase price."""

import re
from dataclasses import dataclass
from decimal import Decimal
from typing import Literal

from app.domain.buyer import Issue

# A payment toward the car isn't another fee or a discount. Only link
# standalone entries. Never take a monthly payment or a trade payoff.
_CREDIT = (
    r"(?:(?:cash |holding |refundable )?deposit|(?:cash )?down[ -]payment|cash down)"
    r"(?P<paid> received| paid)?"
)
PAYMENT_TIME = r"(?:at|on|upon) (?:delivery|signing|pick[ -]?up)"
BALANCE_DUE = (
    r"(?:(?:amount|cash|total|full payment|(?:remaining )?balance) due|remaining balance)"
    rf"(?: {PAYMENT_TIME})?"
)
_START = r"(?:^|(?<=[.!?;,|])|(?<=\d[ \t][ \t]))[ \t]*+"
_LABEL = rf"(?:(?:less )?{_CREDIT}|(?P<balance>{BALANCE_DUE}))"
_END = r"[ \t]*+(?:[.;!](?=\s|$)|(?=$|[\r\n]))"
# Two cells can also sit side by side. Only treat a comma or spaces
# as a break if another payment label follows.
_NEXT = rf"(?=(?:[ \t]*[,|][ \t]*|[ \t]{{2,}}){_LABEL}\b)"
_BEFORE = re.compile(
    rf"{_START}{_LABEL}(?: is| of| will be)?[ \t]*+[:=]?[ \t]*+\Z",
    re.IGNORECASE | re.MULTILINE,
)
_AFTER = re.compile(rf"[ \t]+{_LABEL}{_END}", re.IGNORECASE)
_ALONE = re.compile(_START + r"\Z", re.MULTILINE)
_CLOSE_CREDIT = re.compile(
    rf"(?P<received> (?:paid|received))?(?:{_END}|{_NEXT})", re.IGNORECASE
)
_CLOSE_BALANCE = re.compile(rf"(?: {PAYMENT_TIME})?(?:{_END}|{_NEXT})", re.IGNORECASE)
# A new line with its own amount can't be a suffix to the OTD.
DOWN_ROW = re.compile(
    r"^[ \t]*\r?\n[ \t]*down[ -]payment[ \t]*+[:=]?[ \t]*+\$?[ \t]*+[0-9][0-9,.]*"
    + _END,
    re.IGNORECASE,
)
ZERO_CONTRIBUTION = re.compile(
    rf"^[ \t]*\r?\n[ \t]*less {_CREDIT}[ \t]*+[:=]?[ \t]*+\$?[ \t]*+0+(?:\.00?)?{_END}",
    re.IGNORECASE,
)


@dataclass(frozen=True, slots=True)
class Payment:
    amount: Decimal
    text: str
    kind: Literal["balance", "receipt", "contribution"]


def payment_row(text: str, token: re.Match[str], amount: Decimal) -> Payment | None:
    start, end = token.span()
    left = max(0, start - 185)
    if row := _BEFORE.search(text, left, start):
        tail = _CLOSE_BALANCE if row["balance"] else _CLOSE_CREDIT
        if not (close := tail.match(text, end)):
            return None
        received = bool(row["paid"] or close.groupdict().get("received"))
        start, end = row.start(), close.end()
    elif (row := _AFTER.match(text, end)) and _ALONE.search(text, left, start):
        end = row.end()
        received = bool(row["paid"])
    else:
        return None
    if end - start > 220:
        return None
    return Payment(
        amount,
        text[start:end].strip(),
        "balance" if row["balance"] else "receipt" if received else "contribution",
    )


def balance_issue(entries: list[Payment], total: Decimal | None) -> Issue | None:
    credits = [p for p in entries if p.kind != "balance"]
    balances = [p for p in entries if p.kind == "balance"]
    if not credits:
        return None
    # A suggestion to put money down isn't itself a receipt.
    if not balances and not any(p.kind == "receipt" and p.amount for p in credits):
        return None
    detail = "Confirm which payments have been credited and what balance remains on the full price."
    if total is not None and len(credits) == len(balances) == 1:
        credit, due = credits[0].amount, balances[0].amount
        if credit + due == total:
            return None
        if credit <= total:
            detail = (
                f"If ${credit:,.2f} is credited against ${total:,.2f}, the balance is "
                f"${total - credit:,.2f}. The dealer lists ${due:,.2f} due."
            )
    return Issue(
        code="price_conflict",
        topic="deposit_basis",
        detail=detail,
        request="What is the full price before any deposit or down payment? Please show each credit and the remaining balance.",
        excerpts=[p.text for p in credits[:2] + balances[:2]][:3],
    )
