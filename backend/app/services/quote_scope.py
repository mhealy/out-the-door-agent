"""Guard the meaning of an offer before interpreting a balanced set of figures.

Look outside the line containing a price too. An intact quote is often quoted
under a short rejection. A new, standalone offer resolves that ambiguity.
"""

import re

from app.domain.buyer import Issue
from app.services.quote_excerpts import DealerText, excerpt_at

_PRICE = r"(?:price|amount|bid|offer|request|quote|deal|total|otd|out[ -]the[ -]door|worksheet|figures?|numbers?)"
_OBJECT = rf"(?:(?:(?:a|an|this|the|that|your|our|previous|earlier|original|requested|written|current|cash) ){{0,3}}{_PRICE}|\$ *\d[\d,.]*|that\b|it (?:at|for) \$?\d[\d,.]*)"
# Limit denial of approval to the offered terms. A bank may have declined
# a loan or the service desk may still need to approve an appointment.
_TERMS = r"(?:prices?|offers?|quotes?|deals?|totals?|otd|worksheet|figures?|numbers?)"
_NOT_YET = r"(?:has|have|had)(?:n't| not) (?:yet )?"
_PRICE_TERMS = (
    rf"(?:(?:this|that|the|these|those|our|your|final|quoted|cash) ){{0,3}}{_TERMS}"
)
# A complete present-tense description of what's included doesn't say
# someone bought it. Keep looking for a real sale elsewhere in the reply.
_DESCRIPTION = (
    r"(?<=\bis sold) (?:with (?:a (?:full |factory )?warranty|(?:two|2) keys|"
    r"a spare(?: tire| wheel| key)?)|"
    r"new|subject to prior sale)(?=[.!?;]|$)"
)
_CANNOT = (
    r"(?:can(?:not|'t| not| no longer)|(?:won't|will not|wouldn't|would not|couldn't|could not)(?: be able to)?|"
    r"unable to|(?:not|aren't|isn't) able to|didn't|did not|no way (?:we|i) (?:can|could|would))"
)
_DESK = r"(?:manager|boss|desk|management|gm|owner)(?: just)?"
_REFUSAL = re.compile(
    rf"\b(?:{_CANNOT} (?:do|take|match|meet|accept|honou?r|offer|sell|approve|agree to|go for|"
    rf"get (?:to|down to)|go (?:down )?to|get there (?:on|at|for)) (?:{_OBJECT}|{_PRICE_TERMS})|"
    rf"{_DESK} (?:(?:said|says) no to|turned down) {_OBJECT}|"
    rf"(?:have|had|need) to (?:decline|reject|turn down) {_OBJECT}|"
    rf"too far apart on {_PRICE_TERMS}|"
    rf"(?:{_PRICE}|that|this|it|\$ *\d[\d,.]*)(?:'s| is| was) "
    r"(?:too low|(?:below|under) (?:our |my )?cost|outside (?:our|my) range)\b|"
    rf"{_NOT_YET}(?:approved|signed off on) {_PRICE_TERMS}|"
    rf"{_TERMS} {_NOT_YET}been (?:approved|signed off)|"
    rf"(?<!not )(?<!n't )(?<!never )(?:rescinded|retracted|withdrew) {_OBJECT}|"
    r"(?:declined|withdrawn|rejected|revoked|cancell?ed|disregard|ignore|"
    rf"(?:don't|do not) (?:use|rely on)|(?:need to|must|have to|hereby) withdraw) {_OBJECT}|"
    rf"{_PRICE}(?: above| below)?(?: (?:of |is )?\$?[\d,.]+)? (?:is |are |was |were |has been |have been |now )?"
    r"(?:rejected|declined|withdrawn|revoked|rescinded|retracted|off the table|no longer (?:available|valid|good)|"
    r"not (?:valid|available|approved)|(?:falls |is )?below (?:our |my )?cost)|"
    rf"not (?:a |an )?(?:firm |valid |binding |actual |final )?{_PRICE}|"
    rf"(?:it(?:'s| is| has| was)|that one(?:'s| is| has| was)) (?:already )?(?:been )?sold\b(?! as[ -]is|{_DESCRIPTION})|"
    r"(?:^|(?<=\. )|(?<=! )|(?<=; )|(?<=sorry, )|(?<=sorry ))"
    r"(?:already |just )?sold(?=[.!;,]|$))",
    re.IGNORECASE,
)
# A seller often names just the stock number or VIN in a withdrawal.
# Require an identifier with a digit, or an explicit stock label, so
# "the other one sold" and "sold as-is" don't retire a different offer.
_IDENTIFIER = (
    r"(?:(?:stock|vin|unit) *(?:number|no\.?)? *#? *[a-z0-9][a-z0-9./_-]{0,39}|"
    r"(?=[a-z0-9_-]{0,39}\d)(?=[a-z0-9_-]{0,39}[a-z])[a-z0-9][a-z0-9_-]{1,39})"
)
_VEHICLE = r"(?:vehicle|car|truck|unit|suv|van|this one|that one)"
_OTHER_BUYER = r"(?:(?:another|a different) (?:buyer|customer|client|family|couple)|some(?:one|body) else)"
_UNIT = rf"(?:{_IDENTIFIER}|(?:this|that|the) {_VEHICLE}|this one|that one|it)"
# Short answers can refer to the price in a different sentence. Only
# infer a refusal for a complete clause. A dealer may still say "no
# extra fees" or "can't get there until noon" on an approved offer.
_SHORT_REFUSAL = re.compile(
    rf"\b(?:{_CANNOT} (?:get there(?: (?:on|for) {_IDENTIFIER})?|make (?:it|that|{_PRICE_TERMS}) work|"
    rf"match it|go that low|(?:do|sell) {_UNIT} (?:that low|(?:at|for) {_OBJECT}))|"
    rf"{_DESK} (?:(?:said|says) no|turned (?:it|that) down|passed on {_PRICE_TERMS}))\b",
    re.IGNORECASE,
)
# Tie the action to the offered unit. A question about a deposit, pickup
# by the shop or a reservation for the buyer is not a competing claim.
_TRANSFER = re.compile(
    rf"\b(?:(?:{_IDENTIFIER}|{_VEHICLE}|it) (?:"
    rf"(?:went|has gone) to {_OTHER_BUYER}|"
    r"(?:(?:is|was|has been|got|just|now|currently|already) ){0,3}(?:"
    rf"(?:reserved|(?:put )?on hold) for {_OTHER_BUYER}|"
    rf"under contract (?:with|to) {_OTHER_BUYER}|"
    rf"picked up by {_OTHER_BUYER}|spoken for))|"
    rf"(?:{_OTHER_BUYER}|(?:a|an) (?:[a-z-]+ )?(?:buyer|customer|couple|family)) "
    rf"(?:(?:has|have|just|already) ){{0,2}}(?:bought|purchased|"
    rf"(?:left|placed|put) (?:a |their )?deposit (?:down )?(?:on|for)) {_UNIT})\b",
    re.IGNORECASE,
)
_SOLD_UNIT = re.compile(rf"\b(?:(?:just|already) )?sold {_IDENTIFIER}\b", re.IGNORECASE)
_UNAVAILABLE = re.compile(
    rf"\b(?:(?:{_IDENTIFIER}|{_VEHICLE}) "
    r"(?:(?:is|was|has|just|already|been|now) ){0,4}"
    rf"(?:sold(?! as[ -]is|{_DESCRIPTION})|gone|no longer available|out of stock|no longer in stock|"
    r"(?:isn't|not) available(?! (?:if|with|without|unless)))|"
    r"(?:we|i|they)(?:'ve| have)? (?:just |already )?sold "
    rf"(?:it|this one|that one|(?:the|this|that|your) {_VEHICLE}|{_IDENTIFIER}))\b",
    re.IGNORECASE,
)
# Keep the pending decision attached to the offered price. A salesperson
# may also mention a separate loan or service request awaiting signature.
_APPROVER = r"(?:(?:a|the|my|our) )?(?:(?:general |sales )?manager|management|dealer|boss|gm|owner)"
_PERMISSION = (
    rf"(?:(?:{_APPROVER}(?:'s|s')? )?(?:final |written )?(?:approval|sign[ -]?off)|"
    rf"{_APPROVER} (?:approving|signing off))"
)
_REQUIREMENT = (
    r"(?:(?:is |are )?(?:still )?(?:contingent (?:on|upon)|dependent (?:on|upon)|"
    r"subject to|pending|awaiting|depends? (?:on|upon)|needs?|requires?|awaits?))"
)
_REQUEST = r"(?:approve|sign off on)"
_MANAGER_REVIEW = re.compile(
    rf"\b(?:{_TERMS} {_REQUIREMENT} {_PERMISSION}|"
    rf"{_APPROVER} (?:still )?(?:needs? to|must|has to|will have to|has yet to) (?:still )?"
    rf"{_REQUEST} {_PRICE_TERMS}|"
    rf"(?:we|i) (?:still )?need (?:{_APPROVER} to {_REQUEST} {_PRICE_TERMS}|"
    rf"{_PERMISSION} before (?:we|i) can (?:confirm|offer) {_PRICE_TERMS})|"
    rf"{_TERMS} (?:will stand |stands? |is valid )?if {_APPROVER} (?:approves?|signs? off)|"
    rf"if approved by {_APPROVER},? (?:this is |that's |we can do ){_PRICE_TERMS})\b",
    re.IGNORECASE,
)
_PENDING = re.compile(
    r"\b(?:(?<!no longer )(?<!not )(?<!n't )(?:pending|needs?|requires?|subject to|contingent (?:on|upon)|awaiting|waiting (?:on|for)) "
    r"(?:(?:a |the |my |our )?(?:final |written )?(?:(?:general |sales )?manager'?s?|management|dealer|owner|gm) )?"
    r"(?:final |written )?approval|"
    r"(?<!credit )(?<!loan )(?<!no )(?<!no manager )(?<!no dealer )approval (?:is )?(?:still )?(?:pending|outstanding)|"
    r"(?:manager|gm|owner) (?:still )?(?:needs to|must|has to) approve"
    r"(?! (?:(?:a|the|your|this) )?(?:service appointment|optional loan application|optional warranty)(?=[.!?;]|$))|"
    rf"(?:manager|desk|management|gm|owner) (?:is |are )?(?:still )?reviewing {_PRICE_TERMS}|"
    rf"{_TERMS} (?:still )?awaits? (?:manager |management |desk )?approval|"
    rf"(?:can|will|would|could) you (?:do|match|take|accept|offer|sell|agree to) {_OBJECT}|"
    r"(?:your|you) (?:requested|proposed|offered|asked for) (?:an? )?(?:otd|out[ -]the[ -]door|\$ *\d+))\b",
    re.IGNORECASE,
)

