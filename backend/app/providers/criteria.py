import re
from dataclasses import dataclass
from decimal import Decimal
from typing import Protocol

from app.domain.criteria import (
    CriteriaExtractionResult,
    LimitKind,
    VehicleSearchCriteria,
)

MAX_GOAL_LENGTH = 1500
SUPPORTED_REQUIRED_FEATURES = (
    ("panoramic roof", "panoramic roof"),
    ("heated seats", "heated seats"),
    ("awd", "AWD"),
)
SUPPORTED_EXCLUDED_FEATURES = (
    ("panoramic roof", "panoramic roof"),
    ("heated seats", "heated seats"),
    ("sunroof", "sunroof"),
    ("damage", "damage"),
    ("awd", "AWD"),
)
SUPPORTED_EXCLUDED_COLORS = ("black", "white", "gray", "silver", "red", "blue")


def _unsupported_expression_text(
    expression: str, supported_terms: tuple[str, ...]
) -> str:
    remaining = expression
    for term in sorted(supported_terms, key=len, reverse=True):
        remaining = re.sub(rf"\b{re.escape(term)}\b", " ", remaining)
    remaining = re.sub(
        r"\b(?:and|or|a|an|the|exterior|interior|cars?|colors?)\b",
        " ",
        remaining,
    )
    return " ".join(remaining.split()).strip(" -")


class CriteriaInterpreter(Protocol):
    async def interpret(self, goal: str) -> CriteriaExtractionResult: ...


class UnsupportedCriteriaError(ValueError):
    """The narrow fixture interpreter cannot represent the requested intent."""


_TOTAL = (
    r"(?:otd|out[ -]the[ -]door|all[ -](?:in|inclusive)|including tax(?:es)? and fees"
    r"|total(?: price| cost)?|final (?:price|total|cost))"
)
# A separate sentence can express what the buyer wants to compare later.
# It cannot supply the price type for a ceiling in a different sentence.
_TOTAL_PRIORITY = re.compile(
    r"\b(?:care(?: most)? about|prioritize|rank by|prefer) (?:the )?"
    r"(?:(?:true|lowest|final) )?(?:out[ -]the[ -]door|otd) (?:price|cost|total)\b"
    r"(?=[.!?;]|$)"
)
_PRICE_KIND = rf"(?:{_TOTAL}|advertised)"
_STRICT = ("under", "below", "less than", "strictly less than")
_LIMIT = rf"(?:{'|'.join(_STRICT)}|at most|up to|max(?:imum)?(?: price)?(?: of)?|no more than)"
_PRICE = re.compile(
    rf"\b(?:(?P<before>{_PRICE_KIND})(?: price)?\s+)?(?P<op>{_LIMIT})\s*"
    r"\$\s*(?P<value>(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)"
    r"(?P<thousands>k)?(?!\w|[.,]\d)"
    rf"(?:\s+(?P<after>{_PRICE_KIND})\b)?"
)
_RADIUS = re.compile(rf"\b(?P<op>within|{_LIMIT})\s+(?P<miles>\d+)\s*(?:miles?|mi)\b")


@dataclass(frozen=True)
class _Limits:
    distance: int | None
    advertised: Decimal | None
    otd: Decimal | None
    strict: list[LimitKind]


