"""Conservative suggestions for labeled prices in US dealer correspondence.

The buyer always reviews suggestions. This reader does not guess tax rates,
calculate missing written totals, combine messages or treat a payment as OTD.
"""

import re
from dataclasses import dataclass, field
from decimal import Decimal
from heapq import merge

from app.domain.buyer import Charge, ChargeKind, Issue, Quote, SuggestedQuote
from app.services.quote_answers import answers_no_products
from app.services.quote_arithmetic import (
    Addend,
    WorksheetRow,
    added_cells,
    column_dashes,
    non_price_positions,
    printed_role,
    reference_rows,
    statement_role,
    unassigned_cell,
)
from app.services.quote_attribution import OUTSIDE_REFERENCE
from app.services.quote_balance import DOWN_ROW, Payment, payment_row
from app.services.quote_components import Component, included_cost
from app.services.quote_context import DOLLAR_NUMBER
from app.services.quote_discounts import WrittenDiscount, read_discount
from app.services.quote_excerpts import excerpt_at
from app.services.quote_fee_fields import FeeItem, HeadingArea, form_fields
from app.services.quote_fragments import split_amounts
from app.services.quote_labels import Label, label_amount, listed_role
from app.services.quote_places import NamedTax, named_taxes
from app.services.quote_tax import rate_without_charge, tax_calculations
from app.services.quote_terms import FinePrint, fine_print
from app.services.vehicle_reference import VehicleReferences, find_references

# Prefer full grouped numbers. Do not match part of a VIN, malformed grouping,
# excess precision or a percent. Keep exact spans for the review UI.
AMOUNT = re.compile(
    r"(?<![\w$])(?<!\d[.,])(?:\$\s*)?"
    rf"(?P<number>{DOLLAR_NUMBER})"
    r"(?P<thousands>[Kk])?(?![\w%]|[.,]\d)"
)
# An attached minus, or one at the end of a cell, differs from a
# separator surrounded by spaces ("$225 - Doc fee").
_TRAILING_MINUS = re.compile(
    r"[-−](?=[ \t])|[ \t]*[-−–—]+[ \t]*(?:[|;]|\.(?=\s|$)|\r?\n|$)"
)
_INSTALLMENT = re.compile(
    r"\s*(?:/\s*(?:mo|month)\b|(?:a |per )?(?:mo|month|monthly|week|weekly)\b|"
    r"down\b(?! payment (?:is )?not (?:needed|required))|%|per\s?cent\b|[-/]\d)",
    re.IGNORECASE,
)
_NO_DEALER_FEES = re.compile(
    r"\bno (?:dealer|dealership) fees\b(?=\s*(?:$|[.;,!\n]))", re.IGNORECASE
)
# Only inherit joint terms when the dealer explicitly applies them to both
# products in a price pair. Never infer add-ons by closing a gap in a total.
_PRODUCT = r"[A-Za-z][\w-]{0,19}(?: [\w-]{1,20}){0,4}"
_PRODUCT_PRICE = r"\$\s*[\d,]{1,10}(?:\.\d{1,2})?"
_PAIR = re.compile(
    r"\b(?:delivered with|(?:dealer[- ]installed )?(?:add[- ]?ons|accessories|products):)\s+"
    rf"(?P<first>{_PRODUCT}) for (?P<a>{_PRODUCT_PRICE}) and "
    rf"(?P<second>{_PRODUCT}) for (?P<b>{_PRODUCT_PRICE})[.;,]"
    r"(?:\s*both(?: accessories| products| add[- ]?ons)? are (?P<terms>mandatory|required|optional|removable)\b)?",
    re.IGNORECASE,
)


def as_decimal(match: re.Match[str]) -> Decimal:
    return Decimal(match["number"].replace(",", ""))