# Currency codes are sometimes stock references. Require monetary context.
_CODE = r"(?:CAD|EUR|GBP|MXN|AUD|NZD|JPY|CNY|INR|CHF|HKD)"
_CURRENCY = re.compile(
    r"(?:[€£¥₹] *[\d]|(?<!\w)(?:CA?|A|NZ|MX|HK)\$ *\d|"
    rf"\b(?:in |currency *(?:is |[:=] *)?|{_PRICE} *(?:in |[:=] *)?){_CODE}\b|"
    rf"\b{_CODE} *(?:\$|[\d])|"
    rf"(?<!\w)\$?\d[\d,.]* *{_CODE}\b|"
    r"\b(?:(?:Canadian|Australian|New Zealand) dollars?|Mexican pesos?|pounds sterling)\b)",
    re.IGNORECASE,
)


_HISTORY = re.compile(
    r"^[ \t]*(?:-{2,}[ \t]*(?:original|forwarded) message[ \t]*-{2,}|"
    r"on [^\n]{1,180} wrote:|your (?:message|offer):|from: [^\n]{0,140}@[^\n]{1,75}|"
    r">+[ \t]*[^\n]{1,110})",
    re.MULTILINE | re.IGNORECASE,
)
_BENEFIT = re.compile(r"\b(?:discount|incentive|rebate)\b[^.;]{0,45}$", re.IGNORECASE)


