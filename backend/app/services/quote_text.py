"""Conservative suggestions for labeled prices in US dealer correspondence.

The buyer always reviews suggestions. This reader does not guess tax rates,
calculate missing written totals, combine messages or treat a payment as OTD.
"""

import re
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal
from heapq import merge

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
    r"\b(?:stock|stk)\s*(?:no\.?|number|#)?\s*[:#]?\s*([a-z0-9-]{2,30})\b",
    re.IGNORECASE,
)
_EXPIRY = re.compile(
    r"\b(?:expires?|(?:valid|good) (?:until|through|thru))\b"
    r"[^\d\n.]{0,32}?(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}/\d{1,2}/\d{4}|[a-z]+ \d{1,2},? \d{4})\b",
    re.IGNORECASE,
)
_INSTALLMENT = re.compile(
    r"\s*(?:/\s*(?:mo|month)\b|(?:a |per )?(?:mo|month|monthly|week|weekly)\b|"
    r"down\b|%|[-/]\d)",
    re.IGNORECASE,
)
_EXCLUSIONS = re.compile(
    r"\s*[,;]?\s*\(?\s*(?:plus\b|\+|excl(?:udes?|uding)?\b|before\b|"
    r"not includ(?:ed|ing)\b|does(?: not|n't) include\b|without\s+(?:tax|fees?|ttl)\b|"
    r"after (?:your |a |the )?(?:\$?[\d,.]+ )?(?:down|deposit|trade|cash down)\b|"
    r"(?:approx|est(?:imate|imated)?)\b|"
    r"(?:tax(?:es)?|title|registration|fees?|ttl|dmv)\b[^.\n]{0,35}?"
    r"\b(?:extra|excluded|additional|not included)\b)",
    re.IGNORECASE,
)
_OTHER_PRICE = re.compile(
    r"\b(?:msrp|sticker price|list price|monthly payment|amount financed|"
    r"down payment|total due (?:today|at signing)|deposit|loan balance|"
    r"mileage|zip(?: code)?|stock(?: number)?|phone)\s*(?:is|of)?\s*[#:=-]?\s*$",
    re.IGNORECASE,
)
_CREDIT = re.compile(
    r"(?:[-−]\s*\$?|\b(?:discount|rebate|credit)\s*(?:of|:|=)?)\s*$", re.IGNORECASE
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
    rf"(?P<second>{_PRODUCT}) for (?P<b>{_PRODUCT_PRICE})[.;,]\s*"
    r"both(?: accessories| products| add[- ]?ons)? are (?P<terms>mandatory|required|optional|removable)\b",
    re.IGNORECASE,
)
_ESTIMATE = re.compile(
    r"\b(?:approx(?:\.|imate|imately)?|est(?:\.|imate|imated)?|not (?:a|an)|"
    r"projected|possible|target|monthly|hypothetical|starting at|proposed|around)"
    r"(?: (?:cash|the|your|final))?\s*$",
    re.IGNORECASE,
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
        (
            r"(?:sales |state |county |vehicle |local |government )?tax(?:es)?(?:[, ]+title[, ]+(?:and |& )?(?:license|registration))?|"
            r"title(?: and | & | */ *)(?:license|registration)|ttl|t[t&]l|title|registration|license|dmv|government fees?"
        ),
    ),
    (
        "dealer",
        (
            r"(?:dealer|doc(?:umentation|ument|umentary)?|processing|admin(?:istrative)?|filing|destination|"
            r"electronic filing|delivery|conveyance|dealer prep|handling)\.?(?: fees?| charges?| costs?)?"
        ),
    ),
    (
        "addon",
        (
            r"(?:required|mandatory|optional|removable) (?:[A-Za-z0-9-]{2,22} ){0,3}"
            r"(?:package|protection|shield|tint|warranty|add[- ]?ons?|accessories|gps|etching|coverage)|"
            r"add[- ]?ons?|accessories|protection package|window tint|ceramic coating|warranty"
        ),
    ),
)
# Match a short label immediately before a number. Deliberately skip amounts
# embedded in names, installment terms and qualifiers such as "starting at".
_QUALIFIERS = {
    "government": r"(?: *(?:@ *|\( *)?\d{1,2}(?:\.\d{1,5})? *%\)?)?",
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
            re.IGNORECASE,
        ),
    )
    for kind, pattern in _MARKERS
]
_AFTER_AMOUNT = [
    (
        kind,
        re.compile(r"\s+(" + pattern + r")\b(?!\s*(?::|=|is\b|\$|\d))", re.IGNORECASE),
    )
    for kind, pattern in _MARKERS
    if kind in ("selling_price", "claimed_otd")
]


def _label(text: str, token: re.Match[str]) -> tuple[str, str, str] | None:
    before = text[max(0, token.start() - 96) : token.start()]
    after = text[token.end() : token.end() + 80]
    for group, pattern in _LABELS:
        match = pattern.search(before)
        if not match:
            continue
        if _ESTIMATE.search(before[: match.start()]) or (
            group == "claimed_otd" and _EXCLUSIONS.match(after)
        ):
            return "excluded", "", token[0]
        return group, match[1], before[match.start() :] + token[0]

    if _OTHER_PRICE.search(before) or _ESTIMATE.search(before):
        return "excluded", "", token[0]
    if _CREDIT.search(before):
        return "credit", "", token[0]
    if not token[0].startswith("$"):
        return None
    for group, pattern in _AFTER_AMOUNT:
        match = pattern.match(after)
        if not match:
            continue
        if group == "claimed_otd" and _EXCLUSIONS.match(after[match.end() :]):
            return "excluded", "", token[0]
        return group, match[1], token[0] + match[0]
    return None


