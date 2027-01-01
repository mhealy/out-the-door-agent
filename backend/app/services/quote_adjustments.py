"""Adjustments to the vehicle price, distinct from optional ways to pay.

Match written qualifications without calculating a new price or presuming
a buyer qualifies. Each match refers to a span of normalized dealer text.
"""

import re

from app.services.quote_excerpts import DealerText

# A disclaimed benefit should not erase the next condition. Only mask a
# complete statement with recognized program names, never to end-of-line.
_PROGRAM = (
    r"(?:first[ -]responder|recent (?:grad(?:uate)?|college grad(?:uate)?)|"
    r"(?:new |college )grad(?:uate)?|(?:current |returning )?(?:owner|lessee)|"
    r"conquest|employee|supplier|regional|college|costco(?: member)?|membership|member|"
    r"veteran|healthcare worker|educator|teacher|(?:ev|electric vehicle) tax)"
)
_BENEFIT = r"(?:discounts?|bonus(?:es)?|benefits?|cash|credits?|incentives?|rebates?|pricing|savings)"
_QUALIFIER = (
    rf"(?:{_PROGRAM}|special|loyalty|military|lender|(?:dealer )?financ(?:e|ing)|"
    r"conditional|trade(?:[ -]?in)?)"
)
BENEFIT_AFTER = re.compile(rf"^{_QUALIFIER} {_BENEFIT}\b", re.IGNORECASE)
_LIST = (
    rf"(?:{_QUALIFIER}(?: {_BENEFIT})?(?:, (?:and |or )?| or | and )){{0,4}}"
    rf"{_QUALIFIER} {_BENEFIT}"
)
TERM_VALUE = r"(?:\$ *)?\d[\d,]{0,10}(?:\.\d{1,2})?%?"
_DENIED = re.compile(
    r"\bnot (?:for )?members only\b|"
    rf"\b(?:no|without|(?:do|does)(?: not|n't) (?:include|require|assume|use|apply)) "
    rf"(?:(?:a|any|the) )?(?:{_LIST}|residency restrictions?) "
    r"(?:(?:is|are|has been|have been) )?(?:included|assumed|applied|required|needed|taken)\b|"
    rf"\b(?:no|without|(?:do|does)(?: not|n't) (?:include|require|assume|use|apply)) "
    rf"(?:(?:a|any|the) )?(?:{_LIST}(?: of {TERM_VALUE})?|residency restrictions?|membership)"
    r"(?= *[.!?;,]|$)|"
    rf"\b(?:{_QUALIFIER} {_BENEFIT}|residency restrictions?|membership) "
    r"(?:(?:is|are) )?(?:available but )?not (?:included|assumed|applied|required|needed|taken)\b|"
    rf"\b{_QUALIFIER} {_BENEFIT} (?:(?:is|are)(?: not|n't)|not) "
    r"(?:(?:included |factored )?in|part of) (?:this |the |our |your )?(?:selling )?"
    r"(?:price|total|figure|quote|otd|numbers)\b",
    re.IGNORECASE,
)
_SEPARATE = re.compile(
    r"\b(?:(?:example|illustration) (?:payment )?if (?:you )?finance for \d{1,3} months|"
    rf"additional (?:{TERM_VALUE} )?{_QUALIFIER} {_BENEFIT} (?:is |are )?available separately|"
    r"(?:ask (?:us )?about|(?:you )?may (?:also )?qualify for|optional) "
    rf"(?:(?:a|an) )?(?:(?:further|additional) )?(?:{TERM_VALUE} )?{_QUALIFIER} {_BENEFIT})\b",
    re.IGNORECASE,
)

_DOWN = r"(?:(?:customer )?(?:cash )?down(?:[ -]?payment)?|(?:(?:hold|holding|cash|refundable|non[ -]?refundable) )?deposit|cash or trade)"
CASH_AFTER = re.compile(rf"^{_DOWN}\b", re.IGNORECASE)
_TRADE = r"trade(?:[ -]?in)?(?: (?:allowance|equity|value|credit))?"
_EQUITY = rf"(?:{_TRADE}|(?:(?:negative|positive|net) )?equity|trade(?:[ -]?in)? payoff|payoff (?:shortage|shortfall))"
_OBJECT = r"(?:(?:a|an|your|the) )?"


