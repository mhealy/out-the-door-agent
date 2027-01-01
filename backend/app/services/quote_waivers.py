"""Check the terms attached to a fee or product *before* treating it as gone.

A waiver is not a negative charge and the buyer may owe the full price of
the product. Leave the amount out of the arithmetic until the dealer clarifies.
"""

import re

from app.services.quote_excerpts import DealerText
from app.services.quote_products import PRODUCT

_FEE = r"(?:(?:dealer|processing|doc(?:ument(?:ation)?)?|admin|delivery|prep) )?(?:fees?|charges?|surcharges?)"
_ACTION = re.compile(
    r"\b(?:waiv(?:e[ds]?|er|ing)|remov(?:e[ds]?|al|ing)|reversed|voided|declined(?! (?:your |the )?request\b)|"
    rf"refunded|cancelled|(?P<free>no (?:required |mandatory )?(?:{_FEE}|{PRODUCT})))\b",
    re.IGNORECASE,
)
_ITEM = re.compile(
    rf"\b(?:{_FEE}|{PRODUCT}|costs?|tax(?:es)?|delivery|freight|shipping|"
    r"handling|accessories|inspection|mark[ -]?up|dealer adjustment)\b|\$ *\d",
    re.IGNORECASE,
)
_STOP = re.compile(r"[.!?;](?= |$)")
_UNCERTAIN = re.compile(
    r"\b(?:(?P<denied>not|no longer|never|[a-z]+n't|unable to|cannot)|can|could|might|may)"
    r"(?: be| been| yet| already| always| still| possibly| fully| able to){0,2} $|"
    r"\b(?:consider(?:ing)?|try(?:ing)? to|seek(?:ing)? approval to) $",
    re.IGNORECASE,
)
_CONDITION = (
    r"(?:if|when|unless|once|provided|providing|(?:as|so) long as|subject to|pending|upon|"
    r"after (?:you|purchase|proof|approval)|you(?:'ll)? (?:must|have to|need(?: to| proof)?)|"
    r"at (?:the |our )?(?:manager|dealer|lender)'s discretion|"
    r"only (?:qualified|qualifying|eligible|approved|current)|"
    r"contingent (?:up)?on|depending on|conditional (?:up)?on|requires?|"
    r"on (?:approved|approval|condition|a trade|qualifying)|under (?:the |our )?\w+ program|"
    r"(?:approval|membership|qualification|proof|purchase|trade) required)"
)
_FOR = (
    r"(?:for (?!your records\b|(?:all (?:customers|buyers)|every (?:customer|buyer)|"
    r"this (?:car|vehicle|sale|quote)|everyone|everybody|you)(?=[.!,;)]|$))|"
    r"with (?!no |(?:the )?manager's approval already confirmed(?=[.!,;)]|$))|"
    r"only (?:with|for|on|to|after|upon) )"
)
# A simple negative is a different case. "No charge for delivery" and
# "No add-ons, financing or trade required" do not imply a concession.
_NEGATIVE_LIMIT = re.compile(
    r" *(?:[,:;.(\-] *)?(?:but )?(?:only (?:if|when|for|with|on)|"
    r"if|when|unless|provided|as long as|subject to|pending|upon|except(?! (?:an? )?(?:optional|removable)\b)|"
    r"(?:for|with) (?:(?:active|eligible|qualifying|our|an?) )?"
    r"(?:trade|financing|members?|military|veterans?|purchase|approved credit))\b",
    re.IGNORECASE,
)
_LIMIT_BEFORE = re.compile(
    r"\b(?:only )?for (?:(?:eligible|qualified|active|approved) (?:buyers?|customers?)|"
    r"members?|veterans?|employees?|military|first responders?)(?: only)?,? $",
    re.IGNORECASE,
)
_INDEPENDENT = re.compile(
    r"\beven if you (?:use|bring) your own (?:bank|financing|lender)\b", re.IGNORECASE
)
_REQUIRED = re.compile(
    rf"\b(?:required|mandatory) {PRODUCT}\b|\b{PRODUCT} (?:\$?[\d,.]+ )?cannot be removed\b",
    re.IGNORECASE,
)
_QUALIFIED = re.compile(
    rf"\b{_CONDITION}\b|\b{_FOR}|"
    r"\b(?:members?|veterans?|residents?|customers?|buyers?) only\b",
    re.IGNORECASE,
)
# A qualification may be the next sentence, including a wrapped PDF line.
# Don't make an unrelated next sentence ("Only one car left") a condition.
_CONTINUATION = re.compile(
    rf" *(?:[-,:(] *)?(?:but )?(?:only )?(?:{_CONDITION}\b|{_FOR})",
    re.IGNORECASE,
)
_INVITATION = re.compile(
    r" *if you (?:have (?:any )?questions|need (?:anything|help|more details)|"
    r"want a test drive|are interested|would like to (?:talk|visit))"
    r"[, ]+(?:just )?(?:call(?: me| us)?|let (?:me|us) know|ask|reach out)(?=[.!]|$)",
    re.IGNORECASE,
)


def _bounds(text: str, action: re.Match[str]) -> tuple[int, int]:
    # Bound work per match, preserve decimals and map the whole statement
    # (including any continuation) back to the exact lines the buyer saw.
    start = max(0, action.start() - 125)
    for match in _STOP.finditer(text, start, action.start()):
        start = match.end()
    if text[start : start + 1] == " ":
        start += 1
    limit = min(len(text), start + 220)
    stop = _STOP.search(text, action.end(), limit)
    if not stop:
        return start, limit
    end = stop.end()
    if _CONTINUATION.match(text, end, limit) and not _INVITATION.match(
        text, end, limit
    ):
        next_stop = _STOP.search(text, end, limit)
        return start, next_stop.end() if next_stop else limit
    return start, end


def conditional_waivers(source: DealerText) -> list[str]:
    text = source.normal
    excerpts: list[str] = []
    for action in _ACTION.finditer(text):
        start, end = _bounds(text, action)
        clause = text[start:end]
        if not _ITEM.search(clause):
            continue
        before = text[start : action.start()]
        if action["free"]:
            after = text[action.end() : end]
            if not _LIMIT_BEFORE.search(before) and (
                not _NEGATIVE_LIMIT.match(after) or _INVITATION.match(after.lstrip("."))
            ):
                continue
        elif not _QUALIFIED.search(_INDEPENDENT.sub(" ", clause)):
            uncertain = _UNCERTAIN.search(before)
            if not uncertain:
                continue
            # An explicitly required product that was *not* waived is due.
            # Keep the existing add-on or unassigned amount check, including
            # "cannot be removed", instead of suggesting a possible discount.
            if uncertain["denied"] and _REQUIRED.search(clause):
                continue
        first = source.original_at(start)
        last = source.original_at(end - 1) + 1
        # A single normalized space can cover several lines in a PDF.
        # Keep both sides as literal excerpts when one window cannot fit.
        pieces = [source.original[first : min(last, first + 220)]]
        if last - first > 220:
            pieces.append(source.original[last - 220 : last])
        for piece in pieces:
            excerpt = piece.strip()
            if excerpt and excerpt not in excerpts:
                excerpts.append(excerpt)
                if len(excerpts) == 3:
                    return excerpts
    return excerpts