def _limits(text: str) -> tuple[_Limits, str]:
    """Only accept limits the fixture can represent. Remove them before reading years."""
    if re.search(
        r"\b(?:monthly|weekly|biweekly|annually|payments?|installments?|cad|eur|gbp)\b|[€£]"
        r"|\bevery (?:month|week|year)\b"
        r"|(?:\bper\b|\ba\b|/)\s*(?:mo|month|week|year|yr)\b",
        text,
    ):
        raise UnsupportedCriteriaError(
            "Use a total US dollar amount for the sample, such as 'under $40,000 OTD'."
        )
    if re.search(r"\b(?:msrp|sticker|invoice|financed|financing|principal)\b", text):
        raise UnsupportedCriteriaError(
            "Specify an advertised price or an out-the-door total for the sample."
        )
    for pattern in (_RADIUS, _PRICE):
        for match in pattern.finditer(text):
            if re.search(r"\bor\s*$", text[: match.start()]) or re.match(
                r"\s*,?\s*or\b", text[match.end() :]
            ):
                raise UnsupportedCriteriaError(
                    "Use a single set of limits for this sample search."
                )
    strict: list[LimitKind] = []
    radii = list(_RADIUS.finditer(text))
    distance = None
    if radii:
        miles = radii[0]["miles"]
        if len(radii) > 1 or len(miles) > 6 or int(miles) <= 0:
            raise UnsupportedCriteriaError(
                "Use one positive radius, such as 'within 40 miles'."
            )
        distance = int(miles)
        if radii[0]["op"] in _STRICT:
            strict.append("distance")
    remaining = _RADIUS.sub(" ", text)
    if re.search(r"\b(?:within|miles?|mi)\b", remaining):
        raise UnsupportedCriteriaError("Use whole miles, such as 'within 40 miles'.")

    limits: dict[str, Decimal] = {}
    for match in _PRICE.finditer(remaining):
        qualifiers = {match["before"], match["after"]} - {None}
        if "advertised" in qualifiers and len(qualifiers) > 1:
            raise UnsupportedCriteriaError(
                "Separate the advertised and out-the-door price limits."
            )
        kind: LimitKind = "otd" if qualifiers - {"advertised"} else "advertised"
        if match["op"] in _STRICT:
            strict.append(kind)
        if kind in limits:
            raise UnsupportedCriteriaError(
                "Use at most one advertised and one out-the-door limit."
            )
        number = match["value"].replace(",", "")
        if len(number) > 12 or Decimal(number) <= 0:
            raise UnsupportedCriteriaError(
                "Check the price. Use a positive US dollar limit."
            )
        limits[kind] = Decimal(number) * (1000 if match["thousands"] else 1)

    remaining = _PRICE.sub(" ", remaining)
    if re.search(
        rf"\$|\b(?:{_LIMIT}|{_PRICE_KIND}|thousand|million|tax(?:es)?|fees?|registration|down"
        r"|less than|more than|over|ttl|tt and l|k|\d+(?:\.\d+)?k)\b"
        r"|\b(?!20\d{2}\b)\d",
        remaining,
    ):
        raise UnsupportedCriteriaError(
            "Check the price limit. Try 'under $39,500' or 'under $42k out the door'."
        )
    return _Limits(
        distance, limits.get("advertised"), limits.get("otd"), strict
    ), remaining


_ACTION = r"\b(?:requires?|must have|avoid|exclude|no|without|prefer(?:s|red|ably)?)\b"
_PLACE = re.compile(
    r"(?<!-)\b(?:near|around|in|of|from)\s+(.+?)"
    rf"(?=[.!?;]|[,\s]+(?:(?:i|we)\s+)?(?:and|but|with|for|near|from|of|{_ACTION})\b|$)"
)


def _location(text: str) -> tuple[bool, str]:
    """Check each named place, without consuming an adjacent equipment request."""
    for match in _PLACE.finditer(text):
        place = match[1].strip(" ,")
        if not re.fullmatch(r"(?:the )?houston(?: area)?(?:,? (?:tx|texas))?", place):
            raise UnsupportedCriteriaError(
                f"This sample covers Houston, TX. Check the location '{place.title()}'."
            )
    remaining, count = _PLACE.subn(" ", text)
    return bool(count), remaining


_EQUIPMENT = "|".join(re.escape(word) for word, _ in SUPPORTED_REQUIRED_FEATURES)
_TRAILING_REQUIRED = re.compile(
    rf"\b((?:{_EQUIPMENT})(?:\s+and\s+(?:{_EQUIPMENT}))*)\s+(?:required|only)\b"
)
_CLAUSE = re.compile(rf"(?P<verb>{_ACTION})\s*(?P<item>.*?)(?={_ACTION}|[.!?;]|$)")
_COLOR = re.compile(
    rf"\b({'|'.join(SUPPORTED_EXCLUDED_COLORS)})\b(?:\s+(exterior|interior)\b)?"
)


