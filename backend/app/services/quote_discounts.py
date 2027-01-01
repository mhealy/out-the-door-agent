"""Classify the dealer's wording without deriving discounts from a price gap."""

import re
from collections import Counter
from dataclasses import dataclass
from decimal import Decimal
from typing import Literal

from app.domain.buyer import Charge, Issue
from app.services.quote_excerpts import DealerText, excerpt_at

DiscountTreatment = Literal[
    "additional", "included", "unclear", "unverified", "mentioned"
]


@dataclass(frozen=True, slots=True)
class WrittenDiscount:
    amount: Decimal
    start: int
    excerpt: str
    treatment: DiscountTreatment

    @property
    def can_back_credit(self) -> bool:
        # A standalone ambiguous discount may be itemized by the buyer.
        # An embedded discount or a broken calculation cannot.
        return self.treatment in {"additional", "unclear"}


_LABEL = (
    r"(?:additional\s+)?(?:(?:dealer|internet|online)\s+)?(?:discount|credit|savings)"
)
# Only a signed, standalone abbreviation between a list and a matching
# selling price can identify an already applied dealer discount.
_SHORT = re.compile(
    r"(?:^|\n)[ \t]*dealer[ \t]+disc\.?[ \t]*[:=]?[ \t]*([-−(])$", re.IGNORECASE
)
_PREFIX = re.compile(
    rf"\b(?P<label>{_LABEL})(?:\s+off\s+msrp)?(?:\s*(?:of\b|[:=]))?(?:\s*[-(−–—])?\s*$",
    re.IGNORECASE,
)
_SUFFIX = re.compile(
    rf"^[^\S\r\n]+(?P<label>{_LABEL}|off\s+the\s+selling\s+price)\b", re.IGNORECASE
)
_IN_SALE = re.compile(
    r"\b(?:selling |vehicle |sale )?price(?: (?:is )?\$?[\d,.]+)? "
    r"(?:(?:already )?(?:includes?|reflects?|after|including))"
    r"(?: (?:a|the|an))?(?: additional)?$",
    re.IGNORECASE,
)
_IN_SALE_AFTER = re.compile(
    r"^\)?[.,;]? *(?:is |was |has been )?(?:already )?(?:included|reflected|applied) "
    r"(?:in|to) (?:the |this |our )?(?:(?:selling|vehicle|sale) )?price\b",
    re.IGNORECASE,
)
_SEPARATE_AFTER = re.compile(
    r"^\)? *(?:is )?(?:(?:separate from|not included in|in addition to|from) "
    r"(?:the )?(?:selling|sale|vehicle) price)\b",
    re.IGNORECASE,
)
_CONDITIONAL_HEADING = re.compile(
    r"\b(?:optional|potential|if (?:applicable|approved|eligible)|"
    r"(?:may|might|could) qualify for|subject to approval)[: -]*$",
    re.IGNORECASE,
)
_PRICE_AMOUNT = r"\$? *(?P<amount>(?:\d{1,3}(?:,\d{3}){1,2}|\d{1,8})(?:\.\d{1,2})?)"
_STICKER = re.compile(
    rf"\b(?:msrp|sticker price|list price) *[:=]? *{_PRICE_AMOUNT}[.;]?(?: less:?)?$",
    re.IGNORECASE,
)
_SELLING = re.compile(
    rf"^\)?[.;]? *(?:sale|selling|vehicle) price *(?:is|[:=])? *{_PRICE_AMOUNT}(?!\w|[.,]\d)",
    re.IGNORECASE,
)

# Suggest only standalone, unqualified lines. A minus sign alone can describe
# the change from MSRP to selling price. It never proves a second deduction.
_START = re.compile(
    r"(?:^|[.;!\n|])[\t *•-]*(?P<instruction>(?:less[: ]*|subtract |take another )"
    r"(?:(?:an? |the )?additional |an? )?)?$",
    re.IGNORECASE,
)
_END = re.compile(
    r"^\)?[ \t]*(?=$|[.!;|](?:\s|$)|[\r\n])"
    r"(?![.\s]*\b(?:if|when|subject to|after|provided|with|only|pending|off msrp|not available)\b)",
    re.IGNORECASE,
)


