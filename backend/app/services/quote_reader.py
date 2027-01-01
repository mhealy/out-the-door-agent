"""Turn structured model suggestions into an editable, unreviewed worksheet."""

import re
from decimal import Decimal

from app.domain.buyer import (
    Charge,
    ChargeKind,
    MoneyField,
    Quote,
    SuggestedQuote,
    Terms,
)
from app.domain.evidence import Evidence
from app.domain.message import DealerMessage
from app.domain.quote import QuoteExtraction
from app.providers.quote_extraction import QuoteExtractorOutput
from app.services.buyer import amount_evidence, amount_fields
from app.services.evidence_validation import EvidenceValidationError, validate_evidence
from app.services.quote_arithmetic import unassigned_cell
from app.services.quote_recovery import recover_excerpts, remove_conflicts
from app.services.quote_terms import fine_print
from app.services.quote_text import (
    SourceFacts,
    apply_fine_print,
    denies_products,
    scan_source,
)


def _terms(facts: QuoteExtraction) -> Terms:
    if facts.trade_required or any(item.requires_trade for item in facts.incentives):
        return "trade"
    if facts.financing_required or any(
        item.requires_financing for item in facts.incentives
    ):
        return "finance"
    if facts.incentives:
        return "other"
    if (
        facts.financing_required is False
        and facts.trade_required is False
        and not facts.unresolved_questions
    ):
        return "cash"
    return "unknown"


def _supports(excerpt: str, value: Decimal, group: str) -> bool:
    amounts = scan_source(excerpt).amounts
    return (group, value) in amounts or any(
        hit.supports(group) for hit in amounts.get(("unlabeled", value), [])
    )


def _supported_terms(
    quote: Quote,
    observed: SourceFacts,
    citations: list[Evidence],
    warnings: dict[str, list[str]],
) -> None:
    """A verbatim substring is insufficient to establish the absence of a cost.

    Require evidence specific to each favorable claim as well as the surrounding
    text. A cropped 'no financing' can come from 'no financing offers apply'.
    Leave uncertain fields open for the buyer without losing usable figures.
    """

    def excerpts(field: str) -> list[str]:
        return [c.excerpt for c in citations if c.field_name == field]

    if quote.terms == "cash":
        for field, attr, label in (
            ("trade_required", "no_trade", "a trade-in"),
            ("financing_required", "no_financing", "dealer financing"),
        ):
            lines = excerpts(field)
            if not getattr(observed.fine_print, attr) or not any(
                getattr(fine_print(line), attr) for line in lines
            ):
                warnings[
                    f"Check whether this price requires {label}. The cited text is unclear."
                ] = lines
                quote.terms = "unknown"
    if quote.addons == "none":
        lines = excerpts("explicit_no_addons_statement")
        if not denies_products(quote.source) or not any(map(denies_products, lines)):
            warnings[
                "Confirm whether any add-ons are required. The cited text is unclear."
            ] = lines
            quote.addons = "unknown"
    if quote.expires_on:
        lines = excerpts("expiration")
        if quote.expires_on != observed.fine_print.window.end or not any(
            quote.expires_on == fine_print(line).window.end for line in lines
        ):
            warnings[
                "Check the expiration date. The citation does not confirm the suggested date."
            ] = lines
            # Only a verifiable written date may be restored by apply_fine_print.
            quote.expires_on = None


