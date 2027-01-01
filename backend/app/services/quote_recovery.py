"""Opt-in recovery for an unreviewed buyer worksheet. No provider calls."""

import re

from app.domain.buyer import MoneyField, Quote
from app.providers.quote_extraction import QuoteExtractorOutput
from app.services.evidence_validation import validate_links


def _original_span(source: str, excerpt: str) -> str | None:
    """Restore a unique span with changed whitespace, preserving token boundaries."""
    words = list(re.finditer(r"\S+", source))
    joined = " ".join(word[0] for word in words)
    phrase = " ".join(excerpt.split())
    start = joined.find(phrase)
    if start < 0 or joined.find(phrase, start + 1) >= 0:
        return None
    end = start + len(phrase)
    offset = 0
    left = None
    for word in words:
        after = offset + len(word[0])
        if offset <= start < after:
            left = word.start() + start - offset
        if left is not None and offset < end <= after:
            return source[left : word.start() + end - offset]
        offset = after + 1
    return None


def recover_excerpts(
    source: str, original: QuoteExtractorOutput, omitted: set[MoneyField]
) -> QuoteExtractorOutput:
    """Keep the original model result intact and revalidate the reduced copy.

    Never repair reference IDs, identity, conditions, incentives or dates. An
    unsupported non-monetary claim still fails normal evidence validation.
    """
    validate_links(original)
    output = original.model_copy(deep=True)
    facts = output.extraction
    dropped = set()
    for item in output.evidence:
        if item.excerpt in source or item.field_name not in (
            "selling_price",
            "claimed_otd",
            "dealer_fees",
            "government_fees",
            "addons",
        ):
            continue
        if exact := _original_span(source, item.excerpt):
            item.excerpt = exact
        else:
            dropped.add(item.id)

    if dropped:
        output.evidence = [e for e in output.evidence if e.id not in dropped]
        facts.evidence_ids = [key for key in facts.evidence_ids if key not in dropped]
        for field in ("selling_price", "claimed_otd"):
            if getattr(facts, field) is not None and not any(
                e.field_name == field for e in output.evidence
            ):
                omitted.add(field)
                setattr(facts, field, None)
        for field in ("dealer_fees", "government_fees", "addons"):
            items = getattr(facts, field)
            kept = [row for row in items if row.evidence_id not in dropped]
            if len(kept) < len(items):
                omitted.add(field)
                setattr(facts, field, kept)
    return output


def remove_conflicts(
    quote: Quote,
    evidence: dict[str, str],
    groups: list[MoneyField],
    conflicts: set[str],
    omitted: set[MoneyField],
) -> None:
    """Drop whole unsupported rows, then bind citations to the surviving order."""
    for key in ("selling_price", "claimed_otd"):
        if key in conflicts:
            omitted.add(key)
            setattr(quote, key, None)
            evidence.pop(key)
    kept = []
    for i, line in enumerate(quote.charges):
        key = f"charges.{i}"
        excerpt = evidence.pop(key)
        if key in conflicts:
            omitted.add(groups[i])
        else:
            evidence[f"charges.{len(kept)}"] = excerpt
            kept.append(line)
    quote.charges = kept
