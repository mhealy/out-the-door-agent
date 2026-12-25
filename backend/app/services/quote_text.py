"""Conservative suggestions for labeled prices in US dealer correspondence.

The buyer always reviews suggestions. This reader does not guess tax rates,
calculate missing written totals, combine messages or treat a payment as OTD.
"""

import re
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal

from app.domain.buyer import Charge, ChargeKind, Quote, SuggestedQuote, Terms

# Prefer full grouped numbers. Do not match part of a VIN, malformed grouping,
# excess precision or a percent. Keep exact spans for the review UI.
AMOUNT = re.compile(
    r"(?<![\w$])(?<!\d[.,])(?:\$\s*)?"
    r"(?P<number>(?:[0-9]{1,2}(?:,[0-9]{3}){2}|[0-9]{1,3},[0-9]{3}|[0-9]{1,8})(?:\.[0-9]{1,2})?)"
    r"(?![\w%]|[.,]\d)"
)
VIN = re.compile(r"\b[A-HJ-NPR-Z0-9]{17}\b", re.IGNORECASE | re.ASCII)
_STOCK = re.compile(
    r"\b(?:stock|stk)\s*(?:no\.?|number|#)?\s*[:#]?\s*([a-z0-9-]{2,30})\b", re.I
)
_EXPIRY = re.compile(
    r"\b(?:expires?|valid (?:until|through)|good (?:until|through))\b"
    r"[^\d\n.]{0,32}?(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}/\d{1,2}/\d{4}|[a-z]+ \d{1,2},? \d{4})\b",
    re.I,
)
_INSTALLMENT = re.compile(
    r"\s*(?:/\s*(?:mo|month)\b|(?:a |per )?(?:mo|month|monthly|week|weekly)\b|"
    r"down\b|%|[-/]\d)",
    re.I,
)
_EXCLUSIONS = re.compile(
    r"\s*[,;]?\s*(?:plus\b|\+|excl(?:udes?|uding)?\b|before\b|"
    r"not includ(?:ed|ing)\b|does (?:not|n't) include\b|without\s+(?:tax|fees?|ttl)\b)",
    re.I,
)
_ESTIMATE = re.compile(
    r"\b(?:approx(?:\.|imate|imately)?|est(?:\.|imate|imated)?|not (?:a|an)|"
    r"projected|possible|target|monthly|hypothetical|starting at|proposed|around)"
    r"(?: (?:cash|the|your|final))?\s*$",
    re.I,
)
_MARKERS = (
    (
        "claimed_otd",
        r"(?:out[ -]the[ -]door|o\.?t\.?d\.?|drive[ -]away)(?: (?:total|price|amount|cost))?",
    ),
    (
        "selling_price",
        r"(?:selling|sale|vehicle|agreed|cash|purchase|internet|discounted|base|net) price",
    ),
    (
        "government",
        r"(?:sales |state |county |vehicle |local |government )?tax(?:es)?(?:[, ]+title[, ]+(?:and |& )?(?:license|registration))?|"
        r"title(?: and | & |/)(?:license|registration)|ttl|t[t&]l|title|registration|license|dmv|government fees?",
    ),
    (
        "dealer",
        r"(?:dealer|doc(?:umentation|ument|umentary)?|processing|admin(?:istrative)?|filing|destination|"
        r"electronic filing|delivery|conveyance|dealer prep|handling)\.?(?: fees?| charges?| costs?)?",
    ),
    (
        "addon",
        r"(?:required|mandatory|optional|removable) (?:[A-Za-z0-9-]{2,22} ){0,3}"
        r"(?:package|protection|shield|tint|warranty|add[- ]?ons?|accessories|gps|etching|coverage)|"
        r"add[- ]?ons?|accessories|protection package|window tint|ceramic coating|warranty",
    ),
)
# Match a short label immediately before a number. Deliberately skip amounts
# embedded in names, installment terms and qualifiers such as "starting at".
_QUALIFIERS = {
    "selling_price": r"(?: for (?:vin )?[A-HJ-NPR-Z0-9]{17})?",
    "claimed_otd": (
        r"(?: shown| (?:with|after) (?:that |the )?"
        r"(?:military |college |financing )?(?:incentive|rebate))?"
    ),
}
_LABELS = [
    (
        kind,
        re.compile(
            r"\b("
            + pattern
            + r")\b"
            + _QUALIFIERS.get(kind, "")
            + r"(?: fee| fees| total)?(?: is| of| at| for| comes to)?\s*[:=]?\s*$",
            re.I,
        ),
    )
    for kind, pattern in _MARKERS
]
_AFTER_AMOUNT = [
    (kind, re.compile(r"\s+(" + pattern + r")\b(?!\s*(?::|=|is\b|\$|\d))", re.I))
    for kind, pattern in _MARKERS
    if kind in ("selling_price", "claimed_otd")
]