@dataclass(frozen=True, slots=True)
class Occurrence:
    text: str
    start: int
    labeled: bool
    name: str
    kind: ChargeKind | None
    role: str | None = None

    def in_excerpt(self, source: str, excerpt: str) -> bool:
        """Require the cited span to cover this occurrence's entire number.

        It can omit the dollar sign. Check all possible placements around
        the token, including a repeated label elsewhere in the same email.
        """
        first = self.start
        if self.text.startswith("$"):
            first += len(self.text) - len(self.text[1:].lstrip())
        last = self.start + len(self.text)
        return (
            source.find(excerpt, max(0, last - len(excerpt)), first + len(excerpt)) >= 0
        )

    @property
    def charge_row(self) -> bool:
        return self.role in {"charge", "required", "government", "dealer"}

    def supports(self, group: str) -> bool:
        # A spare amount might be a fee. Only a written reduction can
        # support subtracting it, even when the numbers otherwise add up.
        if group == "credit":
            return False
        if self.role in {"charge", "required"}:
            return group in {"government", "dealer", "addon"}
        return not self.role or self.role == group


@dataclass(frozen=True, slots=True)
class OtherTotal:
    amount: Decimal
    excerpt: str
    kind: str


@dataclass
class SourceFacts:
    """Source-only observations shared by the reader and comparison checks."""

    fine_print: FinePrint
    identity: VehicleReferences
    amounts: dict[tuple[str, Decimal], list[Occurrence]] = field(default_factory=dict)
    prices: dict[str, dict[Decimal, str]] = field(
        default_factory=lambda: {"selling_price": {}, "claimed_otd": {}}
    )
    charges: list[tuple[Charge, str]] = field(default_factory=list)
    advertised: dict[Decimal, str] = field(default_factory=dict)
    other_totals: list[OtherTotal] = field(default_factory=list)
    discounts: list[WrittenDiscount] = field(default_factory=list)
    summaries: list[WorksheetRow] = field(default_factory=list)
    components: list[Component] = field(default_factory=list)
    payments: list[Payment] = field(default_factory=list)
    fee_items: dict[int, FeeItem] = field(default_factory=dict)
    places: dict[int, NamedTax] = field(default_factory=dict)
    heading_areas: list[HeadingArea] = field(default_factory=list)
    too_long: bool = False

    def record(
        self,
        group: str,
        amount: Decimal,
        token: re.Match[str],
        name: str,
        kind: ChargeKind | None,
    ) -> None:
        # A zero frequently fills an unrelated empty field. Verifying the
        # absence of a charge needs its own label or an explicit denial.
        if not amount and group in {"unlabeled", "unresolved"}:
            return
        labeled = group != "unlabeled"
        role = None if labeled else printed_role(token.string, token.start())
        if not labeled and role in {None, "charge"}:
            role = listed_role(token) or role or statement_role(token)
        hit = Occurrence(token[0], token.start(), labeled, name, kind, role)
        self.amounts.setdefault((group, amount), []).append(hit)


def _check_additions(
    text: str, terms: dict[int, Addend], facts: SourceFacts
) -> Issue | None:
    """Every operand matters, even when a typed worksheet omits a repeated one."""
    hits = {
        hit.start: (group, amount)
        for (group, amount), matches in facts.amounts.items()
        for hit in matches
        if hit.start in terms
    }
    seen: set[tuple[str, Decimal | None]] = set()
    for start, term in terms.items():
        group, amount = hits.get(start, ("", None))
        if term.first:
            seen.clear()
        key = term.name.casefold(), amount
        supported = (
            group == "selling_price"
            if term.first
            else group in {"dealer", "government", "addon"}
        )
        if not supported or key in seen:
            return Issue(
                code="unassigned",
                detail="A term in the printed sum is unclear or repeated. Check the original breakdown.",
                request="Could you label each term in the total and confirm which charges apply?",
                excerpts=[excerpt_at(text, start, start + 1)],
            )
        seen.add(key)
    return None


