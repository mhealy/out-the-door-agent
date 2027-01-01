"""A strict cash comparison policy for buyer-reviewed, itemized written quotes.

No listing, partial total or estimated payment can become a ranked offer. This
policy is intentionally stricter than the separate guided negotiation workflow.
"""

import re
from collections import Counter
from datetime import date
from decimal import Decimal

from app.domain.buyer import (
    AmountLocation,
    ChargeKind,
    CheckedOffer,
    CompareRequest,
    Comparison,
    CostTopic,
    Issue,
    Offer,
    Quote,
    Subtotals,
    Terms,
)
from app.services.lender_prices import lender_comparison
from app.services.quote_arithmetic import (
    unassigned_cell,
    unpriced_rows,
    written_lines,
)
from app.services.quote_balance import balance_issue
from app.services.quote_components import component_issue
from app.services.quote_coverage import missing_tax
from app.services.quote_discounts import credit_issue
from app.services.quote_excerpts import excerpt_at
from app.services.quote_fee_fields import filled_headings
from app.services.quote_groups import (
    check_summaries,
    compatible_label,
    conflicting_labels,
    overlapping_charges,
)
from app.services.quote_pair import linked_conflict
from app.services.quote_prompts import deposit_request, payment_pitch
from app.services.quote_terms import FinePrint
from app.services.quote_text import Occurrence, OtherTotal, SourceFacts, scan_source
from app.services.quote_validity import check_validity
from app.services.registration_tax import registration_tax
from app.services.vehicle_reference import find_references

_COST_QUESTIONS: dict[CostTopic, str] = {
    "deposit_basis": "What is the full price before any deposit or down payment? Please show each credit and the remaining balance separately.",
    "added_charge": "Is the extra charge required? Please show the amount and the full cash price including every required charge.",
    "inspection": "Is the inspection required? Please show the inspection cost and include every required charge in the total.",
    "membership": "What is the itemized cash price without a membership or any other conditional discount?",
    "loyalty": "What is the itemized cash price without a loyalty discount, dealer financing or a trade?",
    "private_offer": "What is the itemized cash price without a private offer or code? Please list any conditional discounts separately.",
    "lender": "Which lender, if any, must I use? What is the itemized cash price without financing?",
    "trade_basis": "What is the all-in price before my trade? Please show the allowance, loan payoff and net equity separately.",
    "tax": "Please include all sales and use tax, title and registration for my address. What will I still owe at registration?",
    "delivery": "Is delivery required? Please include all freight, shipping and handling in the total and show the pickup price if different.",
    "percentage": "What dollar amount does the percentage fee add, what is it based on and is it in the total?",
    "recurring": "Please list all required recurring charges, how long I must pay and any cancellation fees.",
}


def amount_evidence(
    quote: Quote, source: SourceFacts, *, citations: dict[str, str] | None = None
) -> dict[str, Occurrence]:
    """Require one occurrence per amount and honor explicitly labeled prices."""
    lines = {f"charges.{i}": item for i, item in enumerate(quote.charges)}
    additions = {d.start for d in source.discounts if d.treatment == "additional"}
    candidates: list[tuple[int, str, Occurrence]] = []
    for name, amount in amount_fields(quote).items():
        prices = source.prices.get(name)
        if prices:
            # A conditional reply can give both the discounted price and
            # the price without the incentive. Neither is eligible for ranking.
            conditional = source.fine_print.terms in ("trade", "finance", "other")
            if amount not in prices or (len(prices) > 1 and not conditional):
                continue
        line = lines.get(name)
        group = line.kind if line else name
        if group in ("optional", "unknown"):
            group = "addon"
        for hit in source.amounts.get((group, amount), []):
            if line and {hit.kind, line.kind} == {"addon", "optional"}:
                continue
            exact = not line or hit.name.casefold() == line.name.casefold()
            if hit.start in additions:
                priority = -1
            elif exact:
                priority = 0
            else:
                compatible = compatible_label(line, hit) if line else None
                # Keep misplaced amounts visible for manual correction.
                # A model may never cite a conflicting row as support.
                if compatible is False and citations is not None:
                    continue
                priority = {True: 1, None: 2, False: 3}[compatible]
            candidates.append((priority, name, hit))
        for hit in source.amounts.get(("unlabeled", amount), []):
            if hit.role == "required" and line and line.kind == "optional":
                continue
            # A matching integer in free text might be a phone extension
            # or a count. Require a price cue in the full reply even if a
            # shorter citation contains exactly the digits we expected.
            if hit.supports(group) and (
                hit.role
                or line is not None
                and unassigned_cell(quote.source, hit.start, hit.text)
            ):
                candidates.append((4 if hit.role else 5, name, hit))
    # Reserve exact label matches across the entire quote first. An earlier
    # renamed fee must not take the citation for a later, equal-priced fee.
    used: set[int] = set()
    evidence = {}
    for _, name, hit in sorted(candidates, key=lambda item: item[0]):
        if name in evidence or hit.start in used:
            continue
        if citations is not None and not hit.in_excerpt(quote.source, citations[name]):
            continue
        evidence[name] = hit
        used.add(hit.start)
    return evidence