def read_discount(
    text: str, token: re.Match[str], amount: Decimal, *, after_sale: bool
) -> WrittenDiscount | None:
    """Keep the numeric offset for cent-identical credits in different rows."""
    if amount <= 0:
        return None
    start, stop = token.span()
    left = max(0, start - 200)
    before, after = text[left:start], text[stop : stop + 170]
    first, last = start, stop
    short = _SHORT.search(before)
    if short:
        if (short[1] == "(") != after.startswith(")"):
            return None
        first = left + short.start()
        label = "Dealer discount"
    elif prefix := _PREFIX.search(before):
        first = left + prefix.start()
        label = prefix["label"]
    elif suffix := _SUFFIX.match(after):
        last += suffix.end()
        label = suffix["label"]
    else:
        return None

    lead = text[left:first]
    tail = text[last : last + 160]
    previous = DealerText(lead)
    head = previous.normal
    rest = DealerText(tail)
    separate = _SEPARATE_AFTER.match(rest.normal)
    included = _IN_SALE_AFTER.match(rest.normal)
    sticker = _STICKER.search(head)
    selling = _SELLING.match(rest.normal)
    treatment: DiscountTreatment
    if short and not (sticker and selling):
        return None
    if sticker and selling:
        # A worksheet may show the path from MSRP to selling price. A
        # mismatched path is unclear and still does not justify subtracting.
        original = Decimal(sticker["amount"].replace(",", ""))
        reduced = Decimal(selling["amount"].replace(",", ""))
        treatment = "included" if original - amount == reduced else "mentioned"
        if short and treatment != "included":
            return None
        first = left + previous.original_at(sticker.start())
        last += rest.original_at(selling.end() - 1) + 1
    elif _IN_SALE.search(head) or included:
        if included:
            last += rest.original_at(included.end() - 1) + 1
        treatment = "included"
    else:
        cue = _START.search(lead)
        extra = label.lower().startswith("additional") or (cue and cue["instruction"])
        if separate:
            last += rest.original_at(separate.end() - 1) + 1
            tail = text[last : last + 160]
        # A mention can explain a price but it cannot authorize a
        # deduction. Even a manually entered reduction needs a complete
        # line, free of a different purpose, denial or qualification.
        if not cue or not _END.match(tail) or _CONDITIONAL_HEADING.search(head):
            treatment = "mentioned"
        elif not (extra or separate):
            treatment = "unclear"
        elif not after_sale and not separate and cue["instruction"]:
            # "Less" may still be explaining the upcoming selling price.
            # Without a complete calculation, don't deduct it again.
            treatment = "unverified"
        else:
            treatment = "additional"
    excerpt = excerpt_at(text, max(first, start - 90), min(last, stop + 90))
    return WrittenDiscount(amount, start, excerpt, treatment)


def credit_issue(
    discounts: list[WrittenDiscount], charges: list[Charge]
) -> Issue | None:
    """Explicit reductions need a line. Included discounts cannot back a line."""
    entered = Counter(c.amount for c in charges if c.kind == "credit")
    available = Counter(d.amount for d in discounts if d.can_back_credit)
    for row in discounts:
        price = f"${row.amount:,.2f}"
        if row.treatment == "unverified":
            detail = "Check which discounts are already in the selling price. The written rows don’t establish a separate reduction."
        elif (
            row.treatment == "included" and entered[row.amount] > available[row.amount]
        ):
            detail = f"The selling price appears to include {price} already. Check for a second deduction."
        elif row.treatment == "additional" and not entered[row.amount]:
            detail = f"The text describes a separate {price} discount missing from this worksheet."
        else:
            continue
        return Issue(
            code="credit",
            detail=detail,
            excerpts=[row.excerpt],
            request="Please show the selling price after included discounts and list any separate reductions.",
        )
    if entered[None]:
        return Issue(
            code="credit",
            detail="An additional discount is missing its amount.",
            request="Please identify any discounts that are not already in the selling price.",
        )
    return None