def _preferences(text: str) -> dict[str, list[str]]:
    if re.search(
        r"\b(?:optional|(?:live|go|fine|okay|ok|do) without|nice to have)\b", text
    ):
        raise UnsupportedCriteriaError(
            "For this sample, state only required or excluded equipment. Color preferences are optional."
        )
    if re.search(r"\brequired\b|\bmust\b(?! have\b)", text):
        raise UnsupportedCriteriaError(
            "Write requirements as 'must have AWD' or 'no sunroof'."
        )
    rest = _CLAUSE.sub(" ", text)
    if re.search(rf"\b(?:{_EQUIPMENT}|damage|sunroof|interior|exterior)\b", rest):
        raise UnsupportedCriteriaError(
            "Clarify what matters. Try 'must have AWD', 'no sunroof' or 'prefer a gray interior'."
        )
    required: set[str] = set()
    excluded: set[str] = set()
    colors: dict[str, list[str]] = {}
    for match in _CLAUSE.finditer(text):
        verb = match["verb"]
        item = re.sub(r"\b(?:and|but)(?:\s+(?:i|we))?\s*$", "", match["item"])
        item = " ".join(item.replace(",", " ").split())
        preference = verb.startswith("prefer")
        if verb.startswith("require") or verb == "must have":
            features = {
                name
                for word, name in SUPPORTED_REQUIRED_FEATURES
                if re.search(rf"\b{word}\b", item)
            }
            required.update(features)
            unknown = _unsupported_expression_text(
                item, tuple(k for k, _ in SUPPORTED_REQUIRED_FEATURES)
            )
            if unknown or not features or re.search(r"\bor\b", item):
                raise UnsupportedCriteriaError(
                    f"The sample needs an explicit required feature. Check '{unknown or item}'."
                )
            continue

        if preference:
            unknown = _unsupported_expression_text(
                item, (*SUPPORTED_EXCLUDED_COLORS, "with")
            )
            if unknown or not _COLOR.search(item):
                raise UnsupportedCriteriaError(
                    "This sample can rank color preferences. Try 'prefer a gray interior'."
                )
        else:
            supported = (
                *[k for k, _ in SUPPORTED_EXCLUDED_FEATURES],
                *SUPPORTED_EXCLUDED_COLORS,
            )
            unknown = _unsupported_expression_text(item, supported)
            if unknown or not any(
                re.search(rf"\b{word}\b", item) for word in supported
            ):
                raise UnsupportedCriteriaError(
                    f"The sample cannot represent the exclusion '{unknown or item}'."
                )
            excluded.update(
                name
                for word, name in SUPPORTED_EXCLUDED_FEATURES
                if re.search(rf"\b{word}\b", item)
            )
        sides = set(re.findall(r"\b(?:exterior|interior)\b", item))
        choices = _COLOR.findall(item)
        if len(sides) > 1 and any(not qualifier for _, qualifier in choices):
            raise UnsupportedCriteriaError(
                "Specify interior or exterior for each color."
            )
        default_side = "interior" if sides == {"interior"} else "exterior"
        for value, qualifier in choices:
            side = qualifier or default_side
            kind = "preferred" if preference else "excluded"
            bucket = colors.setdefault(f"{kind}_{side}_colors", [])
            if value.title() not in bucket:
                bucket.append(value.title())

    if required & excluded:
        raise UnsupportedCriteriaError(
            "A feature is both required and excluded. Choose one."
        )
    return {
        "required_features": [
            name for _, name in SUPPORTED_REQUIRED_FEATURES if name in required
        ],
        "excluded_features": [
            name for _, name in SUPPORTED_EXCLUDED_FEATURES if name in excluded
        ],
        **colors,
    }


# After the equipment, location and price clauses have been interpreted, only
# vehicle terms and neutral phrasing may remain. A blacklist of unsupported
# trims or equipment would silently allow the next unfamiliar name.
_TRIM_NAMES = {
    "limited": "Limited",
    "sel convenience": "SEL Convenience",
    "sel": "SEL",
    "blue": "Blue",
}
_TRIM = re.compile(
    r"\b(?:limited|sel convenience|sel|(?<=tucson hybrid )blue|blue(?= trim\b))\b"
)
_FRAMING = re.compile(
    r"\b(?:a|an|the|me|my|our|us|i|we|you|am|are|is|would|like|can|could|please"
    r"|find|show|looking|search|for|want|buy|buying|help|get|give|keep|price|budget"
    r"|only|either|and|or|but|with|that)\b"
)


def _vehicle_terms(text: str) -> tuple[list[str], list[str]]:
    vehicle = _CLAUSE.sub(" ", text)
    trims = list(dict.fromkeys(_TRIM_NAMES[m[0]] for m in _TRIM.finditer(vehicle)))
    if re.search(r"\btrim\b", vehicle) and not trims:
        raise UnsupportedCriteriaError("Specify a supported trim, such as Limited.")

    rest = _TRIM.sub(" ", vehicle)
    rest = re.sub(
        r"\b(?:(?:hyundai )?tucson hybrid|new|used|trim|20\d{2})\b", " ", rest
    )
    words = re.findall(r"[^\W_]+", _FRAMING.sub(" ", rest))
    if not words:
        return trims, []
    if {"cpo", "certified", "preowned"} & set(words):
        return trims, ["This sample cannot verify certified pre-owned vehicles."]
    if "blue" in words:
        return trims, [
            "This sample supports ‘Blue trim’ or ‘prefer blue’. It cannot require blue paint."
        ]
    detail = " ".join(words[:3])[:60]
    return trims, [
        f"The sample cannot check ‘{detail}’. Review the vehicle, trim and equipment."
    ]


async def interpret_search_goal(
    interpreter: CriteriaInterpreter, goal: str
) -> CriteriaExtractionResult:
    """Never query or start a guided purchase from a partial interpretation."""
    result = await interpreter.interpret(goal)
    if result.unresolved_ambiguities:
        raise UnsupportedCriteriaError(" ".join(result.unresolved_ambiguities))
    return result