def scan_source(text: str) -> SourceFacts:
    references, discounts = reference_rows(text)
    summaries = [row for row in references if row.kind != "list"]
    pretax = frozenset(row.label_start for row in summaries if row.kind == "pretax")
    places = named_taxes(text)
    fields = form_fields(text, {pos for pos, place in places.items() if place.complete})
    facts = SourceFacts(
        places=places,
        fine_print=fine_print(text, pretax=pretax),
        summaries=summaries + fields.subtotals,
        discounts=discounts,
        identity=find_references(text),
        fee_items=fields.fees,
        heading_areas=fields.areas,
    )
    if fields.missing_total:
        facts.fine_print.scope.append(
            Issue(
                code="unconfirmed",
                detail="A price heading has no clear dollar amount below it. Confirm the current total.",
                request="Could you confirm the current itemized cash out-the-door price for this vehicle?",
                excerpts=[fields.missing_total],
            )
        )
    excluded, split = split_amounts(text)
    excluded.update(non_price_positions(text))
    for area in fields.areas:
        excluded.add(area.start)
        if len(area.code) > 5:
            excluded.add(area.start + 6)
    excluded.update(facts.fine_print.buyer_question)
    # A reference total can never supply a price, a fee or a credit,
    # even if a buyer types its value into a worksheet field.
    excluded.update(row.start for row in references)
    excluded.update(row.start for row in fields.subtotals if row.parts)
    excluded.update(row.start for row in discounts)
    bases, taxes, uncertain_tax = tax_calculations(text)
    excluded.update(bases)
    if split:
        facts.fine_print.scope.append(split)
    pairs = {}
    unconfirmed = set()
    for match in _PAIR.finditer(text):
        if not match["terms"]:
            # A familiar product name in a pair is not a term for either.
            unconfirmed.update((match.start("a"), match.start("b")))
            continue
        kind = (
            "optional"
            if match["terms"].lower() in ("optional", "removable")
            else "addon"
        )
        for key, name in (("a", "first"), ("b", "second")):
            pairs[match.start(key)] = (match[name], kind, match[0])
    tokens = merge(
        AMOUNT.finditer(text), _NO_DEALER_FEES.finditer(text), key=lambda t: t.start()
    )
    separators = column_dashes(text)
    additions = added_cells(text)
    outside = {m.start("amount") for m in OUTSIDE_REFERENCE.finditer(text)}
    optional: list[str] = []
    consumed = 0
    for index, token in enumerate(tokens):
        if (
            token.start() < consumed
            or token.start() in facts.identity.positions
            or token.start() in excluded
        ):
            continue
        if index >= 500:
            facts.too_long = True
            break
        if token.re is _NO_DEALER_FEES:
            consumed = token.end()
            facts.record("dealer", Decimal(0), token, "Dealer fees", "dealer")
            facts.charges.append(
                (Charge(kind="dealer", name="Dealer fees", amount=Decimal(0)), token[0])
            )
            continue
        amount = as_decimal(token)
        # A validated sticker-to-sale discount is already accounted for
        # above. Never convert any other trailing minus into a positive
        # fee or price, even if a cropped citation omits the sign.
        if token.start() in outside or _TRAILING_MINUS.match(text, token.end()):
            facts.record("unresolved", amount, token, "", None)
            continue
        # K abbreviations can challenge a written total or a receipt, but
        # cannot prove a worksheet field or supply a discount.
        value = amount * 1000 if token["thousands"] else amount
        if payment := payment_row(text, token, value):
            facts.payments.append(payment)
            if payment.kind == "balance":
                facts.other_totals.append(OtherTotal(value, payment.text, "due"))
            consumed = token.end()
            continue
        after = text[token.end() : token.end() + 100]
        if _INSTALLMENT.match(after) and not DOWN_ROW.match(after):
            continue
        if tax := taxes.get(token.start()):
            name, line = tax
            consumed = token.end()
            facts.record("government", amount, token, name, "government")
            facts.charges.append(
                (Charge(name=name, kind="government", amount=amount), line)
            )
            continue
        if token.start() in unconfirmed:
            facts.record("unlabeled", amount, token, "", None)
            continue
        if pair := pairs.get(token.start()):
            consumed = token.end()
            name, kind, excerpt = pair
            facts.record("addon", amount, token, name, kind)
            facts.charges.append((Charge(kind=kind, name=name, amount=amount), excerpt))
            continue
        term = additions.get(token.start())
        label = label_amount(
            text,
            token,
            consumed,
            column_dash=token.start() in separators,
            answer_end=fields.answers.get(token.start()),
            addend=term.name if term else None,
        )
        place = places.get(token.start())
        if (
            place
            and place.complete
            and (
                label.group == "unlabeled"
                or label.group == "government"
                and label.name.casefold() in {"tax", "sales tax"}
                and not label.included
                and not label.conflicting
            )
        ):
            label = Label(
                "government", "Sales tax", place.start, place.end, "government"
            )
        # An explicit item beneath a form heading can supply a missing
        # fee label. Retain any existing role, exclusion or other warning.
        item = facts.fee_items.get(token.start())
        if (
            item
            and token.start() not in fields.answers
            and (
                label.group == "unlabeled"
                and (item.kind == "dealer" or item.name == "Sales tax" or item.part)
                or item.kind == "dealer"
                and label.group == "dealer"
                and label.name.casefold() == "dealer fees"
                or item.part
                and label.group == item.kind == "government"
                and label.name.casefold()
                in {"title and registration", "title & registration"}
            )
        ):
            start = item.start if label.group == "unlabeled" else label.start
            label = Label(item.kind, item.name, start, item.end, item.kind)
        consumed = label.end
        group = label.group
        # An explicitly removed product is not an unresolved positive
        # charge even when a printed row would otherwise imply a cost.
        if group == "cancelled":
            continue
        if not token["thousands"] and (
            part := included_cost(text, label, token, amount)
        ):
            consumed = part.end
            facts.components.append(part)
            excerpt = part.text
        else:
            excerpt = text[label.start : label.end]
        if (
            label.charge == "optional"
            and (label.included or term)
            and len(optional) < 3
        ):
            optional.append(excerpt_at(text, label.start, label.end))
        if group == "possible_zip":
            if not any(
                alert.code == "price_conflict" for alert in facts.fine_print.scope
            ):
                facts.fine_print.scope.append(
                    Issue(
                        code="price_conflict",
                        detail="The five digits after “for” could be a ZIP or a price. Confirm which amount applies.",
                        request="Please list the cash out-the-door price and registration ZIP separately.",
                        excerpts=[excerpt_at(text, label.start, label.end)],
                    )
                )
            continue
        if token["thousands"]:
            # An abbreviated price may conflict with the written worksheet.
            # Never use it for a field, a charge, or a second worksheet.
            if group == "selling_price":
                group = "sale_update"
            elif group in {"claimed_otd", "plain_price"}:
                group = "correction"
            elif group not in {"unresolved", "correction", "sale_update"}:
                continue
            amount = value
        elif group == "correction" and statement_role(token) == "claimed_otd":
            # A worded OTD can support an explicit correction. As with
            # printed totals it can still contradict a separate worksheet.
            # It never fills a field on its own.
            group = "unlabeled"
        if group in {"correction", "sale_update", "plain_price"}:
            # Never reuse these figures as worksheet evidence or a new price.
            facts.other_totals.append(
                OtherTotal(
                    amount,
                    excerpt_at(text, label.start, label.end),
                    kind=group,
                )
            )
            continue
        if label.charge == "addon" or label.conflicting:
            facts.fine_print.product(
                label.name, excerpt_at(text, label.start, label.end)
            )
            facts.fine_print.conflicting_product |= label.conflicting
        if group in ("unlabeled", "credit", "excluded") and (
            discount := read_discount(
                text, token, amount, after_sale=bool(facts.prices["selling_price"])
            )
        ):
            if discount.can_back_credit:
                if group == "excluded":
                    continue
                facts.record("credit", amount, token, "Dealer discount", "credit")
            facts.discounts.append(discount)
            continue
        if group == "excluded":
            if printed_role(text, token.start()) in {"charge", "required"}:
                facts.record("unresolved", amount, token, "", None)
            continue
        # A dash can be a column separator, minus sign or bullet. An
        # unexplained signed amount is neither a supported credit nor
        # evidence for another field with coincidentally matching digits.
        if group == "credit":
            if re.search(
                r"[-−–—‐‑]\s*$", text[max(0, token.start() - 12) : token.start()]
            ) and (
                token[0].startswith("$")
                or re.fullmatch(r"[\d,]+\.\d{2}", token[0])
                or printed_role(text, token.start()) in {"charge", "required"}
            ):
                facts.record("unresolved", amount, token, "", None)
            # The suffix of a model or stock code (e.g. CX-5) is neither
            # a missing dollar amount nor a reduction in the price.
            continue
        facts.record(group, amount, token, label.name, label.charge)
        if group == "unlabeled":
            continue
        if group == "advertised_price":
            if amount > 0:
                facts.advertised[amount] = excerpt
        elif group in facts.prices:
            if amount > 0:
                facts.prices[group][amount] = excerpt
        elif label.charge is not None:
            charge = Charge(kind=label.charge, name=label.name, amount=amount)
            facts.charges.append((charge, excerpt))
    seen: set[Decimal] = set()
    for discount in facts.discounts:
        if "credit" in facts.fine_print.excerpts:
            # A later qualification may change which discount is owed.
            # Leave the written amount in evidence, out of suggested charges.
            break
        if discount.treatment == "additional" and discount.amount not in seen:
            seen.add(discount.amount)
            facts.charges.append(
                (
                    Charge(
                        kind="credit",
                        name="Additional dealer discount",
                        amount=discount.amount,
                    ),
                    discount.excerpt,
                )
            )
    if additions and (alert := _check_additions(text, additions, facts)):
        facts.fine_print.scope.append(alert)
    if optional:
        facts.fine_print.scope.append(
            Issue(
                code="optional_total",
                detail="The written price may include an optional product. Confirm the cash price without it.",
                request="What is the total without optional products?",
                topic="optional_products",
                excerpts=optional,
            )
        )
    if not uncertain_tax:
        uncertain_tax = rate_without_charge(
            text, (c.name for c, _ in facts.charges if c.kind == "government")
        )
    if uncertain_tax:
        facts.fine_print.scope.append(uncertain_tax)
    return facts


