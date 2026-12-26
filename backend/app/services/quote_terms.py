"""Recognize dealer conditions independently of the worksheet and its math."""

import re
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

from app.domain.buyer import Terms
from app.services.quote_excerpts import DealerText
from app.services.quote_products import CANCELLED_BEFORE, PRODUCT, waived


@dataclass
class FinePrint:
    terms: Terms = "unknown"
    restrictions: list[Terms] = field(default_factory=list)
    expires_on: date | None = None
    unclear_deadline: bool = False
    partial_total: str | None = None
    required_products: set[str] = field(default_factory=set)
    conflicting_product: bool = False
    excerpts: dict[str, list[str]] = field(default_factory=dict)

    def record(self, code: str, excerpt: str) -> None:
        values = self.excerpts.setdefault(code, [])
        if excerpt and excerpt not in values and len(values) < 3:
            values.append(excerpt)

    def product(self, name: str, excerpt: str) -> None:
        self.record("addons", excerpt)
        match = _PRODUCT_NAME.search(name)
        if match:
            product = (
                match[0]
                .lower()
                .removeprefix("dealer-installed ")
                .removeprefix("window ")
            )
            if product not in {
                "add-on",
                "add on",
                "addons",
                "add-ons",
                "accessories",
                "dealer accessories",
            }:
                self.required_products.add(product)


def _mask(pattern: re.Pattern[str], text: str) -> str:
    """Remove only the local denial, preserving offsets and unrelated restrictions."""
    return pattern.sub(lambda m: " " * len(m[0]), text)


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
_INCENTIVE = r"(?:(?:conditional|loyalty|military|college graduate|dealer finance) )?(?:rebates?|incentives?)"
_NO_INCENTIVE = re.compile(
    rf"\bno (?:trade[ -]?in allowance or )?{_INCENTIVE}(?: (?:or|and) (?:{_INCENTIVE}|deposit|discount))?"
    r"(?: (?:are |is )?(?:included|required|applied|available|assumed))?(?=\s*(?:[.,;!]|$))",
    re.IGNORECASE,
)
_OPTIONAL = re.compile(
    r"\b(?:(?:can|may) finance (?:with|through) us(?: or (?:pay )?cash)?|"
    r"(?:(?:do|does) not|do(?:es)?n't) (?:require (?:you |buyers? )?to|have to|need to) "
    r"finance(?: (?:with|through) (?:us|the dealer))?|"
    r"financing (?:is )?(?:available|optional)[, ]+subject to credit approval|"
    rf"no (?:{_TRADE}|finance|{_FINANCE})(?: or (?:finance|{_TRADE}))? "
    r"(?:credits?|discounts?|bonuses?)(?: included)?)"
    r"(?=\s*(?:[.,;!]|or\b|and\b|$))",
    re.IGNORECASE,
)
# These options describe ways to pay, without conditioning the written price.
_PAYMENT_CHOICES = re.compile(
    r"\b(?:cash or (?:dealer )?financing only|"
    r"(?:(?:pay )?cash or|no need to) finance (?:through|with) (?:us|a credit union|a bank|the dealer)|"
    r"finance (?:through|with) us or (?:pay cash|bring your own check)|"
    r"can arrange financing with us|with (?:dealer )?financing available|"
    r"no (?:minimum amount financed|minimum financing|discount for financing with us)|"
    r"not contingent (?:on|upon) (?:dealer )?financing|"
    r"no (?:military|loyalty)(?: or (?:military|loyalty))? discounts? (?:required|included)|"
    r"(?:can|may) (?:pay|purchase) with (?:your )?own financing)\b",
    re.IGNORECASE,
)
_UNAVAILABLE = r"not (?:available|valid|offered|applicable) without"
_TRADE_REQUIRED = re.compile(
    r"\b(?:(?:assumes?|with|after|requires?) (?:a |the )?(?:qualifying )?"
    r"(?:(?:19|20)\d\d or newer )?trade|"
    r"trade(?:[ -]?in)? (?:assist(?:ance)?|credit|discount|bonus)|"
    r"(?:minimum )?trade(?:[ -]?in)? (?:allowance )?(?:is )?(?:required|mandatory)|"
    r"minimum trade(?:[ -]?in)? allowance|must trade|must have (?:a )?(?:qualifying )?trade)\b",
    re.IGNORECASE,
)
_NO_TRADE_SURCHARGE = re.compile(
    rf"\b(?:without {_TRADE},? (?:pay|add|price increases|the price increases)|"
    rf"{_UNAVAILABLE} {_TRADE})\b",
    re.IGNORECASE,
)
_NO_FINANCE_SURCHARGE = re.compile(
    rf"\b(?:{_UNAVAILABLE} {_FINANCE}|"
    r"(?:cash price|price if paid in cash) (?:is )?\$\s*[\d,.]+ (?:higher|more)|"
    r"(?:if )?paying cash,? (?:add|costs more))\b",
    re.IGNORECASE,
)
_FINANCE_REQUIRED = re.compile(
    r"\b(?:(?:requires?|must use|must obtain|with|contingent (?:on|upon)|based on) "
    r"(?:(?:dealer|dealer-arranged|dealership|in-house) )?financing|must finance|"
    r"(?:requires? (?:you|(?:the )?(?:buyer|customer)) to|when|if) (?:you )?financ\w+|"
    r"must use (?:(?:a |the |our )?(?:dealer's )?(?:preferred |participating )?)"
    r"(?:bank|lender|credit union)|"
    r"with approved (?:credit|financing)|financ(?:e|ing) (?:discount|bonus|credit)|"
    r"cash buyers (?:pay (?:an )?extra|pay more|add)|"
    r"(?:not available (?:on|for)|excludes) cash (?:buyers|purchases|transactions)|"
    r"(?:dealer |dealership )?financing (?:is )?(?:required|mandatory|only)|"
    r"finance through|financ(?:e|ing) with us|for financing (?:with|through)|"
    r"finance with (?:[\w&.-]+ ){1,5}(?:for (?:this|the) price|to qualify)|"
    r"(?:minimum amount financed|minimum financing|subject to credit approval))\b",
    re.IGNORECASE,
)
_SPECIAL = re.compile(
    r"\b(?:rebates?|incentives?|loyalty|military|college grad(?:uate)?s?|eligibility|"
    r"(?:only (?:valid |available )?(?:for|to)|limited to) (?:local buyers|residents)|"
    r"(?:residents|local buyers|fleet customers|active duty (?:personnel|members)|"
    r"(?:well[ -])?qualified (?:buyers|customers)) only|"
    r"must (?:own|lease) [^.;]{1,60} to qualify)\b",
    re.IGNORECASE,
)


