"""Identify codes, locations and calendar numbers without deleting nearby prices."""

import re

from app.domain.registration import STATES

# Keep the whole grouped number together in price, tax and fee fields.
DOLLAR_DIGITS = r"(?:[0-9]{1,2}(?:,[0-9]{3}){2}|[0-9]{1,3},[0-9]{3}|[0-9]{1,8})"
DOLLAR_NUMBER = rf"{DOLLAR_DIGITS}(?:\.[0-9]{{1,2}})?"

_ZIP = r"[0-9]{5}(?:-[0-9]{4})?(?![\w-]|[.,]\d)"
_NAMED = r"(?:zip|postal)(?:[ \t]+code)?[ \t]*[:#]?[ \t]*"
_WORD = r"(?:-|\s+)"
OTD_LABEL = rf"(?:out{_WORD}the{_WORD}door|o\.?t\.?d\.?|drive{_WORD}away)(?:\s+(?:total|price|amount|cost))?"
OTD_ROW = rf"(?:total )?{OTD_LABEL}"
# Used only to keep an adjacent restriction attached to a printed row.
ROW_PREFIX = r"(?:(?:\([1-9]\d?\)|[1-9]\d?[.)]) )?"
# PDFs can copy a column of dot leaders as separate glyphs. Match the
# original run so offsets stay exact, without bridging rows or one decimal.
DOT_LEADER = r"(?:[.·](?:[ \t]*+[.·])++|…+)"
# A printed total can be checked against individual rows. Only the
# buyer can confirm the costs covered by a generic purchase total.
PRINTED_TOTAL = (
    r"(?:grand total|total (?:purchase |(?:cash )?(?:delivered )?)price|"
    r"total (?:with|including) (?:sales )?tax(?:es)? (?:and|&) (?:all )?fees|total)"
)
TOTAL_AREA = rf" for (?:{_NAMED})?{_ZIP}"
PRICE_JOIN = r"(?:\s+(?:is|would\s+be|will\s+be|comes\s+to)|\s*[:=])"
# An unlabelled five-digit number isn't a ZIP by size alone. There
# must be a second number with an explicit price label and connector.
_BEFORE_PRICE = re.compile(
    rf"\b{OTD_LABEL}\s+for\s+(?P<zip>{_ZIP})(?={PRICE_JOIN}\s*(?:\$\s*)?[0-9])",
    re.IGNORECASE,
)
# The amount still has to be a firm dollar answer on the following
# line. A number in parentheses alone proves neither a price nor a ZIP.
TOTAL_HEADING = re.compile(
    rf"[ \t]*(?P<mark>\*{{0,2}})(?P<label>(?:cash[ \t]+)?{OTD_ROW})"
    rf"(?:[ \t]*\((?P<named>(?:registration[ \t]+)?{_NAMED})?(?P<zip>{_ZIP})\))?"
    r":?(?P=mark)[ \t]*\r?",
    re.IGNORECASE,
)
STATE_CODE = "(?-i:" + "|".join(STATES) + ")"
_AREA = (
    rf"(?:\b(?:registration|registered|registering)[ \t]+(?:in|for)[ \t]+|"
    rf"(?:\b(?:in|for|to)[ \t]+|,[ \t]*){STATE_CODE}[ \t]+)"
)
_ADDRESS = re.compile(rf"(?:\b{_NAMED}|{_AREA})(?P<zip>{_ZIP})", re.IGNORECASE)
_ADDRESS_LINE = re.compile(
    rf"(?:(?:registration )?{_NAMED}|{_AREA}|"
    r"(?:sales )?tax(?:es)? (?:(?:is |are )?(?:calculated|shown) )?(?:for|based on) "
    rf"(?:{_NAMED}|{_AREA}|(?:[a-z][a-z .'-]{{0,45}}, )?{STATE_CODE} ))"
    rf"{_ZIP}\.?",
    re.IGNORECASE,
)
_MONTH = (
    r"jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|"
    r"aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?"
)
# A delivery schedule or loan APR can be estimated even though the cash
# total is fixed. Require timing evidence, since "estimated delivery fee"
# describes a cost. Check each estimate independently within the letter.
NON_PRICE_ESTIMATE = (
    r"(?:estimated|est\.) (?:apr *[:=]? *\d{1,3}(?:\.\d+)? *%|"
    r"(?:arrival|delivery|pick[ -]?up) (?:(?:date|time|window)\b|"
    r"in \d{1,2} (?:business )?(?:days?|weeks?|months?)\b|"
    r"(?:(?:is|on|by|for) )?(?:tomorrow|today|next week|"
    r"(?:mon|tues|wednes|thurs|fri|satur|sun)day|"
    rf"(?:{_MONTH})\.? \d{{1,2}}(?:st|nd|rd|th)?|\d{{1,2}}/\d{{1,2}}(?:/\d{{2,4}})?)\b))"
)
_DAY_OF_MONTH = re.compile(
    rf"\b(?:{_MONTH})\.?[ \t]+(?P<day>0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?\b(?![.,]\d)",
    re.IGNORECASE,
)


