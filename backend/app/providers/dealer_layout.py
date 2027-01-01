"""Explicit dealer column and code translations for a trusted local operator."""

import json
import re
from pathlib import Path
from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.domain.dealer_search import Ad

COLUMNS = tuple(
    key for key in Ad.model_fields if key not in {"distance_miles", "distance_basis"}
)
MISSING = {"", "unknown", "n/a", "not available", "--", "null", "tbd"}
_CODES = {
    "availability": {"listed", "in_transit", "removed", "sold", "unknown"},
    "condition": {"new", "used", "unknown"},
    "certified": {"true", "false", "unknown"},
    "price_terms": {"conditional", "unconditional", "unknown"},
}
_NUMBER = r"([0-9]{1,8}|[0-9]{1,3}(?:,[0-9]{3}){1,2})"
_MAX_LAYOUT = 64 * 1024


class DealerLayout(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    columns: dict[str, str]
    dealer: dict[str, str] = Field(default_factory=dict)
    values: dict[str, dict[str, str]] = Field(default_factory=dict)
    feature_separator: Literal["|", ";", ","] = "|"

    @model_validator(mode="after")
    def validate_layout(self) -> Self:
        fields = self.columns
        if (
            "listing_id" not in fields
            or set(fields).difference(COLUMNS)
            or any(
                not name.strip() or not name.isprintable() for name in fields.values()
            )
            or len(set(fields.values())) != len(fields)
            or set(self.dealer).intersection(fields)
            or set(self.dealer).difference(
                {"dealer", "dealer_id", "city", "state", "dealer_zip"}
            )
        ):
            raise ValueError("Use distinct columns and only fixed seller details.")
        # Never map an absent input to a positive assertion. Only named,
        # case-sensitive partner codes may be recoded.
        for key, entries in self.values.items():
            if key not in fields or key not in _CODES or not entries:
                raise ValueError("Unexpected value mapping.")
            for raw, output in entries.items():
                if (
                    raw != raw.strip()
                    or raw.casefold() in MISSING
                    or not raw.isprintable()
                    or output not in _CODES[key]
                ):
                    raise ValueError("Invalid code.")
        return self

    def map_row(self, row: dict[str, str]) -> dict[str, str]:
        selected = dict(self.dealer)
        for key, name in self.columns.items():
            value = row[name].strip()
            if value.casefold() in MISSING:
                continue
            if key in self.values:
                if value not in self.values[key]:
                    raise ValueError("Unrecognized code.")
                value = self.values[key][value]
            elif key in ("features", "absent_features"):
                if self.feature_separator != "|" and "|" in value:
                    raise ValueError("Ambiguous feature separator.")
                value = value.replace(self.feature_separator, "|")
            elif key in ("price", "msrp"):
                match = re.fullmatch(
                    r"\$?" + _NUMBER + r"(\.[0-9]{1,2})?(?: USD)?", value
                )
                if not match:
                    raise ValueError("Invalid dollar amount.")
                value = match[1].replace(",", "") + (match[2] or "")
            elif key == "mileage":
                match = re.fullmatch(_NUMBER + r"(?: mi)?", value)
                if not match:
                    raise ValueError("Invalid odometer.")
                value = match[1].replace(",", "")
            selected[key] = value
        return selected


def _distinct(pairs: list[tuple[str, object]]) -> dict:
    result = dict(pairs)
    if len(pairs) != len(result):
        raise ValueError("Repeated key.")
    return result


def read_config(path: Path) -> object:
    """Local operator configuration with bounded size and distinct keys."""
    if not path.is_file():
        raise ValueError("No configuration file.")
    with path.open("rb") as stream:
        data = stream.read(_MAX_LAYOUT + 1)
    if len(data) > _MAX_LAYOUT:
        raise ValueError("Configuration too large.")
    return json.loads(data.decode("utf-8-sig"), object_pairs_hook=_distinct)


def read_layout(path: Path) -> DealerLayout:
    return DealerLayout.model_validate(read_config(path))
