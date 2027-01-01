"""Conflicts that apply to the car or to the *other* written price.

Each message is still checked independently. The dealer loan may have its
own deadline, conditions and approval status. Only an explicit reference
to the shared vehicle or outside offer can pause both prices. Never use a
reference to fill in an amount or infer that the seller approved a price.
"""

import re
from decimal import Decimal

from app.domain.buyer import Issue, Offer
from app.services.quote_attribution import OUTSIDE_REFERENCE
from app.services.quote_availability import availability_notice
from app.services.quote_excerpts import DealerText, excerpt_at

_LENDER = r"(?:(?:your |an? )?(?:own |outside )?(?:bank|lender)|outside financing)"
_VIA = rf"(?:(?:with|using|through|from|for) {_LENDER}|if you (?:use|go (?:with|through)) {_LENDER})"
_TERMS = r"(?:price|quote|offer|deal|total|otd|out[ -]the[ -]door|figures|worksheet)"
_PRIOR = r"(?:old|previous|earlier|original|prior|last|first)"
_NUMBER = r"(?:\d{1,3}(?:,\d{3}){1,2}|\d{1,8})(?:\.\d\d?)?(?![\w%]|[.,]\d)"
# Identify the other price first. E.g. "the desk has not approved these
# figures" can be specific to the loan. "Your cash quote" is different.
_TARGET = re.compile(
    rf"\b(?:(?P<prior>{_PRIOR}) (?:(?:cash |written )?{_TERMS}|(?=\$))|"
    rf"(?P<outside>(?:cash|{_LENDER}) (?:otd )?{_TERMS}|(?:{_TERMS}|financing) {_VIA}|outside financing)|"
    rf"(?P<basis>{_VIA}|cash)(?=[,: ]))(?=\b|\$)|(?P<bare>\$ *{_NUMBER})",
    re.IGNORECASE,
)
_QUOTED = re.compile(
    r"(?:,? (?:(?:the|your|our) )?(?:new |cash )?(?:price|total|otd))?"
    r"(?:,? (?:it(?:'s| is)|would be|is|was|of|comes to))?(?: (?:now|still))?"
    rf" *[:=,-]? *(?P<value>\$? *{_NUMBER})(?: (?:price|offer|quote|total|otd))?",
    re.IGNORECASE,
)
_WITHDRAW = re.compile(
    r"\b(?:(?:can(?:not|'t| not| no longer)|won't|will not|no longer|unable to) "
    r"(?:honou?r|approve|do|accept|offer|hold|match)|"
    r"(?:(?:has|have|had)(?:n't| not) |never )approved|"
    r"ignore|disregard|(?:don't|do not) (?:use|rely on)|"
    r"(?:withdr(?:ew|awn|aw)|retract(?:ed)?|rescind(?:ed)?|revok(?:e|ed)|"
    r"cancel(?:l?ed)?|replac(?:es?|ing|ed)|supersed(?:es?|ing|ed)|changed|raised|increased)) "
    r"(?:(?:the|our|your|my|that|a) )?$",
    re.IGNORECASE,
)
_COMPETITOR = re.compile(
    r" from (?:another|a different) (?:store|dealer)\b", re.IGNORECASE
)
_DENIAL = re.compile(
    r"\b(?:not|never|n't|haven't|didn't|hasn't|weren't|wasn't|don't)(?: (?:been|going to|just))? $",
    re.IGNORECASE,
)
_CHANGED = re.compile(
    r"(?: (?:is|was|are|were|has|have|now|been)){0,3} "
    r"(?:withdrawn|rejected|declined|cancelled|canceled|revoked|expired|rescinded|retracted|off the table|"
    r"no longer (?:available|valid|in effect|approved|good|applies|stands)|"
    r"not (?:available|approved|valid)|gone up|went up|changed|increased|higher|"
    r"pending approval|subject to (?:manager )?approval|needs approval)\b",
    re.IGNORECASE,
)
_QUALIFIED = re.compile(
    rf"(?: still (?:stands|applies) {_VIA})?[\s,.!;]+(?:if|only|when|unless|provided|subject to|"
    r"plus|before tax|excluding|now \$?\d+|but|used to)\b",
    re.IGNORECASE,
)


def _price(text: str) -> Decimal:
    return Decimal(text.replace("$", "").replace(",", "").strip())


def _other_price(source: DealerText, total: Decimal) -> str | None:
    for statement in OUTSIDE_REFERENCE.finditer(source.original):
        if _price(statement["amount"]) != total:
            return excerpt_at(source.original, statement.start("lead"), statement.end())
    text = source.normal
    for target in _TARGET.finditer(text):
        start, end = target.span()
        figure = _QUOTED.match(text, end) if not target["bare"] else None
        if figure:
            end = figure.end()
        if target["basis"] and not figure:
            continue  # A cash rebate or a loan application is not a price.
        if target["bare"] and _price(target["bare"]) != total:
            continue
        if figure and _price(figure["value"]) != total:
            return source.excerpt(target, end)
        if changed := _CHANGED.match(text, end):
            return source.excerpt(target, changed.end())
        if figure and (condition := _QUALIFIED.match(text, end)):
            return source.excerpt(target, condition.end())
        retract = _WITHDRAW.search(text, max(0, start - 90), start)
        if retract and not _DENIAL.search(
            text, max(0, retract.start() - 36), retract.start()
        ):
            if "match " in retract[0].lower() and _COMPETITOR.match(text, end):
                continue
            return source.excerpt(retract, end)
    return None


def linked_conflict(offer: Offer) -> Issue | None:
    if not offer.dealer_option or not offer.quote or offer.quote.claimed_otd is None:
        return None
    source = DealerText(offer.dealer_option.source)
    if sold := availability_notice(source):
        evidence = source.excerpt(sold)
        detail = "The financing message says this car may be unavailable. Confirm availability before using either price."
    elif offer.quote.terms == "finance":
        # Reversed price roles. The first amount is not an outside price.
        return None
    elif evidence := _other_price(source, offer.quote.claimed_otd):
        detail = "The financing message may change the cash price. Get the current terms in writing before using either price."
    else:
        return None
    return Issue(
        code="unconfirmed",
        topic="linked_price",
        detail=detail,
        request="Can you confirm availability and send the current itemized cash price and terms with my own lender?",
        excerpts=[evidence],
    )