def apply_fine_print(draft: SuggestedQuote, facts: SourceFacts) -> None:
    """Use restrictions from the entire message even for a shorter AI citation."""
    quote = draft.quote
    if (
        not facts.fine_print.scope
        and not facts.identity.multiple
        and not facts.too_long
        and len(facts.advertised) == 1
    ):
        amount, excerpt = next(iter(facts.advertised.items()))
        draft.advertised_price = amount
        draft.evidence["advertised_price"] = excerpt
    elif len(facts.advertised) > 1:
        draft.notes.append(
            "Multiple advertised prices. Check which ad applies to this vehicle."
        )
    for alert in facts.fine_print.scope:
        draft.notes.insert(0, alert.detail)
        if alert.code in {"split_amount", "optional_total"} or alert.topic == "waiver":
            # Other complete figures in the message are still useful.
            continue
        quote.claimed_otd = None
        draft.evidence.pop("claimed_otd", None)
        if alert.code in {"currency", "history"}:
            quote.selling_price = None
            quote.charges.clear()
            quote.addons = "unknown"
            draft.evidence.clear()
        if alert.code == "history":
            draft.reference = ""
            draft.references.clear()
    draft.restrictions = list(facts.fine_print.restrictions)
    if (
        quote.terms in ("finance", "trade", "other")
        and quote.terms not in draft.restrictions
    ):
        draft.restrictions.append(quote.terms)
    draft.fine_print = list(
        dict.fromkeys(
            excerpt
            for code, excerpts in facts.fine_print.excerpts.items()
            for excerpt in excerpts
            if code != "addons"
            or not any(item.kind == "addon" for item in quote.charges)
        )
    )
    if quote.terms in ("unknown", "cash") and facts.fine_print.terms in (
        "finance",
        "trade",
        "other",
    ):
        quote.terms = facts.fine_print.terms
    window = facts.fine_print.window
    if window.unclear:
        quote.expires_on = None
        draft.notes.append(
            "Ask for a written quote with exact start and end dates."
            if window.unclear_start or window.inconsistent
            else "Confirm the expiration date and enter it under Valid through."
        )
    elif window.end and (not quote.expires_on or quote.expires_on > window.end):
        quote.expires_on = window.end
    if facts.fine_print.partial_total:
        draft.notes.append(facts.fine_print.partial_total)