# A reference to an old price, without a second number, can still
# override the only total on the worksheet. Never retrieve that number.
_PRIOR_DATE = r"(?:yesterday|last (?:week|month))"
_PRIOR_OBJECT = rf"(?:{_PRICE}|pricing)"
_PRIOR_PRICE = (
    rf"(?:(?:(?:the|our|your|my) )?(?:old|earlier|previous|original|prior|last|first|{_PRIOR_DATE}'s) "
    rf"(?:(?:quoted|cash|selling|sale) )?{_PRIOR_OBJECT}|"
    rf"(?:the )?{_PRIOR_OBJECT} (?:from|(?:i|we) (?:sent|gave|quoted) you) {_PRIOR_DATE})"
)
_REVERSION = re.compile(
    rf"\b(?:(?:use|honou?r|(?:stick|go) with|(?:go|went|gone|are|'re) back to|"
    rf"revert(?:ed|ing)? to|refer (?:back )?to|charge you) {_PRIOR_PRICE}|"
    rf"{_PRIOR_PRICE} (?:still )?(?:applies|stands?|(?:is|are) (?:back(?: in effect)?|"
    r"the one to use|the correct one|still (?:good|valid)|valid again)))\b",
    re.IGNORECASE,
)
_NEGATED_RETURN = re.compile(
    r"\b(?:not|never|no longer|no need to|cannot|[a-z]+n't)(?: (?:going to|want to|need to|be able to))? $",
    re.IGNORECASE,
)


