"""Conservative suggestions for labeled prices in US dealer correspondence.

The buyer always reviews suggestions. This reader does not guess tax rates,
calculate missing written totals, combine messages or treat a payment as OTD.
"""

import re
from datetime import date, datetime
from decimal import Decimal

from app.domain.buyer import Charge, ChargeKind, Quote, SuggestedQuote, Terms

# Prefer full grouped numbers. Do not match part of a VIN, malformed grouping,
# excess precision or a percent. Keep exact spans for the review UI.
AMOUNT = re.compile(
    r"(?<![\w$])(?<!\d[.,])(?:\$\s*)?"
    r"(?P<number>(?:[0-9]{1,3}(?:,[0-9]{3}){1,2}|[0-9]{1,8})(?:\.[0-9]{1,2})?)"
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
_NON_TOTAL = re.compile(
    r"\s*(?:[/ ]?mo(?:nth)?\b|per month\b|monthly\b|plus\b|\+|down\b|excl(?:uding)?\b|before\b|%)",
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
_LABELS = [
    (
        kind,
        re.compile(
            r"\b("
            + pattern
            + r")\b(?: fee| fees| total)?(?: is| of| at| for| comes to)?\s*[:=]?\s*$",
            re.I,
        ),
    )
    for kind, pattern in _MARKERS
]
_CASH = re.compile(
    r"\b(?:no |does not require |without |do not require )"
    r"(?:dealer )?financing (?:or |and |, )(?:a )?trade(?:[ -]?in)?\b|"
    r"\b(?:dealer )?financing (?:or |and )(?:a )?trade(?:[ -]?in)? (?:is |are )?not required\b",
    re.I,
)


def as_decimal(match: re.Match[str]) -> Decimal:
    return Decimal(match["number"].replace(",", ""))


def _conditions(text: str) -> Terms:
    cash = bool(_CASH.search(text))
    text = _CASH.sub(" ", text)
    if re.search(
        r"\b(?:assumes? (?:a |the )?(?:qualifying )?trade|with (?:a )?trade|trade assistance|requires? (?:a )?trade|trade(?:-in)? (?:is )?required)\b",
        text,
        re.I,
    ):
        return "trade"
    if re.search(
        r"\b(?:requires? (?:dealer )?financing|must finance|when (?:you )?financ\w+|with (?:approved credit|dealer financing)|financing (?:is )?required)\b",
        text,
        re.I,
    ):
        return "finance"
    if re.search(
        r"\b(?:rebate|incentive|loyalty|military|college graduate|eligibility)\b",
        text,
        re.I,
    ):
        return "other"
    return "cash" if cash else "unknown"


def _expiration(text: str) -> date | None:
    match = _EXPIRY.search(text)
    if match:
        for fmt in ("%Y-%m-%d", "%m/%d/%Y", "%B %d %Y", "%b %d %Y"):
            try:
                return datetime.strptime(match[1].replace(",", ""), fmt).date()
            except ValueError:
                continue
    return None


def read_local(text: str) -> SuggestedQuote:
    quote = Quote(source=text)
    draft = SuggestedQuote(quote=quote)
    vins = {vin.upper() for vin in VIN.findall(text)}
    stocks = {
        stock.upper()
        for stock in _STOCK.findall(text)
        if any(c.isdigit() for c in stock)
    }
    if len(vins) > 1 or len(stocks) > 1:
        draft.notes.append(
            "This text mentions several vehicles. Use one vehicle per offer."
        )
        return draft
    draft.reference = next(iter(vins or stocks), "")
    quote.terms = _conditions(text)
    quote.expires_on = _expiration(text)
    if re.search(
        r"\b(?:rebates?|trade assistance|incentives?|discounts?)\b", text, re.I
    ):
        draft.notes.append(
            "Check which discounts are included. They haven't been subtracted again."
        )

    seen: dict[str, dict[Decimal, str]] = {"selling_price": {}, "claimed_otd": {}}
    for token in AMOUNT.finditer(text):
        before = text[max(0, token.start() - 96) : token.start()]
        after = text[token.end() : token.end() + 40]
        if _NON_TOTAL.match(after):
            continue
        for field, pattern in _LABELS:
            label = pattern.search(before)
            if not label:
                continue
            amount = as_decimal(token)
            excerpt = before[label.start() :] + token[0]
            if field in seen:
                if amount > 0:
                    seen[field][amount] = excerpt
                break
            kind: ChargeKind
            if field == "addon":
                if re.match(r"(?:mandatory|required)\b", label[1], re.I):
                    kind = "addon"
                elif re.match(r"(?:optional|removable)\b", label[1], re.I):
                    kind = "optional"
                else:
                    kind = "unknown"
            else:
                kind = "government" if field == "government" else "dealer"
            if len(quote.charges) == 32:
                draft.notes.append(
                    "Only 32 line items fit. Check the source for additional charges."
                )
                return draft
            draft.evidence[f"charges.{len(quote.charges)}"] = excerpt
            quote.charges.append(Charge(kind=kind, name=label[1], amount=amount))
            break
    for field, prices in seen.items():
        if len(prices) == 1:
            amount, excerpt = next(iter(prices.items()))
            setattr(quote, field, amount)
            draft.evidence[field] = excerpt
        elif prices:
            description = (
                "selling price" if field == "selling_price" else "out-the-door total"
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
