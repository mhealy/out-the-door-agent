"""Recognize dealer conditions independently of the worksheet and its math."""

import re
from dataclasses import dataclass, field

from app.domain.buyer import CostTopic, Issue, Terms
from app.services import quote_adjustments as adjustments
from app.services import quote_payment as payment
from app.services.quote_answers import (
    answer_excerpt,
    explicit_answers,
    without_empty_products,
)
from app.services.quote_attribution import answered_financing_question
from app.services.quote_balance import balance_annotation
from app.services.quote_coverage import PRICED_TOTAL, coverage_questions
from app.services.quote_eligibility import (
    REQUIRED_LOAN,
    disputed_benefit,
    loan_commitment,
    personal_price,
)
from app.services.quote_excerpts import DealerText
from app.services.quote_products import CANCELLED_BEFORE, PRODUCT, waived
from app.services.quote_scope import scope_issues
from app.services.quote_validity import PriceWindow, price_window


@dataclass
class FinePrint:
    scope: list[Issue] = field(default_factory=list)
    terms: Terms = "unknown"
    discount_mentioned: bool = False
    no_trade: bool = False
    no_financing: bool = False
    buyer_question: range = range(0)
    finance_conflict: bool = False
    unclear_terms: list[str] = field(default_factory=list)
    qualified_answer: bool = False
    restrictions: list[Terms] = field(default_factory=list)
    window: PriceWindow = field(default_factory=PriceWindow)
    partial_total: str | None = None
    estimate_only: bool = False
    cost_topic: CostTopic | None = None
    eligibility_topic: CostTopic | None = None
    surcharge: bool = False
    loan_condition: str | None = None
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
        r"(?: (?:is |are )?(?:required|needed|necessary)|(?=\s*(?:[.,;!?]|$)))|"
        rf"{requirement} (?:(?:is |are )?not |isn't |aren't )(?:required|needed|necessary))\b",
        re.IGNORECASE,
    )


