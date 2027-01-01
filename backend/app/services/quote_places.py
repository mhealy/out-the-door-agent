"""Check a printed local tax charge without inferring a rate or a residence."""

import json
import re
from dataclasses import dataclass
from functools import cache
from pathlib import Path

from app.services.quote_context import DOLLAR_DIGITS, DOLLAR_NUMBER
from app.services.quote_excerpts import DealerText
from app.services.quote_tax import TAX_RATE, TAX_STATE

_WORD = r"[a-zñáéü.'-]{1,30}"
_WORDS = rf"{_WORD}(?: {_WORD}){{0,4}}?"
_COUNTY = r"(?:county|cty|parish)"
_NAMED = rf"(?P<name>{_WORDS} {_COUNTY})"
_TAX = r"\b(?:(?:sales|use) )?tax"
_AMOUNT = rf"(?P<amount>\$ ?{DOLLAR_NUMBER}|{DOLLAR_DIGITS}\.[0-9]{{2}})"
_PERCENT = r"\d{1,2}(?:\.\d{1,5})? *%"
_RATE = rf"(?:,? *(?:@ *|at |\( *)?{_PERCENT}\)?)?"
_GAP = r" *(?:[:=] *)?(?:only )?"
_COLUMN = rf"\( *{_PERCENT},? {_NAMED} *\)"
# Keep a named place on the same printed charge in either column order.
_FOR = re.compile(
    rf"{_TAX} for (?P<name>{_WORDS})(?P<link> comes to | is | *: | ){_AMOUNT}",
    re.IGNORECASE,
)
_BEFORE = re.compile(rf"{_TAX} {_COLUMN}{_GAP}{_AMOUNT}", re.IGNORECASE)
_AFTER = re.compile(rf"{_AMOUNT} *(?:- *)?{_TAX} {_COLUMN}", re.IGNORECASE)
_PREFIX = re.compile(rf"\b{_NAMED} {_TAX}{_RATE}{_GAP}{_AMOUNT}", re.IGNORECASE)
_CHARGE = rf"{_TAX}{_RATE}{_GAP}{_AMOUNT}"
_LOCAL = re.compile(
    rf"{_CHARGE} (?:(?:for|in) (?P<name>{_WORD}(?: {_WORD}){{0,4}})|(?P<rate>{_WORDS}) rate\b)",
    re.IGNORECASE,
)
_GENERIC = re.compile(
    r"\b(?:a|an|the|our|your|local|and|additional|required|includes?) (?:county|cty|parish)$",
    re.IGNORECASE,
)
# Read the entire annotation. An extra word, second place, broken bracket
# or condition inside the note must not turn into a confirmed local rate.
_NOTE = re.compile(
    rf"{_CHARGE} *([(]|\[) *(?P<name>[^()\[\]]{{1,90}})(?P<close>[)\]]?)", re.IGNORECASE
)
_MARKER = re.compile(rf"\b(?:rate|{_COUNTY})\b", re.IGNORECASE)
_OTHER = re.compile(
    rf"(?:{TAX_STATE}|(?:at (?:the )?)?{TAX_RATE}|your local rate)",
    re.IGNORECASE | re.ASCII,
)
_DOC = re.compile(rf"(?:^|, )doc fee is \$?{DOLLAR_NUMBER}, $", re.IGNORECASE)
_TITLE = re.compile(
    rf" and (?:title and plates are|title/tag is) \$?{DOLLAR_NUMBER}(?=\.?(?:$| ))",
    re.IGNORECASE,
)
_QUALIFIED = re.compile(
    r"\.? *(?:est(?:imated)?\b|subject to\b|pending\b|for [a-z ]{1,46} only\b|"
    r"(?:(?:this|the) )?(?:rate|tax) (?:is )?(?:only|applies|depends|estimated)\b)",
    re.IGNORECASE,
)
# Possible commercial or eligibility terms need an explicit suffix.
_AMBIGUOUS = {"ford", "grant", "price", "union"}


@cache
def _names() -> tuple[frozenset[str], frozenset[str]]:
    path = Path(__file__).resolve().parents[1] / "data/registration_counties.json"
    try:
        table = json.loads(path.read_text(encoding="ascii"))
        return frozenset(table["names"]), frozenset(table["unresolved"])
    except (OSError, ValueError, KeyError):
        return frozenset(), frozenset()


def _known(name: str) -> bool:
    names, _ = _names()
    if name.endswith(" cty"):
        name = name[:-3] + "county"
    return (
        name in names
        or name not in _AMBIGUOUS
        and (name + " county" in names or name + " parish" in names)
    )


