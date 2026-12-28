"""Match vehicle identifiers without discarding significant stock-number characters."""

import re
from dataclasses import dataclass, field

_DASHES = str.maketrans({char: "-" for char in "‑‐–—−"})
_VIN = re.compile(r"\b[A-HJ-NPR-Z0-9]{17}\b", re.IGNORECASE | re.ASCII)
_SPACED_VIN = r"[A-Z0-9](?:[\s-]{0,3}[A-Z0-9]){16}"
_VIN_LABEL = re.compile(
    rf"\bVIN\b(?:\s+(?:number|no\b\.?|is))?\s*+(?:[:#.-]\s*+){{0,2}}"
    rf"(?P<value>{_SPACED_VIN}|[A-Z0-9]{{16,18}})\b",
    re.IGNORECASE,
)
_LAST = r"(?:last|final)\s+(?:\d{1,2}|four|five|six|seven|eight)(?:\s+(?:digits|characters))?"
_VIN_END = re.compile(
    rf"\b(?:{_LAST}\s+of\s+(?:the\s+|your\s+)?vin(?:\s+(?:are|is))?|"
    rf"vin\b\s*(?:ends?\s+(?:in|with)|ending(?:\s+(?:in|with))?|\(?{_LAST}\)?|"
    r"[:# ]*(?:\.{2,}|…|\*+|x{4,})|(?P<short>[:#]|number|no\b\.?)))\s*[:#-]?\s*(?P<value>[A-Z0-9]{4,12})\b",
    re.IGNORECASE,
)
_STOCK = re.compile(
    r"\b(?:stock|stk|(?P<unit>unit))\b(?=[\s#:.])\.?\s*+"
    r"(?:(?:number|no\b\.?|is)(?=[\s#:.])\s*+)?(?:[:#]\s*+){0,2}"
    r"(?P<value>[A-Z0-9](?:[A-Z0-9]|[./_-](?=[A-Z0-9])){0,59})(?![\w/-]|\.\w)",
    re.IGNORECASE,
)
_AVAILABILITY = re.compile(r"\b(?:in|out of)\s+$", re.IGNORECASE)


def _compact(value: str) -> str:
    return re.sub(r"[\s-]", "", value).upper()


def _resembles_vin(value: str) -> bool:
    # Keep a possible OCR error (O, I or Q) in the comparison. Do not
    # silently turn a damaged VIN into a stock number.
    return (
        bool(re.fullmatch(r"[A-Z0-9]{17}", value))
        and sum(c.isdigit() for c in value) >= 4
    )


@dataclass
class VehicleReferences:
    vins: set[str] = field(default_factory=set)
    stocks: set[str] = field(default_factory=set)
    endings: set[str] = field(default_factory=set)
    damaged: bool = False
    excerpts: list[str] = field(default_factory=list)
    positions: set[int] = field(default_factory=set)

    @property
    def vin_parts(self) -> set[str]:
        return self.endings | self.vins | {s for s in self.stocks if _resembles_vin(s)}

    @property
    def multiple(self) -> bool:
        return (
            len(self.vins) > 1 or len(self.stocks) > 1 or _inconsistent(self.vin_parts)
        )

    @property
    def references(self) -> list[str]:
        if self.multiple or self.damaged:
            return []
        return [*self.vins, *self.stocks]

    def conflicts(self, listing: str) -> bool:
        if self.multiple or self.damaged:
            return True
        if not listing or not (self.vins or self.stocks or self.endings):
            return False
        # A pasted listing may include printed labels and both identifiers.
        expected = find_references(listing)
        if expected.multiple or expected.damaged:
            return True
        if not expected.vins and not expected.stocks and not expected.endings:
            value = listing.strip().translate(_DASHES).removeprefix("#").strip()
            if _resembles_vin(_compact(value)):
                expected.vins.add(_compact(value))
            else:
                expected.stocks.add(value.upper())
        if expected.stocks and self.stocks and expected.stocks != self.stocks:
            return True
        return _inconsistent(expected.vin_parts | self.vin_parts)


def _inconsistent(parts: set[str]) -> bool:
    # A compatible suffix cannot confirm a match. Only use it to rule one out.
    longest = max(parts, key=len, default="")
    return any(not longest.endswith(part) for part in parts)


def find_references(original: str) -> VehicleReferences:
    # Each dash maps to a single code point. Preserve the original spelling
    # and positions for citations and for excluding ID fragments from prices.
    text = original.translate(_DASHES)
    result = VehicleReferences()

    def note(match: re.Match[str]) -> None:
        if len(result.excerpts) < 3:
            result.excerpts.append(original[match.start() : match.end()])

    for match in _VIN_END.finditer(text):
        # A full VIN may be split across groups. Don't treat the first
        # group after "VIN:" as the last characters of that same VIN.
        if match["short"] and _VIN_LABEL.match(text, match.start()):
            continue
        key = match["value"].upper()
        if sum(c.isdigit() for c in key) < 3:
            continue
        result.positions.update(range(match.start(), match.end()))
        if key not in result.endings:
            result.endings.add(key)
            note(match)

    for match in _VIN_LABEL.finditer(text):
        if match.start() in result.positions:
            continue
        key = _compact(match["value"])
        digits = sum(c.isdigit() for c in key)
        # A year in ordinary prose ("VIN only for 2026 models") can
        # accidentally complete a 17-character sequence across words.
        if digits < 4 or (
            digits == 4 and re.match(r"[A-Za-z]{3,}\s+[A-Za-z]{2,}", match["value"])
        ):
            continue
        result.positions.update(range(match.start("value"), match.end("value")))
        if not _VIN.fullmatch(key):
            result.damaged = True
            note(match)
        elif key not in result.vins:
            result.vins.add(key)
            note(match)

    for match in _STOCK.finditer(text):
        value = match["value"].upper()
        # Bare unit numbers also occur in addresses, option quantities and
        # ordinary prose about a model year. Only take a mixed stock code.
        if match["unit"] and not any(c.isalpha() for c in value):
            continue
        if not any(c.isdigit() for c in value) or (
            _AVAILABILITY.search(text[max(0, match.start() - 15) : match.start()])
            and match[0][: -len(value)].strip().lower() == "stock"
        ):
            continue
        result.positions.update(range(match.start("value"), match.end("value")))
        if value not in result.stocks:
            result.stocks.add(value)
            note(match)

    for match in _VIN.finditer(text):
        if match.start() in result.positions or not any(c.isdigit() for c in match[0]):
            continue
        key = match[0].upper()
        result.positions.update(range(match.start(), match.end()))
        if key not in result.vins:
            result.vins.add(key)
            note(match)
    return result