_TRADE = r"(?:a )?trade(?:[ -]?in)?"
_NEITHER = _denial(
    r"(?:(?:dealer[ -]installed )?(?:add[ -]?ons|extras|fees), )?"
    rf"(?:{payment.FINANCE},? (?:or|and) {_TRADE}|{_TRADE},? (?:or|and) {payment.FINANCE})"
)
_NO_TRADE = _denial(_TRADE)
_NO_FINANCING = _denial(payment.FINANCE)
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
    rf"no (?:{_TRADE}|finance|{payment.FINANCE})(?: or (?:finance|{_TRADE}))? "
    r"(?:credits?|discounts?|bonus(?:es)?)(?: or deductions?)?(?: included)?)"
    r"(?=\s*(?:[.,;!]|or\b|and\b|$))",
    re.IGNORECASE,
)
# These options describe ways to pay, without conditioning the written price.
_PAYMENT_CHOICES = re.compile(
    r"\b(?:cash or (?:dealer )?financing only|"
    r"(?:same price (?:if|when) you|you (?:may|can)) finance (?:through|with) "
    r"(?:(?:your|an?) (?:own )?)?(?:bank|credit union|lender)(?= (?:or pay cash|at the same price)|[.!;,]|$)|"
    r"(?:(?:pay )?cash or|no need to) finance (?:through|with) (?:us|a credit union|a bank|the dealer)|"
    r"finance (?:through|with) us or (?:pay cash|bring your own check)|"
    r"can arrange financing with us|with (?:dealer )?financing available|"
    r"we (?:can|could) (?:also )?(?:show|send) you a (?:separate )?financ(?:e|ing)[ -]only "
    r"(?:price|offer|quote) (?:on request|if you (?:like|want))|"
    r"prefer (?:that )?you finance with us,? but (?:the )?cash price is (?:the same|identical|unchanged)|"
    r"no (?:minimum amount (?:financed|to finance|to be financed)|minimum financing(?: or trade[ -]?in required)?|discount for financing with us)|"
    r"not contingent (?:on|upon) (?:dealer )?financing|"
    r"no (?:military|loyalty)(?: or (?:military|loyalty))? discounts? (?:required|included)|"
    r"(?:can|may) (?:pay|purchase) with (?:your )?own financing)\b",
    re.IGNORECASE,
)
# Inspect the whole prerequisite before masking "without financing" as a
# denial. "Won't hold" and "won't change" carry opposite meanings.
_UNAVAILABLE = (
    r"(?:(?:not|isn't|aren't) (?:available|valid|offered|applicable|good)|"
    r"(?:can(?:not|'t| not)|won't|will not|do(?:es)?(?: not|n't)) "
    r"(?:hold|apply|work|stand|be (?:honou?red|offered|matched)|"
    r"(?:get|do|offer|match|honou?r) (?:(?:you|this|the|that|our|a|your|discount|same|cash) ){0,3}"
    r"(?:number|price|figure|deal|total|offer|quote))) without"
)
# A single "no" scopes a complete list only when the sentence explicitly
# denies all three prerequisites. A separate condition remains visible.
_NO_LIST = re.compile(
    rf"\bno (?:{payment.FINANCE}, {_TRADE}|{_TRADE}, {payment.FINANCE}),? (?:or|and) "
    rf"(?:{_INCENTIVE}|(?:special )?discounts?) (?:are )?(?:required|needed|necessary)\b",
    re.IGNORECASE,
)
# Bind a condition to a requirement or to the price. A request for
# mileage "if you have a trade" still leaves trading optional.
_BUYER = r"(?:you|(?:the )?(?:buyer|customer)s?)"
_TRADE_OBJECT = (
    r"(?:(?:a |your )?(?:qualifying )?trade(?:[ -]?in)?|a (?:car|vehicle) to trade)"
)
_BRING = (
    rf"(?:(?:have|has|brings?|provides?) {_TRADE_OBJECT}|(?:can )?trades?(?:[ -]in)?)"
)
_TRADING = rf"{_BUYER}(?: {_BRING}|(?:'re| are| is) trading)"
_PRICE_CONDITION = r"(?:price|offer|quote|deal|total|discount|amount|figure)"
_TRADE_ACTION = (
    rf"(?:{_BUYER}(?:'ll| will)? (?:needs?|have|has) to|must|(?:we|i) (?:need|require) you to) {_BRING}|"
    rf"(?:we|i|{_BUYER})(?:'ll| will)? needs? {_TRADE_OBJECT}|"
    rf"(?:requires? that|assum(?:es|ing)) {_TRADING}|"
    rf"(?P<if_trade>only (?:if|when) {_TRADING}|"
    rf"{_PRICE_CONDITION} (?:is )?(?:only )?(?:(?:applies|holds|valid|good|works) (?:if|when) {_TRADING}|"
    rf"based on {_BUYER} (?:having {_TRADE_OBJECT}|trading))|"
    rf"(?:if|when) {_TRADING},? (?:(?:this|that|the) )?{_PRICE_CONDITION} (?:applies|holds|is valid))"
)
_TRADE_PAPERWORK = re.compile(
    r"\b(?:(?:need|request|ask for|send|bring) (?:the |your )?"
    r"(?:title|registration|mileage|vin|payoff|odometer reading)|"
    r"trade(?:[ -]?in)?(?: (?:value|appraisal|estimate)(?: applies)?)?) $",
    re.IGNORECASE,
)
_NEGATED_REQUIREMENT = re.compile(r"\b(?:not|do(?:es)?n't|never) $", re.IGNORECASE)
_REQUIRED = rf"(?:is )?(?:required|mandatory|{payment.CHANGED_REQUIREMENT})"
_CHANGED = re.compile(r"\b(?:now|no longer)\b", re.IGNORECASE)
_TRADE_REQUIRED = re.compile(
    r"\b(?:(?:assumes?|with|after|requires?) (?:a |the )?(?:qualifying )?"
    r"(?:(?:19|20)\d\d or newer )?trade|"
    r"trade(?:[ -]?in)? (?:assist(?:ance)?|credit|discount|bonus)|"
    rf"(?:minimum )?trade(?:[ -]?in)? (?:allowance )?{_REQUIRED}|"
    rf"minimum trade(?:[ -]?in)? allowance|{_TRADE_ACTION}|"
    r"(?:must (?:also )?|requires? (?:you|(?:the )?(?:buyer|customer)) to )"
    r"(?:have (?:a )?(?:qualifying )?)?trade)\b",
    re.IGNORECASE,
)