def _label(text: str, token: re.Match[str]) -> tuple[str, str, str] | None:
    before = text[max(0, token.start() - 96) : token.start()]
    after = text[token.end() : token.end() + 80]
    for field, pattern in _LABELS:
        match = pattern.search(before)
        if not match:
            continue
        if _ESTIMATE.search(before[: match.start()]):
            return None
        if field == "claimed_otd" and _EXCLUSIONS.match(after):
            return None
        return field, match[1], before[match.start() :] + token[0]

    if not token[0].startswith("$") or _ESTIMATE.search(before):
        return None
    for field, pattern in _AFTER_AMOUNT:
        match = pattern.match(after)
        if match and not (
            field == "claimed_otd" and _EXCLUSIONS.match(after[match.end() :])
        ):
            return field, match[1], token[0] + match[0]
    return None


def _denial(requirement: str) -> re.Pattern[str]:
    return re.compile(
        rf"\b(?:(?:no|without|does not require|do not require|don't require) {requirement}"
        rf"(?: (?:is |are )?(?:required|needed))?|"
        rf"{requirement} (?:is |are )?not (?:required|needed))\b",
        re.I,
    )


_FINANCE = r"(?:dealer |in-house )?financing"
_TRADE = r"(?:a )?trade(?:[ -]?in)?"
_NEITHER = _denial(
    r"(?:(?:dealer[ -]installed )?(?:add[ -]?ons|extras|fees), )?"
    rf"(?:{_FINANCE},? (?:or|and) {_TRADE}|{_TRADE},? (?:or|and) {_FINANCE})"
)
_NO_TRADE = _denial(_TRADE)
_NO_FINANCING = _denial(_FINANCE)


def as_decimal(match: re.Match[str]) -> Decimal:
    return Decimal(match["number"].replace(",", ""))


def purchase_terms(text: str) -> Terms:
    # Remove only explicit denials before looking for positive requirements.
    # Never allow a separate denial to cancel a conditional price elsewhere.
    normalized = " ".join(text.split())
    neither = bool(_NEITHER.search(normalized))
    normalized = _NEITHER.sub(" ", normalized)
    no_trade = bool(_NO_TRADE.search(normalized))
    no_finance = bool(_NO_FINANCING.search(normalized))
    remainder = _NO_FINANCING.sub(" ", _NO_TRADE.sub(" ", normalized))
    if re.search(
        r"\b(?:(?:assumes?|with|after|requires?) (?:a |the )?(?:qualifying )?trade|"
        r"trade assistance|trade(?:[ -]?in)? (?:is )?(?:required|mandatory)|must trade)\b",
        remainder,
        re.I,
    ):
        return "trade"
    if re.search(
        r"\b(?:requires? (?:dealer |in-house )?financing|must finance|"
        r"(?:when|if) (?:you )?financ\w+|with (?:approved credit|dealer financing)|"
        r"financing (?:is )?(?:required|mandatory)|finance through|financ(?:e|ing) with us)\b",
        remainder,
        re.I,
    ):
        return "finance"
    if re.search(
        r"\b(?:rebates?|incentives?|loyalty|military|college graduate|eligibility)\b",
        remainder,
        re.I,
    ):
        return "other"
    return "cash" if neither or (no_trade and no_finance) else "unknown"