def _conditions(source: DealerText, report: FinePrint) -> None:
    # An explicit surcharge for buying without a trade is not a denial.
    normalized = _mask(
        _NO_INCENTIVE, _mask(_PAYMENT_CHOICES, _mask(_OPTIONAL, source.normal))
    )
    surcharge = _NO_TRADE_SURCHARGE.search(normalized)
    neither = bool(_NEITHER.search(normalized))
    normalized = _mask(_NEITHER, normalized)
    no_trade = bool(_NO_TRADE.search(normalized))
    no_finance = bool(_NO_FINANCING.search(normalized))
    rest = _mask(_NO_FINANCING, _mask(_NO_TRADE, normalized))
    matches: dict[Terms, re.Match[str] | None] = {
        "trade": surcharge or _TRADE_REQUIRED.search(rest),
        "finance": _NO_FINANCE_SURCHARGE.search(normalized)
        or _FINANCE_REQUIRED.search(rest),
        "other": _SPECIAL.search(rest),
    }
    for kind, match in matches.items():
        if match:
            report.restrictions.append(kind)
            report.record("conditional", source.excerpt(match))
    if report.restrictions:
        report.terms = report.restrictions[0]
    elif neither or (no_trade and no_finance):
        report.terms = "cash"


_DEADLINE = re.compile(
    r"\b(?:(?<!not )(?<!n't )expires?|(?<!no )expiration date|(?:offer|price|quote) ends|"
    r"(?:must (?:take delivery|purchase|buy|sign|be purchased|be signed)|"
    r"delivery must (?:occur|be taken)) (?:by|before)|"
    r"valid to|(?:valid|good) (?:until|through|thru|today|tonight|for (?:\d+|today|tonight)))\b",
    re.IGNORECASE,
)
_CALENDAR = re.compile(
    r"\s*(?:at (?:noon|midnight|\d{1,2}(?::\d\d)? ?[ap]\.?m\.?)(?: [a-z]{2,4})? )?"
    r"(?:(?:on\b|[:=-])\s*)?"
    r"(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[-/]\d{1,2}[-/](?:\d{4}|\d{2})|"
    r"[a-z]{3,9}\.? \d{1,2}(?:st|nd|rd|th)?,? \d{4})\b",
    re.IGNORECASE,
)