def _required_trade(text: str) -> re.Match[str] | None:
    for match in _TRADE_REQUIRED.finditer(text):
        lead = text[max(0, match.start() - 64) : match.start()]
        if _NEGATED_REQUIREMENT.search(lead):
            continue
        if match["if_trade"] and _TRADE_PAPERWORK.search(lead):
            continue
        return match
    return None


_NO_TRADE_SURCHARGE = re.compile(
    rf"\b(?:without (?:your )?{_TRADE},? (?:pay|add|(?:the )?(?:{payment.RISE}|(?:price|total) is \$?\d+))|"
    rf"{payment.RISE} without {_TRADE}|{_UNAVAILABLE} {_TRADE})\b",
    re.IGNORECASE,
)
_NO_FINANCE_SURCHARGE = re.compile(
    rf"\b(?:{_UNAVAILABLE} {payment.FINANCE}|"
    r"not available for cash)\b",
    re.IGNORECASE,
)
_FINANCE_REQUIRED = re.compile(
    r"\b(?:(?:requires?|must use|must obtain|with|contingent (?:on|upon)|based on) "
    r"(?:(?:dealer|dealer-arranged|dealership|in-house) )?financing|must finance|"
    r"(?:requires? (?:you|(?:the )?(?:buyer|customer)) to|when|if) (?:you )?financ\w+|"
    rf"(?:{PRICED_TOTAL}|(?:this |that )?(?:price|offer|quote|total) (?:is )?|only )"
    r"(?:if|when) we (?:finance|arrange (?:the |your )?financing)|"
    r"must use (?:(?:a |the |our )?(?:dealer's )?(?:preferred |participating )?)"
    r"(?:bank|lender|credit union)|"
    r"with approved (?:credit|financing)|financ(?:e|ing) (?:discount|bonus|credit)|"
    r"(?:not available (?:on|for)|excludes) cash (?:buyers|purchases|transactions)|"
    rf"{payment.FINANCE} (?:{_REQUIRED}|(?:is )?only)|"
    r"(?:dealer(?:ship|[ -]arranged)?|in-house) financing (?:is )?(?:needed|necessary)|"
    r"finance through|financ(?:e|ing) with us|for financing (?:with|through)|"
    r"finance with (?:[\w&.-]+ ){1,5}(?:for (?:this|the) price|to qualify)|"
    r"(?:minimum amount (?:financed|to finance|to be financed)|minimum financing|subject to credit approval))\b",
    re.IGNORECASE,
)
_SPECIAL = re.compile(
    r"\b(?:rebates?|incentives?|loyalty|military|college grad(?:uate)?s?|eligibility|special (?:qualifications?|programs?)|"
    r"(?:only (?:valid |available )?(?:for|to)|limited to) (?:local buyers|residents|(?:recent )?graduates)|"
    r"(?:residents|local buyers|(?:recent )?graduates|fleet customers|active duty (?:personnel|members)|"
    r"(?:well[ -])?qualified (?:buyers|customers)) only|"
    r"must (?:own|lease) [^.;]{1,60} to qualify)\b",
    re.IGNORECASE,
)


