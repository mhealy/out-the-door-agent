"""Turn structured model suggestions into an editable, unreviewed worksheet."""

import re
from decimal import Decimal

from app.domain.buyer import Charge, ChargeKind, Quote, SuggestedQuote, Terms
from app.domain.message import DealerMessage
from app.domain.quote import QuoteExtraction
from app.providers.quote_extraction import QuoteExtractorOutput
from app.services.buyer import amount_evidence, amount_fields
from app.services.evidence_validation import EvidenceValidationError, validate_evidence
from app.services.quote_text import apply_fine_print, scan_source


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
    return (group, value) in amounts or ("unlabeled", value) in amounts


def from_extraction(
    message: DealerMessage, output: QuoteExtractorOutput
) -> SuggestedQuote:
    citations = validate_evidence(message, output)
    by_id = {item.id: item.excerpt for item in citations}
    facts = output.extraction
    evidence: dict[str, str] = {}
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
            raise EvidenceValidationError("The cited text does not contain the value.")

    charges = []
    for group, items in (
        ("dealer", facts.dealer_fees),
        ("government", facts.government_fees),
        ("addon", facts.addons),
    ):
        for item in items:
            excerpt = by_id[item.evidence_id]
            if item.amount is not None and not _supports(excerpt, item.amount, group):
                raise EvidenceValidationError(
                    "A cited charge does not contain its amount."
                )
            kind: ChargeKind
            if item.stated_mandatory is False:
                kind = "optional"
            elif group == "addon":
                kind = "unknown" if item.stated_mandatory is None else "addon"
            else:
                kind = "dealer" if group == "dealer" else "government"
            evidence[f"charges.{len(charges)}"] = excerpt
            charges.append(Charge(kind=kind, name=item.name, amount=item.amount))

    quote = Quote(
        selling_price=facts.selling_price,
        claimed_otd=facts.claimed_otd,
        charges=charges,
        addons=(
            "none"
            if facts.explicit_no_addons_statement and not facts.addons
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
    supported = amount_evidence(quote, observed)
    if amount_fields(quote).keys() - supported.keys():
        raise EvidenceValidationError("A number conflicts with the surrounding text.")
    draft = SuggestedQuote(
        quote=quote,
        reference=facts.vehicle_vin or facts.stock_number or "",
        references=observed.identity.references,
        notes=[
            *facts.unresolved_questions,
            *(
                f"Check eligibility for {incentive.name}. The selling price may already include it."
                for incentive in facts.incentives
            ),
        ],
        evidence=evidence,
    )
    apply_fine_print(draft, observed)
    return draft
