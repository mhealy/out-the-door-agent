"""Whole answers to a dealer request. A negative answer has very local scope."""

import re
from dataclasses import dataclass

from app.services.quote_excerpts import DealerText, excerpt_at
from app.services.quote_payment import CHANGED_REQUIREMENT

_LOAN = r"(?:(?:dealer|dealership|in-house) )?financing(?: (?:with|through) us)?"
_TRADE = r"(?:a )?trade(?:[ -]?in)?"
_SPECIAL = r"(?:any )?special (?:eligibility|qualifications?|programs?)"
_LIST = rf"(?:{_LOAN}, {_TRADE}|{_TRADE}, {_LOAN}),? (?:or|and) {_SPECIAL}"
_PRICE = r"(?:(?:the|this|that|our|your) (?:cash )?(?:quote|price|total|deal)|it)"
_NEED = r"(?:required|needed|necessary)"
_NO = r"(?: *\(yes (?:or )?no\))? *[:?] *no"
# Only a complete negative answer to the combined prompt may use this
# restatement. It cannot fill in a missing answer about either condition.
_SAME_PRICE = (
    r"(?:, (?:(?:the )?same price for (?:everyone|everybody|all buyers)|"
    r"(?:everyone|everybody) gets the same price))?"
)
# "You don't have to finance with us, bring a trade or qualify for a
# program" answers both purchase questions. Do not accept a partial list.
_PARTICIPATE = r"(?:be part of|belong to|qualify for) (?:any |a )?special programs?"
_BRING = rf"(?:(?:have|bring) {_TRADE}|trade in (?:a|your) (?:car|vehicle))"
_NO_PROGRAM = r"there (?:is|are) no special programs?(?: (?:you (?:would )?have )?to qualify for)?"
_ACTIONS = (
    r"(?:it(?: is|'s) a cash price, so )?you (?:do not|don't) (?:need|have) to finance (?:with|through) us"
    rf"(?:, {_BRING},? or {_PARTICIPATE}| or {_BRING})"
    rf"(?: (?:to get|for) {_PRICE})?(?:,? and {_NO_PROGRAM})?"
)
_INDIVIDUAL = (
    r"dealer financing, trade-in or special eligibility required \(yes or no\): "
    r"dealer financing required\? no\. trade-in required\? no\. "
    r"special eligibility required\? no"
)
_ALL = (
    rf"{_INDIVIDUAL}|"
    rf"no {_LIST} (?:(?:is|are) )?{_NEED}|"
    rf"{_PRICE} (?:does(?: not|n't) require|is not (?:tied to|contingent on)) {_LIST}|"
    rf"{_LIST} (?:(?:is|are) not|isn't|aren't) {_NEED}|"
    # "All three" has meaning only immediately after the full list.
    rf"does {_PRICE} require {_LIST} *\? *no to all (?:three|3)|"
    rf"{_LIST} {_NEED}{_NO}(?: to all (?:three|3))?{_SAME_PRICE}|"
    rf"neither (?:{_LOAN} nor {_TRADE}|{_TRADE} nor {_LOAN}) (?:is|are) {_NEED}|"
    rf"{_LOAN} */ *{_TRADE} {_NEED}{_NO}|"
    rf"{_LOAN} is not {_NEED}, {_TRADE} (?:is )?also not|"
    rf"{_ACTIONS}|"
    rf"(?:it )?doesn't matter if you finance or have {_TRADE}, same price"
)


def _relaxed(term: str) -> str:
    return (
        rf"(?:(?:(?:we|i) )?no longer require {term}|"
        rf"no {term} (?:is )?now (?:{_NEED}|mandatory)|"
        rf"{term} (?:is )?(?:no longer (?:{_NEED}|mandatory)|now optional))"
    )


_ANSWERS = re.compile(
    rf"\b(?:(?P<both>{_ALL})|"
    rf"(?P<finance>(?:is )?{_LOAN} {_NEED}{_NO})|"
    rf"(?P<trade>(?:is )?{_TRADE} {_NEED}{_NO})|"
    rf"(?P<loan_relaxed>{_relaxed(_LOAN)})|"
    rf"(?P<trade_relaxed>{_relaxed(_TRADE)})|"
    rf"{_NO_PROGRAM}|"
    r"no special program discounts? (?:are )?(?:required|included)|"
    rf"{_PRICE} (?:is not|isn't) (?:a )?special program"
    r"(?:, (?:everyone|everybody) can (?:get|have) (?:this|the same) price)?|"
    rf"no {_SPECIAL}(?: (?:is |are )?{_NEED})?|"
    rf"{_SPECIAL} (?:is not|isn't|are not|aren't) {_NEED}|"
    rf"(?:is )?{_SPECIAL}(?: {_NEED})?{_NO})\b",
    re.IGNORECASE,
)
# Read the entire prompt, including the answer. The generic requirement
# scanner also matches the words immediately before a question mark.
_FINANCE_QUESTION = re.compile(
    rf"\b(?:is )?{_LOAN} (?:is )?(?:{_NEED}|mandatory|{CHANGED_REQUIREMENT})"
    r"(?: *\(yes (?:or )?no\))? *[:?]"
    r"(?: *(?P<yes>yes)\b)?",
    re.IGNORECASE,
)
_CONTINUED = re.compile(
    r"^[\s.!;*#•†‡:–—-]*(?:[+(]|(?:unless|except|apart from|provided|if|plus|with|subject|excluding|save for|"
    r"correction|(?:actually,? |sorry,? |i meant )yes(?=[.!?;]| to\b|$)|"
    r"only (?:when|if|with|for|while|on)|but|however|other than)\b)",
    re.IGNORECASE,
)


