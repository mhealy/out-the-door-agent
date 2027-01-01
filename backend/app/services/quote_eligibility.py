"""Eligibility conditions a balanced worksheet cannot resolve.

Separate conditions that make a cash quote suspect on their own from the
additional constraints that matter only when entering a dealer loan scenario.
"""

import re

from app.domain.buyer import CostTopic
from app.services.quote_adjustments import TERM_VALUE
from app.services.quote_context import DOLLAR_NUMBER, OTD_ROW, ROW_PREFIX
from app.services.quote_excerpts import DealerText
from app.services.quote_payment import CHANGED_REQUIREMENT

_COUNT = r"(?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)"
_SCORE = r"(?:fico(?: score)?(?: of)? \d{3}|tier (?:\d\+?|one)(?: credit)?)"
_PAYMENT = rf"{_COUNT} (?:(?:scheduled|monthly|consecutive) )?payments?"
_RATE = r"\d{1,2}(?:\.\d+)?% (?:apr|interest(?: rate)?)"

# Even without a separate 'financing required' label, these clauses are
# incompatible with an unconditional cash offer.
REQUIRED_LOAN = re.compile(
    rf"\b(?:must be financed|(?:valid|available|good) only (?:at|with) {_RATE}|"
    rf"(?:must|have to) make (?:at least )?{_PAYMENT}|"
    rf"{_PAYMENT} must (?:be made|clear)|"
    rf"(?:shown for|valid with|requires?|restricted to|approved for) {_SCORE})"
    r"(?!\w)",
    re.IGNORECASE,
)

# A simple down payment, APR and term can't represent arbitrary eligibility
# conditions or penalties. Keep that offer out of automatic loan comparisons.
_BORROWING_RULE = re.compile(
    rf"\b(?:(?:at least|no less than|no more than|(?:minimum|maximum)(?: of)?) {TERM_VALUE} "
    r"(?:(?:of (?:the )?(?:purchase|selling|vehicle) price )?(?:must be |may be )?financed|(?:cash )?down)|"
    rf"(?:amount financed|financing|loan amount|cash down|down payment) *[:=]? *{TERM_VALUE} (?:min(?:imum)?|max(?:imum)?)|"
    rf"{TERM_VALUE} (?:minimum|maximum) (?:to be )?financed|"
    rf"{_RATE}|(?:apr|interest rate) (?:of |is )?\d|"
    rf"(?:requires?|assumes?|based on|valid for|only for) {_COUNT}[ -]months?|"
    rf"{_PAYMENT} must (?:clear|be made)|(?:make|pay) (?:at least )?{_PAYMENT}|"
    r"(?:cannot|can't|may not) be combined with (?:the |a )?(?:promotional )?apr|"
    r"no (?:pay[ -]?off|prepayment|refinancing) (?:within|before|until|for)|"
    r"early pay[ -]?off (?:requires?|results in|triggers?)|only (?:be )?paid in full after|"
    rf"{_SCORE}|(?:loan )?(?:origination|processing) (?:fees?|surcharges?)|"
    rf"(?:min(?:imum)?|max(?:imum)?)\.? (?:loan(?: amount)?|(?:amount )?financed|amount to (?:finance|be financed)|financing|down payment|cash down|term|"
    r"(?:of )?(?:\d+|[a-z]{3,8}) (?:monthly )?(?:payments?|months?))|"
    rf"(?:must finance|financing (?:is )?required|finance for|finance at|borrow at least) "
    rf"(?:(?:for|at|at least|a minimum of) )?{TERM_VALUE}|"
    r"(?:at least )?\d+ (?:payments? (?:required|before)|months? (?:required|to qualify))|"
    r"(?:must|have to) (?:keep|carry|retain|hold|maintain) (?:the |your |a )?(?:loan|financing|contract)|"
    r"(?:early pay[ -]?off|prepayment) (?:fees?|penalt(?:y|ies))|"
    r"(?:required|mandatory|minimum) (?:apr|interest rate)|"
    r"(?:apr|interest rate) (?:is )?(?:required|mandatory))(?!\w)",
    re.IGNORECASE,
)


def loan_commitment(text: str) -> re.Match[str] | None:
    if hard := REQUIRED_LOAN.search(text):
        return hard
    for match in _BORROWING_RULE.finditer(text):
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


# A benefit can be qualified in a later sentence, beyond the range of an
# amount's label. Don't assume the reduction applies or infer a loan price.
_DISPUTED_BENEFIT = re.compile(
    r"\b(?:discounts?|credits?|rebates?|incentives?|bonuses|bonus|savings)\b"
    # Keep a condition attached across a signed or parenthesized amount
    # and common worksheet separators, including a PDF line break.
    rf" *(?:(?:of |[:=] *)?[-(]? *{TERM_VALUE}\)?[.,]? *)?"
    r"(?:[-,:(] *)?(?:(?:is|are) )?"
    r"(?:not (?:available|valid|applicable|offered) (?:to|for|on|with|if)|"
    r"do(?:es)?(?: not|n't) apply|"
    r"(?:requires?|needs?) (?=\w)(?!no\b|neither\b)|"
    r"(?:(?:only )?appl(?:y|ies)|valid|available|offered|good) (?:only |if |when |for (?:financ\w*|lease)|to (?:members|residents))|"
    r"(?:subject to|pending|contingent (?:on|upon)|awaiting) |(?:only |valid )?(?:if|when) )",
    re.IGNORECASE,
)