# A bare number can support a buyer correction. Give explicit record
# identifiers priority over that fallback, including a wrapped value.
_REFERENCE_OWNER = (
    r"quote|proposal|deal|order|worksheet|invoice|stock|stk|unit|vehicle|vin|"
    r"vehicle identification|buyer|customer|cust\.?|contact|mobile|cell|phone|telephone|"
    r"option(?: package)?|part|serial|dealer|dealership|salesperson|sales rep|rep|seller|"
    r"membership|confirmation|account|lot|reference|equipment|model|inventory|sku|item|"
    r"file|receipt|form|transaction|contract|registration|plate|policy"
)
_LENGTH = (
    r"(?:last|final) (?:\d{1,2}|four|five|six|seven|eight)(?: digits| characters)?"
)
# A very short fragment may be insufficient to identify a vehicle, but
# the digits and the count in "VIN (last 4)" still aren't price evidence.
_VIN_PART = (
    rf"(?:vin[ \t]+(?:(?:end|ends|ending)(?: in| with)?|digits|suffix|\(?{_LENGTH}\)?)|"
    rf"{_LENGTH} of (?:the |your )?vin)"
)
REFERENCE_LABEL = (
    rf"\b(?:(?:{_REFERENCE_OWNER})[ \t]*(?:#|ref(?:erence)?\.?|no\.?|id|number|code)|"
    rf"{_VIN_PART}|id|code|sku|serial|vin|mobile|phone|tel\.?|year(?: of manufacture)?|"
    r"odometer(?: reading)?|mileage)"
)
_RECORD_ID = re.compile(
    rf"{REFERENCE_LABEL}(?:[ \t]+(?:is|are))?[ \t]*(?:[:=#-][ \t]*){{0,2}}"
    r"(?:\r?\n[ \t]*)?(?P<id>\d{1,12})\b",
    re.IGNORECASE,
)
_ID_FIRST = re.compile(
    rf"^[ \t]*(?P<id>\d{{1,12}})[ \t]+(?:[-–—:][ \t]*)?{REFERENCE_LABEL}[. \t]*\r?$",
    re.IGNORECASE | re.MULTILINE,
)


def record_line(line: str) -> bool:
    return bool(_RECORD_ID.fullmatch(line.rstrip(".!;")) or _ID_FIRST.fullmatch(line))


def address_line(line: str) -> bool:
    """Only a whole address row can leave the arithmetic column."""
    return bool(_ADDRESS_LINE.fullmatch(line))


def without_address(label: str) -> str:
    """Keep a nearby ZIP from masking a separate fee label."""
    return _ADDRESS.sub(" ", label).strip()


def context_positions(text: str) -> set[int]:
    positions = {match.start("day") for match in _DAY_OF_MONTH.finditer(text)}
    for pattern in (_RECORD_ID, _ID_FIRST):
        for match in pattern.finditer(text):
            # An ID row can also contain a count of digits.
            positions.update(
                match.start() + m.start() for m in re.finditer(r"\d+", match[0])
            )
    for pattern in (_ADDRESS, _BEFORE_PRICE):
        for match in pattern.finditer(text):
            positions.add(match.start("zip"))
            if "-" in match["zip"]:
                positions.add(match.start("zip") + 6)
    return positions