def _conditions(
    source: DealerText, report: FinePrint, prices: str, cash_reply: re.Match[str] | None
) -> None:
    # An explicit surcharge for buying without a trade is not a denial.
    answers = explicit_answers(source, prices)
    normalized = _mask(
        _NO_INCENTIVE, _mask(_PAYMENT_CHOICES, _mask(_OPTIONAL, answers.remaining))
    )
    surcharge = _NO_TRADE_SURCHARGE.search(normalized)
    cash_charge = payment.cash_surcharge(normalized, source)
    report.surcharge = bool(cash_charge)
    unavailable = _NO_FINANCE_SURCHARGE.search(normalized)
    # The discount pass may have masked the entire list as a denied benefit.
    joint = _NEITHER.search(normalized) or _NO_LIST.search(source.normal)
    neither = bool(joint)
    normalized = _mask(_NEITHER, _mask(_NO_LIST, normalized))
    no_trade = bool(answers.trade or _NO_TRADE.search(normalized))
    denial = cash_reply or answers.finance or _NO_FINANCING.search(normalized)
    no_finance = bool(denial)
    report.no_trade = neither or no_trade
    report.no_financing = neither or no_finance
    rest = _mask(_NO_FINANCING, _mask(_NO_TRADE, normalized))
    benefit = disputed_benefit(rest)
    if benefit:
        report.record("credit", source.excerpt(benefit))
    personal = personal_price(rest, source)
    financing = rest
    if personal:
        topic, requirement = personal
        report.eligibility_topic = topic
        report.record("conditional", source.excerpt(requirement))
        if topic == "lender":
            # "Requires financing, any bank is fine" is one restriction.
            # Only independent wording can specify a dealer loan.
            financing = (
                rest[: requirement.start()]
                + " " * len(requirement[0])
                + rest[requirement.end() :]
            )
    elif loyalty := re.search(r"\bloyalty\b", rest, re.IGNORECASE):
        # Use the same masked text as _SPECIAL. A rebate explicitly left
        # out of the price should never be added back as a qualification.
        report.eligibility_topic = "loyalty"
        report.record("conditional", source.excerpt(loyalty))
    elif surcharge:
        report.eligibility_topic = "trade_basis"
    matches: dict[Terms, re.Match[str] | None] = {
        "trade": surcharge
        or _required_trade(rest)
        or adjustments.TRADE_ADJUSTMENT.search(rest),
        "finance": cash_charge
        or unavailable
        or answers.affirmative
        or _FINANCE_REQUIRED.search(financing)
        or payment.LENDER_REQUIREMENT.search(financing)
        or payment.dealer_loan(financing, source)
        or REQUIRED_LOAN.search(financing),
        "other": (personal[1] if personal else None)
        or benefit
        or _SPECIAL.search(rest)
        or re.search(
            r"\bonly (?:honou?r|offer|give) (?:this|that|the) "
            r"(?:deal|price|figure|number|quote) (?:to|for) (?:[\w'-]+ ){0,4}residents\b",
            rest,
            re.IGNORECASE,
        )
        or adjustments.SPECIAL_PROGRAM.search(rest)
        or answers.unfinished,
    }
    if answers.unfinished:
        report.qualified_answer = True
        report.record("conditional", answer_excerpt(source, answers.unfinished))

    # A terse "financing: yes" might mean available or required. It
    # cannot establish a dealer loan, even with a cash checkbox elsewhere.
    for name, pattern in (
        ("dealer financing", rf"\b{payment.FINANCE} *: *yes\b"),
        ("a trade-in", rf"\b{_TRADE} *: *yes\b"),
    ):
        if answer := re.search(pattern, rest, re.IGNORECASE):
            if not matches["other"] or report.unclear_terms:
                report.unclear_terms.append(name)
                report.eligibility_topic = report.eligibility_topic or (
                    "lender" if name == "dealer financing" else "trade_basis"
                )
            matches["other"] = matches["other"] or answer
            report.record("conditional", source.excerpt(answer))
    for kind, match in matches.items():
        if match:
            report.restrictions.append(kind)
            report.record("conditional", source.excerpt(match))
    finance = matches["finance"]
    # A financing-only footnote may qualify a generic cash template.
    # An explicit answer to a financing question that contradicts the
    # terms or an explicit change is a conflict even in one paragraph.
    if finance and (denied := answers.finance or joint or denial):
        first, last = sorted(source.original_at(m.start()) for m in (finance, denied))
        if (
            cash_reply
            or answers.affirmative
            or answers.finance
            or _CHANGED.search(source.excerpt(finance))
            or _CHANGED.search(source.excerpt(denied))
            or re.search(r"\r?\n[ \t]*\r?\n", source.original[first:last])
        ):
            report.finance_conflict = True
            report.record("conditional", source.excerpt(denied))
    if report.restrictions:
        report.terms = report.restrictions[0]
    elif neither or (no_trade and no_finance):
        report.terms = "cash"
    if commitment := loan_commitment(prices):
        report.loan_condition = source.excerpt(commitment)
        if "finance" in report.restrictions:
            report.record("finance_terms", report.loan_condition)


