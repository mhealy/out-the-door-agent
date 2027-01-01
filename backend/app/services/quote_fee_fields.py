"""Identify complete answers below standalone form headings.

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
# Same-line answers require a repeat of the previous field. Leave all
# following sentences in the source for the usual checks.
_REPEATED = re.compile(
    rf"(?P<field>[\w -]+)\?[ \t]+(?P<amount>\$[ \t]*{DOLLAR_NUMBER})"
    r"(?:\.(?:[ \t]+[A-Za-z].*)?)?",
    re.IGNORECASE,
)
_FEES = {"dealer fees:", "sales tax:", "title and registration:"}
_FIELDS = _FEES | {"selling price:", "cash out-the-door total:"}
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


# A single question (or a proposed dollar amount with a question mark)
# cannot supply a worksheet field. This format is a dealer returning an
# itemized list of answers, one firm dollar amount per question.
_REPLY = re.compile(
    r"\b(?:(?:here are (?:our |my |the )?|our |my )answers|"
    r"(?:answer(?:ing)?|take|address) your questions|answers? below)\b",
    re.IGNORECASE,
)
_FIELD = re.compile(
    r"(?:(?:what|how much) is the (?P<sale>selling price)|"
    r"(?:what|how much) is the (?P<total>(?:cash )?(?:out[ -]the[ -]door|otd) (?:price|total))|"
    r"(?:what|how much) are the (?P<dealer>dealer fees)|"
    r"(?:what|how much) is the (?P<tax>sales tax)|"
    r"(?P<title>(?:(?:what|how much) are (?:the )?)?title and registration))"
    r"(?(total)(?: for registration in [0-9]{5})?)\?",
    re.IGNORECASE,
)
_DOLLARS = re.compile(rf"\$[ \t]*{DOLLAR_NUMBER}(?:,[ \t]+(?P<note>[^\n]+?))?\.?")
_EXPLAINS = re.compile(
    r"(?:this is )?(?:(?:the|our) )?(?:doc(?:umentation)?|processing) fee"
    r"(?: \((?:you may know it as|also (?:called|known as)) (?:the|a) conveyance fee\))?",
    re.IGNORECASE,
)


def _answers(text: str, lines: list[str]) -> dict[int, int]:
    """Map original dollar sign to end of label for a filled Q&A."""
    if "?" not in text or not (reply := _REPLY.search(text)):
        return {}
    answers: dict[str, tuple[int, int]] = {}
    offset = 0
    for index, line in enumerate(lines[:-1], 1):
        start = offset + len(line) - len(line.lstrip())
        offset += len(line) + 1
        if start < reply.end() or len(line) > 120 or "?" not in line:
            continue
        question = _FIELD.fullmatch(line.strip())
        row = lines[index]
        if not question or not question.lastgroup or len(row) > 140:
            continue
        answer = _DOLLARS.fullmatch(row.strip())
        if (
            not answer
            or answer["note"]
            and not (question["dealer"] and _EXPLAINS.fullmatch(answer["note"]))
        ):
            continue
        field = question.lastgroup
        if field in answers:
            return {}
        pos = offset + len(row) - len(row.lstrip())
        answers[field] = pos, start + question.end(field)
    if len(answers) < 3 or "sale" not in answers or "total" not in answers:
        return {}
    return dict(answers.values())


def field_question(prefix: str) -> bool:
    """A bare field question is not an unassigned charge the buyer can adopt."""
    row = prefix.rstrip().rsplit("\n", 1)[-1].strip()
    return row.endswith("?") and (
        row[:-1].rstrip().casefold() + ":" in _FIELDS or bool(_FIELD.fullmatch(row))
    )


def form_fields(
    text: str, named_tax: set[int]
) -> tuple[dict[int, FeeItem], dict[int, int]]:
    """Index fees and answered questions by original amount position."""
    items = {}
    offset = 0
    lines = text.split("\n")
    answered = _answers(text, lines)
    for number, raw in enumerate(lines[:-1], 1):
        offset += len(raw) + 1
        heading = raw.strip().casefold()
        if heading not in _FIELDS:
            continue
        line = lines[number]
        if len(line) > 140:
            continue
        body = line.strip()
        start = offset + len(line) - len(line.lstrip())
        end = start + len(body)
        echo = _REPEATED.fullmatch(body)
        if echo and echo["field"].casefold() + ":" == heading:
            pos = start + echo.start("amount")
            answered[pos] = start + echo.end("field")
            if heading in _FEES:
                items[pos] = FeeItem(
                    number,
                    "dealer" if heading == "dealer fees:" else "government",
                    echo["field"],
                    start,
                    start + echo.end("amount"),
                )
            continue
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
    return items, answered


def filled_headings(
    items: dict[int, FeeItem], recorded: dict[int, ChargeKind | None]
) -> set[int]:
    missing = {
        fee.heading for pos, fee in items.items() if recorded.get(pos) != fee.kind
    }
    return {fee.heading for fee in items.values()} - missing
