"""Identify complete, annotated answers below standalone fee headings.

The usual amount scanner still decides what the buyer can cite. A heading
is satisfied only by using all of these occurrences with the right role.
"""

import re
from dataclasses import dataclass
from typing import Literal

from app.domain.buyer import ChargeKind
from app.services.quote_context import DOLLAR_DIGITS, DOLLAR_NUMBER
from app.services.quote_tax import TAX_RATE

# No signs, estimates, other products, or extra costs inside the note.
# The fee has to be money even when the main reader accepts bare integers.
_CASH = rf"(?:\$[ \t]*{DOLLAR_NUMBER}|{DOLLAR_DIGITS}\.[0-9]{{2}})"
_AMOUNT = re.compile(
    rf"(?:only +)?(?P<amount>{_CASH}),?[ \t]+(?P<note>.+)", re.IGNORECASE
)
_DOC = re.compile(
    r"(?:(?:that(?: is|['’]?s) )?(?:(?:our|the|dealer) )?"
    r"(?P<name>(?:doc(?:ument|umentation|umentary)?|processing|admin(?:istrative)?) fee)|"
    r"for (?:the )?(?:documents|paperwork))"
    r"(?:, (?:same for (?:everyone|every customer)|"
    r"covers (?:the )?(?:contract and )?(?:dmv )?paperwork))?",
    re.IGNORECASE,
)
_RECYCLING = re.compile(
    r"(?:tire|battery|tire (?:and|&) battery)(?: recycling)? fee(?:, recycling)?",
    re.IGNORECASE,
)
_TAX = re.compile(
    rf"(?:{TAX_RATE}|"
    r"goes to (?:the )?(?:state|county|city)(?:,? not us)?)",
    re.IGNORECASE,
)
_DMV = re.compile(
    r"(?:that(?: is|['’]?s) )?(?:the )?(?:dmv|state)(?:,? not us|"
    r" charges this(?:, we just collect it)?)?",
    re.IGNORECASE,
)
_SPLIT = re.compile(
    rf"title(?: is|:) +(?P<title>{_CASH})[.,;] +"
    rf"registration(?: and plates)?(?: is| are|:) +(?P<registration>{_CASH})\.?",
    re.IGNORECASE,
)


@dataclass(frozen=True, slots=True)
class FeeItem:
    heading: int
    kind: Literal["dealer", "government"]
    name: str
    start: int
    end: int


def _note(value: str) -> str:
    value = value.strip().removesuffix(".")
    if (
        value.startswith("(")
        and value.endswith(")")
        or value.startswith("[")
        and value.endswith("]")
    ):
        value = value[1:-1]
    return " ".join(value.split())


def fee_items(text: str, named_tax: set[int]) -> dict[int, FeeItem]:
    """Index by character position, never by amount or order of entry."""
    items = {}
    offset = 0
    lines = text.split("\n")
    for number, raw in enumerate(lines[:-1], 1):
        offset += len(raw) + 1
        heading = raw.strip().casefold()
        if heading not in {"dealer fees:", "sales tax:", "title and registration:"}:
            continue
        line = lines[number]
        if len(line) > 140:
            continue
        body = line.strip()
        start = offset + len(line) - len(line.lstrip())
        end = start + len(body)
        if heading == "title and registration:" and (pair := _SPLIT.fullmatch(body)):
            for group in ("title", "registration"):
                items[start + pair.start(group)] = FeeItem(
                    number, "government", group.capitalize(), start, end
                )
            continue
        amount = _AMOUNT.fullmatch(body)
        if not amount:
            continue
        pos = start + amount.start("amount")
        note = _note(amount["note"])
        if heading == "sales tax:" and (_TAX.fullmatch(note) or pos in named_tax):
            items[pos] = FeeItem(number, "government", "Sales tax", start, end)
        elif heading == "title and registration:" and _DMV.fullmatch(note):
            items[pos] = FeeItem(
                number, "government", "Title and registration", start, end
            )
        elif heading == "dealer fees:" and (item := _DOC.fullmatch(note)):
            name = item["name"] or "Documentation fee"
            items[pos] = FeeItem(number, "dealer", name, start, end)
            # A separately priced recycling fee on the very next row is
            # another charge. No inheritance across blanks or other items.
            if number + 1 < len(lines) and len(lines[number + 1]) <= 140:
                extra = lines[number + 1]
                other = _AMOUNT.fullmatch(extra.strip())
                if other and _RECYCLING.fullmatch(label := _note(other["note"])):
                    at = offset + len(line) + 1 + len(extra) - len(extra.lstrip())
                    items[at + other.start("amount")] = FeeItem(
                        number,
                        "dealer",
                        label.partition(",")[0],
                        at,
                        at + len(extra.strip()),
                    )
    return items


def filled_headings(
    items: dict[int, FeeItem], recorded: dict[int, ChargeKind | None]
) -> set[int]:
    missing = {
        fee.heading for pos, fee in items.items() if recorded.get(pos) != fee.kind
    }
    return {fee.heading for fee in items.values()} - missing