def _amount_of(item: str) -> str:
    return rf"{_OBJECT}(?:initial )?(?:{TERM_VALUE} (?:(?:in|of) )?)?{item}(?: of {TERM_VALUE})?"


_ZERO_AMOUNT = r"(?:\$ *)?0+(?:\.00?)?(?!\d|[.,]\d)%?"
_ZERO_AMOUNT_ROW = re.compile(_ZERO_AMOUNT)
_CONTRIBUTION = rf"(?:(?:a|your|any) )?(?:{_DOWN}|{_TRADE})"
BEFORE_CONTRIBUTIONS = rf"before {_CONTRIBUTION}(?:(?:, (?:(?:or|and) )?| (?:or|and) ){_CONTRIBUTION}){{0,2}}"
# A qualification attached to OTD is only safe when the entire clause is
# clear. "Before deposit and taxes" still omits a required cost.
FULL_PRICE = re.compile(
    rf"^\s*[,;]? *(?:{BEFORE_CONTRIBUTIONS}|(?:with|including) {_ZERO_AMOUNT} {_DOWN})"
    r" *(?=$|[.!;\r\n])",
    re.IGNORECASE,
)

_ZERO = re.compile(
    rf"(?<![\w,.]){_ZERO_AMOUNT} (?:{_DOWN}|{_TRADE})\b(?:,? and )?|"
    rf"\b(?:{_DOWN}|{_TRADE}) *[:=]? *(?:- *)?\(?{_ZERO_AMOUNT}",
    re.IGNORECASE,
)
_PAST = r"(?:applied|deducted|subtracted|included|credited|assumed|reflected|netted|taken (?:off|out))"
_BASE = r"(?:apply|deduct|subtract|include|credit|assume|reflect|net|take (?:off|out))"
_ITEM = _amount_of(rf"(?:{_DOWN}|{_EQUITY})")
# Bound the denial to the specific adjustment. "Haven't deducted your deposit,
# but we did subtract your trade" must still trigger a check on the trade.
_NOT_APPLIED = re.compile(
    rf"\b(?:no|without) (?:{_DOWN}|{_EQUITY}) (?:(?:is|was|has been) )?{_PAST}\b|"
    rf"\b(?:(?:have|has|had)(?: not|n't)|never) (?:yet )?{_PAST} (?:out )?{_ITEM}\b|"
    rf"\b(?:(?:did|do|does)(?: not|n't)|will not|won't) (?:yet )?{_BASE} (?:out )?{_ITEM}\b|"
    rf"\b{_ITEM} (?:(?:was|is|has|had)(?: not|n't)|never|not) (?:yet )?(?:been )?{_PAST}\b",
    re.IGNORECASE,
)
_SEPARATE_BALANCE = re.compile(
    rf"\b(?:(?:{_DOWN}|{_EQUITY}) (?:(?:was|is|has been|will be) )?(?:already )?"
    r"(?:applied|credited) (?:only )?(?:to|against) (?:the |your )?(?:balance|loan|amount financed)|"
    r"payments? based on approved credit|"
    rf"(?:payments?|amount financed|loan amount|(?:loan )?balance(?: due)?) (?:is )?(?:(?:of )?{TERM_VALUE} )?"
    r"(?:after|with|based on|assumes|includes) "
    rf"(?:(?:a|your) )?(?:{TERM_VALUE} )?(?:{_TRADE}|{_DOWN}))\b",
    re.IGNORECASE,
)

_GROSS_CREDIT = re.compile(
    r"\b(?:before (?:any |your |a )?trade(?:[ -]?in)? credit|"
    r"trade(?:[ -]?in)? credit is optional|"
    r"(?:you|we) (?:may|can|could) apply (?:any |your |a )?trade(?:[ -]?in)? credit (?:afterwards|separately))\b",
    re.IGNORECASE,
)


