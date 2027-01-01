"""Compare the dealer's statement with the buyer's area, never infer tax law."""

import re
from dataclasses import dataclass
from itertools import chain

from app.domain.buyer import Issue
from app.domain.registration import STATES
from app.services.quote_context import DOLLAR_NUMBER, OTD_LABEL, PRICE_JOIN
from app.services.quote_coverage import GOVERNMENT_RATE
from app.services.quote_excerpts import DealerText
from app.services.quote_tax import TAX_LABEL, TAX_RATE, TAX_STATE
from app.services.quote_text import SourceFacts

_NAMES = {name.lower(): code for code, name in STATES.items()}
# Scope only explicit registration/rate statements. A bare ZIP in a
# signature, an asking price and a stock number are not registration.
_POSTAL = r"(?:zip|postal)(?: code)?"
_ZIP = re.compile(
    rf"\b(?:registration {_POSTAL}|(?:regist(?:ration|ered|ering)|"
    rf"(?:your|(?:sales )?tax|local|city|county|state) rate) (?:in|for)(?: {_POSTAL})?)"
    r"(?: (?:of|is))? ?[:#-]? ?(?P<zip>[0-9]{5})(?:-[0-9]{4})?(?![\w-]|[.,]\d)",
    re.IGNORECASE,
)
# A second price-bound area can contradict a registration statement. For a
# bare five-digit area require a separate amount on either side of the label.
# This check never proves where a buyer lives or which tax is due.
_PRICED_AREA = re.compile(
    rf"\b(?:(?P<prior>{DOLLAR_NUMBER} (?:cash )?))?{OTD_LABEL} for "
    rf"(?P<named>{_POSTAL} *[:#]? *)?"
    r"(?P<zip>[0-9]{5})(?:-[0-9]{4})?(?![\w-]|[.,]\d)"
    rf"(?(prior)|(?(named)|(?={PRICE_JOIN} *\$? *[0-9])))",
    re.IGNORECASE,
)
_TAX = r"(?:(?:state|local) )?(?:(?:sales|use|sales and use) )?tax(?:es)?"
# Additional written tax *labels* affect the address check. They do not
# extend the set of assurances that can replace a missing sales tax.
_LABEL = (
    rf"(?:{_TAX}|tavt|(?:(?:motor )?vehicle|registration|government|auto sales|"
    r"highway use|title ad valorem|excise|sales & use) tax(?:es)?)"
)
# A second place may follow the same amount. Scan separately so an
# earlier, matching state on the label cannot hide a conflicting rate.
_RATE = re.compile(
    rf"\b(?:tax(?:es)?|tavt)\b{GOVERNMENT_RATE}"
    r" *(?:[:=]|is|of)? *(?:only )?\$? *\d[\d,]{0,10}(?:\.\d{1,2})?,? *"
    r"(?P<scope>[(\[] *(?:based on (?:the )?)?|(?:based on|for|in|at) (?:the )?)?"
    rf"(?P<rate>{TAX_STATE})(?! (?:county|city|parish|borough|cty|township|total)\b)",
    re.IGNORECASE | re.ASCII,
)
_RATE_CONTINUED = re.compile(r" (?:rate\b|\d{1,2}(?:\.\d{1,4})? *%)", re.IGNORECASE)
_RATE_NOTE = re.compile(
    rf"(?:\( *{TAX_RATE} *\)|\[ *{TAX_RATE} *\])", re.IGNORECASE | re.ASCII
)
_ALTERNATIVE = re.compile(
    r" *,? (?:or|if|unless|depending|pending|subject to)\b", re.IGNORECASE
)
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
    rf"\b(?:(?P<negative>(?:there (?:is|are) )?{_NONE} {_PLACE}(?P<after>{TAX_STATE})"
    rf"(?: registration| for this purchase)?|(?P<before>{TAX_STATE}) has {_NONE}|"
    rf"in (?P<first>{TAX_STATE}),? (?:there (?:is|are) )?{_NONE}|"
    rf"there is no (?P<adjective>{TAX_STATE}) {_TAX}|"
    rf"(?P<zero>{TAX_STATE}) {_TAX} (?:is )?zero)|"
    rf"(?P<label>{TAX_STATE})(?:'s|:| -| \(state\))? (?:no )?{_LABEL}\b|"
    rf"{_TAX}(?: (?:is |are )?(?:included|exempt|waived|zero|not due|not applicable|"
    rf"does not apply|not owed|due|owed|applies|\$?0(?:\.00)?))? {_PLACE}(?P<area>{TAX_STATE})|"
    rf"(?:in|for) (?P<prefix>{TAX_STATE}),? (?:there (?:is|are) )?(?:no )?{_TAX}\b|"
    rf"(?P<general>{_ASSURANCE})\b)",
    re.IGNORECASE | re.ASCII,
)
_CHARGE = re.compile(
    r"(?:[ \t]+\([0-9]{1,2}(?:\.[0-9]{1,5})? *%\))?"
    r"[ \t]*(?:[:=][ \t]*)?(?P<amount>\$?[0-9][0-9,]{0,10}(?:\.[0-9]{1,2})?)\.?[ \t]*\r?$",
    re.MULTILINE,
)
# Wrapping can split the state and its tax label. Make an exception only
# for a separate, explicitly identified seller city/state contact line.
_SELLER_CITY = re.compile(
    r"^[ \t]*(?:dealer|seller|our) (?:address|location):[ \t]+"
    r"(?P<city>[a-z][a-z .'-]{0,47}),[ \t]*\Z",
    re.IGNORECASE | re.MULTILINE | re.ASCII,
)
_LINE_BREAK = re.compile(r"[ \t]*[\r\n]")
_TERMS = re.compile(
    r"\b(?:tax|rate|registration|buyer|title|fees?|price|customer|for|in|use)\b",
    re.IGNORECASE,
)