def _denial(requirement: str) -> re.Pattern[str]:
    return re.compile(
        rf"\b(?:(?:no|without|does not require|do not require|don't require) {requirement}"
        rf"(?: (?:is |are )?(?:required|needed))?|"
        rf"{requirement} (?:is |are )?not (?:required|needed))\b",
        re.IGNORECASE,
    )


_FINANCE = r"(?:dealer(?:ship)? |in-house )?financing"
_TRADE = r"(?:a )?trade(?:[ -]?in)?"
_NEITHER = _denial(
    r"(?:(?:dealer[ -]installed )?(?:add[ -]?ons|extras|fees), )?"
    rf"(?:{_FINANCE},? (?:or|and) {_TRADE}|{_TRADE},? (?:or|and) {_FINANCE})"
)
_NO_TRADE = _denial(_TRADE)
_NO_FINANCING = _denial(_FINANCE)
_INCENTIVE = (
    r"(?:(?:conditional|loyalty|military|college graduate) )?(?:rebates?|incentives?)"
)
_NO_INCENTIVE = re.compile(
    rf"\bno {_INCENTIVE}(?: (?:or|and) {_INCENTIVE})?"
    r"(?: (?:are |is )?(?:included|required|applied|available))?(?=\s*(?:[.,;!]|$))",
    re.IGNORECASE,
)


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
        r"trade assistance|trade(?:[ -]?in)? (?:is )?(?:required|mandatory)|"
        r"must trade|must have (?:a )?(?:qualifying )?trade)\b",
        remainder,
        re.IGNORECASE,
    ):
        return "trade"
    if re.search(
        rf"\b(?:(?:requires?|must use|with) {_FINANCE}|must finance|"
        r"(?:when|if) (?:you )?financ\w+|with approved credit|"
        r"cash buyers (?:pay (?:an )?extra|pay more)|"
        r"financing (?:is )?(?:required|mandatory)|finance through|financ(?:e|ing) with us)\b",
        remainder,
        re.IGNORECASE,
    ):
        return "finance"
    if re.search(
        r"\b(?:rebates?|incentives?|loyalty|military|college graduate|eligibility)\b",
        _NO_INCENTIVE.sub(" ", remainder),
        re.IGNORECASE,
    ):
        return "other"
    return "cash" if neither or (no_trade and no_finance) else "unknown"


def _expiration(text: str) -> date | None:
    dates = []
    for match in _EXPIRY.finditer(text):
        for fmt in ("%Y-%m-%d", "%m/%d/%Y", "%B %d %Y", "%b %d %Y"):
            try:
                dates.append(datetime.strptime(match[1].replace(",", ""), fmt).date())
                break
            except ValueError:
                continue
    return min(dates, default=None)


@dataclass
class SourceFacts:
    """Source-only observations shared by the reader and comparison checks."""

    terms: Terms
    expires_on: date | None
    vins: set[str]
    stocks: set[str]
    amounts: dict[tuple[str, Decimal], list[str]] = field(default_factory=dict)
    prices: dict[str, dict[Decimal, str]] = field(
        default_factory=lambda: {"selling_price": {}, "claimed_otd": {}}
    )
    charges: list[tuple[Charge, str]] = field(default_factory=list)
    too_long: bool = False


def _kind(group: str, name: str) -> ChargeKind:
    if group == "addon":
        if re.match(r"(?:mandatory|required)\b", name, re.IGNORECASE):
            return "addon"
        if re.match(r"(?:optional|removable)\b", name, re.IGNORECASE):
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
    pairs = {}
    for match in _PAIR.finditer(text):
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
    for index, token in enumerate(tokens):
        if index >= 500:
            facts.too_long = True
            break
        if token.re is _NO_DEALER_FEES:
            facts.amounts.setdefault(("dealer", Decimal(0)), []).append(token[0])
            facts.charges.append(
                (Charge(kind="dealer", name="Dealer fees", amount=Decimal(0)), token[0])
            )
            continue
        if _INSTALLMENT.match(text[token.end() : token.end() + 40]):
            continue
        amount = as_decimal(token)
        if pair := pairs.get(token.start()):
            name, kind, excerpt = pair
            facts.amounts.setdefault(("addon", amount), []).append(token[0])
            facts.charges.append((Charge(kind=kind, name=name, amount=amount), excerpt))
            continue
        match = _label(text, token)
        group, name, excerpt = match or ("unlabeled", "", token[0])
        if group == "excluded":
            continue
        facts.amounts.setdefault((group, amount), []).append(token[0])
        if group in ("unlabeled", "credit"):
            continue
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
    unassigned = [
        token
        for (group, _), tokens in facts.amounts.items()
        if group == "unlabeled"
        for token in tokens
        if token.startswith("$")
    ]
    if unassigned:
        examples = ", ".join(unassigned[:4])
        more = " and others" if len(unassigned) > 4 else ""
        draft.notes.append(
            f"Left out amounts without a clear label ({examples}{more}). Check for additional charges or discounts."
        )
    if re.search(
        r"\b(?:rebates?|trade assistance|incentives?|discounts?)\b", text, re.IGNORECASE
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
            re.IGNORECASE,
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