_EMPTY_INCENTIVE = re.compile(
    r"\b(?:(?:dealer|manufacturer|factory) )?(?:rebates?|incentives?) *[:=]? *(?:\$ *)?0+(?:\.00?)?",
    re.IGNORECASE,
)


_EMPTY_START = re.compile(r"(?:^|\n)[ \t]*\Z")
_EMPTY_END = re.compile(r"[ \t]*\.?[ \t]*(?:\r?\n|$)")


def _empty_row(source: DealerText, match: re.Match[str]) -> str:
    """Mask only an entire zero field. Preserve eligibility language and offsets."""
    left = source.original_at(match.start())
    right = source.original_at(match.end() - 1) + 1
    if _EMPTY_START.search(
        source.original, max(0, left - 80), left
    ) and _EMPTY_END.match(source.original, right):
        return " " * len(match[0])
    return match[0]


def without_separate_terms(source: DealerText) -> str:
    """Preserve offsets for citations, even across wrapped program names."""
    text = _GROSS_CREDIT.sub(
        lambda m: " " * len(m[0]) if source.at_clause_end(m.end()) else m[0],
        _EMPTY_INCENTIVE.sub(lambda m: _empty_row(source, m), source.normal),
    )
    for pattern in (_DENIED, _SEPARATE, _ZERO, _NOT_APPLIED, _SEPARATE_BALANCE):
        text = pattern.sub(lambda m: " " * len(m[0]), text)
    return text


# Look for an adjustment to a price or an explicit subtraction in a worksheet.
# A trade valuation and a deposit to hold the car can both be separate.
_PRICE = r"(?:prices?|deal|quote|otd|out[ -]the[ -]door|total)(?: shown| above)?"
_APPLIED = (
    rf"(?:{_PRICE} (?:is |already )?(?:assumes?|includes?|reflects?|after(?: applying)?|with|"
    r"requires?|based on|net of|good with|less|reduced by|(?:calculated )?assuming)|"
    r"less|net of|after deducting|after applying|deducted|subtracted|assumes|includes|reflects|based on)"
)
_DEDUCTION = rf" *[:=]? *(?:- *{TERM_VALUE}|\( *{TERM_VALUE} *\))"


def _offset(item: str) -> re.Pattern[str]:
    """Statements in either direction, e.g. 'reduced price by X' or 'X was credited'."""
    value = _amount_of(item)
    return re.compile(
        rf"\b(?:(?:reduced|lowered|adjusted|discounted) (?:the |your )?(?:selling )?{_PRICE} by|"
        r"(?:after|by) (?:crediting|applying|deducting|subtracting)|"
        rf"{_PRICE} (?:(?:has been|is|was) )?(?:reduced by|includes)|"
        r"(?:took|taken|taking) off|netted(?: out)?|(?:did )?(?:subtract|deduct|net out)|subtracted|deducted|"
        r"included|credited|credits|applied|rolled|factors? in|accounts? for|reflects?) "
        rf"{value}\b|"
        rf"\b(?:took|taking|taken) {value} (?:off|out)\b|"
        rf"\b{item}(?: of {TERM_VALUE})? (?:(?:is|was|has) )?(?:already )?(?:been )?"
        r"(?:factored in|added to|rolled into|reflected in|included in|credited (?:to|against)|"
        r"applied|deducted|subtracted|netted|taken (?:off|out))\b",
        re.IGNORECASE,
    )


