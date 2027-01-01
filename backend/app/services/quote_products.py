"""Printed product labels and terms immediately adjacent to an item price."""

import re

# Limit unqualified labels to recognizable products. A dollar amount beside
# a brand name alone is insufficient to decide whether it is a required fee.
PRODUCT = (
    r"(?:(?:dealer[ -]installed )?(?:wheel locks?|(?:all[ -]weather )?floor mats?|"
    r"(?:window )?tint|(?:paint(?: and fabric)?|tire (?:and|&) wheel) protection|"
    r"ceramic (?:coating|shield)|(?:protection|appearance|maintenance|dealer|(?:anti[ -]?)?theft) package|"
    r"(?:extended )?warranty|(?:vehicle )?service contract|gap (?:coverage|insurance|protection)|"
    r"dealer accessories|accessories|dealer[ -]installed options|(?:vin )?etching|alarm system|security system|"
    r"tracking device|gps(?: tracker)?|lojack|securetrack|nitrogen(?: fill)?|nitro|add[ -]?ons?))"
)
LEAD = r"(?:required|mandatory|optional|removable)"
LABEL = (
    rf"(?:(?:{LEAD} )?add[ -]?on: (?:[A-Za-z0-9-]{{1,30}} ){{0,2}}[A-Za-z0-9-]{{1,30}}|"
    rf"(?:{LEAD} )?{PRODUCT}|"
    rf"{LEAD} (?:(?!(?:except|other|apart|besides|aside) )[A-Za-z0-9-]{{2,22}} ){{0,3}}"
    r"(?:package|protection|shield|tint|warranty|add[- ]?ons?|accessories|gps|etching|coverage))"
)
_TERM = (
    r"(?:not (?:required|mandatory)|required|mandatory|optional|removable|"
    r"cannot be removed|non[ -]negotiable)"
)
BEFORE_COST = rf"(?: \(?(?:(?:is|are) )?(?P<term>{_TERM})\)?)?"
_AFTER_COST = re.compile(
    rf"^[ \t]*(?:\((?P<paren>{_TERM})\)|"
    rf"(?:[,•|:–—-][ \t]*)?(?:(?:is|are)[ \t]+)?(?P<trailing>{_TERM})"
    r"(?=[ \t]*(?:$|[.,;!|\r\n]|at delivery\b|to purchase\b)))",
    re.IGNORECASE,
)
# A comma alone does not link a price to the preceding product. Require
# a complete statement about whether the option is in the quote.
_TOTAL = (
    r"(?:(?:the|this|your|our) )?(?:cash )?(?:price|total|quote|otd|"
    r"out[ -]the[ -]door(?: price| total)?)"
)
_SCOPE_START = r"^[ \t]*(?:[,;:–—-][ \t]*)?\(?(?:(?:is|are) )?"
OPTION_SCOPE = re.compile(
    rf"{_SCOPE_START}(?:(?:not included|excluded)(?: (?:in|from) {_TOTAL})?|"
    rf"(?P<included>(?:already )?(?:included(?: in (?:{_TOTAL}|the selling price))?|"
    rf"(?:in|added to|built into|part of|rolled into) {_TOTAL})))\)?(?=[ \t]*(?:[.!?\r\n]|$))",
    re.IGNORECASE,
)
# A qualification after "included" may change what the buyer owes.
# Never infer an extra charge or accept "not included ... but required".
UNCLEAR_SCOPE = re.compile(
    rf"{_SCOPE_START}(?:(?:already )?included\b(?! (?:at no (?:cost|charge)|free)\b)|"
    rf"(?:not included|excluded)\b|(?:in|added to|built into|part of|rolled into) {_TOTAL}\b)",
    re.IGNORECASE,
)
_LEADING = re.compile(
    r"\b(?:must (?:buy|purchase|take)|requires? (?:buying|purchasing)|"
    r"required|mandatory|optional|removable)\s*$",
    re.IGNORECASE,
)
_NEGATED = re.compile(r"\b(?:not|no|without|never)\s+$", re.IGNORECASE)


CANCELLED_BEFORE = re.compile(
    r"\b(?:no|without|(?:waived|removed|cancelled|reversed|declined)(?: the| your)?)\s*$",
    re.IGNORECASE,
)
CANCELLED = re.compile(
    r"^[ \t]*(?:\)[ \t]*)?(?:[,•|:–—-][ \t]*)?(?:\([ \t]*)?"
    r"(?:(?:is|are|was|were|will be|has been|now) )?"
    r"(?:waived|removed|reversed|voided|refunded|declined)\b",
    re.IGNORECASE,
)
_PRICE = re.compile(r"^[ \t]*(?::|=|•)?[ \t]*\(?\$?[ \t]*\d[\d,]*(?:\.\d{1,2})?")


def waived(text: str) -> bool:
    price = _PRICE.match(text)
    return bool(CANCELLED.match(text[price.end() :] if price else text))


def lead_term(text: str) -> re.Match[str] | None:
    match = _LEADING.search(text)
    if not match:
        return None
    before = text[: match.start()]
    if _NEGATED.search(before):
        return None
    # A bare "required" at the end of a financing or trade clause is
    # not a preface to the next product.
    if (
        re.fullmatch(LEAD, match[0].strip(), re.IGNORECASE)
        and before
        and not re.search(
            r"(?:[.;:!?•,]|\b(?:a|an|and|plus))\s*$", before, re.IGNORECASE
        )
    ):
        return None
    return match


def product_status(text: str, end: int, *cues: str | None) -> tuple[int, bool, bool]:
    """Extend the exact citation through a modifier on this line only."""
    status = _AFTER_COST.match(text[end : end + 80])
    tags = {cue.lower() for cue in cues if cue}
    if status:
        end += status.end()
        tags.add((status["paren"] or status["trailing"]).lower())
    optional = bool(tags & {"optional", "removable", "not required", "not mandatory"})
    required = bool(
        tags
        & {
            "required",
            "mandatory",
            "cannot be removed",
            "non-negotiable",
            "non negotiable",
        }
    ) or any(cue.startswith(("must ", "require ", "requires ")) for cue in tags)
    return end, required, optional