def amount_fields(quote: Quote) -> dict[str, Decimal]:
    values = {
        "selling_price": quote.selling_price,
        "claimed_otd": quote.claimed_otd,
        **{f"charges.{i}": item.amount for i, item in enumerate(quote.charges)},
    }
    return {key: value for key, value in values.items() if value is not None}


def _unverified_amount(quote: Quote, field: str) -> str:
    if field == "selling_price":
        name = "selling price"
    elif field == "claimed_otd":
        name = "out-the-door price"
    else:
        name = quote.charges[int(field.removeprefix("charges."))].name
    amount = amount_fields(quote)[field]
    return (
        f"Couldn't verify the {name} of ${amount:,.2f} in the original text. "
        "Check that it has its own written amount or ask for an itemized quote."
    )


def _subtotal(quote: Quote, kind: ChargeKind) -> Decimal | None:
    items = [item for item in quote.charges if item.kind == kind]
    if not items or any(item.amount is None for item in items):
        return None
    return sum((item.amount for item in items if item.amount is not None), Decimal(0))


def _omissions(
    quote: Quote,
    source: SourceFacts,
    missing: Counter[tuple[ChargeKind, Decimal | None]],
    evidence: dict[str, Occurrence],
) -> tuple[str, list[str]]:
    """Cite omitted obligations first. Never add disputed amounts to the total."""
    amounts: list[str] = []
    excerpts: list[str] = []
    covered = Counter(
        (hit.kind, hit.name.casefold(), line.amount)
        for i, line in enumerate(quote.charges)
        if (hit := evidence.get(f"charges.{i}")) and hit.labeled
    )
    for line, fragment in source.charges:
        if (line.kind, line.amount) not in missing or line.amount is None:
            continue
        # Two similarly priced charges may have different names. An amount
        # match alone can't tell a buyer which of the two is missing.
        key = (line.kind, line.name.casefold(), line.amount)
        if covered[key] > 0:
            covered[key] -= 1
            continue
        display = f"${line.amount:,.2f}"
        if display not in amounts:
            amounts.append(display)
        start = quote.source.find(fragment)
        if start >= 0:
            excerpt = excerpt_at(quote.source, start, start + len(fragment))
            if excerpt and excerpt not in excerpts:
                excerpts.append(excerpt)
    summary = ", ".join(amounts[:3])
    if len(amounts) > 3:
        summary += " and others"
    return summary, excerpts[:3]


def _provisional_gap(
    issues: list[Issue],
    source: SourceFacts,
    quote: Quote,
    written: Decimal,
    calculated: Decimal,
) -> str | None:
    """Explain the buyer’s entries only when an unplaced amount could explain a gap.

    Require unambiguous support for both prices and the entered items. This
    goes only into the buyer's explanation, never a request or decision field.
    """
    if (
        any(i.code not in {"unassigned", "terms", "review"} for i in issues)
        or source.prices["claimed_otd"].keys() != {written}
        or source.prices["selling_price"].keys() != {quote.selling_price}
        or any(
            len(hits) > 1
            for (kind, _), hits in source.amounts.items()
            if kind
            in {
                "selling_price",
                "claimed_otd",
                "dealer",
                "government",
                "addon",
                "credit",
            }
        )
    ):
        return None
    side = "below" if calculated < written else "above"
    return (
        f"Items entered so far total ${calculated:,.2f}, "
        f"${abs(calculated - written):,.2f} {side} the written total. "
        "An unplaced amount could explain this."
    )