DOWN_OFFSET = _offset(_DOWN)
_TRADE_OFFSET = _offset(_EQUITY)
_TRADE_INCLUDED = re.compile(
    r"\b(?:the|your) (?:allowance|payoff) (?:(?:is|was|has) )?(?:already )?(?:been )?"
    r"(?:deducted from|rolled into|included in|added to) "
    r"(?:(?:the |this |your )?(?:price|total|otd)|it)\b",
    re.IGNORECASE,
)
_TRADE_LABEL = (
    r"(?:trade(?:[ -]?in)? (?:allowance|value|equity|credit|balance)|"
    r"(?:(?:trade(?:[ -]?in)?|loan) )?payoff(?: due)?|(?:negative|positive|net) equity)"
)
_TRADE_ROW = re.compile(
    rf"\b{_TRADE_LABEL}\b(?: (?:of|is))?(?: *[:=])?"
    rf"(?: *[-(]? *(?P<value>{TERM_VALUE}|pending|tbd)\)?)?",
    re.IGNORECASE,
)
_TRADE_REVERSED = re.compile(
    rf"(?<![\w,.])(?P<value>{TERM_VALUE}) +{_TRADE_LABEL}\b", re.IGNORECASE
)
_INFORMATION_ONLY = re.compile(
    r"^,? (?:for information only|separate from (?:your |this |the )?(?:cash )?(?:price|otd|total))(?=[.;!]|$)",
    re.IGNORECASE,
)
_GROSS = re.compile(
    rf"\b(?:{BEFORE_CONTRIBUTIONS}|(?:does not|doesn't) include (?:your |a )?{_EQUITY}|"
    r"trade(?:[ -]?in)?(?: and loan)? (?:is |are )?(?:both )?separate|pre[ -]trade)\b",
    re.IGNORECASE,
)


def trade_basis(text: str, source: DealerText) -> re.Match[str] | None:
    """Check each trade row independently. A zero allowance cannot clear a payoff."""
    if applied := _TRADE_OFFSET.search(text) or _TRADE_INCLUDED.search(text):
        return applied
    # A stated pre-trade price still needs checking for contrary adjustments above.
    original = source.normal
    if any("trade" in m[0].casefold() for m in _GROSS.finditer(original)):
        return None
    has_payoff = re.search(r"\bpayoff\b", original, re.IGNORECASE)
    for pattern in (_TRADE_ROW, _TRADE_REVERSED):
        for match in pattern.finditer(original):
            amount = match["value"]
            if amount and _ZERO_AMOUNT_ROW.fullmatch(amount.rstrip(",")):
                continue
            tail = original[match.end() : match.end() + 80]
            if _INFORMATION_ONLY.match(tail):
                continue
            # For number-first rows never associate a price on the previous
            # line with the trade label in the next line.
            if pattern is _TRADE_REVERSED:
                start, end = (
                    source.original_at(match.start()),
                    source.original_at(match.end() - 1),
                )
                if "\n" in source.original[start:end]:
                    continue
            # A trade estimate in prose can be separate. A named payoff,
            # a pair of amounts or a worksheet row needs a clear gross price.
            if amount and has_payoff:
                return match
            if source.at_clause_start(match.start()) and (
                amount
                or (source.at_clause_end(match.end()) and not tail.startswith(","))
            ):
                return match
    return None