def _seller_line(text: DealerText, hit: re.Match[str]) -> bool:
    start = text.original_at(hit.start("label"))
    end = text.original_at(hit.end("label") - 1) + 1
    if not _LINE_BREAK.match(text.original, end):
        return False
    city = _SELLER_CITY.search(text.original, max(0, start - 90), start)
    return bool(city and not _TERMS.search(city["city"]))


_PICKUP = re.compile(r" (?:at|upon) pick[ -]?up\b", re.IGNORECASE)
_END = re.compile(r"(?:[.!;](?=\s|$)|$)")


@dataclass(frozen=True)
class RegistrationTax:
    none_due: bool = False
    question: Issue | None = None


def _question(detail: str, excerpt: str) -> RegistrationTax:
    return RegistrationTax(
        question=Issue(
            code="tax_registration",
            topic="tax",
            detail=detail,
            request="Does this total include all sales and use tax for my registration address? Please show the amount or confirm why none is due.",
            excerpts=[excerpt],
        )
    )


def _check_place(code: str) -> str:
    return (
        f"The tax statement names {STATES[code]}. "
        "Confirm it applies to your registration address."
    )


def _rate_question(text: DealerText, state: str | None) -> RegistrationTax | None:
    for hit in _RATE.finditer(text.normal):
        tail = _RATE_CONTINUED.match(text.normal, hit.end())
        scope = hit["scope"]
        if not scope and not text.at_clause_end(hit.end()) and not tail:
            # “Texas Motors” can follow a charge without describing it.
            continue
        code = _NAMES.get(hit["rate"].lower(), hit["rate"])
        if code != state:
            return _question(_check_place(code), text.excerpt(hit))
        if scope and scope.startswith(("(", "[")):
            # Only consume a complete rate note. The rest of a compound
            # annotation could change the area, amount or eligibility.
            note = _RATE_NOTE.match(text.normal, hit.start("scope"))
            if not note:
                return _question(
                    "Check the conditions on the tax rate for your registration address.",
                    text.excerpt(hit),
                )
            tail = note
        if _ALTERNATIVE.match(text.normal, (tail or hit).end()):
            return _question(
                "Confirm which tax amount applies to your registration address.",
                text.excerpt(hit),
            )
    return None


def _check_areas(text: DealerText, facts: SourceFacts) -> RegistrationTax | None:
    # A note under a price does not establish where the buyer lives.
    # Only an explicit registration can disambiguate an unnamed number.
    areas: dict[str, str] = {}
    registered: str | None = None
    for location in chain(
        _ZIP.finditer(text.normal), _PRICED_AREA.finditer(text.normal)
    ):
        code = location["zip"]
        if location[0].casefold().startswith("regist"):
            registered = code
        if code not in areas:
            areas[code] = text.excerpt(location)
        if len(areas) > 1:
            break
    unconfirmed = None
    for area in facts.heading_areas:
        if len(areas) > 1:
            break
        code = area.code[:5]
        areas.setdefault(code, area.excerpt)
        if not area.named and registered != code:
            unconfirmed = area.excerpt
    if len(areas) > 1:
        return RegistrationTax(
            question=Issue(
                code="tax_registration",
                topic="tax",
                detail="The quote names different ZIP codes for tax or registration. Confirm the total for your address."
                if not unconfirmed
                else "The number in the price heading differs from the tax or registration ZIP. Confirm the total for your address.",
                request="Could you confirm the itemized cash total including all tax for my registration ZIP?",
                excerpts=list(areas.values()),
            )
        )
    if unconfirmed:
        return _question(
            "Check whether the five digits in the price heading refer to your registration ZIP.",
            unconfirmed,
        )
    return None


def registration_tax(
    source: str,
    state: str | None,
    facts: SourceFacts,
    *,
    require_source: bool,
    place_starts: set[int],
) -> RegistrationTax:
    """Only a complete, matching statement can supply missing tax evidence."""
    if not facts.heading_areas and not re.search(
        r"tax|tavt", source, flags=re.IGNORECASE
    ):
        return RegistrationTax()
    text = DealerText(source)
    if question := _check_areas(text, facts):
        return question
    # Two different tax charges can share a sentence. A positive local
    # amount is not evidence for a zero or missing state tax beside it.
    positive_tax = {
        entry.start
        for (group, amount), entries in facts.amounts.items()
        if group == "government" and amount > 0
        for entry in entries
        if TAX_LABEL.search(entry.name)
    }
    for amount, place in facts.places.items():
        if not require_source and place.itemized and amount in positive_tax:
            continue
        if (
            not place.complete
            or place.place not in place_starts
            or amount not in positive_tax
        ):
            return _question(
                "Confirm the written tax amount and any conditions for your registration address.",
                place.excerpt,
            )
    if question := _rate_question(text, state):
        return question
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
            # An inbox supplies a state only for a match. Absence can mean
            # a different state, even when the printed tax is positive.
            # Count a standalone itemized amount only outside that workflow.
            if hit["label"] and (
                (not state and not require_source) or _seller_line(text, hit)
            ):
                end = text.original_at(hit.end() - 1) + 1
                charge = _CHARGE.match(source, end)
                if charge and charge.start("amount") in positive_tax:
                    continue
            detail = _check_place(code)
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
                and positive_tax
            ):
                continue
            detail = "Check the conditions on this tax statement for your registration address."
        else:
            # Retain the normal safeguards for named charges and estimates.
            continue
        return _question(detail, text.excerpt(hit))
    return RegistrationTax(none_due=supported)
