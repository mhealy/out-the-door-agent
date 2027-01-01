"""Identify codes, locations and calendar numbers without deleting nearby prices."""

import re

from app.domain.registration import STATES

_ZIP = r"[0-9]{5}(?:-[0-9]{4})?(?![\w-]|[.,]\d)"
_NAMED = r"(?:zip|postal)(?:[ \t]+code)?[ \t]*[:#]?[ \t]*"
_WORD = r"(?:-|\s+)"
OTD_LABEL = rf"(?:out{_WORD}the{_WORD}door|o\.?t\.?d\.?|drive{_WORD}away)(?:\s+(?:total|price|amount|cost))?"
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
_STATES = "(?-i:" + "|".join(STATES) + ")"
_AREA = (
    rf"(?:\b(?:registration|registered|registering)[ \t]+(?:in|for)[ \t]+|"
    rf"(?:\b(?:in|for|to)[ \t]+|,[ \t]*){_STATES}[ \t]+)"
)
_ADDRESS = re.compile(rf"(?:\b{_NAMED}|{_AREA})(?P<zip>{_ZIP})", re.IGNORECASE)
_ADDRESS_LINE = re.compile(
    rf"(?:(?:registration )?{_NAMED}|{_AREA}|"
    r"(?:sales )?tax(?:es)? (?:(?:is |are )?(?:calculated|shown) )?(?:for|based on) "
    rf"(?:{_NAMED}|{_AREA}|(?:[a-z][a-z .'-]{{0,45}}, )?{_STATES} ))"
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
    r"quote|proposal|deal|order|worksheet|invoice|stock|unit|vehicle|buyer|customer|"
    r"option|part|serial|dealer|dealership|salesperson|sales rep|rep|seller|"
    r"membership|confirmation|account|lot|reference|equipment"
)
REFERENCE_LABEL = (
    rf"(?:\b(?:{_REFERENCE_OWNER})[ \t]*(?:#|ref(?:erence)?|no\.?|id|number|code)|"
    r"\b(?:id|code|sku|vin|mobile|year(?: of manufacture)?))"
)
_RECORD_ID = re.compile(
    rf"{REFERENCE_LABEL}[ \t]*(?:[:=#-][ \t]*)?(?:\r?\n[ \t]*)?(?P<id>\d{{1,12}})\b",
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
        positions.update(match.start("id") for match in pattern.finditer(text))
    for pattern in (_ADDRESS, _BEFORE_PRICE):
        for match in pattern.finditer(text):
            positions.add(match.start("zip"))
            if "-" in match["zip"]:
                positions.add(match.start("zip") + 6)
    return positions