def _expiration(text: str) -> date | None:
    match = _EXPIRY.search(text)
    if match:
        for fmt in ("%Y-%m-%d", "%m/%d/%Y", "%B %d %Y", "%b %d %Y"):
            try:
                return datetime.strptime(match[1].replace(",", ""), fmt).date()
            except ValueError:
                continue
    return None


@dataclass
class SourceFacts:
    """Source-only observations shared by the reader and comparison checks."""

    terms: Terms
    expires_on: date | None
    vins: set[str]
    stocks: set[str]
    amounts: dict[Decimal, list[str]] = field(default_factory=dict)
    prices: dict[str, dict[Decimal, str]] = field(
        default_factory=lambda: {"selling_price": {}, "claimed_otd": {}}
    )
    charges: list[tuple[Charge, str]] = field(default_factory=list)
    too_long: bool = False


def _kind(group: str, name: str) -> ChargeKind:
    if group == "addon":
        if re.match(r"(?:mandatory|required)\b", name, re.I):
            return "addon"
        if re.match(r"(?:optional|removable)\b", name, re.I):
            return "optional"
        return "unknown"
    return "government" if group == "government" else "dealer"


def scan_source(text: str) -> SourceFacts:
    facts = SourceFacts(
        terms=purchase_terms(text),
        expires_on=_expiration(text),
        vins={vin.upper() for vin in VIN.findall(text)},
        stocks={
            stock.upper()
            for stock in _STOCK.findall(text)
            if any(c.isdigit() for c in stock)
        },
    )
    for index, token in enumerate(AMOUNT.finditer(text)):
        if index >= 500:
            facts.too_long = True
            break
        if _INSTALLMENT.match(text[token.end() : token.end() + 40]):
            continue
        amount = as_decimal(token)
        facts.amounts.setdefault(amount, []).append(token[0])
        match = _label(text, token)
        if not match:
            continue
        group, name, excerpt = match
        if group in facts.prices:
            if amount > 0:
                facts.prices[group][amount] = excerpt
        else:
            charge = Charge(kind=_kind(group, name), name=name, amount=amount)
            facts.charges.append((charge, excerpt))
    return facts


def read_local(text: str) -> SuggestedQuote:
    quote = Quote(source=text)
    draft = SuggestedQuote(quote=quote)
    facts = scan_source(text)
    if len(facts.vins) > 1 or len(facts.stocks) > 1:
        draft.notes.append(
            "This text mentions several vehicles. Use one vehicle per offer."
        )
        return draft
    if facts.too_long or len(facts.charges) > 32:
        draft.notes.append(
            "Too many numbers or charges. Paste just one itemized offer."
        )
        return draft
    draft.reference = next(iter(facts.vins or facts.stocks), "")
    quote.terms = facts.terms
    quote.expires_on = facts.expires_on
    if re.search(
        r"\b(?:rebates?|trade assistance|incentives?|discounts?)\b", text, re.I
    ):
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

    none = bool(
        re.search(
            r"\bno (?:mandatory |required )?(?:dealer(?:-installed)? )?(?:products|add[ -]?ons?|accessories)\b",
            text,
            re.I,
        )
    )
    mandatory = any(item.kind == "addon" for item in quote.charges)
    if none and mandatory:
        draft.notes.append(
            "The text has conflicting statements about required products."
        )
    elif none:
        quote.addons = "none"
    elif mandatory:
        quote.addons = "listed"
    if not draft.evidence:
        draft.notes.append(
            "No clear price labels found. Enter the figures from the written quote."
        )
    return draft