@dataclass(frozen=True, slots=True)
class NamedTax:
    start: int
    end: int
    place: int
    complete: bool
    itemized: bool
    excerpt: str


def _complete(text: DealerText, hit: re.Match[str]) -> bool:
    if not text.at_clause_start(hit.start()):
        # A written list can be one sentence with three separate prices.
        before = text.original[: text.original_at(hit.start())].split("\n")[-1]
        if hit.re is not _FOR or not _DOC.search(before):
            return False
    end = hit.end()
    if hit.re is _NOTE:
        if hit[0][-1] != ("]" if "[" in hit[0] else ")"):
            return False
    elif hit.re is _FOR and (following := _TITLE.match(text.normal, end)):
        end = following.end()
    if _QUALIFIED.match(text.normal, end):
        return False
    # Do not skip alternatives or conditions after the amount.
    tail = text.original[text.original_at(end - 1) + 1 :].lstrip(" \t")
    return (
        not tail
        or tail[0] in "\r\n"
        or tail[0] == "."
        and (len(tail) == 1 or tail[1].isspace())
    )


def _local_line(text: DealerText, hit: re.Match[str]) -> re.Match[str]:
    # Do not absorb the first words of the following line when the
    # amount comes before a multi-word name ("for Los Angeles").
    if hit.re is _LOCAL and hit["name"]:
        for word in re.finditer(" ", hit["name"]):
            edge = hit.start("name") + word.start()
            if (
                text.at_clause_end(edge)
                or text.normal[edge - 1] == "."
                and not text.normal[max(0, edge - 3) : edge].lower().endswith("st.")
            ):
                return _LOCAL.match(text.normal, hit.start(), edge) or hit
    return hit


def _claim(text: DealerText, hit: re.Match[str]) -> NamedTax | None:
    if hit.re is _AFTER:
        # An amount above a label can belong to the previous row.
        left = text.original_at(hit.end("amount") - 1)
        right = text.original_at(hit.start("name"))
        if re.search(r"[\r\n]", text.original[left:right]):
            return None
    if hit.re in {_BEFORE, _PREFIX}:
        # "1,770 - tax (5% Dane Cty)" followed by "185 title" must not
        # read as a second tax amount of 185 in the opposite column order.
        left = text.original_at(hit.start())
        right = text.original_at(hit.start("amount"))
        if not text.at_clause_start(hit.start()) and re.search(
            r"[\r\n]", text.original[left:right]
        ):
            return None
    hit = _local_line(text, hit)
    group = "rate" if hit.re is _LOCAL and hit["rate"] else "name"
    phrase = hit[group].strip().removesuffix(".")
    if hit.re is _PREFIX and _GENERIC.search(phrase):
        return None
    if (
        _OTHER.fullmatch(phrase)
        or group == "rate"
        and _OTHER.fullmatch(phrase + " rate")
    ):
        return None
    name = phrase.lower().removesuffix(" rate")
    known = _known(name)
    if hit.re is _NOTE and not known and not _MARKER.search(phrase):
        names, unresolved = _names()
        # If the reference failed to load, we cannot even exclude a
        # place name inside square brackets. Keep the charge on hold.
        if names and name not in unresolved:
            return None
    if hit.re is _LOCAL and name in {"total", "this purchase", "your address"}:
        return None
    # Standalone sheets already supported these full county labels.
    # Preserve them only for a positive, independently classified charge.
    itemized = hit.re in {_BEFORE, _AFTER, _PREFIX} or (
        hit.re is _FOR
        and hit["link"].lower() != " comes to "
        and name.endswith((" county", " parish", " cty"))
    )
    complete = _complete(text, hit)
    return NamedTax(
        start=text.original_at(hit.start()),
        end=text.original_at(hit.end() - 1) + 1,
        place=text.original_at(hit.start(group)),
        complete=complete and known,
        itemized=complete and itemized,
        excerpt=text.excerpt(hit),
    )


def named_taxes(original: str) -> dict[int, NamedTax]:
    if not re.search(r"\btax\b", original, re.IGNORECASE):
        return {}
    text = DealerText(original)
    charges = {}
    for pattern in (_FOR, _NOTE, _LOCAL, _BEFORE, _AFTER, _PREFIX):
        for hit in pattern.finditer(text.normal):
            if place := _claim(text, hit):
                charges[text.original_at(hit.start("amount"))] = place
    return charges