def _unassigned(
    quote: Quote, source: SourceFacts, evidence: dict[str, Occurrence]
) -> Issue | None:
    """Keep unmatched dollar amounts visible when suggestions become a saved quote."""
    used = {hit.start for hit in evidence.values()}
    items = sorted(
        (
            (hit.start, hit.text, value)
            for (group, value), hits in source.amounts.items()
            if value > 0 and group in {"unlabeled", "addon", "unresolved"}
            for hit in hits
            if hit.start not in used
            and (
                (
                    group == "unlabeled"
                    # A second price row is checked against the supported
                    # figure below. Never treat its repeat as a missing fee.
                    and hit.role not in evidence
                    and (
                        hit.charge_row
                        or unassigned_cell(quote.source, hit.start, hit.text)
                    )
                )
                or group == "unresolved"
                or hit.kind == "unknown"
            )
        )
    )
    if not items:
        return None
    excerpts = []
    for start, token, _ in items[:3]:
        # Include a wrapped label if a PDF put the price on its own line.
        previous = quote.source[max(0, start - 70) : start]
        wrapped = re.search(r"(?:^|(?<=\n))[^$\d.\r\n]{1,55}\r?\n[ \t]*$", previous)
        first = start - len(wrapped[0]) if wrapped else start
        excerpt = excerpt_at(quote.source, first, start + len(token))
        if excerpt and excerpt not in excerpts:
            excerpts.append(excerpt)
    values = ", ".join(f"${value:,.2f}" for _, _, value in items[:3])
    if len(items) > 3:
        values += " and others"
    film = any(
        re.search(
            r"\b(?:window |paint protection )?film(?: (?:already )?installed)?\s*[:=]?\s*$",
            quote.source[max(0, start - 60) : start],
            re.IGNORECASE,
        )
        for start, _, _ in items[:3]
    )
    return Issue(
        code="unassigned",
        detail=f"We couldn’t match {values} to a price or item. Check what each amount covers and whether it’s required.",
        request="Is the film optional? Please show the total without it and identify any required items."
        if film
        else "Could you label each amount and confirm which items are required, optional or already included in the price?",
        topic="film" if film else None,
        excerpts=excerpts,
    )


def _price_conflict(
    source: SourceFacts, quote: Quote, evidence: dict[str, Occurrence]
) -> Issue | None:
    """Partial payments can be smaller. A stated correction can go either way."""
    # A row labeled only "Total" is insufficient to establish an OTD
    # offer. It can still contradict a separately supported amount, with
    # or without a currency sign. Keep the row available to the editor.
    others = list(source.other_totals)
    for (group, amount), hits in source.amounts.items():
        if group != "unlabeled":
            continue
        for hit in hits:
            if (
                hit.role not in {"selling_price", "claimed_otd"}
                or hit.role not in evidence
            ):
                continue
            if evidence[hit.role].start == hit.start:
                continue
            others.append(
                OtherTotal(
                    amount,
                    excerpt_at(quote.source, hit.start, hit.start + len(hit.text)),
                    "sale_update" if hit.role == "selling_price" else "correction",
                )
            )
    # Lead with an amount distinct from the selling price if both occur.
    # An ambiguous repeat must not hide a real revision or higher demand.
    for other in sorted(others, key=lambda item: item.amount == quote.selling_price):
        # "Our price is" may repeat a single unambiguous selling price.
        # A revision or an explicit final amount never gets this exception.
        if (
            other.kind == "plain_price"
            and other.amount == quote.selling_price
            and source.prices["selling_price"].keys() == {other.amount}
        ):
            continue
        sale = other.kind == "sale_update"
        total = quote.selling_price if sale else quote.claimed_otd
        if total is None or other.amount == total:
            continue
        if other.kind == "due" and other.amount < total:
            continue
        label = (
            "an amount due"
            if other.kind == "due"
            else "a selling price"
            if sale
            else "another possible price"
        )
        return Issue(
            code="price_conflict",
            detail=(
                f"The worksheet shows ${total:,.2f}. The dealer lists {label} of "
                f"${other.amount:,.2f}, a ${abs(other.amount - total):,.2f} difference."
            ),
            request="Which total applies? Please reconcile the amount due with the itemized cash price.",
            excerpts=[other.excerpt],
        )
    return None