def scope_issues(source: DealerText) -> list[Issue]:
    issues: list[Issue] = []
    currency = _CURRENCY.search(source.normal)
    if currency:
        issues.append(
            Issue(
                code="currency",
                detail="This quote mentions another currency. The worksheet uses US dollars only.",
                request="Could you send a separate itemized quote entirely in US dollars?",
                excerpts=[source.excerpt(currency)],
            )
        )
    # A conditional discount is reviewed as a discount. It says nothing
    # about whether a separately stated total came from the buyer.
    transfer = _TRANSFER.search(source.normal)
    disputed = (
        transfer
        or _UNAVAILABLE.search(source.normal)
        # A clipped "Sold P812" needs a clause boundary. Matching mid-
        # sentence would turn "we haven't sold P812" into a withdrawal.
        or next(
            (
                match
                for match in _SOLD_UNIT.finditer(source.normal)
                if source.at_clause_start(match.start())
            ),
            None,
        )
        or _REFUSAL.search(source.normal)
        or _MANAGER_REVIEW.search(source.normal)
        or next(
            (
                match
                for match in _SHORT_REFUSAL.finditer(source.normal)
                if source.at_clause_end(match.end())
            ),
            None,
        )
        or next(
            (
                match
                for match in _PENDING.finditer(source.normal)
                if not _BENEFIT.search(
                    source.normal[max(0, match.start() - 60) : match.start()]
                )
            ),
            None,
        )
    )
    if disputed:
        request = "Can you confirm availability and send the approved, itemized out-the-door price for this vehicle?"
        if transfer:
            detail = "This vehicle may have gone to another buyer or be on hold. Confirm availability before using this price."
        elif disputed.re is _MANAGER_REVIEW:
            detail = "The price may still need approval. Get the approved offer in writing before comparing."
            request = "Once the price is approved, could you confirm availability and send the itemized out-the-door quote?"
        else:
            detail = "This may be a request, a declined price or an offer awaiting approval. Get a current written offer on its own."
        issues.append(
            Issue(
                code="unconfirmed",
                detail=detail,
                request=request,
                excerpts=[source.excerpt(disputed)],
            )
        )
    for prior in _REVERSION.finditer(source.normal):
        if _NEGATED_RETURN.search(
            source.normal[max(0, prior.start() - 36) : prior.start()]
        ):
            continue
        issues.append(
            Issue(
                code="price_conflict",
                topic="prior_price",
                detail="The dealer refers back to an earlier price. Confirm which terms apply before comparing.",
                request="Could you confirm the current selling price and itemized out-the-door total in one new quote?",
                excerpts=[source.excerpt(prior)],
            )
        )
        break
    history = _HISTORY.search(source.original)
    if history:
        issues.append(
            Issue(
                code="history",
                detail="This looks like an email thread. Check one current reply so old prices and fees stay separate.",
                request="Please send the current itemized quote in a single new message, without the earlier replies.",
                excerpts=[excerpt_at(source.original, history.start(), history.end())],
            )
        )
    return issues
