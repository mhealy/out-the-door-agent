"""Distinguish the basis of a written tax calculation from the charge.

A rate alone is never a price. Check only the dealer's explicit equation,
without inferring the applicable rate, taxable items or jurisdiction.
"""

import re
from collections.abc import Iterable
from decimal import ROUND_HALF_UP, Decimal

from app.domain.buyer import Issue
from app.domain.registration import STATES
from app.services.quote_context import DOLLAR_NUMBER
from app.services.quote_excerpts import DealerText, excerpt_at

# Labels may identify a rate without proving the rate itself. All users
# of these expressions must recognize the same names. “in” and “or”
# are words unless the dealer used an uppercase postal abbreviation.
TAX_STATE = "(?:" + "|".join(STATES.values()) + "|(?-i:" + "|".join(STATES) + r"))\b"
TAX_RATE = (
    r"(?:(?:your|local|county|state|city|sales tax) rate(?: in [0-9]{5})?|"
    rf"(?:based on (?:the )?)?{TAX_STATE}(?: rate| \d{{1,2}}(?:\.\d{{1,4}})? *%)?)"
)

_MONEY = rf"(?:\$ ?)?{DOLLAR_NUMBER}"
_RATE = r"(?P<rate>\d{1,2}(?:\.\d{1,5})?) ?(?:%|per ?cent)"
_BASE = rf"(?P<base>{_MONEY})"
_EXPRESSIONS = (
    rf"{_RATE} ?(?:of|on|times|[x×]) ?{_BASE}",
    rf"on {_BASE} (?:at|@) {_RATE}",
)
TAX_PREFIX = r"(?:(?:state|local|county|city) )?(?:sales |use )?"
_TAX = rf"(?P<name>{TAX_PREFIX}tax)"
TAX_ONLY = re.compile(_TAX, re.IGNORECASE)
_VALUE = rf"(?P<amount>{_MONEY})"
_GAP = r"(?: ?[:=] ?| \.{2,60} | )"
# Accept a whole, single row and balanced punctuation only. No caveats,
# alternative prices, multi-rate calculations or estimates.
_ROWS = [
    re.compile(pattern, re.IGNORECASE)
    for expression in _EXPRESSIONS
    for pattern in (
        rf"{_TAX}:? (?:at )?{expression}{_GAP}{_VALUE}",
        rf"{_TAX}:? \({expression}\){_GAP}{_VALUE}",
        rf"{_TAX}{_GAP}{_VALUE} \({expression}\)",
    )
]
# Recognize a base even when we can't interpret the whole calculation.
_PARTS = [
    re.compile(rf"(?<![\d.,]){pattern}(?!\d)", re.IGNORECASE)
    for pattern in (
        rf"{_RATE} ?(?:of|on|times|[x×*]) ?(?:the )?(?:first )?(?:USD ?)?{_BASE}",
        rf"{_BASE} ?(?:at |@ ?|[x×*] ?){_RATE}",
    )
]
_TAX_RELATED = re.compile(r"\b(?:tax(?:es|able)?|tavt)\b", re.IGNORECASE)
_ADJACENT = re.compile(r"\b(?:tax(?:es)?|tavt) *(?:at )?[:( ]*$", re.IGNORECASE)
_FOLLOWING = re.compile(r" ?(?:in )?(?:sales )?tax\b", re.IGNORECASE)
_BASIS = re.compile(
    rf"(?:taxable (?:amount|base)|tax base|amount subject to tax)[ \t:=.·]{{1,60}}{_BASE}",
    re.IGNORECASE,
)
TAX_LABEL = re.compile(r"\b(?:tax(?:es)?|tavt|ttl|tt&l)\b", re.IGNORECASE)
_RATE_ONLY = re.compile(
    rf"\b{_TAX}(?: rate)?(?: is| at)?[: ]+[(]?{_RATE}[).]?",
    re.IGNORECASE,
)
_NEXT = re.compile(rf"\n[ \t]*{_MONEY}[ \t\r]*(?:\n|$)")


def _dollars(text: str) -> Decimal:
    return Decimal(text.replace("$", "").replace(",", "").strip())


