"""Recognize damaged currency tokens without inferring their intended value."""

import re

from app.domain.buyer import Issue
from app.services.quote_context import context_positions
from app.services.quote_excerpts import excerpt_at

# A PDF can insert a space on either side of a separator or split a
# decimal digit. Keep the original offsets so that neither half is evidence
# for a dealer's price, even after manual edits or a model suggestion.
_WHOLE = r"(?:[0-9]{1,3}(?:,[0-9]{3}){1,2}|[0-9]{1,8})"
_GROUP_BREAK = r"(?:\s{0,8},\s{1,8}|\s{1,8},\s{0,8}|[^\S\r\n]{1,8})"
_CENTS_BREAK = r"(?:\s{0,8}\.\s{1,8}|\s{1,8}\.\s{0,8})"
_SPLIT = re.compile(
    r"(?<![\w$])(?<!\d[.,])(?P<usd>\$\s{0,8})?"
    rf"(?:[0-9]{{1,3}}{_GROUP_BREAK}[0-9]{{3}}(?:,[0-9]{{3}})?"
    r"(?:[ \t]{0,8}\.[ \t]{0,8}[0-9](?:[ \t]{0,8}[0-9])?)?"
    rf"|{_WHOLE}(?:{_CENTS_BREAK}[0-9]{{1,2}}|\.[0-9][^\S\r\n]{{1,8}}[0-9]))"
    r"(?![\w%/]|[-.:,]\d)"
)
_MONEY = re.compile(
    r"\b(?:out[ -]the[ -]door|drive away|otd|price|total|fees?|cost|tax(?:es)?|"
    r"title|registration|credit|discount|rebate|trade|down|deposit|add[ -]?ons?)\b",
    re.IGNORECASE,
)
# An ordinary sentence break, phone number, or two separately labelled
# amounts may look similar. Don't join amounts into a larger number.
_COUNT = re.compile(r"\d\.[ \t]+[1-9]$")
_KEYS = re.compile(
    r"^[ \t]+(?:remote )?key(?: fob)?s? (?:(?:(?:are|is) )?included|comes? with it)\b",
    re.IGNORECASE,
)
_OTHER = re.compile(
    r"^[ \t]+(?:%|\d{4}\b|\d{3}[ -]\d{4}|(?:months?|mo|days?|years?|yrs?|hours?|"
    r"miles?|mi|payments?|vehicles?)\b)",
    re.IGNORECASE,
)


def split_amounts(text: str) -> tuple[set[int], Issue | None]:
    excluded: set[int] = set()
    evidence = []
    for fragment in _SPLIT.finditer(text):
        start, end = fragment.span()
        after = text[end : end + 36].split("\n", 1)[0]
        before = text[max(0, start - 44) : start].rsplit("\n", 1)[-1]
        # A registration ZIP can end a sentence immediately above
        # "1. Selling price". Require the code itself to have a label.
        if (
            re.fullmatch(r"\d{5}\.\s*\n[ \t]*[1-9]\d?", fragment[0])
            and re.match(r"[.)][ \t]+[A-Za-z]", after)
            and len(before) in context_positions(before + fragment[0])
        ):
            continue
        if _OTHER.match(after) or (_COUNT.search(fragment[0]) and _KEYS.match(after)):
            continue
        if re.search(
            r"\b(?:dealer|tax|doc|title|fee)\s*$", before, re.IGNORECASE
        ) and re.match(
            r"^\s+(?:doc(?:ument(?:ation)?)?|sales tax|title)\s+fee\b",
            after,
            re.IGNORECASE,
        ):
            continue
        if not fragment["usd"] and not _MONEY.search(before + " " + after):
            continue
        excluded.update(range(start, end))
        if len(evidence) < 3:
            evidence.append(excerpt_at(text, start, end))
    if not excluded:
        return excluded, None
    return excluded, Issue(
        code="split_amount",
        detail="Some digits are separated. Check the original and correct the full amount in the text before comparing.",
        excerpts=evidence,
    )