def from_extraction(
    message: DealerMessage,
    output: QuoteExtractorOutput,
    *,
    keep_supported_fields: bool = False,
) -> SuggestedQuote:
    omitted: set[MoneyField] = set()
    if keep_supported_fields:
        output = recover_excerpts(message.body, output, omitted)
    citations = validate_evidence(message, output)
    by_id = {item.id: item.excerpt for item in citations}
    facts = output.extraction
    evidence: dict[str, str] = {}
    warnings: dict[str, list[str]] = {}
    for field in ("selling_price", "claimed_otd", "vehicle_vin", "stock_number"):
        value = getattr(facts, field)
        if value is None:
            continue
        for item in citations:
            if item.field_name == field and (
                _supports(item.excerpt, value, field)
                if isinstance(value, Decimal)
                else re.search(
                    rf"(?<![\w-]){re.escape(value)}(?![\w-])",
                    item.excerpt,
                    re.IGNORECASE,
                )
            ):
                evidence[field] = item.excerpt
                break
        else:
            if keep_supported_fields and field in ("selling_price", "claimed_otd"):
                omitted.add(field)
                continue
            raise EvidenceValidationError("The cited text does not contain the value.")

    charges = []
    groups: list[MoneyField] = []
    for group, field, items in (
        ("dealer", "dealer_fees", facts.dealer_fees),
        ("government", "government_fees", facts.government_fees),
        ("addon", "addons", facts.addons),
    ):
        for item in items:
            excerpt = by_id[item.evidence_id]
            if item.amount is not None and not _supports(excerpt, item.amount, group):
                if keep_supported_fields:
                    omitted.add(field)
                    continue
                raise EvidenceValidationError(
                    "A cited charge does not contain its amount."
                )
            kind: ChargeKind
            if item.stated_mandatory is False:
                if any(
                    line.kind == "optional" and line.amount == item.amount
                    for line, _ in scan_source(excerpt).charges
                ):
                    kind = "optional"
                else:
                    kind = "unknown"
                    warnings.setdefault(
                        "Check which products are optional. The cited text is unclear.",
                        [],
                    ).append(excerpt)
            elif group == "addon":
                kind = "unknown" if item.stated_mandatory is None else "addon"
            else:
                kind = "dealer" if group == "dealer" else "government"
            evidence[f"charges.{len(charges)}"] = excerpt
            groups.append(field)
            charges.append(Charge(kind=kind, name=item.name, amount=item.amount))

    quote = Quote(
        selling_price=facts.selling_price if "selling_price" in evidence else None,
        claimed_otd=facts.claimed_otd if "claimed_otd" in evidence else None,
        charges=charges,
        addons=(
            "none"
            if facts.explicit_no_addons_statement
            and all(c.kind in ("dealer", "government", "optional") for c in charges)
            else "listed"
            if any(c.kind == "addon" for c in charges)
            and not facts.explicit_no_addons_statement
            else "unknown"
        ),
        terms=_terms(facts),
        source=message.body,
        expires_on=facts.expiration.date() if facts.expiration else None,
    )
    # A short citation can omit a qualifier ("estimated", "plus tax") or
    # borrow the same number twice. Check against the whole reply as well.
    observed = scan_source(message.body)
    _supported_terms(quote, observed, citations, warnings)
    supported = amount_evidence(quote, observed, citations=evidence)
    # An ambiguous monetary figure can be shown in a warning without
    # granting it a role. Do not reuse a charge or suppress a conflict
    # with a different total explicitly printed in the full message.
    if (
        quote.claimed_otd is not None
        and "claimed_otd" not in supported
        and not observed.prices["claimed_otd"]
        and any(
            hit.role is None
            and hit.in_excerpt(quote.source, evidence["claimed_otd"])
            and hit not in supported.values()
            and unassigned_cell(quote.source, hit.start, hit.text)
            for hit in observed.amounts.get(("unlabeled", quote.claimed_otd), [])
        )
    ):
        warnings["The cited amount is not identified as a full price."] = [
            evidence.pop("claimed_otd")
        ]
        quote.claimed_otd = None
    if keep_supported_fields and (
        conflicts := amount_fields(quote).keys() - supported.keys()
    ):
        remove_conflicts(quote, evidence, groups, conflicts, omitted)
        supported = amount_evidence(quote, observed, citations=evidence)
    if amount_fields(quote).keys() - supported.keys():
        raise EvidenceValidationError("A number conflicts with the surrounding text.")
    # Even a precisely cited "Grand total" may exclude taxes and registration.
    # Keep the other rows for review. Only the buyer can confirm this mapping.
    total = supported.get("claimed_otd")
    if total and not total.labeled:
        warnings["Confirm that the cited amount includes all required costs."] = [
            evidence.pop("claimed_otd")
        ]
        quote.claimed_otd = None
    draft = SuggestedQuote(
        quote=quote,
        omitted_fields=sorted(omitted),
        reference=facts.vehicle_vin or facts.stock_number or "",
        references=observed.identity.references,
        notes=[
            *warnings,
            *facts.unresolved_questions,
            *(
                f"Check eligibility for {incentive.name}. The selling price may already include it."
                for incentive in facts.incentives
            ),
        ],
        evidence=evidence,
    )
    apply_fine_print(draft, observed)
    if omitted:
        if not amount_fields(quote):
            raise EvidenceValidationError("No supported amounts remain to review.")
        # An incomplete extraction needs a fresh buyer decision even if the
        # remaining numbers add up. Never clear a financing or trade hold.
        if quote.terms == "cash":
            quote.terms = "unknown"
        if "addons" in omitted:
            quote.addons = "unknown"
    for lines in warnings.values():
        for text in lines[:3]:
            if text not in draft.fine_print:
                draft.fine_print.append(text)
    return draft