def _day(raw: str) -> date | None:
    if raw[0].isdigit():
        formats = (
            ("%Y-%m-%d",) if re.match(r"^\d{4}-", raw) else ("%m-%d-%Y", "%m-%d-%y")
        )
        raw = raw.replace("/", "-")
    else:
        formats = ("%B %d %Y", "%b %d %Y")
        raw = re.sub(r"(?<=\d)(?:st|nd|rd|th)|[.,]", "", raw, flags=re.IGNORECASE)
    for fmt in formats:
        try:
            return datetime.strptime(raw, fmt).date()
        except ValueError:
            continue
    return None


_PRODUCT_DATE = re.compile(
    r"\b(?:warranty|coverage|roadside assistance|registration) (?:is )?$",
    re.IGNORECASE,
)


def _deadlines(source: DealerText, report: FinePrint) -> None:
    """Don't anchor 'today' or '48 hours' to the day of a later review."""
    for cue in _DEADLINE.finditer(source.normal):
        if _PRODUCT_DATE.search(source.normal[max(0, cue.start() - 50) : cue.start()]):
            continue
        match = _CALENDAR.match(source.normal, cue.end())
        day = _day(match[1]) if match else None
        if day and cue[0].lower().endswith("before"):
            day = day - timedelta(days=1) if day > date.min else None
        if day and match:
            if report.expires_on is None or day < report.expires_on:
                report.expires_on = day
                report.excerpts["expired"] = [source.excerpt(cue, match.end())]
        else:
            report.unclear_deadline = True
            report.record("deadline", source.excerpt(cue))