_BENEFIT = r"(?:discounts?|rebates?|credits?|incentives?|bonus(?:es)?|savings|coupon(?: code)?)"
_NAMED_BENEFIT = (
    rf"(?:(?:this|that|the|your|both|either|these|those) )?(?:{TERM_VALUE} )?"
    r"(?:(?:first|second|third|last|extra|additional|other) )?"
    rf"(?:(?:dealer|store|internet|online|factory|manufacturer|cash) )?{_BENEFIT}"
)
# A later sentence can take back a discount that explains the entire
# price calculation. Do not add it back or infer a replacement price.
_LOST = re.compile(
    rf"\b(?:{_BENEFIT} (?:(?:is|are|was|were|has been|have been|has|have) )?"
    r"(?:just |now |already )?(?:withdrawn|revoked|rescinded|expired|cancelled|canceled|"
    r"off the table|no longer (?:applies|valid|available|offered))|"
    rf"(?:can't|cannot|can no longer|won't|will not|don't|do not) "
    rf"(?:honou?r|apply|give you|get|receive|keep|qualify for) {_NAMED_BENEFIT}|"
    rf"(?<!not )(?<!won't )(?<!never )(?<!n't )(?:forfeits?|loses?) {_NAMED_BENEFIT})\b",
    re.IGNORECASE,
)
_QUALIFIED = re.compile(
    rf"\b(?:{_BENEFIT}(?: amount)?[,:]? (?:(?:is|are|was|were|would be|will be) )?(?:"
    r"lost|excluded|denied|conditional|provisional|tentative|pending|subject to|"
    r"not approved|isn't approved|(?:can't|cannot|may not) be combined|"
    r"available exclusively|must (?:hold|be presented)|"
    r"for (?:recent |active |financ\w* |(?:our |\w+ ){0,3}(?:buyers|customers|members) only))|"
    rf"(?:(?:to|don't|do not) (?:receive|get|qualify for|keep) (?:this|that|the) {_BENEFIT}[\s,]+"
    r"(?:(?:you )?(?:must|need|have to)|the full)|"
    r"(?:price|pricing|quote|otd|amount) assumes? (?:that )?you qualify|"
    rf"only if you qualify(?: for (?:{_NAMED_BENEFIT}|(?:the |this )?(?:internet )?pric(?:e|ing))|(?=[.!;,]|$))|"
    rf"(?<!no )proof of (?:current )?[\w-]+ (?:is )?(?:required|needed) (?:for|to get) (?:that|this|the) {_BENEFIT}|"
    rf"(?:returning customer|tentative|unapproved|provisional) {_BENEFIT}|"
    r"only financ(?:ing|ed) (?:customers|buyers)|"
    r"(?:full|list) price (?:applies |due )?if (?:you )?(?:choose to )?pay (?:with |by )?cash|"
    r"cash (?:sales|buyers|purchases) at (?:list|full) price|"
    rf"assumes (?:this|the) {_BENEFIT} will be approved))\b",
    re.IGNORECASE,
)


# Withdrawing an unused coupon doesn't withdraw the price. Require
# an explicit final assurance about this same price, no coupon amount
# and no other benefit that could have funded the total.
_COUPON_SUBJECT = re.compile(
    r"(?:^|[.!;]) *(?:(?:we|i) (?:took|have taken) )?"
    r"(?:(?:our|the|this|that|an?) )?(?:(?:online|internet|store) )?$",
    re.IGNORECASE,
)
_SAME_WITHOUT = re.compile(
    r"[.!] +(?:(?:anyone|everyone) can buy at this (?:price|figure)|"
    r"all buyers get this price|this price (?:still )?applies)"
    r",? (?:even )?without (?:a|the|that|this) coupon[.!]?$",
    re.IGNORECASE,
)


def disputed_benefit(text: str) -> re.Match[str] | None:
    if condition := _DISPUTED_BENEFIT.search(text):
        return condition
    lost = _LOST.search(text)
    if (
        lost
        and lost[0].casefold().startswith("coupon ")
        and _SAME_WITHOUT.match(text, lost.end())
        and _COUPON_SUBJECT.search(text, 0, lost.start())
        and not re.search(rf"\b{_BENEFIT}\b", text[: lost.start()], re.IGNORECASE)
    ):
        lost = None
    return lost or _QUALIFIED.search(text)


