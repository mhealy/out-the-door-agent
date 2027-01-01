"""Link the offered price to a method of payment in dealer correspondence.

A dealer loan prerequisite, a cash surcharge and an interest comparison have
different consequences. Each match keeps offsets for the original citation.
"""

import re

from app.services.quote_adjustments import TERM_VALUE
from app.services.quote_excerpts import DealerText

CHANGED_REQUIREMENT = (
    r"(?:now (?:required|mandatory|needed|necessary)|no longer optional)"
)
FINANCE = r"(?:dealer(?:ship)? |in-house )?financing"
# Check both word orders before "without ..." can be interpreted as a
# denial. An unchanged price and a higher price have opposite effects.
RISE = (
    rf"(?:price|total|otd) (?:goes up|increases|(?:is|would be|will be) (?:{TERM_VALUE} )?(?:higher|more)|"
    r"(?:will|would) (?:go up|increase|cost more))"
    rf"(?: (?:by )?{TERM_VALUE})?"
)

_OUTSIDE = r"(?:(?:outside|your(?: own)?|an?(?: outside)?) (?:financing|bank|lender|credit union))"
_CASH_METHOD = r"pay(?:ing)? (?:in cash|cash|by check)"
_METHOD = (
    rf"(?:(?:if|when) (?:(?:(?:you(?:'re| are)?|you want to) )?{_CASH_METHOD}|"
    rf"(?:you )?(?:bring|use|go with|finance through) {_OUTSIDE}|"
    r"(?:you )?(?:don't|do not) finance(?: here)?)|"
    rf"(?:with|using) {_OUTSIDE}|to {_CASH_METHOD}|(?:for|with) cash(?: buyers| purchases)?)"
)
_HIGHER_CASH_PRICE = re.compile(
    rf"\b(?:{RISE} without {FINANCE}|without {FINANCE},? (?:the )?{RISE}|"
    rf"cash {RISE}|{RISE} {_METHOD}|{_METHOD},? (?:the |your )?{RISE}|"
    rf"(?:it costs more|you pay more) {_METHOD}|"
    rf"(?:using {_OUTSIDE}|paying cash|outside financing) "
    r"(?:(?:would|will) (?:increase|raise) (?:the |your )?(?:price|total)|"
    r"(?:raises|increases) (?:the |your )?(?:price|total)|costs more))\b",
    re.IGNORECASE,
)

# "It's 750 more" and "another 750" are comparisons even without
# currency symbols. Bind the change directly to a payment method.
_DIFFERENCE = (
    rf"(?:{TERM_VALUE}(?: dollars?)? (?:more|higher|extra)|"
    rf"(?:(?:an )?(?:extra|additional)|another) {TERM_VALUE})"
)
_CHANGE = (
    rf"(?:(?:(?:it|that|the (?:price|total|number))(?:'s| is| will be|'ll be| would be| costs?)|"
    rf"you(?:'d| would| will|'ll)? (?:pay|be paying)|you(?:'re| are) looking at) {_DIFFERENCE}|"
    rf"(?:add|lose) {TERM_VALUE})"
)
_CASH_CHANGE = re.compile(
    rf"\b(?:(?:{_METHOD}|{_CASH_METHOD}|cash(?: buyers)?|outside (?:financing|lender))"
    rf"[,?:]?(?: and)? (?:{_CHANGE}|(?:(?:is|will be|would be|will run you|costs) )?{_DIFFERENCE})|"
    rf"(?:{_CHANGE}|{_DIFFERENCE}) {_METHOD})\b",
    re.IGNORECASE,
)
_DENIED = re.compile(
    r"\b(?:no|not|never|without|don't|won't|isn't|doesn't|"
    r"(?:do not|don't) (?:have|need) to)(?: (?:pay|be|charge))? (?P<currency>\$ *)?$",
    re.IGNORECASE,
)
_OTHER_UNITS = re.compile(
    r" (?:in (?:interest|savings)|per month|miles?|to (?:your savings|the memo line))\b",
    re.IGNORECASE,
)

