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
    r"conquest|employee|supplier|regional|costco(?: member)?|membership|"
    r"veteran|healthcare worker|educator|teacher)"
)
_BENEFIT = r"(?:discounts?|bonus(?:es)?|benefits?|cash|credits?|incentives?|rebates?|pricing|savings)"
_QUALIFIER = (
    rf"(?:{_PROGRAM}|special|loyalty|military|(?:dealer )?financ(?:e|ing)|"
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
    r"(?:(?:is|are) )?(?:included|assumed|applied|required|needed|taken)\b|"
    rf"\b(?:no|without|(?:do|does)(?: not|n't) (?:include|require|assume|use|apply)) "
    rf"(?:(?:a|any|the) )?(?:{_LIST}(?: of {_NUMBER})?|residency restrictions?|membership)"
    r"(?= *[.!?;,]|$)|"
    rf"\b(?:{_QUALIFIER} {_BENEFIT}|residency restrictions?|membership) "
    r"(?:(?:is|are) )?(?:available but )?not (?:included|assumed|applied|required|needed|taken)\b",
    re.IGNORECASE,
)
_SEPARATE = re.compile(
    r"\b(?:(?:example|illustration) (?:payment )?if (?:you )?finance for \d{1,3} months|"
    rf"additional {_QUALIFIER} {_BENEFIT} (?:is |are )?available separately|"
    r"(?:ask (?:us )?about|(?:you )?may (?:also )?qualify for|optional) "
    rf"(?:(?:a|an) )?(?:(?:further|additional) )?(?:{_NUMBER} )?{_QUALIFIER} {_BENEFIT})\b",
    re.IGNORECASE,
)

_DOWN = r"(?:(?:customer )?(?:cash )?down(?:[ -]?payment)?|(?:(?:hold|holding|cash) )?deposit|cash or trade)"
CASH_AFTER = re.compile(rf"^{_DOWN}\b", re.IGNORECASE)
_TRADE = r"trade(?:[ -]?in)?(?: (?:allowance|equity|value))?"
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
_SEPARATE_BALANCE = re.compile(
    rf"\b(?:{_DOWN} (?:was |is )?applied to (?:the |your )?(?:balance|loan)|"
    rf"(?:payments?|amount financed|loan balance) (?:(?:is |of )?{_NUMBER} )?(?:after|with|based on) "
    rf"(?:(?:a|your) )?(?:{_NUMBER} )?(?:{_TRADE}|{_DOWN}))\b",
    re.IGNORECASE,
)


def without_separate_terms(text: str) -> str:
    """Preserve offsets for citations, even across wrapped program names."""
    for pattern in (_DENIED, _SEPARATE, _ZERO, _SEPARATE_BALANCE):
        text = pattern.sub(lambda m: " " * len(m[0]), text)
    return text


# Look for an adjustment to a price or an explicit subtraction in a worksheet.
# A trade valuation and a deposit to hold the car can both be separate.
_OBJECT = r"(?:(?:a|an|your|the) )?"
_PRICE = r"(?:prices?|deal|quote|otd|out[ -]the[ -]door|total)(?: shown| above)?"
_APPLIED = (
    rf"(?:{_PRICE} (?:is |already )?(?:assumes?|includes?|reflects?|after(?: applying)?|with|"
    r"requires?|based on|net of|good with|less|reduced by|(?:calculated )?assuming)|"
    r"less|net of|after deducting|after applying|deducted|subtracted)"
)
_DEDUCTION = rf" *[:=]? *(?:- *{_NUMBER}|\( *{_NUMBER} *\))"
PREPAID = re.compile(
    rf"\b{_APPLIED} +{_OBJECT}(?:payment of )?(?:{_NUMBER} )?{_DOWN}\b|"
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
    rf"\btrade(?:[ -]?in)? (?:allowance|equity|value){_DEDUCTION}",
    re.IGNORECASE,
)
LENDER_REQUIREMENT = re.compile(
    r"\b(?:financ(?:e|ing) (?:savings|assistance)|"
    r"finance for (?:at least )?\d{1,3} months (?:to qualify|for (?:this|the) (?:price|offer))|"
    r"must (?:take(?: out)?|obtain) (?:a )?loan (?:through|with|from)|"
    r"(?:outside|your own) financing (?:adds?|costs?|increases|surcharge)|"
    r"(?:if )?(?:you )?(?:bring|bringing|using|use) (?:outside|your own) financing,? (?:add|pay extra)|"
    r"only for (?:customers|buyers) financing (?:through|with))\b",
    re.IGNORECASE,
)
SPECIAL_PROGRAM = re.compile(
    rf"\b(?:{_PROGRAM} {_BENEFIT}|"
    r"(?:current owners|existing lessees|returning customers|members|first[ -]responders) only|"
    r"only (?:valid |available )?(?:to|for) (?:current owners|existing lessees|returning customers|members)|"
    r"must be (?:a |an )?(?:member|recent grad(?:uate)?|first[ -]responder|current owner)|"
    r"(?:based on|requires?) (?:top[ -]tier|tier (?:1|one)) credit|residency restrictions?)\b",
    re.IGNORECASE,
)
