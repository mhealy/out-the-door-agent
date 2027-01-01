"""Check whether the worksheet counts the same written cost twice."""

import re
from decimal import Decimal

from app.domain.buyer import Issue, Quote
from app.services.quote_excerpts import excerpt_at
from app.services.quote_text import Occurrence

_COMPONENT = re.compile(
    r"((?:sales )?tax|title|registration|plates?|tags?|license)(?: fees?)?"
)


def _parts(label: str) -> set[str]:
    # Require an explicit separator. "Title ad valorem tax" is a
    # single cost and may be due in addition to a separate title fee.
    return {
        match[1]
        for part in re.split(r"\band\b|[,/&]", label.casefold())
        if (match := _COMPONENT.fullmatch(part.strip()))
    }


def overlapping_charges(quote: Quote, evidence: dict[str, Occurrence]) -> Issue | None:
    """Use the original labels even after the buyer edits a line name.

    Preserve every amount and source position for correction. Do not
    search for a subset of charges that makes the printed price work.
    """
    used: dict[tuple[str, str, Decimal], Occurrence] = {}
    government: list[tuple[Occurrence, set[str]]] = []
    repeated: list[Occurrence] = []
    for index, line in enumerate(quote.charges):
        hit = evidence.get(f"charges.{index}")
        if (
            not hit
            or not hit.labeled
            or not line.amount
            or hit.kind not in {"government", "dealer", "addon"}
        ):
            continue
        key = (hit.kind, " ".join(hit.name.casefold().split()), line.amount)
        if key in used:
            repeated = [used[key], hit]
            break
        used[key] = hit
        if hit.kind == "government":
            government.append((hit, _parts(hit.name)))

    detail = "The same charge appears more than once. Check each copy against the original before counting it twice."
    if not repeated:
        for group, parts in government:
            if len(parts) < 2:
                continue
            children = [hit for hit, names in government if names and names < parts]
            if children:
                repeated = [group, *children[:2]]
                detail = "A combined charge and its parts may both be counted. Check which lines belong in the total."
                break
    if not repeated:
        return None
    return Issue(
        code="charge_overlap",
        detail=detail,
        excerpts=[
            excerpt_at(quote.source, hit.start, hit.start + len(hit.text))
            for hit in repeated
        ],
    )
