"""Guard the meaning of an offer before interpreting a balanced set of figures.

Look outside the line containing a price too. An intact quote is often quoted
under a short rejection. A new, standalone offer resolves that ambiguity.
"""

import re

from app.domain.buyer import Issue
from app.services.quote_attribution import attributed_elsewhere
from app.services.quote_availability import IDENTIFIER, UNIT, availability_notice
from app.services.quote_context import (
    DOLLAR_NUMBER,
    OTD_LABEL,
    OTD_ROW,
    PRINTED_TOTAL,
    ROW_PREFIX,
)
from app.services.quote_excerpts import DealerText, excerpt_at
from app.services.quote_waivers import conditional_waivers

_PRICE = r"(?:price|amount|bid|offer|request|quote|deal|total|otd|out[ -]the[ -]door|worksheet|figures?|numbers?)"
_OBJECT = rf"(?:(?:(?:a|an|this|the|that|your|our|previous|earlier|original|requested|written|current|cash) ){{0,3}}{_PRICE}|\$ *\d[\d,.]*|that\b|it (?:at|for) \$?\d[\d,.]*)"
# Limit denial of approval to the offered terms. A bank may have declined
# a loan or the service desk may still need to approve an appointment.
_TERMS = r"(?:prices?|offers?|quotes?|deals?|totals?|otd|worksheet|figures?|numbers?)"
_NOT_YET = r"(?:has|have|had)(?:n't| not) (?:yet )?"
_PRICE_TERMS = (
    rf"(?:(?:this|that|the|these|those|our|your|final|quoted|cash) ){{0,3}}{_TERMS}"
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
    rf"not (?:a |an )?(?:firm |valid |binding |actual |final )?{_PRICE})",
    re.IGNORECASE,
)
# A refusal of an expressly unrelated request is not a refusal of the
# price. Keep the hold for an unfinished clause or any second refusal.
_OTHER_REQUEST = re.compile(
    r" for an? (?:free (?:warranty|car wash)|service appointment|test drive)(?=$|[.!?;])",
    re.IGNORECASE,
)


def _refusal(text: str) -> re.Match[str] | None:
    for match in _REFUSAL.finditer(text):
        if match[0].casefold().endswith("request") and _OTHER_REQUEST.match(
            text, match.end()
        ):
            continue
        return match
    return None