# A separate invitation is not an exception to the preceding answer.
# Match the complete sentence. "If you'd like to visit, bring your trade"
# and even "let me know if you qualify" must stay visible as conditions.
_INVITE = (
    r"(?: have (?:any )?questions|(?: would|'d) like (?:a test drive|"
    r"to (?:see (?:it|the car)(?: in person)?|come in|go ahead|take a test drive)))"
)
_ARRANGE = (
    r"(?:set (?:it|the car) aside|have (?:it|the car|the papers) (?:ready|warmed up)"
    r"(?: and waiting)?)(?: for you| by the door| when you arrive)?"
)
_INVITATION = re.compile(
    r"[.!] if (?:i (?:left something out|missed anything),? (?:please )?let me know"
    r"(?: and i(?: will|'ll) answer by e-?mail(?:, no need to call)?)?|"
    rf"you{_INVITE}, (?:please |simply )?(?:let me know"
    r"(?: what (?:day|time) (?:works|is good) for you)?|(?:answer|reply to) this e-?mail)"
    rf"(?: and i(?: will|'ll) {_ARRANGE}(?: and {_ARRANGE})?)?)[.!](?= |$)",
    re.IGNORECASE,
)


def complete_answer(source: DealerText, start: int, end: int) -> bool:
    """Reject a question, a fragment or a qualification running onto the next line."""
    if not source.at_clause_start(start):
        return False
    # Check the collapsed text so a wide PDF column cannot push an
    # exception out of view. Consult the original for actual line breaks.
    after = source.normal[end : end + 100]
    if _CONTINUED.match(after):
        invitation = _INVITATION.match(source.normal, end)
        return bool(
            invitation and not _CONTINUED.match(source.normal[invitation.end() :])
        )
    if not after or after.lstrip(" ").startswith((".", "!", ";")):
        return True
    if after[0] not in " \n":
        return False
    gap = source.original[source.original_at(end - 1) + 1 : source.original_at(end + 1)]
    return "\n" in gap or "\r" in gap


@dataclass
class Answers:
    remaining: str
    finance: re.Match[str] | None = None
    trade: re.Match[str] | None = None
    affirmative: re.Match[str] | None = None
    unfinished: re.Match[str] | None = None


def explicit_answers(source: DealerText, prices: str) -> Answers:
    """Do not let an eligibility denial supply missing loan or trade terms."""
    result = Answers(prices)

    def read(match: re.Match[str]) -> str:
        if not complete_answer(source, *match.span()):
            # A smaller rule might otherwise consume "don't need to
            # finance with us" and miss the attached requirement.
            # Keep tentative changes ("we may no longer require ...")
            # visible even when a qualifier precedes the matched words.
            if match.lastgroup in (
                "loan_relaxed",
                "trade_relaxed",
            ) or source.at_clause_start(match.start()):
                result.unfinished = result.unfinished or match
            return match[0]
        if match.lastgroup in ("both", "finance", "loan_relaxed"):
            result.finance = match
        if match.lastgroup in ("both", "trade", "trade_relaxed"):
            result.trade = match
        # Original offsets are still needed to cite a conflicting term.
        return " " * len(match[0])

    result.remaining = _ANSWERS.sub(read, prices)
    for question in _FINANCE_QUESTION.finditer(result.remaining):
        if question["yes"] and complete_answer(source, *question.span()):
            result.affirmative = question
        else:
            result.unfinished = result.unfinished or question
    return result


_EMPTY_PRODUCTS = re.compile(
    r"\b(?:are there (?:any )?(?:required|mandatory) add[ -]?ons\? (?:no, (?=none))?|"
    r"required add-ons: required add-ons\? |"
    r"(?:required|mandatory) (?:dealer(?:[ -]installed)? )?"
    r"(?:add[ -]?ons?|accessories|products?|packages?) *[:=-] *)(?:none(?: required)?|no)\b",
    re.IGNORECASE,
)


def without_empty_products(source: DealerText) -> str:
    """Remove an unqualified 'none' field for the required-product scan."""
    return _EMPTY_PRODUCTS.sub(
        lambda m: " " * len(m[0]) if complete_answer(source, *m.span()) else m[0],
        source.normal,
    )


def answers_no_products(text: str) -> bool:
    if not re.search(r"\b(?:none|no)\b", text, re.IGNORECASE):
        return False
    source = DealerText(text)
    return without_empty_products(source) != source.normal


def answer_excerpt(source: DealerText, match: re.Match[str]) -> str:
    """Keep a wrapped exception visible next to the dealer's 'no'."""
    answer = _EMPTY_PRODUCTS.match(source.normal, match.start()) or match
    after = source.normal[answer.end() : answer.end() + 100]
    qualifier = _CONTINUED.match(after)
    if qualifier:
        through = answer.end() + qualifier.end()
        last = source.original_at(through - 1)
        # Very wide PDFs can exceed the citation limit. Center on the
        # exception itself in that case, keeping an exact original span.
        if last - source.original_at(answer.start()) > 170:
            return excerpt_at(source.original, last, last + 1)
        return source.excerpt(answer, through=through)
    return source.excerpt(answer)