# A surcharge leaves the exact financed price ambiguous. Don't pass it on to
# the finance-only tool, even when no other issue survives the worksheet.
_CASH = r"(?:cash(?: purchases?| buyers?| purchasers?| customers?| transactions?| deals?| purchase price| price)?|paying cash|price if paid in cash)"
_PAY_FEE = (
    r"(?:(?:will|must|would) )?pays? (?:an? )?(?:(?:extra|additional) )?"
    rf"(?:{TERM_VALUE} more|(?:{TERM_VALUE} )?(?:processing |additional |extra )?(?:fee|charge|surcharge))"
)
_SURCHARGE = re.compile(
    rf"\b(?:subject to (?:a |an )?{TERM_VALUE} cash (?:processing )?(?:fee|charge|surcharge)|"
    rf"(?<!no ){TERM_VALUE} (?:processing )?(?:fee|charge|surcharge) (?:applies )?(?:to|on|for) {_CASH})\b|"
    rf"\b(?:(?<!no )(?:extra|additional) {TERM_VALUE} (?:applies |is (?:charged|added) )?(?:to|for|on) {_CASH}|"
    rf"{_CASH},? (?:{_PAY_FEE}|(?:carry|carries|incur|incurs|include|require) (?:a |an )?{TERM_VALUE} (?:processing |additional |extra )?(?:fee|charge|surcharge)|"
    rf"adds?(?: {TERM_VALUE})?|(?:(?:will|must|would) )?pay (?:(?:an )?extra|more)|costs? (?:more|an additional)|"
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


def cash_surcharge(text: str, source: DealerText) -> re.Match[str] | None:
    for pattern in (_HIGHER_CASH_PRICE, _CASH_CHANGE, _SURCHARGE):
        for match in pattern.finditer(text):
            before = text[max(0, match.start() - 44) : match.start()]
            # "Warranty? No" on its own line does not negate the price
            # below. A dollar sign can precede the digit that matched.
            if denied := _DENIED.search(before):
                start = match.start() - len(denied["currency"] or "")
                if not source.at_clause_start(start):
                    continue
            if _OTHER_UNITS.match(text, match.end()) and not source.at_clause_end(
                match.end()
            ):
                continue
            return match
    return None


_DEALER_LENDER = (
    r"(?:our (?:preferred |participating )?(?:bank|lender|credit union|finance department)|"
    r"one of our (?:banks|lenders|credit unions))"
)
_THROUGH_SELLER = (
    rf"(?:through|from|with) (?:us|(?:the|this|our) dealer(?:ship)?|{_DEALER_LENDER})"
)
_SELLER_LOAN = rf"(?:(?:a |the |your )?(?:dealer(?:[ -]arranged)? loan|loan (?:{_THROUGH_SELLER}|here))|our loan)"
_BUYER_LOAN = rf"(?:do|get|take(?: out)?|use|obtain) {_SELLER_LOAN}"
_SELLER_ACTION = (
    r"(?:do|write|handle|arrange) (?:the |your )?(?:loan|financing)(?: here)?"
)
_USING_LOAN = rf"(?:if|when) (?:you {_BUYER_LOAN}|we {_SELLER_ACTION})"
# Require a link to the price. "The same price when" and "we can
# do the paperwork when" don't establish a prerequisite.
_FIGURE = r"(?:the|this|your|that|those|these) (?:prices?|offers?|deals?|quotes?|totals?|numbers?|figures?|otd)"
_LOAN_CONDITION = re.compile(
    rf"\b(?:{_SELLER_LOAN} (?:is |will be )?(?:required|needed|necessary|mandatory)|"
    rf"(?:requires?|assumes?|depends? on|contingent (?:on|upon)|subject to) "
    rf"(?:{_SELLER_LOAN}|using one of our (?:banks|lenders)|our financing)|"
    rf"{_FIGURE} (?:is |are )?(?:with {_SELLER_LOAN}|{_USING_LOAN})|"
    rf"only (?:valid |good |available )?{_USING_LOAN}|"
    rf"{_USING_LOAN},? (?:that|this)(?:'s| is) {_FIGURE}|"
    rf"(?:includes?|with) (?:a )?discount for taking {_SELLER_LOAN}|"
    rf"(?:must|have to|need to) (?:borrow {_THROUGH_SELLER}|{_BUYER_LOAN}|"
    rf"(?:use|go through) {_DEALER_LENDER}|"
    rf"{_SELLER_ACTION} for {_FIGURE}|finance (?:(?:this|that|the) amount )?{_THROUGH_SELLER}))\b",
    re.IGNORECASE,
)
_NO_LOAN = re.compile(
    r"\b(?:no(?: trade(?:[ -]?in)? (?:or|and))?|not|never|without|don't|doesn't|"
    r"isn't|aren't|won't) $",
    re.IGNORECASE,
)


def dealer_loan(text: str, source: DealerText) -> re.Match[str] | None:
    """A denied prerequisite cannot cancel a second mandatory clause."""
    for match in _LOAN_CONDITION.finditer(text):
        if source.at_clause_start(match.start()) or not _NO_LOAN.search(
            text[max(0, match.start() - 40) : match.start()]
        ):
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