class FixtureCriteriaInterpreter:
    """Demo interpreter for the fixture inventory scenario.

    The boundary can be replaced by an LLM-backed interpreter without changing the
    API or deterministic inventory services.
    """

    async def interpret(self, goal: str) -> CriteriaExtractionResult:
        if len(goal) > MAX_GOAL_LENGTH:
            raise UnsupportedCriteriaError(
                f"Use at most {MAX_GOAL_LENGTH} characters for the sample."
            )
        lowered = " ".join(goal.casefold().replace("&", " and ").split())
        lowered = re.sub(r"\bgrey\b", "gray", lowered)
        lowered = re.sub(r"\bplug in\b", "plug-in", lowered)
        lowered = re.sub(r"\bo\.t\.d\b\.?", "otd", lowered)
        lowered = re.sub(r"\b(exterior|interior)s\b", r"\1", lowered)
        if re.search(
            r"\b(?:newer|older|through|since|at least)\b|\b20\d{2}[-+–]", lowered
        ):
            raise UnsupportedCriteriaError(
                "List each model year, such as '2025 or 2026'."
            )
        if re.search(r"\bnot\b|n't\b|n’t\b", lowered):
            raise UnsupportedCriteriaError(
                "Write a positive limit or an explicit exclusion, such as 'avoid black interior'."
            )
        if not re.search(r"\btucson\s+hybrid\b", lowered):
            raise UnsupportedCriteriaError(
                "This sample covers the Hyundai Tucson Hybrid. Use the sample goal to try it."
            )

        explicit_make = re.search(r"\b([a-z]+)\s+tucson\s+hybrid\b", lowered)
        non_make_words = {"a", "the", "find", "want", "new", "used", "either", "my"}
        if explicit_make and explicit_make.group(1) not in {"hyundai", *non_make_words}:
            raise UnsupportedCriteriaError(
                "This sample only covers the Hyundai Tucson Hybrid. "
                f"Check the make '{explicit_make.group(1).title()}'."
            )

        if re.search(r"\b(?:lease|leasing)\b", lowered):
            raise UnsupportedCriteriaError(
                "The sample supports purchases. Lease offers use different terms."
            )

        terms, total_priority = _TOTAL_PRIORITY.subn(" ", lowered)
        limits, remaining = _limits(terms)
        remaining = re.sub(r"\b(?:needs?|must include)\b", "require", remaining)
        remaining = re.sub(rf"\bwith (?=(?:{_EQUIPMENT})\b)", "require ", remaining)
        remaining = _TRAILING_REQUIRED.sub(r"require \1", remaining)
        requested_location, remaining = _location(remaining)
        preferences = _preferences(remaining)
        years = list(
            dict.fromkeys(int(value) for value in re.findall(r"\b20\d{2}\b", remaining))
        )
        trims, ambiguities = _vehicle_terms(remaining)
        if (len(trims) > 1 and len(years) > 1) or lowered.count("tucson hybrid") > 1:
            raise UnsupportedCriteriaError(
                "Use a separate search for each year and trim combination."
            )
        assumptions: list[str] = []
        if total_priority:
            assumptions.append(
                "Compare out-the-door totals once written offers arrive. "
                "These listings show advertised prices."
            )
        if "hyundai" not in lowered:
            assumptions.append("Interpreted Tucson Hybrid as the Hyundai model.")
        if not requested_location:
            assumptions.append(
                "Using Houston, TX because all sample listings are in this region."
            )
        if not limits.distance:
            assumptions.append("Using a 50-mile Houston-area search radius.")
        if not years:
            assumptions.append("Model year is not restricted.")
        if limits.advertised is None:
            assumptions.append("No advertised-price ceiling was specified.")
        if not trims:
            assumptions.append("No trim was specified. All trims remain eligible.")

        requests_new = bool(re.search(r"\bnew\b", lowered))
        requests_used = bool(re.search(r"\bused\b", lowered))

        if (
            requests_new
            and requests_used
            and (len(years) > 1 or len(trims) > 1)
            and not re.search(r"\b(?:new or used|used or new)\b", lowered)
        ):
            ambiguities.append(
                "Use a separate sample search for each condition and year or trim."
            )

        criteria = VehicleSearchCriteria(
            make="Hyundai",
            model="Tucson Hybrid",
            trims=trims,
            condition=(
                "either"
                if (requests_new and requests_used)
                or (not requests_new and not requests_used)
                else "used"
                if requests_used
                else "new"
            ),
            years=years,
            home_location="Houston, TX",
            max_distance_miles=limits.distance or 50,
            max_advertised_price=limits.advertised,
            max_otd_price=limits.otd,
            strict_limits=limits.strict,
            **preferences,
        )
        return CriteriaExtractionResult(
            criteria=criteria,
            assumptions=assumptions,
            unresolved_ambiguities=ambiguities,
        )