def _deadlines(source: DealerText, report: FinePrint) -> None:
    window = report.window = price_window(source)
    if window.lapsed:
        report.record("expired", window.lapsed)
    if window.start:
        report.record("not_started", window.first_excerpt)
    if window.end:
        report.record("expired", window.last_excerpt)
    for text in window.unclear:
        report.record("deadline", text)


_PRODUCT_NAME = re.compile(rf"\b{PRODUCT}\b", re.IGNORECASE)
_REQUIRED_PRODUCT = re.compile(
    r"\b(?:(?:required|mandatory) (?:dealer(?:[ -]installed)? )?(?:products?|packages?)(?= *[:=-])|"
    rf"(?:mandatory|required|must buy|must purchase) (?:[\w-]+ ){{0,3}}"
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
_SALE_OBJECT = r"(?:it |(?:the |this |that )?(?:car|vehicle) )?"
_PURCHASE_REQUIRED = re.compile(
    r"\b(?:only (?:available|valid|applies) with (?:the purchase of )?|"
    rf"(?:we|i)(?: can| will|'ll)? only sell {_SALE_OBJECT}with |"
    rf"(?:we|i) (?:cannot|can't|won't|will not) sell {_SALE_OBJECT}without |"
    r"requires? (?:the )?purchase of )(?:a |an |the )?"
    rf"(?:{PRODUCT}|dealer[ -]installed package)\b",
    re.IGNORECASE,
)


def _totals(
    source: DealerText, report: FinePrint, prices: str, pretax: frozenset[int]
) -> None:
    text = source.normal
    if equity := adjustments.trade_basis(prices, source):
        report.cost_topic = "trade_basis"
        report.partial_total = (
            "Check whether trade equity or a payoff is already in this price. "
            "Applying it again could count the same trade twice."
        )
        report.record("partial_total", source.excerpt(equity))
    prepaid = next(
        (
            m
            for m in adjustments.PREPAID.finditer(prices)
            if not balance_annotation(source, m)
        ),
        None,
    ) or adjustments.DOWN_OFFSET.search(prices)
    if prepaid:
        report.cost_topic = report.cost_topic or "deposit_basis"
        report.partial_total = report.partial_total or (
            "The price may already subtract a down payment or deposit."
        )
        report.record("partial_total", source.excerpt(prepaid))
    if extra := adjustments.EXTRA_PAYMENT.search(prices):
        report.partial_total = report.partial_total or (
            "A deposit or down payment may be extra. Check what you will pay in total."
        )
        report.record("partial_total", source.excerpt(extra))
    for reason, excerpt, topic, estimated in coverage_questions(source, pretax=pretax):
        # A stated estimate can support a what-if calculation only if there
        # is no second finding for an excluded cost or net payment.
        report.estimate_only = estimated and not report.partial_total
        if not report.partial_total:
            report.partial_total = reason
            report.cost_topic = topic
        report.record("partial_total", excerpt)

    for pattern, subject in (
        (_REQUIRED_PRODUCT, _mask(_NO_PRODUCTS, without_empty_products(source))),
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
                report.product(required[0], answer_excerpt(source, required))


def fine_print(text: str, *, pretax: frozenset[int] = frozenset()) -> FinePrint:
    source = DealerText(text)
    reply = answered_financing_question(source)
    start = source.original_at(reply.start()) if reply else None
    report = FinePrint(scope=scope_issues(source, start))
    for alert in report.scope:
        for excerpt in alert.excerpts:
            report.record(alert.code, excerpt)
    prices = adjustments.without_separate_terms(source)
    report.discount_mentioned = bool(
        re.search(
            r"\b(?:rebates?|trade assistance|incentives?|discounts?)\b",
            prices,
            re.IGNORECASE,
        )
    )
    if reply:
        # A question is neither a financing requirement nor a price field.
        # Mask just the question. Keep every seller term and original offset.
        first, end = reply.span("question")
        report.buyer_question = range(
            source.original_at(first), source.original_at(end)
        )
        prices = prices[:first] + " " * (end - first) + prices[end:]
    _conditions(source, report, prices, reply)
    _deadlines(source, report)
    _totals(source, report, prices, pretax)
    return report
