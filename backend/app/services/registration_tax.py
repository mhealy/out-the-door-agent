"""Compare the dealer's statement with the buyer's area, never infer tax law."""

import re
from dataclasses import dataclass

from app.domain.buyer import Charge, Issue
from app.domain.registration import STATES
from app.services.quote_excerpts import DealerText
from app.services.quote_tax import TAX_LABEL

_NAMES = {name.lower(): code for code, name in STATES.items()}
# Match codes in uppercase only. "or", "me" and "in" are also common words.
_AREA = "(?:" + "|".join(_NAMES) + "|(?-i:" + "|".join(STATES) + r"))\b"
# Scope only explicit registration/rate statements. A bare ZIP in a
# signature, an asking price and a stock number are not registration.
_POSTAL = r"(?:zip|postal)(?: code)?"
_ZIP = re.compile(
    rf"\b(?:registration {_POSTAL}|(?:regist(?:ration|ered|ering)|"
    rf"(?:your|(?:sales )?tax|local|city|county|state) rate) (?:in|for)(?: {_POSTAL})?)"
    r"(?: (?:of|is))? ?[:#-]? ?(?P<zip>[0-9]{5})(?:-[0-9]{4})?(?![\w-]|[.,]\d)",
    re.IGNORECASE,
)
_TAX = r"(?:(?:state|local) )?(?:(?:sales|use|sales and use) )?tax(?:es)?"
_NONE = rf"no {_TAX}(?: (?:is |are )?(?:due|owed|applies|payable))?"
_PLACE = r"(?:in|for|to) (?:the state of )?"
# Unlike a price row, the *whole* assurance must be unqualified. Otherwise
# "No sales tax applies if ..." could stand in for the missing amount.
_ASSURANCE = (
    rf"no {_TAX} (?:is due|applies|owed|due)(?: at registration| to this purchase)?|"
    rf"(?:the )?(?:vehicle|purchase|sale|customer|buyer) (?:is )?(?:tax[ -]exempt|exempt from {_TAX})"
)
# Recognizing a place is weaker than recognizing a complete statement.
# Detect the scope even on a question or an offer subject to conditions.
_STATEMENT = re.compile(
    rf"\b(?:(?P<negative>(?:there (?:is|are) )?{_NONE} {_PLACE}(?P<after>{_AREA})"
    rf"(?: registration| for this purchase)?|(?P<before>{_AREA}) has {_NONE}|"
    rf"in (?P<first>{_AREA}),? (?:there (?:is|are) )?{_NONE}|"
    rf"there is no (?P<adjective>{_AREA}) {_TAX}|"
    rf"(?P<zero>{_AREA}) {_TAX} (?:is )?zero)|"
    rf"(?P<label>{_AREA})(?:'s|:)? (?:no )?{_TAX}\b|"
    rf"{_TAX}(?: (?:is |are )?(?:included|exempt|waived|zero|not due|not applicable|"
    rf"does not apply|not owed|due|owed|applies|\$?0(?:\.00)?))? {_PLACE}(?P<area>{_AREA})|"
    rf"(?:in|for) (?P<prefix>{_AREA}),? (?:there (?:is|are) )?(?:no )?{_TAX}\b|"
    rf"(?P<general>{_ASSURANCE})\b)",
    re.IGNORECASE | re.ASCII,
)
_CHARGE = re.compile(
    r"[ \t]*(?:[:=][ \t]*)?\$?\d[\d,]{0,10}(?:\.\d{1,2})?\.?[ \t]*\r?$", re.MULTILINE
)
_PICKUP = re.compile(r" (?:at|upon) pick[ -]?up\b", re.IGNORECASE)
_END = re.compile(r"(?:[.!;](?=\s|$)|$)")


@dataclass(frozen=True)
class RegistrationTax:
    none_due: bool = False
    question: Issue | None = None


def registration_tax(
    source: str,
    state: str | None,
    charges: list[tuple[Charge, str]],
) -> RegistrationTax:
    """Only a complete, matching statement can supply missing tax evidence."""
    if "tax" not in source.lower():
        return RegistrationTax()
    text = DealerText(source)
    areas: dict[str, re.Match[str]] = {}
    for location in _ZIP.finditer(text.normal):
        areas[location["zip"]] = location
        if len(areas) > 1:
            return RegistrationTax(
                question=Issue(
                    code="tax_registration",
                    topic="tax",
                    detail="The quote names different ZIP codes for tax or registration. Confirm the total for your address.",
                    request="Could you confirm the itemized cash total including all tax for my registration ZIP?",
                    excerpts=[text.excerpt(item) for item in areas.values()],
                )
            )
    supported = False
    for hit in _STATEMENT.finditer(text.normal):
        place = next(
            (
                value
                for key, value in hit.groupdict().items()
                if key not in {"general", "negative"} and value
            ),
            "",
        )
        code = _NAMES.get(place.lower(), place)
        if code and code != state:
            # A standalone, positive, itemized amount can be counted even
            # when no buyer area is available. The source reader must have
            # attributed the charge, and the row must end at the amount.
            if hit["label"] and not state:
                row = text.excerpt(hit)
                end = text.original_at(hit.end() - 1) + 1
                if _CHARGE.match(source, end) and any(
                    charge.kind == "government"
                    and charge.amount
                    and TAX_LABEL.search(charge.name)
                    and fragment in row
                    for charge, fragment in charges
                ):
                    continue
            detail = (
                f"The tax statement names {STATES[code]}. "
                "Confirm it applies to your registration address."
            )
        elif hit["negative"] or hit["general"]:
            # A qualifier after the place can change who is exempt. A bare
            # question or a quoted hypothetical is not an assurance either.
            if text.at_clause_start(hit.start()) and _END.match(text.normal, hit.end()):
                supported = True
                continue
            # No tax due *at pickup* is consistent with itemized tax. It
            # cannot establish that no tax applies to the whole purchase.
            if (
                hit["general"]
                and text.at_clause_start(hit.start())
                and (when := _PICKUP.match(text.normal, hit.end()))
                and _END.match(text.normal, when.end())
                and any(
                    c.kind == "government" and c.amount and TAX_LABEL.search(c.name)
                    for c, _ in charges
                )
            ):
                continue
            detail = "Check the conditions on this tax statement for your registration address."
        else:
            # Retain the normal safeguards for named charges and estimates.
            continue
        return RegistrationTax(
            question=Issue(
                code="tax_registration",
                topic="tax",
                detail=detail,
                request="Does this total include all sales and use tax for my registration address? Please show the amount or confirm why none is due.",
                excerpts=[text.excerpt(hit)],
            )
        )
    return RegistrationTax(none_due=supported)
