"""Adjustments to the vehicle price, distinct from optional ways to pay.

Match written qualifications without calculating a new price or presuming
a buyer qualifies. Each match refers to a span of normalized dealer text.
"""

import re

# A disclaimed benefit should not erase the next condition. Only mask a
# complete statement with recognized program names, never to end-of-line.
_PROGRAM = (
    r"(?:first[ -]responder|recent (?:grad(?:uate)?|college grad(?:uate)?)|"
    r"(?:new |college )grad(?:uate)?|(?:current |returning )?(?:owner|lessee)|"
    r"conquest|employee|supplier|regional|college|costco(?: member)?|membership|"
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
_NUMBER = r"(?:\$ *)?\d[\d,]{0,10}(?:\.\d{1,2})?%?"
_DENIED = re.compile(
    rf"\b(?:no|without|(?:do|does)(?: not|n't) (?:include|require|assume|use|apply)) "
    rf"(?:(?:a|any|the) )?(?:{_LIST}|residency restrictions?) "
    r"(?:(?:is|are|has been|have been) )?(?:included|assumed|applied|required|needed|taken)\b|"
    rf"\b(?:no|without|(?:do|does)(?: not|n't) (?:include|require|assume|use|apply)) "
    rf"(?:(?:a|any|the) )?(?:{_LIST}(?: of {_NUMBER})?|residency restrictions?|membership)"
    r"(?= *[.!?;,]|$)|"
    rf"\b(?:{_QUALIFIER} {_BENEFIT}|residency restrictions?|membership) "
    r"(?:(?:is|are) )?(?:available but )?not (?:included|assumed|applied|required|needed|taken)\b",
    re.IGNORECASE,
)
_SEPARATE = re.compile(
    r"\b(?:(?:example|illustration) (?:payment )?if (?:you )?finance for \d{1,3} months|"
    rf"additional (?:{_NUMBER} )?{_QUALIFIER} {_BENEFIT} (?:is |are )?available separately|"
    r"(?:ask (?:us )?about|(?:you )?may (?:also )?qualify for|optional) "
    rf"(?:(?:a|an) )?(?:(?:further|additional) )?(?:{_NUMBER} )?{_QUALIFIER} {_BENEFIT})\b",
    re.IGNORECASE,
)

_DOWN = r"(?:(?:customer )?(?:cash )?down(?:[ -]?payment)?|(?:(?:hold|holding|cash|refundable|non[ -]?refundable) )?deposit|cash or trade)"
CASH_AFTER = re.compile(rf"^{_DOWN}\b", re.IGNORECASE)
_TRADE = r"trade(?:[ -]?in)?(?: (?:allowance|equity|value))?"
_EQUITY = (
    rf"(?:{_TRADE}|(?:(?:negative|positive|net) )?equity|trade(?:[ -]?in)? payoff)"
)
_ZERO_AMOUNT = r"(?:\$ *)?0+(?:\.00?)?(?!\d|[.,]\d)%?"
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
_NOT_APPLIED = re.compile(
    rf"\b(?:no|without) (?:{_DOWN}|{_EQUITY}) (?:(?:is|was|has been) )?"
    r"(?:applied|deducted|subtracted|included|credited|assumed|reflected)\b",
    re.IGNORECASE,
)
_SEPARATE_BALANCE = re.compile(
    rf"\b(?:(?:{_DOWN}|{_EQUITY}) (?:(?:was|is|has been|will be) )?(?:already )?"
    r"(?:applied|credited) (?:only )?(?:to|against) (?:the |your )?(?:balance|loan|amount financed)|"
    r"payments? based on approved credit|"
    rf"(?:payments?|amount financed|loan amount|(?:loan )?balance(?: due)?) (?:(?:is |of )?{_NUMBER} )?"
    r"(?:after|with|based on|assumes|includes) "
    rf"(?:(?:a|your) )?(?:{_NUMBER} )?(?:{_TRADE}|{_DOWN}))\b",
    re.IGNORECASE,
)


def without_separate_terms(text: str) -> str:
    """Preserve offsets for citations, even across wrapped program names."""
    for pattern in (_DENIED, _SEPARATE, _ZERO, _NOT_APPLIED, _SEPARATE_BALANCE):
        text = pattern.sub(lambda m: " " * len(m[0]), text)
    return text


# Look for an adjustment to a price or an explicit subtraction in a worksheet.
# A trade valuation and a deposit to hold the car can both be separate.
_OBJECT = r"(?:(?:a|an|your|the) )?"
_PRICE = r"(?:prices?|deal|quote|otd|out[ -]the[ -]door|total)(?: shown| above)?"
_APPLIED = (
    rf"(?:{_PRICE} (?:is |already )?(?:assumes?|includes?|reflects?|after(?: applying)?|with|"
    r"requires?|based on|net of|good with|less|reduced by|(?:calculated )?assuming)|"
    r"less|net of|after deducting|after applying|deducted|subtracted|assumes|includes|reflects|based on)"
)
_DEDUCTION = rf" *[:=]? *(?:- *{_NUMBER}|\( *{_NUMBER} *\))"


def _offset(item: str) -> re.Pattern[str]:
    """Statements in either direction, e.g. 'reduced price by X' or 'X was credited'."""
    value = rf"{_OBJECT}(?:initial )?(?:{_NUMBER} (?:in )?)?{item}"
    return re.compile(
        rf"\b(?:(?:reduced|lowered|adjusted|discounted) (?:the |your )?(?:selling )?{_PRICE} by|"
        r"(?:after|by) (?:crediting|applying|deducting|subtracting)|"
        rf"{_PRICE} (?:(?:has been|is|was) )?(?:reduced by|includes)|"
        r"took off|included|credited|applied|rolled|factors? in|accounts? for|reflects?) "
        rf"{value}\b|"
        rf"\b(?:took|taking) {value} (?:off|out)\b|"
        rf"\b{item}(?: of {_NUMBER})? (?:(?:is|was|has) )?(?:already )?(?:been )?"
        r"(?:factored in|added to|rolled into|reflected in|included in|credited (?:to|against)|"
        r"applied|deducted|subtracted|taken (?:off|out))\b",
        re.IGNORECASE,
    )


DOWN_OFFSET = _offset(_DOWN)
_TRADE_OFFSET = _offset(_EQUITY)
_TRADE_AMOUNT = re.compile(
    rf"\btrade(?:[ -]?in)? (?:allowance|value|equity) *[:=]? *{_NUMBER}", re.IGNORECASE
)
_PAYOFF = re.compile(
    rf"\b(?:trade(?:[ -]?in)? )?payoff *[:=]? *{_NUMBER}", re.IGNORECASE
)
_GROSS = re.compile(
    rf"\b(?:{BEFORE_CONTRIBUTIONS}|(?:does not|doesn't) include (?:your |a )?{_EQUITY}|"
    r"trade(?:[ -]?in)?(?: and loan)? (?:is |are )?(?:both )?separate|pre[ -]trade)\b",
    re.IGNORECASE,
)


def trade_basis(text: str) -> re.Match[str] | None:
    """An amount and payoff on the same quote need a clear pre-trade basis."""
    if applied := _TRADE_OFFSET.search(text):
        return applied
    if _PAYOFF.search(text) and not any(
        "trade" in match[0].casefold() for match in _GROSS.finditer(text)
    ):
        return _TRADE_AMOUNT.search(text)
    return None


EXTRA_PAYMENT = re.compile(
    rf"\b(?:{_DOWN}|(?:booking|reservation|hold) (?:fee|payment)|{_NUMBER} due (?:now|today)) "
    r"(?:(?:is|will be) )?(?:extra|additional|in addition to|separate from (?:this|the) (?:amount|price|total)|"
    r"(?:does not|doesn't) (?:count toward|reduce))\b",
    re.IGNORECASE,
)
PREPAID = re.compile(
    rf"\b(?:{_APPLIED}|after) +{_OBJECT}(?:(?:initial )?payment of |applied )?(?:{_NUMBER} )?"
    rf"(?:{_DOWN}|initial payment|(?:cash )?due at (?:signing|delivery))\b|"
    rf"\b{_PRICE} *[:=]? *{_NUMBER} (?:after|with|less) {_OBJECT}(?:{_NUMBER} )?{_DOWN}\b|"
    rf"\$ *\d[\d,.]{{0,12}} with {_NUMBER} {_DOWN}\b|"
    rf"\b{_DOWN}{_DEDUCTION}|"
    rf"\b{_DOWN}(?: of {_NUMBER})? (?:is |was |has )?(?:already )?(?:been )?"
    r"(?:applied|deducted|subtracted)\b",
    re.IGNORECASE,
)
TRADE_ADJUSTMENT = re.compile(
    rf"\b(?:{_APPLIED}|after|based on|contingent (?:on|upon)) +{_OBJECT}(?:{_NUMBER} )?"
    r"(?:(?:for|in) (?:your |a )?)?(?:trade(?:[ -]?in)?|trading in)\b|"
    rf"\btrade(?:[ -]?in)? (?:allowance|equity|value){_DEDUCTION}|"
    r"\b(?:(?<!no )(?<!without )allowance for (?:a |your )?trade|savings for trading (?:in |your )|"
    r"(?:requires?|must have) (?:[\w-]+ ){0,6}(?:car|vehicle|truck) to be traded in)\b",
    re.IGNORECASE,
)
# A surcharge leaves the exact financed price ambiguous. Don't pass it on to
# the finance-only tool, even when no other issue survives the worksheet.
_CASH = r"(?:cash(?: purchases?| buyers?| transactions?| deals?| purchase price| price)?|paying cash|price if paid in cash)"
LENDER_SURCHARGE = re.compile(
    rf"\b(?:(?<!no )(?:extra|additional) {_NUMBER} (?:applies |is (?:charged|added) )?(?:to|for|on) {_CASH}|"
    rf"{_CASH},? (?:(?:carry|carries|incur|incurs|include|require) (?:a |an )?{_NUMBER} (?:processing |additional |extra )?(?:fee|charge|surcharge)|"
    r"add|adds|pay (?:an )?extra|pay more|costs? (?:more|an additional)|"
    rf"(?:is )?{_NUMBER} (?:higher|more)|(?:is |are )?subject to (?:a |an )?(?:{_NUMBER} )?surcharge)|"
    rf"(?:price (?:goes up|increases) {_NUMBER} for|(?<!no )surcharge (?:applies )?(?:for|on)) {_CASH}|"
    rf"(?:add|lose|pay an extra) {_NUMBER} (?:if |for |on )(?:a |you (?:pay |use )?)?{_CASH}|"
    rf"(?:add|lose) {_NUMBER} if (?:you )?(?:use (?:your own|an outside) (?:bank|lender|financing)|finance elsewhere)|"
    r"(?:without financing|if (?:you )?(?:do not|don't) finance),? (?:the )?(?:price |total )?(?:goes up|increases|add)|"
    r"surcharge applies if (?:you )?(?:do not|don't) finance|outside lender fee applies|"
    r"(?:outside|your own) financing (?:adds?|costs?|increases|surcharge)|"
    r"(?:if )?(?:you )?(?:bring|bringing|using|use) (?:outside|your own) financing,? (?:add|pay extra))\b",
    re.IGNORECASE,
)

LENDER_REQUIREMENT = re.compile(
    r"\b(?:financ(?:e|ing) (?:savings|assistance)|lender (?:discount|credit|bonus)|"
    r"finance for (?:at least )?\d{1,3} months (?:to qualify|for (?:this|the) (?:price|offer))|"
    r"must (?:take(?: out)?|obtain) (?:a )?loan (?:through|with|from)|"
    r"must use dealer[ -]arranged credit|based on approved credit|"
    r"financing (?:through|with) (?:(?!not |never )[\w&'-]+ ){1,6}(?:is )?(?:a condition|required|mandatory)|"
    r"only for (?:customers|buyers) financing (?:through|with))\b",
    re.IGNORECASE,
)

# A simple down payment, APR and term can't represent arbitrary eligibility
# conditions or penalties. Keep that offer out of automatic loan comparisons.
LOAN_COMMITMENT = re.compile(
    rf"\b(?:(?:min(?:imum)?|max(?:imum)?)\.? (?:loan(?: amount)?|(?:amount )?financed|financing|down payment|cash down|term|"
    r"(?:of )?(?:\d+|[a-z]{3,8}) (?:monthly )?(?:payments?|months?))|"
    rf"(?:must finance|financing (?:is )?required|finance for|finance at|borrow at least) "
    rf"(?:(?:for|at|at least|a minimum of) )?{_NUMBER}|"
    r"(?:at least )?\d+ (?:payments? (?:required|before)|months? (?:required|to qualify))|"
    r"(?:must|have to) (?:keep|carry|retain|hold|maintain) (?:the |your |a )?(?:loan|financing|contract)|"
    r"(?:early pay[ -]?off|prepayment) (?:fees?|penalt(?:y|ies))|"
    r"(?:required|mandatory|minimum) (?:apr|interest rate)|"
    r"(?:apr|interest rate) (?:is )?(?:required|mandatory))\b",
    re.IGNORECASE,
)


def loan_commitment(text: str) -> re.Match[str] | None:
    for match in LOAN_COMMITMENT.finditer(text):
        before = text[max(0, match.start() - 28) : match.start()]
        after = text[match.end() : match.end() + 30]
        if re.search(
            r"\b(?:no|without|there (?:isn't|aren't)(?: a| any)?) $",
            before,
            re.IGNORECASE,
        ):
            continue
        if re.match(
            r" (?:is |are )?(?:waived|not required|none)\b", after, re.IGNORECASE
        ):
            continue
        return match
    return None


SPECIAL_PROGRAM = re.compile(
    rf"\b(?:{_PROGRAM} {_BENEFIT}|"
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

# A benefit can be qualified in a later sentence, beyond the range of an
# amount's label. Don't assume the reduction applies or infer a loan price.
DISPUTED_BENEFIT = re.compile(
    r"\b(?:discounts?|credits?|rebates?|incentives?|bonuses|bonus|savings) "
    r"(?:(?:of )?\$?[\d,.]+ )?(?:(?:is|are) )?"
    r"(?:not (?:available|valid|applicable|offered) (?:to|for|on|with|if)|"
    r"do(?:es)?(?: not|n't) apply|"
    r"(?:requires?|needs?) (?=\w)(?!no\b|neither\b)|"
    r"(?:(?:only )?appl(?:y|ies)|valid|available|offered|good) (?:only |if |when |for (?:financ\w*|lease)|to (?:members|residents))|"
    r"(?:subject to|pending|contingent (?:on|upon)|awaiting) |(?:only |valid )?(?:if|when) )",
    re.IGNORECASE,
)