EXTRA_PAYMENT = re.compile(
    rf"\b(?:{_DOWN}|(?:booking|reservation|hold) (?:fee|payment)|{TERM_VALUE} due (?:now|today)) "
    r"(?:(?:is|will be) )?(?:extra|additional|in addition to|separate from (?:this|the) (?:amount|price|total)|"
    r"(?:does not|doesn't) (?:count toward|reduce))\b",
    re.IGNORECASE,
)
PREPAID = re.compile(
    rf"\b(?:{_APPLIED}|after) +{_OBJECT}(?:(?:initial )?payment of |applied )?(?:{TERM_VALUE} )?"
    rf"(?:{_DOWN}|initial payment|(?:cash )?due at (?:signing|delivery))\b|"
    rf"\b{_PRICE} *[:=]? *{TERM_VALUE} (?:after|with|less) {_OBJECT}(?:{TERM_VALUE} )?{_DOWN}\b|"
    rf"\$ *\d[\d,.]{{0,12}} with {TERM_VALUE} {_DOWN}\b|"
    rf"\b{_DOWN}{_DEDUCTION}|"
    rf"\b{_DOWN}(?: of {TERM_VALUE})? (?:is |was |has )?(?:already )?(?:been )?"
    r"(?:applied|deducted|subtracted|factored (?:in|into))\b",
    re.IGNORECASE,
)
TRADE_ADJUSTMENT = re.compile(
    rf"\b(?:{_APPLIED}|after|based on|contingent (?:on|upon)) +{_OBJECT}(?:{TERM_VALUE} )?"
    r"(?:(?:for|in) (?:your |a )?)?(?:trade(?:[ -]?in)?|trading in)\b|"
    rf"\btrade(?:[ -]?in)? (?:allowance|equity|value){_DEDUCTION}|"
    r"\b(?:(?<!no )(?<!without )allowance for (?:a |your )?trade|savings for trading (?:in |your )|"
    r"(?:requires?|must have) (?:[\w-]+ ){0,6}(?:car|vehicle|truck) to be traded in)\b",
    re.IGNORECASE,
)
# A surcharge leaves the exact financed price ambiguous. Don't pass it on to
# the finance-only tool, even when no other issue survives the worksheet.
_CASH = r"(?:cash(?: purchases?| buyers?| purchasers?| customers?| transactions?| deals?| purchase price| price)?|paying cash|price if paid in cash)"
_PAY_FEE = (
    r"(?:(?:will|must|would) )?pays? (?:an? )?(?:(?:extra|additional) )?"
    rf"(?:{TERM_VALUE} more|(?:{TERM_VALUE} )?(?:processing |additional |extra )?(?:fee|charge|surcharge))"
)
LENDER_SURCHARGE = re.compile(
    rf"\b(?:subject to (?:a |an )?{TERM_VALUE} cash (?:processing )?(?:fee|charge|surcharge)|"
    rf"(?<!no ){TERM_VALUE} (?:processing )?(?:fee|charge|surcharge) (?:applies )?(?:to|on|for) {_CASH})\b|"
    rf"\b(?:(?<!no )(?:extra|additional) {TERM_VALUE} (?:applies |is (?:charged|added) )?(?:to|for|on) {_CASH}|"
    rf"{_CASH},? (?:{_PAY_FEE}|(?:carry|carries|incur|incurs|include|require) (?:a |an )?{TERM_VALUE} (?:processing |additional |extra )?(?:fee|charge|surcharge)|"
    r"add|adds|(?:(?:will|must|would) )?pay (?:(?:an )?extra|more)|costs? (?:more|an additional)|"
    rf"(?:is )?{TERM_VALUE} (?:higher|more)|(?:is |are )?subject to (?:a |an )?(?:{TERM_VALUE} )?surcharge)|"
    rf"(?:price (?:goes up|increases) {TERM_VALUE} for|(?<!no )surcharge (?:applies )?(?:for|on)) {_CASH}|"
    rf"(?:add|lose|pay an extra) {TERM_VALUE} (?:if |for |on )(?:a |you (?:pay |use )?)?{_CASH}|"
    rf"(?:add|lose) {TERM_VALUE} if (?:you )?(?:use (?:your own|an outside) (?:bank|lender|financing)|finance elsewhere)|"
    r"(?:without financing|if (?:you )?(?:do not|don't) finance),? (?:the )?(?:price |total )?(?:goes up|increases|add)|"
    r"surcharge applies if (?:you )?(?:do not|don't) finance|outside lender fee applies|"
    r"(?:outside|your own) financing (?:adds?|costs?|increases|surcharge)|"
    r"(?:if )?(?:you )?(?:bring|bringing|using|use) (?:outside|your own) financing,? (?:add|pay extra))\b",
    re.IGNORECASE,
)

_THROUGH_SELLER = (
    r"(?:through|from|with) (?:us|(?:the|this|our) dealer(?:ship)?|"
    r"our (?:preferred |participating )?(?:bank|lender|credit union|finance department)|"
    r"one of our (?:banks|lenders))"
)
_SELLER_LOAN = (
    rf"(?:(?:a |the )?(?:dealer(?:[ -]arranged)? loan|loan {_THROUGH_SELLER}))"
)
_LOAN_CONDITION = re.compile(
    rf"\b(?:{_SELLER_LOAN} (?:is |will be )?(?:required|needed|necessary|mandatory)|"
    rf"(?:requires?|depends? on|contingent (?:on|upon)|subject to) {_SELLER_LOAN}|"
    rf"(?:must|have to|need to) (?:borrow {_THROUGH_SELLER}|"
    rf"(?:take(?: out)?|obtain|get) {_SELLER_LOAN}))\b",
    re.IGNORECASE,
)
_NO_LOAN = re.compile(
    r"\b(?:no(?: trade(?:[ -]?in)? (?:or|and))?|not|never|without|don't|doesn't|"
    r"isn't|aren't|won't) $",
    re.IGNORECASE,
)


