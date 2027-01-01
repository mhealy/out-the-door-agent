"""Reconcile a written deposit and balance against the full purchase price."""

import re
from dataclasses import dataclass
from decimal import Decimal
from typing import Literal

from app.domain.buyer import Issue
from app.services.quote_context import DOLLAR_NUMBER
from app.services.quote_excerpts import DealerText

# A payment toward the car isn't another fee or a discount. Only link
# standalone entries. Never take a monthly payment or a trade payoff.
_CREDIT = (
    r"(?:(?:cash |holding |refundable )?deposit|(?:cash )?down[ -]payment|cash down)"
    r"(?P<paid> received| paid)?"
)
PAYMENT_TIME = r"(?:today|(?:at|on|upon) (?:delivery|signing|pick[ -]?up))"
# A payee can occupy the last word before a balance, where the ordinary
# fee reader would otherwise see "dealer". Keep the full label together.
_SELLER_DUE = r"(?:due|payable|owed) (?:to (?:the )?)?(?:dealer(?:ship)?|seller)"
_BALANCE = r"(?:(?:total )?amount|cash|total|full payment|(?:remaining )?balance)"
BALANCE_DUE = (
    rf"(?:(?:the|your|our) )?(?:(?:{_BALANCE} )?{_SELLER_DUE}|"
    rf"{_BALANCE} due|due {PAYMENT_TIME}|remaining balance)(?: {PAYMENT_TIME})?"
)
# A payment phrase inside a cost row ("Doc fee, amount due $500") can
# neither absorb that cost nor serve as a fee label in its own right.
UNMATCHED_BALANCE = re.compile(
    rf"\b(?<!loan )(?<!trade ){BALANCE_DUE}(?: is| of| will be)? *[:=-]?$",
    re.IGNORECASE,
)
_CELL = r"(?:\d|\d paid|\d received)"
_START = (
    r"(?:^|(?<=[.!?;,|])|(?<=\d[ \t][ \t])|"
    r"(?<=\d paid[ \t][ \t])|(?<=\d received[ \t][ \t]))[ \t]*+"
)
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
_ALONE = re.compile(_START + r"\Z", re.IGNORECASE | re.MULTILINE)
_CLOSE_CREDIT = re.compile(
    rf"(?P<received> (?:paid|received))?(?:{_END}|{_NEXT})", re.IGNORECASE
)
_CLOSE_BALANCE = re.compile(
    rf"(?: {PAYMENT_TIME})?(?: after (?:the|your) deposit| thanks| per agreement|"
    r" to the store| includ(?:es|ing) (?:our |the )?(?:tax(?:es)?|title|fees?|registration))?"
    rf"(?:{_END}|{_NEXT})",
    re.IGNORECASE,
)
# A comma or pipe between cells can also separate a fee from its amount.
# Accept a new payment only after the previous cell has a value of its own.
_PRICED = re.compile(rf"{_CELL}[ \t]*[,|]$", re.IGNORECASE)
# Only an isolated pair can disambiguate "after the deposit" from an
# already reduced OTD. The regular payment check still reconciles the sum.
_MONEY = rf"[ \t]*+[:=]?[ \t]*+\$?[ \t]*+{DOLLAR_NUMBER}"
_RECEIPT_PAIR = re.compile(
    rf"^[ \t]*{_CREDIT}{_MONEY}[ \t]*[.;]?[ \t]*\r?\n"
    rf"[ \t]*{BALANCE_DUE}(?: is| of| will be)?{_MONEY} "
    r"after (?:the|your) deposit(?=[ \t]*[.;]?[ \t]*\r?$)",
    re.MULTILINE | re.IGNORECASE,
)
# A line break in extracted text may sit inside one charge. Check the
# adjacent fragments without swallowing the next, separately priced row.
_COST = (
    r"(?:(?:dealer|processing|handling|installation|doc|registration|inspection|"
    r"sales|service|delivery|destination) )?(?:fee|charge|equipment|tax|"
    r"delivery|destination|registration|installation|surcharge)"
)
_ADJECTIVE = r"(?:mandatory|required|additional|extra|unpaid)"
_COST_BEFORE = re.compile(
    rf"(?:^|[.!?;\r\n]) *(?:amount due for )?(?:{_ADJECTIVE} )?{_COST}"
    r"(?: #?\d)? *[.,:|;-]?\s*$",
    re.IGNORECASE,
)
_COST_AFTER = re.compile(
    rf"\s*+(?!{_ADJECTIVE} {_COST}{_MONEY}{_END})"
    r"(?:(?:this(?: amount)?|that|it) (?:is|will be) )?"
    r"(?:(?:paid|payable) separately|extra|additional|in addition to|on top of|"
    rf"not included|(?:for )?(?:the )?{_ADJECTIVE} {_COST})\b",
    re.IGNORECASE,
)
BALANCE_AFTER = re.compile(rf"^{BALANCE_DUE}\b", re.IGNORECASE)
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


def balance_annotation(source: DealerText, match: re.Match[str]) -> bool:
    if not match[0].lower().startswith("after "):
        return False
    end = source.original_at(match.end() - 1) + 1
    start = source.original.rfind("\n", max(0, end - 185), end)
    if start < 0:
        return False
    line = source.original.rfind("\n", max(0, end - 185), start) + 1
    pair = _RECEIPT_PAIR.match(source.original, line) if end - line <= 185 else None
    return bool(pair and pair.end() == end)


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
    before = text[left:start].rstrip(" \t")
    if before.endswith((",", "|")) and not _PRICED.search(before):
        return None
    if row["balance"] and (
        _COST_BEFORE.search(before) or _COST_AFTER.match(text, end, end + 120)
    ):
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