def _balanced(row: re.Match[str]) -> bool:
    tax = _dollars(row["amount"])
    product = _dollars(row["base"]) * Decimal(row["rate"]) / 100
    return tax > 0 and product.quantize(Decimal(".01"), rounding=ROUND_HALF_UP) == tax


def verified_tax_row(text: str) -> tuple[int, str] | None:
    """Point to the written charge only on a single unambiguous row."""
    if len(text) > 200 or "\n" in text or not _TAX_RELATED.search(text):
        return None
    source = DealerText(text)
    for pattern in _ROWS:
        if row := pattern.fullmatch(source.normal):
            if _balanced(row):
                return source.original_at(row.start("amount")), row["name"]
            break
    return None


def _physical_line(text: str, start: int, end: int) -> tuple[int, str]:
    lower = max(start - 220, 0)
    left = max(lower, text.rfind("\n", lower, start) + 1)
    right = text.find("\n", end, end + 220)
    return left, text[left : right if right >= 0 else end + 220]


def explicit_tax_base(text: str, start: int) -> bool:
    """Only a labeled row, never 'the total is subject to tax'."""
    _, line = _physical_line(text, start, start)
    return bool(_BASIS.fullmatch(line.strip()))


def taxable_amount(text: str) -> str | None:
    for line in text.split("\n"):
        if _BASIS.fullmatch(line.strip()):
            return line.strip()
    return None


def tax_calculations(
    text: str,
) -> tuple[set[int], dict[int, tuple[str, str]], Issue | None]:
    """Return excluded rate/base positions, tax citations and any hold."""
    exclude: set[int] = set()
    charges: dict[int, tuple[str, str]] = {}
    uncertain: list[str] = []
    if not _TAX_RELATED.search(text):
        return exclude, charges, None

    for line in re.finditer(r"[^\n]+", text):
        if not _TAX_RELATED.search(line[0]):
            continue
        if base := _BASIS.fullmatch(line[0].strip()):
            exclude.add(line.start() + line[0].index(base[0]) + base.start("base"))
        elif rate := _RATE_ONLY.fullmatch(line[0].strip()):
            exclude.add(line.start() + line[0].index(rate[0]) + rate.start("rate"))
            # A PDF can put the charge directly below the rate label.
            if len(uncertain) < 3 and not _NEXT.match(text, line.end()):
                uncertain.append(line[0].strip())

    # Match through line wraps to withhold ambiguous calculations, but
    # only accept complete, single physical rows as price evidence.
    source = DealerText(text)
    for pattern in _PARTS:
        for part in pattern.finditer(source.normal):
            start = source.original_at(part.start())
            end = source.original_at(part.end() - 1) + 1
            left, line = _physical_line(text, start, end)
            if not _TAX_RELATED.search(line) and not (
                _ADJACENT.search(
                    source.normal[max(0, part.start() - 70) : part.start()]
                )
                or _FOLLOWING.match(source.normal, part.end())
            ):
                continue
            for name in ("base", "rate"):
                exclude.add(source.original_at(part.start(name)))
            if row := verified_tax_row(line):
                offset, label = row
                charges[left + offset] = label, line.strip()
            elif len(uncertain) < 3:
                uncertain.append(excerpt_at(text, start, end))
    return exclude, charges, _question(uncertain) if uncertain else None


def rate_without_charge(text: str, government: Iterable[str]) -> Issue | None:
    """In prose a rate may explain a charge stated elsewhere in the message."""
    if not _TAX_RELATED.search(text) or any(
        TAX_LABEL.search(name) for name in government
    ):
        return None
    source = DealerText(text)
    if rate := _RATE_ONLY.search(source.normal):
        return _question([source.excerpt(rate)])
    return None


def _question(excerpts: list[str]) -> Issue:
    return Issue(
        code="tax_calculation",
        detail="Check the tax calculation. The rate and amount being taxed don’t establish the tax charge on this quote.",
        request="Please list the taxable amount, the rate and the dollar amount of tax included in the total.",
        excerpts=excerpts,
        topic="tax",
    )