def _difference(
    quote: Quote, source: SourceFacts, calculated: Decimal, difference: Decimal
) -> Issue:
    """An amount match is a reason to ask a question, never an automatic edit."""
    detail = f"Line items add up to ${calculated:,.2f}, a ${abs(difference):,.2f} difference."
    request = "Please reconcile the itemized charges with the written total."
    support: list[str] = []
    for discount in source.discounts:
        if (
            difference == discount.amount
            and discount.treatment == "unclear"
            and not any(
                c.kind == "credit" and c.amount == difference for c in quote.charges
            )
        ):
            detail += " That matches a discount in the text. Check if it comes off the selling price separately."
            request += (
                " Is the discount already in the selling price or a separate reduction?"
            )
            support.append(discount.excerpt)
            break
    if difference < 0 and any(
        c.kind == "optional" and c.amount == -difference for c in quote.charges
    ):
        detail += " The gap matches an item marked optional. Confirm whether the total includes it."
        request = "What is the total without optional products?"
        for line, fragment in source.charges:
            if line.kind == "optional" and line.amount == -difference:
                start = quote.source.find(fragment)
                if start >= 0:
                    support.append(
                        excerpt_at(quote.source, start, start + len(fragment))
                    )
                break
        return Issue(
            code="math",
            detail=detail,
            request=request,
            excerpts=support,
            topic="optional_products",
        )
    return Issue(code="math", detail=detail, request=request, excerpts=support)


def _conditional_issue(findings: FinePrint, restrictions: list[Terms]) -> Issue:
    labels = {
        "trade": "a trade-in",
        "finance": "dealer financing",
        "other": "financing with an unspecified lender"
        if findings.eligibility_topic == "lender"
        else "special eligibility",
    }
    conditions = [labels[kind] for kind in restrictions]
    topic = findings.eligibility_topic
    if findings.finance_conflict or findings.surcharge:
        topic = "lender"
    request = (
        _COST_QUESTIONS[topic]
        if topic
        else f"Please send the itemized cash price without {', '.join(conditions)} or any conditional discounts."
    )
    if findings.surcharge:
        request = "What is the full itemized price if I pay cash or use my own lender, including any surcharge?"

    if findings.finance_conflict:
        detail = "The dealer gives conflicting instructions about required financing."
    elif findings.surcharge and (restrictions == ["finance"] or findings.unclear_terms):
        detail = "Paying cash or using your own lender may increase this price."
    elif findings.qualified_answer:
        detail = "The answer about cash terms is incomplete or has an exception. Check the full statement."
        request = "Does the full cash price apply without financing, a trade-in or special eligibility? Please explain any exceptions."
    elif findings.unclear_terms:
        # 'Financing: yes' and 'finance through us' can refer to the same
        # requirement. Neither establishes a second, unspecified lender.
        names = [labels[kind] for kind in restrictions if kind != "other"]
        asks = list(dict.fromkeys(names + findings.unclear_terms))
        uncertain = " or ".join(asks)
        detail = f"Check whether this price requires {uncertain}."
        request = f"Does this price require {uncertain}? Please confirm the cash price without {'it' if len(asks) == 1 else 'either'}."
    elif restrictions == ["other"] and not topic and "credit" in findings.excerpts:
        detail = "A discount may not apply. Check which reductions you can use at this price."
    else:
        detail = f"This price depends on {' and '.join(conditions)}."
    return Issue(
        code="conditional",
        detail=detail,
        request=request,
        excerpts=findings.excerpts.get("conditional", []),
        topic=topic,
    )