# Require an applied benefit or an explicit qualification. An optional
# invitation to ask about a code or card is not itself a restriction.
_MEMBERSHIP = re.compile(
    r"\b(?:(?<!no )(?<!without )(?<!not )members?'?(?:[ -]only)? (?:price|pricing)|"
    r"(?:bring|show|present|provide) (?:[\w-]+ ){0,5}membership (?:card|id) (?:to|for)|"
    r"(?:(?:costco|active|current|paid|club) )?(?:membership(?: (?:card|id))?|member (?:id|card)) "
    r"(?:(?:is|will be) )?(?:required|needed|mandatory)|"
    r"(?<!n't )(?<!never )(?<!not )(?:must|need to|have to) be (?:an? )?(?:active )?member|"
    r"members only|"
    r"only (?:honou?r|offer|give) (?:this|that|the) (?:deal|price|number|figure|quote) "
    r"(?:for|to) (?:[\w'-]+ ){0,4}members|"
    r"(?:only|exclusively) for members)\b",
    re.IGNORECASE,
)
_OFFER = r"(?:(?:private|personal|targeted|exclusive) (?:offer|coupon)(?: code)?|(?:offer|incentive|coupon) code)"
_PRIVATE_OFFER = re.compile(
    rf"\b(?:(?<!not )(?<!didn't )(?<!never )(?:applied|used|includes?|reflects?|requires?|assumes?|depends on|after) "
    rf"(?:(?:your|the|a) )?(?:valid |matching )?(?:{TERM_VALUE} )?{_OFFER}|"
    rf"{_OFFER} (?:(?:has been|was|is) )?(?:already )?(?:included|applied|used|pending|required|needed)|"
    rf"(?:need|must have|must provide) (?:a |your )?(?:matching |valid )?{_OFFER} to qualify)\b",
    re.IGNORECASE,
)
# "Financed deals only" rules out cash but doesn't say which lender.
# The dealer-loan path requires separate evidence of dealer financing.
_FINANCED = (
    r"(?:a )?financed (?:deals?|purchases?|transactions?|offers?|buyers?|customers?)"
)
# A finance-only price describes the whole purchase. This does not
# include an optional discount, a negation or a second price on request.
_PRICE_ONLY = r"financ(?:e|ing)[ -]only (?:price|offer|quote|deal|total)"
# A loan heading attached to a price also needs a separate cash offer,
# even when the seller did not write "only". A discussion of a financing
# option without an attached price is independent of that worksheet.
_LOAN_HEADING = (
    r"(?:(?:(?:our|your|the|dealer) )?(?:financ(?:ed?|ing)|loan) "
    r"(?:price|pricing|quote|offer|total)|with a loan)"
    rf"(?= *[:=-]? *{ROW_PREFIX}(?:{OTD_ROW}\b|\$? *{DOLLAR_NUMBER} {OTD_ROW}\b|\$ *\d))"
)
_FINANCED_ONLY = re.compile(
    rf"\b(?:(?:(?:price|quote|total|offer) (?:is )?|(?:available|valid|good) )"
    rf"(?:only (?:for|on) {_FINANCED}|(?:for|on) {_FINANCED} only)|"
    rf"(?P<standalone>{_FINANCED} only|{_PRICE_ONLY}|{_LOAN_HEADING}|"
    r"(?:(?:this|that|the) )?(?:offer|price|quote|deal|total) is financ(?:e|ing)[ -]only|"
    rf"(?:this|that|it) (?:price |offer )?is (?:a |the )?(?:{_PRICE_ONLY}|{_FINANCED} only)|"
    rf"(?:(?:this|that|the) (?:price|quote|offer) is |this is )?only for (?:{_FINANCED}|buyers who finance))|"
    rf"(?:(?:the|this|a) )?(?:price|total|offer|quote) assumes? (?:that )?(?:you|the buyer) finances?|"
    r"(?<!dealer )(?<!dealership )(?<!house )(?<!arranged )financing (?:is )?"
    rf"(?:{CHANGED_REQUIREMENT}|(?:needed|necessary) for (?:this|the) (?:price|offer|total))|"
    r"requires financing,? (?:any|your own) (?:bank|lender|credit union) (?:is fine|works|is ok))\b",
    re.IGNORECASE,
)
_DECLINED = re.compile(
    r"\b(?:no|without|not) (?:(?:a|any|special|valid|matching|private) ){0,2}$",
    re.IGNORECASE,
)


def personal_price(
    text: str, source: DealerText
) -> tuple[CostTopic, re.Match[str]] | None:
    for pattern, topic in (
        (_MEMBERSHIP, "membership"),
        (_PRIVATE_OFFER, "private_offer"),
        (_FINANCED_ONLY, "lender"),
    ):
        for match in pattern.finditer(text):
            before = text[max(0, match.start() - 36) : match.start()]
            if match.lastgroup == "standalone" and not (
                before.endswith(": ") or source.at_clause_start(match.start())
            ):
                continue
            if not _DECLINED.search(before):
                return topic, match
    return None
