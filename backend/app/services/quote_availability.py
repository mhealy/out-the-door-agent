"""Find evidence that the quoted vehicle may no longer be available.

Preserve the matched span for the buyer. A match can withhold a price.
It cannot retire a car, select a replacement or authorize a message.
"""

import re

from app.services.quote_excerpts import DealerText

# A reply may refer to the offered car by stock, VIN or just "it".
# Never infer a particular car from a color or "the other one".
IDENTIFIER = (
    r"(?:(?:stock|vin|unit) *(?:number|no\.?)? *#? *[a-z0-9][a-z0-9./_-]{0,39}|"
    r"(?=[a-z0-9_-]{0,39}\d)(?=[a-z0-9_-]{0,39}[a-z])[a-z0-9][a-z0-9_-]{1,39})"
)
_VEHICLE = r"(?:vehicle|car|truck|unit|suv|van|this one|that one)"
UNIT = rf"(?:{IDENTIFIER}|(?:this|that|the) {_VEHICLE}|this one|that one|it)"
_OTHER_BUYER = r"(?:(?:another|a different) (?:buyer|customer|client|family|couple)|some(?:one|body) else)"
_SUBJECT = rf"(?:{IDENTIFIER}|{_VEHICLE}|it)(?:'s)? "
_PREFIX = r"(?:(?:is|was|has|been|got|just|now|currently|already) ){0,4}"

# A reservation for the buyer, or pickup by the shop, isn't a sale.
_TRANSFER = re.compile(
    rf"\b(?:{_SUBJECT}(?:"
    rf"(?:went|has gone) to {_OTHER_BUYER}|"
    rf"{_PREFIX}(?:"
    rf"(?:reserved (?:for|by)|(?:put )?on hold for) {_OTHER_BUYER}|"
    rf"under contract (?:with|to) {_OTHER_BUYER}|"
    rf"(?:picked up|bought|purchased) by {_OTHER_BUYER}|spoken for))|"
    rf"(?:{_OTHER_BUYER}|(?:a|an) (?:[a-z-]+ )?(?:buyer|customer|couple|family)) "
    rf"(?:(?:has|have|just|already) ){{0,2}}(?:bought|purchased|"
    rf"(?:left|placed|put) (?:down )?(?:a |their )?deposit (?:down )?(?:on|for)) {UNIT}|"
    r"(?:we|i)(?:'ve| have)? (?:just |already )?(?:took|taken|accepted|received) a deposit "
    rf"(?:(?:on|for) {UNIT} from {_OTHER_BUYER}|from {_OTHER_BUYER} (?:on|for) {UNIT}))\b",
    re.IGNORECASE,
)
# Keep qualifiers in the cited span even when the dealer wrapped the
# line between "sold with a warranty" and "to someone else".
_WHEN = (
    r"(?:today|earlier(?: today)?|yesterday(?: (?:morning|afternoon|evening))?|"
    r"(?:this|last) (?:morning|afternoon|evening|night|week|weekend)|"
    r"(?:a|an|\d{1,3}) (?:minutes?|mins?|hours?|days?) ago|"
    r"on (?:mon|tues|wednes|thurs|fri|satur|sun)day)"
)
_INCLUDED = (
    r"(?:a (?:full |factory )?warranty|(?:two|2) keys|a spare(?: tire| wheel| key)?)"
)
_WITH = rf"with {_INCLUDED}(?: and {_INCLUDED})?"
_SOLD = (
    rf"(?P<sold>sold)(?P<description> (?:{_WITH}|subject to prior sale|"
    rf"(?:new|(?P<as_is>as[ -]is))(?:,? {_WITH})?))?"
    rf"(?P<transfer>,? (?:to {_OTHER_BUYER}|{_WHEN}))?"
)
_UNAVAILABLE = re.compile(
    rf"\b(?:{_SUBJECT}{_PREFIX}(?:{_SOLD}|gone|no longer available|out of stock|"
    r"(?:no longer|isn't|not) in stock|(?:isn't|not) available(?! (?:if|with|without|unless)))|"
    r"(?:we|i|they)(?:'ve| have)? (?:just |already )?sold "
    rf"(?:it|this one|that one|(?:the|this|that|your) {_VEHICLE}|{IDENTIFIER})|"
    rf"(?:we|i) (?:no longer have |(?:don't|do not) have (?!{UNIT} on hold\b)|"
    rf"(?:are |am )?no longer able to sell (?:you )?){UNIT})\b",
    re.IGNORECASE,
)
_DENIED = re.compile(
    r"\b(?:(?:didn't|did not|never) say|never said)(?: that)? $", re.IGNORECASE
)

_BARE_SALE = re.compile(rf"(?:{_VEHICLE}|(?=[^ ]*\d){IDENTIFIER}) sold", re.IGNORECASE)

# Without a subject require a standalone update or an explicit unit,
# recipient or time. "We sold 12 cars" and "accessories sold separately"
# say nothing about this car.
_NOTICE = re.compile(
    r"\b(?:(?:status|(?:dealer )?update|(?P<sorry>sorry)|unfortunately)[,:]? )?(?:(?:just|now|already) )?"
    rf"(?:sold (?:{IDENTIFIER}|out|to {_OTHER_BUYER}|{_WHEN})|"
    r"no longer (?:available|in stock)|(?P<short>sold|gone|out of stock))\b",
    re.IGNORECASE,
)


def availability_notice(source: DealerText) -> re.Match[str] | None:
    text = source.normal
    if transfer := _TRANSFER.search(text):
        return transfer
    for match in _UNAVAILABLE.finditer(text):
        if _DENIED.search(text[max(0, match.start() - 40) : match.start()]):
            continue
        if match["description"] and not match["transfer"]:
            # An included warranty is not a sale. Require a complete,
            # present-tense description. Never waive "was sold as is".
            statement = text[match.start() : match.end("sold")]
            present = statement.lower().endswith((" is sold", "'s sold"))
            if (present or match["as_is"] and _BARE_SALE.fullmatch(statement)) and (
                match.end() == len(text) or text[match.end()] in ".!?;"
            ):
                continue
        return match
    for match in _NOTICE.finditer(text):
        if (match["sorry"] or source.at_clause_start(match.start())) and (
            not match["short"] or source.at_clause_end(match.end())
        ):
            return match
    return None