def _check(
    offer: Offer,
    budget: Decimal | None,
    today: date,
    source: SourceFacts | None,
    *,
    require_source: bool,
    registration_state: str | None,
    place_starts: set[int],
    linked: Issue | None = None,
) -> CheckedOffer:
    quote = offer.quote
    if not quote:
        return CheckedOffer(
            id=offer.id,
            status="listing",
            issues=[
                Issue(
                    code="quote",
                    detail="Only an advertised price is available.",
                    request="Please send a written, itemized out-the-door quote for this vehicle.",
                )
            ],
        )

    issues: list[Issue] = []
    assert source is not None
    findings = source.fine_print
    issues.extend(findings.scope)

    def issue(
        code: str,
        detail: str,
        request: str | None = None,
        support: list[str] | None = None,
        topic: CostTopic | None = None,
    ) -> None:
        excerpts = support or findings.excerpts.get(code, [])
        issues.append(
            Issue(
                code=code,
                detail=detail,
                request=request,
                excerpts=excerpts,
                topic=topic,
            )
        )

    if require_source and not quote.source:
        issue(
            "missing_source",
            "Add the dealer text to check the price and conditions. Figures alone stay out of this purchase’s comparison.",
            "Please send a complete written quote including all charges and conditions.",
        )
    evidence = amount_evidence(quote, source)
    filled = filled_headings(
        source.fee_items,
        {hit.start: hit.kind for hit in evidence.values() if hit.labeled},
    )
    missing_amounts = unpriced_rows(quote.source, filled=filled)
    if missing_amounts:
        issue(
            "unpriced_line",
            "Some line items have no clear amount. Check the original before comparing totals.",
            "Could you itemize all charges and mark which are included in the price?",
            missing_amounts,
        )
    valid_through, deadline = check_validity(findings.window, quote.expires_on, today)
    if deadline:
        issues.append(deadline)
    if findings.partial_total:
        issue(
            "partial_total",
            findings.partial_total,
            _COST_QUESTIONS[findings.cost_topic]
            if findings.cost_topic
            else "Please confirm the price with all taxes and required fees before any deposit or down payment, trade allowance or payoff.",
            topic=findings.cost_topic,
        )
    restrictions = list(findings.restrictions)
    if quote.terms in ("trade", "finance", "other") and quote.terms not in restrictions:
        restrictions.append(quote.terms)
    terms = restrictions[0] if restrictions else quote.terms
    if terms == "unknown":
        issue(
            "terms",
            "Cash purchase terms are unclear.",
            "Does this price require dealer financing, a trade or a special incentive?",
        )
    elif terms != "cash":
        issues.append(_conditional_issue(findings, restrictions))

    if "finance" in restrictions and findings.loan_condition:
        issue(
            "finance_terms",
            "The financing offer has specific borrowing or payoff terms. A standard loan comparison could miss them.",
            "Please confirm the required amount financed, down payment, APR, term, minimum payments and any early payoff costs.",
            [findings.loan_condition],
        )

    total = quote.claimed_otd
    multiple_totals = len(source.prices["claimed_otd"]) > 1
    multiple_prices = len(source.prices["selling_price"]) > 1
    if total is None:
        issue(
            "total",
            "There is more than one out-the-door total. Check the current offer."
            if multiple_totals
            else "Check which amount, if any, is the full out-the-door price.",
            "Please confirm the full out-the-door total in writing, before any down payment.",
        )
    if quote.selling_price is None:
        issue(
            "price",
            "There is more than one selling price. Check the current offer."
            if multiple_prices
            else "Confirm the selling price before fees.",
            "Please confirm the selling price after included discounts, before fees.",
        )

    subtotals = Subtotals(
        dealer=_subtotal(quote, "dealer"),
        government=_subtotal(quote, "government"),
        addon=_subtotal(quote, "addon"),
        optional=_subtotal(quote, "optional"),
        credit=_subtotal(quote, "credit"),
    )
    if subtotals.dealer is None:
        issue(
            "dealer",
            "Dealer fees are missing or incomplete.",
            "Please itemize all dealer and documentation fees, even if the amount is zero.",
        )
    registration = registration_tax(
        quote.source,
        registration_state,
        source,
        require_source=require_source,
        place_starts=place_starts,
    )
    if registration.question:
        issues.append(registration.question)
    elif subtotals.government is None:
        issue(
            "government",
            "Tax and registration costs are missing or incomplete.",
            "Please itemize sales tax, title, registration and other government charges.",
        )
    elif (
        not registration.none_due
        and not findings.partial_total
        and not any(item.code == "tax_calculation" for item in findings.scope)
        and (
            uncovered := missing_tax(
                quote.source,
                [
                    (c.name, fragment)
                    for c, fragment in source.charges
                    if c.kind == "government"
                ],
            )
        )
    ):
        issue(
            "government",
            "Government charges are listed, but sales tax isn’t accounted for.",
            "Does this total include all sales and use tax for my address? Please show the amount or confirm why none is due.",
            [uncovered],
            topic="tax",
        )
    required = Counter(
        (c.kind, c.amount) for c, _ in source.charges if c.kind == "addon"
    )
    recorded = Counter((c.kind, c.amount) for c in quote.charges if c.kind == "addon")
    missing_products = required - recorded
    if (
        quote.addons == "unknown"
        or (quote.addons == "listed" and subtotals.addon is None)
        or (quote.addons == "none" and any(c.kind == "addon" for c in quote.charges))
        or any(c.kind == "unknown" for c in quote.charges)
        or ("addons" in findings.excerpts and not recorded)
        or findings.conflicting_product
        or len(findings.required_products) > recorded.total()
        or missing_products
    ):
        detail = "Required extras need clarification."
        support = [
            excerpt_at(quote.source, hit.start, hit.start + len(hit.text))
            for i, charge in enumerate(quote.charges)
            if charge.kind == "unknown" and (hit := evidence.get(f"charges.{i}"))
        ][:3]
        if findings.conflicting_product:
            detail = "A product is described as both optional and required. Ask which terms apply."
        elif missing_products:
            prices, support = _omissions(quote, source, missing_products, evidence)
            detail = f"Check the required add-ons. Your worksheet is missing {prices} in this category."
        issue(
            "addons",
            detail,
            "Which products are mandatory? Please list their prices or confirm there are none.",
            support,
        )
    credit = credit_issue(source.discounts, quote.charges)
    disputed_discount = "credit" in findings.excerpts and (
        any(d.treatment in {"included", "additional"} for d in source.discounts)
        or any(c.kind == "credit" for c in quote.charges)
    )
    if disputed_discount:
        credit = Issue(
            code="credit",
            detail="A written discount may not apply. Check the cash price before subtracting it.",
            request="Which discounts are approved for a cash purchase? Please show the total without any conditional credits.",
            excerpts=findings.excerpts["credit"],
        )
    if credit:
        issues.append(credit)

    if quote.source:
        if summary := check_summaries(quote, source.summaries, evidence):
            issues.append(summary)
        if labels := conflicting_labels(quote, evidence):
            issues.append(labels)
        if overlap := overlapping_charges(quote, evidence, source.components):
            issues.append(overlap)
        # A typed replacement or a choice among several figures cannot
        # establish what a seller credited against the printed full price.
        gross = total if source.prices["claimed_otd"].keys() == {total} else None
        if payment := balance_issue(source.payments, gross):
            issues.append(payment)
        if conflict := _price_conflict(source, quote, evidence):
            issues.append(conflict)
        if unassigned := _unassigned(quote, source, evidence):
            issues.append(unassigned)
        missing = amount_fields(quote).keys() - evidence.keys()
        if credit:
            # One specific discount warning is clearer than repeating a
            # general missing-source warning about the same reduction.
            missing -= {
                f"charges.{i}"
                for i, c in enumerate(quote.charges)
                if c.kind == "credit"
            }
        # Evidence also has to work in the other direction. An omitted line
        # can leave a plausible but incomplete total. A repeated mention of
        # the same labeled fee should not require paying it twice.
        fee_lines = {
            (line.kind, line.name.casefold(), line.amount)
            for line, _ in source.charges
            if line.kind in ("dealer", "government") and line.amount
        }
        expected_fees = Counter((kind, amount) for kind, _, amount in fee_lines)
        entered_fees = Counter((line.kind, line.amount) for line in quote.charges)
        missing_fees = expected_fees - entered_fees
        if missing or source.too_long or missing_fees:
            detail = "Some figures are missing or conflict with the attached text. Check for repeated fees or multiple quotes."
            support = []
            if missing_fees:
                prices, support = _omissions(quote, source, missing_fees, evidence)
                detail = f"Check the dealer and government charges. Your worksheet is missing a match for {prices}."
            elif (
                missing == {"claimed_otd"}
                and total is not None
                and not source.too_long
                and len(source.prices["claimed_otd"]) == 1
                and total not in source.prices["claimed_otd"]
            ):
                # A buyer may have edited a total. Describe the discrepancy
                # with the source separately from any dealer arithmetic.
                written = next(iter(source.prices["claimed_otd"]))
                detail = (
                    f"Your worksheet shows ${total:,.2f}. The text shows "
                    f"${written:,.2f}, a ${abs(written - total):,.2f} difference. "
                    "Check the total against the latest quote."
                )
            elif len(missing) == 1 and not source.too_long:
                detail = _unverified_amount(quote, next(iter(missing)))
            issue(
                "source",
                detail,
                "Please reconfirm all figures together in a single written quote.",
                support,
            )
    if source.identity.conflicts(offer.reference):
        detail = (
            "The VIN in the quote looks damaged. Check all 17 characters against the original."
            if source.identity.damaged
            else "The quote references a different VIN, stock number or multiple vehicles."
        )
        issues.append(
            Issue(
                code="identity",
                detail=detail,
                request="Please confirm the price for just the requested vehicle with its full VIN or stock number.",
                excerpts=source.identity.excerpts,
            )
        )

    # No hybrid figures or list of hypothetical omissions when the source
    # cannot be interpreted as a single USD quote in the first place.
    separate = linked is not None or any(
        alert.code in {"currency", "history"} for alert in findings.scope
    )
    if separate:
        issues = list(findings.scope)
        if linked:
            # Cite the financing message only on its own side of the pair.
            issues.insert(0, linked.model_copy(update={"excerpts": []}))
        evidence = {}
    # Equity or debt can already be in either price. Establish the gross
    # basis before comparing a sum or asking about a difference.
    # Neither the line sum nor a saving against an ad is reliable while
    # a fee could still come back. Never assume the waiver is worth zero.
    waiver = any(i.topic == "waiver" for i in issues)
    trade_unclear = findings.cost_topic == "trade_basis"
    calculated = difference = None
    entered: str | None = None
    # "All mandatory items included" doesn't tell us if there are extras.
    # A gap between otherwise well-sourced lines and the written price is
    # still worth showing. Never present an apparent match as a complete sum.
    partial_lines = (
        quote.addons == "unknown"
        and subtotals.addon is None
        and total is not None
        and not missing_products
        and not findings.required_products
        and bool(quote.source)
        and all(i.code in {"review", "addons", "terms", "validity"} for i in issues)
    )
    if (
        not separate
        and not trade_unclear
        and not waiver
        and not missing_amounts
        and not any(
            i.topic == "prior_price"
            or (i.code == "price_conflict" and i.topic == "deposit_basis")
            for i in issues
        )
        and not any(
            i.code
            in {
                "split_amount",
                "tax_calculation",
                "charge_label",
                "charge_overlap",
                "subtotal",
                "optional_total",
            }
            for i in issues
        )
        and not (multiple_totals and total is None)
        and quote.selling_price is not None
        and subtotals.dealer is not None
        and subtotals.government is not None
        and not any(i.code == "credit" for i in issues)
        and all(
            c.kind != "unknown" and (c.kind != "addon" or c.amount is not None)
            for c in quote.charges
        )
        and (quote.addons == "none" or subtotals.addon is not None or partial_lines)
    ):
        calculated = (
            quote.selling_price
            + subtotals.dealer
            + subtotals.government
            + (subtotals.addon or 0)
            - (subtotals.credit or 0)
        )
        if total is not None:
            difference = calculated - total
            # A gap with unverified or omitted figures could be our own
            # transcription. Preserve balanced arithmetic and its separate
            # evidence warnings, but never ask a seller to reconcile this.
            unverified = any(
                i.code in {"unassigned", "source", "missing_source", "price_conflict"}
                for i in issues
            )
            if difference and unverified:
                entered = _provisional_gap(issues, source, quote, total, calculated)
            if (partial_lines and not difference) or (difference and unverified):
                calculated = difference = None
            elif difference:
                # Ask where the seller counted a component before treating
                # that exact amount as a separate arithmetic discrepancy.
                component = next(
                    (
                        part
                        for part in source.components
                        if part.amount == abs(difference)
                    ),
                    None,
                )
                if component:
                    issues.append(component_issue(component))
                    calculated = difference = None
                else:
                    issues.append(_difference(quote, source, calculated, difference))
        elif any(i.code == "unassigned" for i in issues):
            # With neither a confirmed total nor all the rows, a subtotal
            # would look like the price for the whole car.
            calculated = None
    if not separate and not quote.reviewed:
        issue(
            "review",
            "Check the figures, vehicle and conditions against the written quote.",
            "Please confirm this total applies to the exact vehicle and includes all required costs.",
        )

    codes = {item.code for item in issues}
    printed = None
    # If a discount in the written calculation no longer applies, the
    # difference itself may be explained. Ask about the discount first.
    unreliable_rows = {
        "price_conflict",
        "currency",
        "history",
        "identity",
        "unconfirmed",
        "expired",
        "not_started",
        "split_amount",
        "tax_calculation",
        "unpriced_line",
        "optional_total",
        "charge_label",
        "charge_overlap",
    }
    if (
        not disputed_discount
        and not trade_unclear
        and not waiver
        and codes.isdisjoint(unreliable_rows)
        and (calculated is None or total is None or "unassigned" in codes)
    ):
        printed = written_lines(quote)
        if printed:
            # A partial worksheet may balance precisely because it missed a
            # printed fee. Prefer the complete row evidence in that case.
            calculated = difference = None
    if entered and not printed:
        for item in issues:
            if item.code == "unassigned":
                item.detail += " " + entered
    result = CheckedOffer(
        id=offer.id,
        status="incomplete" if issues else "ready",
        effective_terms=terms,
        restrictions=restrictions,
        valid_through=valid_through,
        subtotals=subtotals,
        calculated_total=calculated,
        written_lines=printed,
        difference=difference,
        delta_from_listing=(
            total - offer.advertised_price
            if not separate
            and not waiver
            and total is not None
            and offer.advertised_price is not None
            else None
        ),
        budget_remaining=budget - total
        if budget is not None and total is not None and not issues
        else None,
        issues=issues,
        deposit_request=None
        if codes & {"history", "unconfirmed"}
        else deposit_request(quote.source),
        payment_pitch=None
        if total is not None
        or codes
        & {"history", "identity", "unconfirmed", "currency", "expired", "split_amount"}
        else payment_pitch(quote.source),
        evidence={key: hit.text for key, hit in evidence.items()},
        evidence_locations={
            key: AmountLocation(start=hit.start, labeled=hit.labeled)
            for key, hit in evidence.items()
        },
    )
    if "expired" in codes:
        result.status = "expired"
    elif codes & {"math", "identity", "source", "price_conflict"}:
        result.status = "mismatch"
    elif "conditional" in codes:
        result.status = "conditional"
        # Only a single, unambiguous financing requirement permits a
        # conditional order check. A buyer may review that worksheet before
        # saving it. Never supply a loan price until they have done so.
        if (
            codes <= {"conditional", "review"}
            and restrictions == ["finance"]
            and not findings.surcharge
            and not findings.finance_conflict
            and result.difference == 0
            and all(len(prices) <= 1 for prices in source.prices.values())
        ):
            if "review" in codes:
                result.finance_review = True
            else:
                result.finance_price = total
    return result


