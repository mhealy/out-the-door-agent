"""A price the buyer can model is not necessarily a price they can get.

Compare the two complete messages independently. Never combine one seller's
totals with the other worksheet's charges, qualification or validity dates.
"""

import re

from app.domain.buyer import (
    CheckedOffer,
    LenderBlock,
    LenderComparison,
    LoanRate,
    Offer,
    Quote,
)
from app.services.quote_eligibility import loan_commitment
from app.services.quote_text import SourceFacts
from app.services.vehicle_reference import VehicleReferences

# Reuse only a single, literal financing statement after buyer confirmation.
# The percentage may be a nominal rate, so this remains an assumption.
_RATE = re.compile(
    r"\b(?:finance (?:with|through) us|dealer financing|our (?:rate|financing))"
    r"(?: is| at|:)?\s+(?P<evidence>(?P<rate>\d{1,2}(?:\.\d{1,3})?)%"
    r"(?:\s+apr)?\s+for\s+(?P<months>\d{1,3})\s+months?)\b",
    re.IGNORECASE,
)


def _rate(quote: Quote) -> LoanRate | None:
    if quote.source.count("%") != 1:
        return None
    match = _RATE.search(quote.source)
    if not match or not 1 <= int(match["months"]) <= 120 or len(match["evidence"]) > 80:
        return None
    return LoanRate(
        evidence=match["evidence"],
        percent=match["rate"],
        months=int(match["months"]),
    )


def _reason(
    quote: Quote,
    source: SourceFacts,
    row: CheckedOffer,
    *,
    dealer: bool,
    rate: LoanRate | None = None,
) -> LenderBlock | None:
    codes = {issue.code for issue in row.issues}
    if codes & {"currency", "history", "unconfirmed"}:
        return "scope"
    if "identity" in codes:
        return "identity"
    # An unconfirmed, undated last day can support a provisional example.
    # A conflicting entry, a start condition or a timed cutoff cannot.
    if codes & {"expired", "not_started"} or any(
        item.code == "deadline" and (not item.input or quote.expires_on is not None)
        for item in row.issues
    ):
        return "expiry"
    if "math" in codes:
        return "math"
    fine = source.fine_print
    if fine.partial_total and not fine.estimate_only:
        return "costs"
    if "tax_registration" in codes or any(i.topic == "waiver" for i in row.issues):
        return "costs"
    if "trade" in row.restrictions:
        return "costs"
    if (
        (row.restrictions and (not dealer or row.restrictions != ["finance"]))
        or fine.surcharge
        or fine.finance_conflict
        or "credit" in codes
    ):
        return "terms"
    if fine.loan_condition:
        # An explicit APR/term can be illustrated. Minimums, payoff rules,
        # origination fees and other conditions cannot be priced here.
        if not rate:
            return "terms"
        remaining = quote.source.replace(rate.evidence, " ")
        if loan_commitment(" ".join(remaining.split())):
            return "terms"
    if "unassigned" in codes:
        # Show a specific loan commitment first (e.g. an origination
        # fee). Otherwise an unplaced cost can affect both estimates.
        used = {location.start for location in row.evidence_locations.values()}
        if any(
            hit.charge_row and hit.start not in used
            for hits in source.amounts.values()
            for hit in hits
        ):
            return "costs"
    if (
        codes & {"source", "missing_source", "price_conflict"}
        or (not quote.source and not quote.reviewed)
        or (quote.source and set(source.prices["claimed_otd"]) != {quote.claimed_otd})
        or len(source.prices["selling_price"]) > 1
    ):
        return "source"
    # Unknown future checks must never grant a new path to a loan price.
    if codes - {
        "terms",
        "conditional",
        "price",
        "addons",
        "dealer",
        "government",
        "review",
        "deadline",
        "partial_total",
        "unassigned",
        "finance_terms",
    }:
        return "scope"
    return None


def lender_comparison(
    offer: Offer,
    outside: CheckedOffer,
    dealer: CheckedOffer,
    first: SourceFacts,
    second: SourceFacts,
    *,
    duplicate: bool,
) -> LenderComparison:
    assert offer.quote and offer.dealer_option
    rate = _rate(offer.dealer_option)
    references = VehicleReferences(
        vins=first.identity.vins | second.identity.vins,
        stocks=first.identity.stocks | second.identity.stocks,
        endings=first.identity.endings | second.identity.endings,
    )
    if duplicate:
        reason: LenderBlock | None = "duplicate"
    elif references.multiple:
        reason = "identity"
    elif (
        second.fine_print.partial_total
        and not second.fine_print.estimate_only
        and any(i.topic == "linked_price" for i in outside.issues)
    ):
        # "That price still stands with your bank. Plus tax." pauses both.
        # Keep the specific reason to ask for a complete price.
        reason = "costs"
    else:
        reason = _reason(offer.quote, first, outside, dealer=False) or _reason(
            offer.dealer_option, second, dealer, dealer=True, rate=rate
        )
    return LenderComparison(
        reason=reason,
        dealer_valid_through=dealer.valid_through,
        dealer_issues=dealer.issues,
        dealer_price=None if reason else offer.dealer_option.claimed_otd,
        outside_price=None if reason else offer.quote.claimed_otd,
        rate=None if reason else rate,
    )
