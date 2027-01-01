"""Check the role of a buyer-entered price in a short dealer statement.

These cues may support a correction. They do not populate a worksheet or
establish that charges are complete. A currency sign establishes neither.
"""

import re

from app.services.quote_availability import IDENTIFIER

_VEHICLE = r"(?:car|vehicle|truck|suv|van|sedan)"
_SELLING = re.compile(
    rf"(?:(?:so )?(?:the )?{_VEHICLE}(?: itself)?(?: is| costs?|:)|"
    r"we(?: are|'re) selling (?:it|this one|the (?:car|vehicle)) for)"
)
_ASKING = re.compile(r"we(?: are|'re) asking")
_FOR = re.compile(rf" for the {_VEHICLE}(?: itself)?(?=$|[.,;!])")
_AFTER_PRICE = re.compile(
    r"^(?:$|[.,;!]| and (?:our |the )?(?:doc(?:umentation)? fee|tax|title)\b|"
    r" after discount, (?:doc(?:umentation)? fee|tax|title)\b)"
)
_NEXT_COST = re.compile(
    r"^(?:\$?\d[\d,.]{0,12}[ \t]+)?"
    r"(?:doc(?:umentation)?(?: fee)?|processing(?: fee)?|(?:sales )?tax|"
    r"dealer fee|title|registration|wheel locks?)\b",
    re.IGNORECASE,
)
# Allow a model description in the subject of an explicit drive-out
# statement. Don't match terms such as "after trade" as a model name.
_MODEL = r"[A-Z0-9][\w-]{0,24}(?: [A-Z0-9][\w-]{0,24}){0,5}"
_OTHER_BASIS = re.compile(
    r"\b(?:trade|loan|credit|discount|rebate|trade-in|deposit|buyer|customer|"
    r"after|before|start|if|estimated|target|budget|appraisal|equity|payment|balance)\b",
    re.IGNORECASE,
)
_PRICE_AFTER_DISCOUNT = re.compile(rf"(?i:the) {_MODEL} is")
_DRIVE_OUT = re.compile(
    r"(?i:(?:best |your |total )?(?:drive[ -]out|out[ -]the[ -]door)"
    rf" (?:for|on) (?:the )?){_MODEL}(?: in {_MODEL})? is"
)
_OFFER = re.compile(
    r"(?:(?:hi|hey|hello)[,!]? +)?(?:i|we) can (?:do|offer)", re.IGNORECASE
)
_OFFER_TOTAL = re.compile(
    rf" (?:out[ -]the[ -]door|otd)(?: (?:on|for) {IDENTIFIER})?(?=$|[.!](?: |$))",
    re.IGNORECASE,
)
_TOTAL = re.compile(r"(?:so )?out[ -]the[ -]door (?:you pay|you(?:'re| are) at)")
_WRAPPED_TOTAL = re.compile(
    r" out(?:[ \t]*\r?\n[ \t]*the door| the[ \t]*\r?\n[ \t]*door)"
    r"(?: cash)?(?=$|[.!]|\r?\n)",
    re.IGNORECASE,
)
_RESULT = re.compile(r" total(?: and (?:you|u) (?:ride|drive it home))?(?=$|[.,;!])")
_FIRST_IN_SUM = re.compile(
    r" \+ \$?\d[\d,.]{0,12} (?:doc(?:umentation)?|dealer fee|tax|title)\b"
)
_BREAK = re.compile(r"[.!?;,][ \t]+")


def asking_price(before: str, after: str) -> bool:
    """‘Asking 2027 for the car’ states a price, not a model year."""
    lead = before.rsplit("\n", 1)[-1].strip().casefold().replace("’", "'")
    return bool(
        _ASKING.fullmatch(lead) and _FOR.match(after.partition("\n")[0].casefold())
    )


def headline_role(token: re.Match[str], before: str) -> str | None:
    """Use words attached to the number, not the size or a convenient sum."""
    raw = _BREAK.split(before)[-1].strip().replace("’", "'")
    lead = raw.casefold()
    text = token.string
    end = token.end()
    rest = text[end : end + 160]
    after, _, following = rest.partition("\n")
    tail = after.rstrip().casefold()
    formatted = any(mark in token[0] for mark in ("$", ",", "."))

    # Keep the whole lead. Dropping text up to the last comma would
    # turn "If approved, I can do..." into an unconditional statement.
    if _OFFER.fullmatch(before.strip()) and _OFFER_TOTAL.match(tail):
        return "claimed_otd"
    if lead == "so" and _RESULT.match(tail):
        return "claimed_otd"
    if (
        lead == "altogether you would be at" or lead.endswith("which puts you at")
    ) and _WRAPPED_TOTAL.match(rest):
        return "claimed_otd"
    if (
        (_DRIVE_OUT.fullmatch(raw) or _TOTAL.fullmatch(lead))
        and not _OTHER_BASIS.search(raw)
        and re.match(
            r"^(?:$|[.,;!]| \(stock | registered in | and nothing more\b)", tail
        )
    ):
        return "claimed_otd"
    if _SELLING.fullmatch(lead) and _AFTER_PRICE.match(tail):
        # A model year or stock number alone can also follow “The car is”
        # or “Vehicle:”. Require price formatting in those ambiguous cases.
        if not formatted and (
            lead.endswith(":")
            or lead.endswith(" is")
            and re.fullmatch(r"(?:19|20)\d\d", token[0])
        ):
            return None
        return "selling_price"
    if asking_price(lead, tail):
        return "selling_price"
    if (
        _PRICE_AFTER_DISCOUNT.fullmatch(raw)
        and not _OTHER_BASIS.search(raw)
        and re.match(r" after discount, (?:doc(?:umentation)? fee|tax|title)\b", tail)
    ):
        return "selling_price"

    # An isolated "Unit 12345" could be a stock number. Require money
    # formatting and the beginning of an actual cost breakdown.
    if formatted:
        if (
            lead in {"car", "truck", "vehicle", "unit", "suv", "van"}
            and not tail
            or not before.strip()
            and tail in {" car", " truck", " vehicle"}
        ) and _NEXT_COST.match(following.lstrip()):
            return "selling_price"
        if not before.strip() and _FIRST_IN_SUM.match(tail) and "=" not in tail:
            return "selling_price"
    return None