def compare(request: CompareRequest, *, today: date) -> Comparison:
    rows: list[CheckedOffer] = []
    first_seen: dict[str, str] = {}
    conflicts = set(request.possible_revisions)
    places: dict[tuple[str, bool], set[int]] = {}
    if request.require_source:
        for proof in request.tax_place_matches:
            places.setdefault((proof.id, proof.dealer), set()).add(proof.start)
    options: list[
        tuple[Offer, CheckedOffer, CheckedOffer, SourceFacts, SourceFacts]
    ] = []
    for item in request.offers:
        source = scan_source(item.quote.source) if item.quote else None
        linked = linked_conflict(item)
        rows.append(
            _check(
                item,
                request.budget,
                today,
                source,
                linked=linked,
                place_starts=places.get((item.id, False), set()),
                require_source=request.require_source,
                registration_state=request.registration_state,
            )
        )
        if source is None:
            continue
        vins = source.identity.vins | find_references(item.reference).vins
        if item.dealer_option is not None:
            # Each source is checked alone. Only the primary quote is a
            # shopping candidate. The alternate exists solely for loan math.
            alternate = Offer(
                id=item.id, reference=item.reference, quote=item.dealer_option
            )
            second = scan_source(item.dealer_option.source)
            dealer = _check(
                alternate,
                None,
                today,
                second,
                place_starts=places.get((item.id, True), set()),
                require_source=request.require_source,
                registration_state=request.registration_state,
            )
            if linked:
                dealer.issues = [
                    linked,
                    *(
                        issue
                        for issue in dealer.issues
                        if issue.code != linked.code
                        or issue.excerpts != linked.excerpts
                    ),
                ]
            options.append((item, rows[-1], dealer, source, second))
            vins |= second.identity.vins
        # Unlike a stock number or a VIN suffix, a full VIN identifies a
        # vehicle across dealers. Check the text too, even if unreviewed.
        for vin in vins:
            prior = first_seen.setdefault(vin, item.id)
            if prior != item.id:
                conflicts.update((prior, item.id))

    for row in rows:
        if row.id in conflicts:
            row.status = "mismatch"
            row.budget_remaining = row.finance_price = None
            row.finance_review = False
            row.issues.insert(
                0,
                Issue(
                    code="duplicate",
                    detail=(
                        "Another active quote may be for this car. Archive the outdated offer "
                        "or correct the vehicle IDs before comparing."
                    ),
                ),
            )

    for offer, outside, dealer, first, second in options:
        outside.lender_comparison = lender_comparison(
            offer, outside, dealer, first, second, duplicate=offer.id in conflicts
        )

    ranked = sorted(
        row.calculated_total
        for row in rows
        if row.status == "ready" and row.calculated_total is not None
    )
    for row in rows:
        if row.status == "ready" and row.calculated_total is not None:
            row.rank = 1 + ranked.index(row.calculated_total)
    return Comparison(
        results=rows,
        best_ids=[row.id for row in rows if row.rank == 1],
        savings=ranked[1] - ranked[0] if len(ranked) > 1 else None,
        as_of=today,
    )