_NO_PRODUCTS = re.compile(
    r"\bno (?:extras|add[ -]?ons?) to buy(?=[,.!;]|$)|"
    r"\bno (?:mandatory |required )?(?:dealer(?:[ -]installed)? )?(?:products|add[ -]?ons?|accessories)"
    r"(?=(?: (?:are )?(?:required|needed|included|installed)| (?:or|and|except)\b|[.,;!?]|$))",
    re.IGNORECASE,
)


_NO_REQUIRED_EXTRAS = re.compile(
    r"(?:^|[.!;]\s+)no (?:(?:mandatory|required) extras|extras (?:are )?required)(?=[.!;]|$)",
    re.IGNORECASE,
)


def denies_products(text: str) -> bool:
    # Check the complete sentence, never a line broken before "if" or "except".
    continuous = " ".join(text.split())
    if _NO_REQUIRED_EXTRAS.search(continuous) or answers_no_products(text):
        return True
    # PDF and email line endings often carry the only punctuation. Preserve
    # them when a complete declaration is followed by another itemized row.
    return bool(_NO_PRODUCTS.search(continuous)) or any(
        _NO_PRODUCTS.search(" ".join(line.split())) for line in text.splitlines()
    )


def read_local(text: str) -> SuggestedQuote:
    quote = Quote(source=text)
    draft = SuggestedQuote(quote=quote)
    facts = scan_source(text)
    if any(alert.code in {"currency", "history"} for alert in facts.fine_print.scope):
        apply_fine_print(draft, facts)
        return draft
    if facts.identity.multiple:
        draft.notes.append(
            "This text mentions several vehicles. Use one vehicle per offer."
        )
        return draft
    if facts.too_long or len(facts.charges) > 32:
        draft.notes.append(
            "Too many numbers or charges. Paste just one itemized offer."
        )
        return draft
    draft.references = facts.identity.references
    draft.reference = next(iter(draft.references), "")
    if facts.identity.damaged:
        draft.notes.append(
            "Check the VIN against the original. It should contain 17 characters without I, O or Q."
        )
    quote.terms = facts.fine_print.terms
    unassigned = [
        token.text
        for (group, _), tokens in facts.amounts.items()
        if group in {"unlabeled", "unresolved"}
        for token in tokens
        if group == "unresolved"
        or token.charge_row
        or unassigned_cell(text, token.start, token.text)
    ]
    if unassigned:
        examples = ", ".join(unassigned[:4])
        more = " and others" if len(unassigned) > 4 else ""
        draft.notes.append(
            f"Left out amounts without a clear label ({examples}{more}). Check for additional charges or discounts."
        )
    extra = [d.amount for d in facts.discounts if d.treatment == "additional"]
    if "credit" in facts.fine_print.excerpts:
        draft.notes.append(
            "A discount may need approval or special eligibility. Confirm which discounts apply to cash buyers."
        )
    elif extra:
        if len(set(extra)) < len(extra):
            draft.notes.append(
                "A discount amount is repeated. Check whether it applies more than once."
            )
        draft.notes.append(
            "Check the additional discount against the selling price. The worksheet subtracts it separately."
        )
    elif any(d.treatment == "included" for d in facts.discounts):
        draft.notes.append(
            "The selling price appears to include a discount. It hasn't been subtracted again."
        )
    elif facts.discounts or facts.fine_print.discount_mentioned:
        draft.notes.append(
            "Check which discounts are included. They haven't been subtracted again."
        )

    for i, (charge, excerpt) in enumerate(facts.charges):
        draft.evidence[f"charges.{i}"] = excerpt
        quote.charges.append(charge)
    for name, prices in facts.prices.items():
        if len(prices) == 1:
            amount, excerpt = next(iter(prices.items()))
            setattr(quote, name, amount)
            draft.evidence[name] = excerpt
        elif prices:
            description = (
                "selling price" if name == "selling_price" else "out-the-door total"
            )
            draft.notes.append(
                f"There is more than one {description}. Check the current offer."
            )

    none = denies_products(text)
    mandatory = any(item.kind == "addon" for item in quote.charges)
    if facts.fine_print.conflicting_product or (
        none and (mandatory or "addons" in facts.fine_print.excerpts)
    ):
        draft.notes.append(
            "The text has conflicting statements about required products."
        )
    elif none:
        quote.addons = "none"
    elif mandatory:
        quote.addons = "listed"
    apply_fine_print(draft, facts)
    if not draft.evidence and not facts.fine_print.scope:
        draft.notes.append(
            "No clear price labels found. Enter the figures from the written quote."
        )
    return draft