def dealer_loan(text: str) -> re.Match[str] | None:
    """A denied prerequisite cannot cancel a second mandatory clause."""
    for match in _LOAN_CONDITION.finditer(text):
        if not _NO_LOAN.search(text[max(0, match.start() - 40) : match.start()]):
            return match
    return None


LENDER_REQUIREMENT = re.compile(
    r"\b(?:financ(?:e|ing) (?:savings|assistance)|lender (?:discount|credit|bonus)|"
    r"finance for (?:at least )?\d{1,3} months (?:to qualify|for (?:this|the) (?:price|offer))|"
    r"must (?:take(?: out)?|obtain) (?:a )?loan (?:through|with|from)|"
    r"must use dealer[ -]arranged credit|based on approved credit|"
    r"financing (?:through|with) (?:(?!not |never )[\w&'-]+ ){1,6}(?:is )?(?:a condition|required|mandatory)|"
    r"only for (?:customers|buyers) financing (?:through|with))\b",
    re.IGNORECASE,
)

SPECIAL_PROGRAM = re.compile(
    rf"\b(?:{_PROGRAM} {_BENEFIT}|"
    r"(?:for|limited to) (?:(?:current or retired|current|active|retired) (?:[\w-]+ )?)?employees(?: only)?|"
    r"must be (?:an? )?first[ -]time buyer|"
    r"(?<!no )proof of (?:graduation|college enrollment|ownership) (?:is )?(?:required|needed)|"
    r"(?:presumes|must (?:show|provide)) proof of (?:[\w-]+ ){0,4}(?:ownership|enrollment|membership|lease)|"
    r"(?:returning|current) owners (?:with (?:[\w-]+ ){1,4})?qualify for (?:this|the) price|"
    r"assumes your vehicle meets (?:[\w-]+ ){1,6}requirements|"
    r"(?:current owners|existing (?:lessees|customers)|returning customers|members|first[ -]responders) only|"
    r"(?:requires?|limited to (?:customers|buyers) with) (?:a )?(?:credit score (?:of )?\d{3}|\d{3} (?:or higher )?credit score)|"
    r"(?:bonus cash|credit) for (?:current |qualifying |existing )?(?:[\w-]+ ){0,3}(?:teachers?|owners?|members?|lessees)|"
    r"residents qualify for (?:the )?(?:price|discount|offer)|"
    r"(?:valid|good|available|applies) (?:only )?(?:for|to) residents of|"
    r"(?:[\w-]+ ){1,3}residents only|(?:proof of residency (?:required|needed)|requires? proof of residency)|"
    r"(?:must have|requires?) (?:an? )?(?:[\w-]+ ){0,3}(?:membership|current lease)|"
    r"(?<!no )(?<!without )(?:current|existing|active) (?:[\w-]+ )?lease (?:is )?required|"
    r"(?:lease (?:price|deal|offer)|for lease) only|no cash (?:sales?|purchases?|transactions?)|"
    r"cash (?:buyers|purchases|transactions) (?:are )?not (?:eligible|allowed|accepted)|"
    r"(?:based on [\w-]+(?: [\w-]+)? registration|(?:sales )?tax for [\w-]+(?: [\w-]+)?) only|"
    r"only (?:valid |available )?(?:to|for) (?:current owners|existing lessees|returning customers|members|lease return customers)|"
    r"must be (?:a |an )?(?:member|recent grad(?:uate)?|first[ -]responder|current owner)|"
    r"(?:based on|requires?) (?:top[ -]tier|tier (?:1|one)) credit|residency restrictions?)\b",
    re.IGNORECASE,
)