# Short answers can refer to the price in a different sentence. Only
# infer a refusal for a complete clause. A dealer may still say "no
# extra fees" or "can't get there until noon" on an approved offer.
_SHORT_REFUSAL = re.compile(
    rf"\b(?:{_CANNOT} (?:get there(?: (?:on|for) {IDENTIFIER})?|make (?:it|that|{_PRICE_TERMS}) work|"
    rf"match it|go that low|(?:do|sell) {UNIT} (?:that low|(?:at|for) {_OBJECT}))|"
    rf"{_DESK} (?:(?:said|says) no|turned (?:it|that) down|passed on {_PRICE_TERMS}|"
    r"(?:declined|rejected|denied) (?:it|this|that)|"
    rf"{_NOT_YET}(?:approved (?:it|this|that)|signed off(?: on (?:it|this|that))?)(?: yet)?))\b",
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
_IF_APPROVED = (
    rf"if (?:approved(?: by {_APPROVER})?|{_APPROVER} (?:approves?|signs? off))"
)
_QUOTED_TOTAL = (
    rf"(?:\$? *{DOLLAR_NUMBER} (?:cash |total )?{OTD_LABEL}|"
    rf"{OTD_LABEL} *(?:[:=]|is)? *\$? *{DOLLAR_NUMBER})"
)
_MANAGER_REVIEW = re.compile(
    rf"\b(?:{_TERMS} {_REQUIREMENT} {_PERMISSION}|"
    rf"{_APPROVER} (?:still )?(?:needs? to|must|has to|will have to|has yet to) (?:still )?"
    rf"{_REQUEST} {_PRICE_TERMS}|"
    rf"(?:we|i) (?:still )?need (?:{_APPROVER} to {_REQUEST} {_PRICE_TERMS}|"
    rf"{_PERMISSION} before (?:we|i) can (?:confirm|offer) {_PRICE_TERMS})|"
    rf"{_TERMS} (?:will stand |stands? |is valid )?if {_APPROVER} (?:approves?|signs? off)|"
    rf"{_IF_APPROVED}[:,]? {ROW_PREFIX}{OTD_ROW}|"
    rf"{_IF_APPROVED},? (?:this is |that's |(?:we|i) can (?:do|offer) )"
    rf"(?:{_PRICE_TERMS}|{_QUOTED_TOTAL}|\$ *{DOLLAR_NUMBER})|"
    # The period in "OTD. If approved, your bank..." ends the price.
    rf"{_QUOTED_TOTAL}(?<!\.)(?: (?:on|for) {IDENTIFIER})?,? {_IF_APPROVED})\b",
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

# A balanced worksheet can still be an illustration or the buyer's bid.
# Match complete statements, or an annotation immediately on a price.
# A sample monthly payment or an unconfirmed visit says nothing about it.
_INDICATIVE = (
    rf"(?:(?:only|just) )?(?:an? )?(?:"
    rf"(?:example|sample|hypothetical)(?: {_TERMS})?|"
    r"illustration|illustrative|for illustrat(?:ion|ive purposes))"
    r"(?: only)?"
)
_NOT_OFFERED = re.compile(
    rf"\b(?:(?:(?:(?:this|that|it|these|those|{_PRICE_TERMS}) "
    rf"(?:is|are)|(?:that|it)'s) )?"
    rf"(?:{_INDICATIVE}|your (?:suggested|proposed|requested) {_TERMS}|"
    rf"the {_TERMS} you (?:suggested|proposed|requested))|"
    rf"(?:(?:this|that|it|these|those|{_PRICE_TERMS}) (?:is|are) )?not confirmed|"
    rf"(?:(?:this|that|it|these|those|{_PRICE_TERMS}) (?:isn't|aren't)|not) "
    rf"(?:(?:our|my|the|a|an) )?(?:(?:actual|firm|real|final) )?{_TERMS}(?: to sell)?|"
    rf"(?:we|i) {_NOT_YET}confirmed {_PRICE_TERMS}|{_PRICE_TERMS} {_NOT_YET}been confirmed)\b",
    re.IGNORECASE,
)
# A form heading can stand between a warning and its dollar answer.
# Match the warning and the actual price label together. A word like
# "Sample" by itself can also be a surname or part of a signature.
_UNCONFIRMED_HEADING = re.compile(
    r"\b(?:approx(?:imate|imately)?|est(?:imate|imated)?|projected|proposed|"
    r"target|hypothetical|sample|illustration|example|previous|old|"
    r"would you (?:take|accept)|if you qualify|not available|not a firm|"
    r"only if you buy the package|your (?:requested|proposed))"
    rf"[.!:* ]{{1,12}}(?:cash )?{OTD_ROW}\b",
    re.IGNORECASE,
)
_PRICE_EDGE = re.compile(
    rf"\b(?:{OTD_LABEL}|{PRINTED_TOTAL}|selling price|sale price) *(?:[?:=]|is)? *"
    rf"\$? *{DOLLAR_NUMBER} *(?:[-(\[] *)?$",
    re.IGNORECASE,
)


def _not_offered(source: DealerText) -> re.Match[str] | None:
    for match in _NOT_OFFERED.finditer(source.normal):
        start, end = match.span()
        attached = _PRICE_EDGE.search(source.normal[max(0, start - 120) : start])
        if not attached and not source.at_clause_start(start):
            continue
        after = source.normal[end : end + 2]
        # A lone word can be a domain label in a dealer signature.
        # Require a full statement, a form heading or a price annotation.
        if not attached and " " not in match[0] and not after.startswith(":"):
            continue
        if source.at_clause_end(end) or after.startswith(":"):
            return match
        if attached and after.startswith((")", "]")):
            return match
    return None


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


def scope_issues(source: DealerText, answered: int | None = None) -> list[Issue]:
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
    unavailable = availability_notice(source)
    disputed = (
        unavailable
        or _not_offered(source)
        or _UNCONFIRMED_HEADING.search(source.normal)
        or _refusal(source.normal)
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
        if unavailable:
            detail = "This vehicle may have gone to another buyer or be on hold. Confirm availability before using this price."
        elif disputed.re in (_NOT_OFFERED, _UNCONFIRMED_HEADING):
            detail = "These figures may be an example or an unconfirmed price. Get the dealer’s actual offer in writing."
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
    if waivers := conditional_waivers(source):
        issues.append(
            Issue(
                code="partial_total",
                topic="waiver",
                detail="A fee or product may only be waived under certain conditions. Check what you would pay without the waiver.",
                request="What qualifies for the waiver? Please send the itemized cash out-the-door price without it.",
                excerpts=waivers,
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
    elif notice := attributed_elsewhere(source, answered):
        issues.append(notice)
    return issues
