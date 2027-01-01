"""Check each fee against its printed role and the rest of the worksheet."""

import re
from decimal import Decimal

from app.domain.buyer import Charge, Issue, Quote
from app.services.quote_arithmetic import WorksheetRow
from app.services.quote_components import Component, component_issue
from app.services.quote_context import STATE_CODE
from app.services.quote_excerpts import excerpt_at
from app.services.quote_tax import TAX_ONLY
from app.services.quote_text import Occurrence, SourceFacts

_COMPONENT = re.compile(
    r"((?:sales )?tax|title|reg(?:istration)?|(?:license )?plates?|tags?|license)(?: fees?)?"
)


_PART_NAMES = {
    "plate": "plates",
    "license plate": "plates",
    "license plates": "plates",
    "tag": "tags",
}


def _parts(label: str) -> set[str]:
    # Require an explicit separator. "Title ad valorem tax" is a
    # single cost and may be due in addition to a separate title fee.
    return {
        _PART_NAMES.get(match[1], match[1])
        for part in re.split(r"\band\b|[,/&]", label.casefold())
        if (match := _COMPONENT.fullmatch(part.strip().removeprefix("new ")))
    }


def _fee_roles(name: str, kind: str) -> set[str]:
    """Use distinct meanings only. Generic names may be buyer shorthand."""
    label = " ".join(name.casefold().split())
    if kind == "dealer":
        if re.fullmatch(
            r"(?:dealer )?(?:doc(?:ument|umentation|umentary)?|processing)(?: fee)?",
            label,
        ):
            return {"documents"}
        if re.fullmatch(r"(?:electronic filing|e-fil(?:e|ing))(?: fee)?", label):
            return {"filing"}
        if re.fullmatch(
            r"(?:(?:tire|battery)(?: recycling)? fee|"
            r"tire(?:/| (?:and|&) )battery(?: (?:recycling )?fee)?)",
            label,
        ):
            return {"recycling"}
    if kind != "government":
        return set()
    if re.fullmatch(rf"{STATE_CODE} sales tax", name, re.IGNORECASE):
        return {"tax"}
    if TAX_ONLY.fullmatch(label) or label in {
        "highway use tax",
        "title ad valorem tax",
        "tavt",
    }:
        return {"tax"}
    if label in {"ttl", "tt&l", "tax title and registration", "tax title and plates"}:
        return {"tax", "title", "registration"}
    return {
        "tax" if "tax" in part else "title" if part == "title" else "registration"
        for part in _parts(label)
    }


def compatible_label(line: Charge, hit: Occurrence) -> bool | None:
    """True for shared roles, False for a contradiction, None if unclear."""
    if line.kind not in {"dealer", "government"} or not hit.labeled:
        return None
    entered = _fee_roles(line.name, line.kind)
    written = _fee_roles(hit.name, line.kind)
    if not entered or not written:
        return None
    # Only a separate sales tax line can support a tax-only comparison.
    if entered == {"tax"}:
        return written == entered
    return not entered.isdisjoint(written)


def conflicting_labels(quote: Quote, evidence: dict[str, Occurrence]) -> Issue | None:
    conflicts = [
        hit
        for index, line in enumerate(quote.charges)
        if (hit := evidence.get(f"charges.{index}"))
        and compatible_label(line, hit) is False
    ]
    if not conflicts:
        return None
    return Issue(
        code="charge_label",
        detail="Some amounts are listed under different charge names in the quote. Match each fee to its original line before comparing.",
        excerpts=[
            excerpt_at(quote.source, hit.start, hit.start + len(hit.text))
            for hit in conflicts[:3]
        ],
    )


def overlapping_charges(
    quote: Quote, evidence: dict[str, Occurrence], components: list[Component]
) -> Issue | None:
    """Use the original labels even after the buyer edits a line name.

    Preserve every amount and source position for correction. Do not
    search for a subset of charges that makes the printed price work.
    """
    for part in components:
        if not part.valid or not any(
            hit.start == part.parent for hit in evidence.values()
        ):
            return component_issue(part)
        for hit in evidence.values():
            if hit.start != part.parent and hit.kind and part.repeated(hit.name):
                return component_issue(
                    part, excerpt_at(quote.source, hit.start, hit.start + len(hit.text))
                )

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


def check_summaries(
    quote: Quote, source: SourceFacts, evidence: dict[str, Occurrence]
) -> Issue | None:
    """Check the printed grouping directly. Never fit a subset to a sum."""
    rows = source.summaries
    if not rows:
        return None
    sale = evidence.get("selling_price")
    total = evidence.get("claimed_otd")
    price = quote.selling_price
    items: list[tuple[int, Decimal]] = []
    parts: dict[tuple[str, int], Decimal] = {}
    fees = taxes = Decimal(0)
    for i, line in enumerate(quote.charges):
        hit = evidence.get(f"charges.{i}")
        if not hit or line.amount is None or line.kind in {"unknown", "optional"}:
            continue
        amount = -line.amount if line.kind == "credit" else line.amount
        items.append((hit.start, amount))
        if line.kind in {"dealer", "government"}:
            # An independently printed copy of this very item can be
            # another charge. Never collapse it into the itemized group.
            if (
                hit.labeled
                and line.kind == hit.kind
                and not any(
                    other.start != hit.start
                    and other.name.casefold() == hit.name.casefold()
                    for other in source.amounts.get((line.kind, amount), [])
                )
            ):
                parts[line.kind, hit.start] = amount
            fees += amount
            # Sum only distinct, itemized tax charges. A combined tax
            # and title amount can't establish the pretax subtotal.
            if hit.kind == "government" and TAX_ONLY.fullmatch(hit.name):
                taxes += amount

    def verified(row: WorksheetRow) -> bool:
        if not sale or not price or not row.amount:
            return False
        if row.kind in {"dealer", "government"}:
            # One item somewhere else on the page cannot fill in for a
            # missing, relabeled or edited part of a printed fee.
            subtotal = Decimal(0)
            for start in row.parts:
                value = parts.get((row.kind, start))
                if not value:
                    return False
                subtotal += value
            return subtotal == row.amount
        if row.kind == "fees":
            # A fee total may include or exclude a separate sales tax.
            return row.amount in (fees, fees - taxes)
        if row.kind == "taxes_and_fees":
            return 0 < taxes < fees and row.amount == fees
        if row.kind == "pretax":
            return bool(
                total
                and (total.labeled or total.role == "claimed_otd")
                and taxes
                and row.amount + taxes == price + sum(value for _, value in items)
            )
        if row.kind == "taxable" and row.amount == price:
            return True
        if sale.start >= row.start:
            return False
        return row.amount == price + sum(
            value for start, value in items if start < row.start
        )

    failed = [row.text for row in rows if not verified(row)]
    if not failed:
        return None
    return Issue(
        code="subtotal",
        detail="A printed subtotal could not be verified from the other lines. Check the itemization before relying on this price.",
        excerpts=failed[:3],
    )
