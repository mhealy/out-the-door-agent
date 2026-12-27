"""Look for costs excluded from a total, payable later or still estimated."""

import re
from collections.abc import Iterator

from app.services.quote_excerpts import DealerText

_AMOUNT = r"\$ *[\d,]+(?:\.\d{1,2})?"
_PRICE = r"(?:otd|out[ -]the[ -]door|drive[ -]away|total|amount|quote|prices?|pricing)"
_CHARGE = (
    r"(?:(?:(?:all |your own )?(?:applicable |actual |final )?)"
    r"(?:(?:(?:state and local|state|local|county|city)(?: sales)?|sales|government|dmv|dealer) )?"
    r"(?:tax(?:es)?|fees?|charges?|freight|destination|delivery|title|plates?|tags?|"
    r"registration|license(?: plates?)?|ttl|tt&l|admin|processing|doc(?:umentation)?\.?)"
    r"(?: (?:fees?|charges?))?|dealer[ -]installed (?:options|accessories|extras|gps))"
)
_CHARGES = rf"{_CHARGE}(?:(?:,? (?:and |& )?){_CHARGE}){{0,5}}"
# The selling price normally excludes tax. Without explicit all-in context,
# only treat a standalone disclaimer as a qualification on the total.
_EXCLUDED = re.compile(
    rf"\b(?:(?:the |this |your |all )?{_PRICE} (?:listed |shown |advertised )?)?"
    rf"(?:(?:excl(?:ude[sd]?|uding)|do(?:es)?(?: not|n't) include|before|plus) (?:{_AMOUNT} )?{_CHARGE}|"
    rf"{_CHARGES} (?:(?:is|are) )?(?:extra|excluded|additional|not included|separate|pending|tbd|to be determined))\b",
    re.IGNORECASE,
)
_DEFERRED = re.compile(
    rf"\b(?:{_CHARGE}(?: (?:of )?{_AMOUNT})? "
    r"(?:(?:(?:will be|to be|is|are) )?(?:"
    r"added (?:at|on|to)|(?:billed |charged |collected |assessed |paid |payable )?separately|"
    r"(?:collected|paid|payable) (?:by|at|to)|(?:due|payable) (?:on|at|upon|to) (?:the )?(?:dmv|state|county|delivery|signing|registration)|"
    r"(?:your|the (?:customer|buyer)'s) responsibility))|"
    rf"(?:buyer|customer|you)(?:'ll| will)? (?:also )?pay(?:s)? (?:for )?{_CHARGE}(?: separately)?|"
    rf"(?:buyer|customer|you) (?:(?:is |are )?responsible for|must cover) {_CHARGE}|"
    rf"(?:buyer|customer|you) (?:still )?owes? (?:your |the |any )?{_CHARGE}|"
    rf"(?:dmv|state|county) (?:will |to )?collects? {_CHARGE}|"
    rf"(?:additional |extra )?{_CHARGE} may apply|"
    rf"(?:amount|price|total|quote) (?:is )?subject to {_CHARGE}|"
    r"will be added for (?:[\w-]+ ){0,2}(?:wheel locks?|tint|gps|accessories|protection|coverage)|"
    rf"(?:required|mandatory) (?:{_AMOUNT} )?(?:[\w-]+ ){{1,5}}(?:is |are )?not included)\b",
    re.IGNORECASE,
)
_EXTRA = re.compile(
    rf"\b(?:(?:non[ -](?:negotiable|optional)|mandatory|required) (?:{_AMOUNT} )?(?:[\w-]+ ){{0,4}}"
    r"(?:surcharge|in addition to|will be added)|"
    r"(?:fee|charge|surcharge) (?:is )?(?:mandatory|required) (?:to|for) (?:purchase|buy)|"
    rf"(?:package|system|rack|kit|charge|fee|product|equipment|accessories|extras?|protection)(?: {_AMOUNT})? "
    r"(?:(?:will be |is |are )?(?:added (?:at|on|upon) (?:delivery|signing)|extra|in addition to))|"
    rf"additional {_AMOUNT} (?:will be |is )?(?:charged|billed|added|payable)|"
    r"(?:dealer |mandatory |required )?(?:pack(?:age)?|prep|freight|destination|fees?|surcharge|charge|accessories) "
    r"(?:is |of )?\$?[\d,]{1,12}(?:\.\d{1,2})? (?:extra|additional|on top|in addition))\b",
    re.IGNORECASE,
)
_RECURRING = re.compile(
    r"\b(?:(?:requires?|must (?:purchase|buy)|mandatory|required) "
    r"(?:(?!no |neither )[\w-]+ ){0,5}(?:subscription|membership plan|monthly [\w-]+ plan)|"
    r"(?:subscription|monthly plan|membership plan) (?:is )?(?:mandatory|required|a condition)|"
    r"(?:must join|must enroll in|requires? (?:enrollment in|joining)) (?:[\w-]+ ){0,5}(?:club|plan|program))\b",
    re.IGNORECASE,
)
_NOTICE = re.compile(
    r"\b(?:please note|note|disclaimer|important|fine print|notice|warning)\s*[:,-]\s*$",
    re.IGNORECASE,
)
_ESTIMATE = re.compile(
    rf"\b(?:(?:{_PRICE}(?: (?:total|price))?|{_CHARGE}) (?:(?:is|are) )?"
    r"(?:subject to change|may (?:vary|change)|(?:an )?estimat(?:es?|ed))|"
    rf"estimat(?:e|ed) (?:only|{_PRICE}|{_CHARGE}))\b",
    re.IGNORECASE,
)
_DENIAL = re.compile(r"\b(?:no|not|without|no additional|no extra) $", re.IGNORECASE)


def coverage_questions(source: DealerText) -> Iterator[tuple[str, str]]:
    """Keep evidence as written. Never add an estimated charge to the worksheet."""
    for pattern in (_EXCLUDED, _DEFERRED, _EXTRA, _ESTIMATE, _RECURRING):
        for match in pattern.finditer(source.normal):
            prefix = source.normal[max(0, match.start() - 32) : match.start()]
            if (
                pattern is _EXCLUDED
                and not source.at_clause_start(match.start())
                and not _NOTICE.search(prefix)
            ):
                continue
            if _DENIAL.search(prefix):
                continue
            detail = "The fine print may exclude taxes, fees or other required costs."
            if pattern is _ESTIMATE:
                detail = "The written total is described as an estimate."
            elif pattern is _RECURRING:
                detail = "A required membership or subscription may add ongoing costs. Ask for the total commitment and cancellation terms."
            yield detail, source.excerpt(match)
            break