# A selling price alone normally excludes tax. Restrict general exclusions to
# the start of a clause or an explicit reference to the all-in price.
_CHARGE = (
    r"(?:(?:state and local |sales |state |local |final (?:sales )?)?tax(?:es)?|"
    r"freight|destination(?: charge| fee)?|(?:dealer |admin |processing |doc(?:umentation)?\.? )?fees?|"
    r"title|registration|license|tag|ttl|tt&l|dmv charges?|dealer[ -]installed (?:options|accessories|gps))"
)
_DISCLAIMER = re.compile(
    r"\b(?:(?:the |this |your |all )?(?:otd|out[ -]the[ -]door|total|quote|prices?) "
    r"(?:listed |shown |advertised )?)?"
    rf"(?:(?:excl(?:ude[sd]?|uding)|do(?:es)? not include|before|plus) (?:\$\s*[\d,.]+ )?{_CHARGE}|"
    rf"{_CHARGE}(?:(?:,? (?:and |& )?){_CHARGE}){{0,5}} "
    r"(?:(?:is|are) )?(?:extra|excluded|additional|not included|pending|tbd|to be determined))\b",
    re.IGNORECASE,
)
_DEFERRED = re.compile(
    rf"\b(?:{_CHARGE} (?:will be |to be |is |are )added (?:at|on|to)|"
    rf"{_CHARGE} due (?:on|at|upon) (?:delivery|signing)|"
    rf"(?:buyer|customer|you) (?:also )?pay(?:s)? (?:for )?{_CHARGE}(?: separately)?|"
    r"will be added for (?:[\w-]+ ){0,2}(?:wheel locks?|tint|gps|accessories|protection|coverage)|"
    r"(?:required|mandatory) (?:\$\s*[\d,.]+ )?(?:[\w-]+ ){1,5}(?:is |are )?not included)\b",
    re.IGNORECASE,
)
_DEPOSIT = re.compile(
    r"\b(?:(?:prices?|quote|otd|total)(?: shown| above)? "
    r"(?:assumes?|includes?|reflects?|after|with|(?:is )?(?:based on|net of))|after deducting|after applying) "
    r"(?:(?:a |your )?(?:(?:\$\s*[\d,.]+|\d{1,3}(?:\.\d+)?%) )?(?:(?:cash )?down(?: payment)?|deposit))\b|"
    r"(?:\$\s*[\d,.]+)\s+with\s+\$\s*[\d,.]+\s+down\b",
    re.IGNORECASE,
)
_ESTIMATE = re.compile(
    r"\b(?:(?:otd|out[ -]the[ -]door|quote)(?: (?:total|price))? (?:is )?(?:an )?estimat(?:e|ed)|"
    r"estimat(?:e|ed) only)\b",
    re.IGNORECASE,
)
_PRODUCT_NAME = re.compile(rf"\b{PRODUCT}\b", re.IGNORECASE)
_REQUIRED_PRODUCT = re.compile(
    rf"\b(?:(?:mandatory|required|must buy|must purchase) (?:[\w-]+ ){{0,3}}"
    rf"(?:{PRODUCT}|protection|shield)|"
    rf"(?:{PRODUCT}|dealer[ -]installed options) "
    r"(?:is |are )?(?:required|mandatory|non[ -]negotiable|cannot be removed)|"
    rf"{PRODUCT}[: ]+\$\s*[\d,]+(?:\.\d{{1,2}})? \(?(?:required|mandatory))\b",
    re.IGNORECASE,
)
_NO_PRODUCTS = re.compile(
    r"\b(?:no|without|not) (?:mandatory|required) (?:[\w-]+ ){0,3}"
    rf"(?:{PRODUCT}|protection|shield)\b",
    re.IGNORECASE,
)
_PRODUCT_EXCEPTION = re.compile(
    r"\b(?:no|without) (?:mandatory |required )?(?:dealer[ -]installed )?"
    r"(?:add[ -]?ons?|products|accessories|extras|packages) "
    r"(?:except(?: for)?|apart from|other than|aside from|besides) "
    r"(?!(?:(?:a|an|the) )?(?:optional|removable)\b)",
    re.IGNORECASE,
)
_PURCHASE_REQUIRED = re.compile(
    r"\b(?:only (?:available|valid|applies) with (?:the purchase of )?|"
    r"requires? (?:the )?purchase of )(?:a |an |the )?"
    rf"(?:{PRODUCT}|dealer[ -]installed package)\b",
    re.IGNORECASE,
)


def _totals(source: DealerText, report: FinePrint) -> None:
    text = source.normal
    excluded = next(
        (m for m in _DISCLAIMER.finditer(text) if source.at_clause_start(m.start())),
        None,
    )
    reasons = [
        (
            _DEPOSIT.search(text),
            "The price may already subtract a down payment or deposit.",
        ),
        (
            excluded or _DEFERRED.search(text),
            "The fine print may exclude taxes, fees or other required costs.",
        ),
        (_ESTIMATE.search(text), "The written total is described as an estimate."),
    ]
    for match, reason in reasons:
        if match:
            report.partial_total = report.partial_total or reason
            report.record("partial_total", source.excerpt(match))

    for pattern, subject in (
        (_REQUIRED_PRODUCT, _mask(_NO_PRODUCTS, text)),
        (_PRODUCT_EXCEPTION, text),
        (_PURCHASE_REQUIRED, text),
    ):
        for required in pattern.finditer(subject):
            if CANCELLED_BEFORE.search(
                text[max(0, required.start() - 36) : required.start()]
            ):
                continue
            edge = source.original_at(required.end() - 1) + 1
            if not waived(source.original[edge : edge + 90]):
                report.product(required[0], source.excerpt(required))


def fine_print(text: str) -> FinePrint:
    report = FinePrint()
    source = DealerText(text)
    _conditions(source, report)
    _deadlines(source, report)
    _totals(source, report)
    return report
