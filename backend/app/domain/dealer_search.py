"""A dealer advertisement is never a buyer's reviewed quote."""

import re
from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal, Self
from urllib.parse import urlsplit

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    ValidationInfo,
    field_validator,
    model_validator,
)

from app.domain.buyer import Price

Source = Literal["sample", "dealer", "autodev"]
Group = Literal["match", "check", "outside"]
PriceBasis = Literal["ad", "otd"]
Equipment = Literal["listed", "absent", "unknown"]
ReferenceFit = Literal["exact", "unreported", "different"]
Status = Literal[
    "ok",
    "partial",
    "disabled",
    "unavailable",
    "rate_limited",
    "quota",
    "invalid",
    "access",
    "unsupported_area",
]
Zip = Annotated[str, StringConstraints(pattern=r"^[0-9]{5}$")]
Year = Annotated[int, Field(strict=True, ge=1900, le=2100)]
Mileage = Annotated[int, Field(strict=True, ge=0, le=9_999_999)]
VIN_PATTERN = r"^[A-HJ-NPR-Z0-9]{17}$"
Vin = Annotated[str, StringConstraints(pattern=VIN_PATTERN)]


def _plain(value: str) -> str:
    # Dealer labels can appear in drafts. Reject control and direction changes.
    if not value.isprintable() or value.strip().casefold() in {
        "",
        "unknown",
        "n/a",
        "tbd",
        "--",
        "null",
    }:
        raise ValueError("Use printable text.")
    return " ".join(value.split())


def _dealer_link(value: str) -> str:
    parts = urlsplit(value)
    if (
        parts.scheme != "https"
        or not parts.hostname
        or parts.username is not None
        or parts.password is not None
        or parts.port not in (None, 443)
        or "\\" in value
        or any(c.isspace() for c in value)
        or not value.isprintable()
    ):
        raise ValueError("Use an HTTPS vehicle page without credentials.")
    return value


Stock = Annotated[
    str,
    StringConstraints(pattern=r"^[A-Za-z0-9][A-Za-z0-9./_-]{0,39}$"),
    AfterValidator(_plain),
]
Name = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=60),
    AfterValidator(_plain),
]
Identifier = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=160),
    AfterValidator(_plain),
]
SourceLink = Annotated[str, Field(max_length=2048), AfterValidator(_dealer_link)]


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class VehicleChoice(Model):
    """Keep each choice intact. A year and trim pair must match the same choice."""

    make: Name | None = None
    model: Name | None = None
    trim: Name | None = None
    min_year: Year | None = None
    max_year: Year | None = None

    @model_validator(mode="after")
    def check_range(self) -> Self:
        if self.min_year and self.max_year and self.min_year > self.max_year:
            raise ValueError("The first model year must be at or before the last.")
        if not any(self.model_dump().values()):
            raise ValueError(
                "Choose at least one vehicle detail or remove this choice."
            )
        return self


# Only known labels may be suggested to a buyer or enter a prepared question.
# Keep similar options separate. A towing package need not include a hitch.
EQUIPMENT = (
    "Heated seats",
    "AWD",
    "Sunroof",
    "Third row",
    "Hybrid",
    "Electric",
    "Apple CarPlay",
    "Blind spot monitor",
    "Android Auto",
    "Adaptive cruise control",
    "Heated steering wheel",
    "Ventilated seats",
    "4WD",
    "Towing package",
    "Leather seats",
    "Heated front seats",
    "Plug-in hybrid",
    "Tow hitch",
    "Parking sensors",
    "Wireless Apple CarPlay",
    "Power liftgate",
    "Panoramic roof",
    "Remote start",
    "Roof rails",
    "Captain's chairs",
    "Bench seat",
    "Heat pump",
)

_FEATURE_WORDS = re.compile(r"[^\W_]+")
_FEATURE_NAMES = {
    "all wheel drive": "awd",
    "four wheel drive": "4wd",
    "4x4": "4wd",
    "carplay": "apple carplay",
    "3rd row": "third row",
    "third row seats": "third row",
    "third row seating": "third row",
    "front heated seats": "heated front seats",
}


def feature_name(text: str) -> str:
    key = " ".join(_FEATURE_WORDS.findall(text.casefold()))
    if not key:
        raise ValueError("Use a feature name.")
    return _FEATURE_NAMES.get(key, key)


class Filters(Model):
    zip_code: Zip
    radius: int = Field(strict=True, ge=1, le=500)
    under_radius: bool = Field(default=False, strict=True)
    choices: list[VehicleChoice] = Field(default_factory=list, max_length=3)
    condition: Literal["any", "new", "used", "cpo"] = "any"
    max_mileage: Mileage | None = None
    body: Name | None = None
    price_limit: Price | None = None
    price_basis: PriceBasis = "ad"
    under_price: bool = Field(default=False, strict=True)
    required: list[Name] = Field(default_factory=list, max_length=10)
    avoided: list[Name] = Field(default_factory=list, max_length=10)
    preferred: list[Name] = Field(default_factory=list, max_length=10)
    exterior: Name | None = None
    avoid_interior: Name | None = None
    reference: Stock | None = None
    reference_kind: Literal["auto", "stock", "vin"] = "auto"

    @property
    def wants_vin(self) -> bool:
        return self.reference_kind == "vin" or (
            self.reference_kind == "auto"
            and bool(re.fullmatch(VIN_PATTERN, (self.reference or "").upper()))
        )

    @model_validator(mode="after")
    def check_choices(self) -> Self:
        if not self.reference and self.reference_kind != "auto":
            raise ValueError("Supply the reference to check.")
        if self.wants_vin and not re.fullmatch(
            VIN_PATTERN, (self.reference or "").upper()
        ):
            raise ValueError("Supply a complete VIN.")
        selected = self.required + self.avoided + self.preferred
        if len({feature_name(x) for x in selected}) != len(selected):
            raise ValueError("Choose one priority for each feature.")
        return self


class Lookup(Model):
    """The allowlist of inputs that can reach a listing provider."""

    zip_code: Zip
    radius: int
    make: Name | None = None
    model: Name | None = None
    condition: Literal["new", "used", "cpo", "any"] = "any"
    pages: int = Field(default=1, ge=1, le=3)


class Search(Model):
    source: Source
    filters: Filters
    pages: int = Field(default=1, strict=True, ge=1, le=3)
    allow_external: bool = Field(default=False, strict=True)

    def lookup(self) -> Lookup:
        f = self.filters
        makes = {choice.make for choice in f.choices}
        models = {choice.model for choice in f.choices}
        return Lookup(
            zip_code=f.zip_code,
            radius=f.radius,
            make=makes.pop() if len(makes) == 1 else None,
            model=models.pop() if len(models) == 1 else None,
            condition=f.condition,
            pages=self.pages,
        )


class Ad(Model):
    listing_id: Identifier
    dealer_id: Identifier | None = None
    dealer: (
        Annotated[
            str, StringConstraints(min_length=1, max_length=120), AfterValidator(_plain)
        ]
        | None
    ) = None
    city: Name | None = None
    state: Annotated[str, StringConstraints(pattern=r"^[A-Z]{2}$")] | None = None
    dealer_zip: Zip | None = None
    vin: Vin | None = None
    stock: Stock | None = None
    year: Year | None = None
    make: Name | None = None
    model: Name | None = None
    trim: Name | None = None
    body: Name | None = None
    condition: Literal["new", "used"] | None = None
    certified: bool | None = Field(default=None, strict=True)
    mileage: Mileage | None = None
    exterior: Name | None = None
    interior: Name | None = None
    features: list[Name] = Field(default_factory=list, max_length=64)
    absent_features: list[Name] = Field(
        default_factory=list, max_length=64, validate_default=True
    )
    price: Price | None = None
    price_terms: Literal["unknown", "conditional", "unconditional"] = "unknown"
    price_note: (
        Annotated[str, StringConstraints(max_length=300), AfterValidator(_plain)] | None
    ) = None
    msrp: Price | None = None
    distance_miles: float | None = Field(default=None, ge=0, le=15_000)
    distance_basis: Literal["sample", "zip", "location"] | None = None
    availability: Literal["listed", "sold", "removed", "in_transit", "unknown"] = (
        "unknown"
    )
    updated_at: AwareDatetime | None = None
    url: SourceLink | None = None

    @field_validator("absent_features")
    @classmethod
    def check_equipment(cls, absent: list[str], info: ValidationInfo) -> list[str]:
        # Validate both lists at intake, even if only features was supplied.
        # A model-level check would repeat for each enclosing result model.
        present = set(map(feature_name, info.data.get("features", [])))
        if present & set(map(feature_name, absent)):
            raise ValueError("Conflicting equipment evidence.")
        return absent

    @model_validator(mode="after")
    def check_evidence(self) -> Self:
        if self.condition == "new" and self.certified:
            raise ValueError("A new vehicle cannot be certified pre-owned.")
        if (self.distance_basis is None) != (self.distance_miles is None):
            raise ValueError("A distance needs its source.")
        if self.price_terms == "unconditional" and self.price_note:
            raise ValueError("A price with qualifications cannot be unconditional.")
        return self


class InventoryPage(Model):
    """Provider coverage travels with its rows, even for an empty page."""

    status: Status
    observed_at: datetime
    ads: list[Ad] = Field(default_factory=list)
    total: int | None = None
    pages: int = 0
    skipped: int = 0
    interrupted: Status | None = None


class Candidate(Model):
    ad: Ad
    reference_fit: ReferenceFit | None = None
    group: Group
    confirmed: list[str]
    missing: list[str]
    conflicts: list[str]
    preferences: list[str]
    equipment: dict[Name, Equipment] = Field(default_factory=dict)
    reviewable: bool
    shared_vin: bool = False
    conflicting_ads: bool = False
    example_total: Decimal | None = None


class Alternative(Model):
    """Outcome of a single change, over the same set of ads."""

    kind: Literal["radius", "prefer", "year"]
    value: int | Name
    matches: int
    checks: int
    example: int | None
    example_group: Literal["match", "check"] | None


class Variant(Model):
    year: Year
    trim: Name
    matches: int
    checks: int


class ModelGroup(Model):
    make: Name
    model: Name
    matches: int
    checks: int
    variants: int
    options: list[Variant]


class Catalog(Model):
    models: int
    unnamed: int
    items: list[ModelGroup]


class EquipmentCount(Model):
    name: Name
    listed: int
    absent: int
    unknown: int


class ReferenceSummary(Model):
    kind: Literal["stock", "vin"]
    counts: dict[Group, int]
    sellers: int
    inactive: int
    unreported: int


class ResultSummary(Model):
    counts: dict[Group, int]
    repeated: int
    distinct_vins: int
    extend_to: int | None = None
    extend_count: int = 0
    alternatives: list[Alternative] = Field(default_factory=list)
    catalog: Catalog | None = None
    reference: ReferenceSummary | None = None
    coverage: list[EquipmentCount] = Field(default_factory=list)


class Results(ResultSummary):
    rows: list[Candidate]


class BudgetDecision(Model):
    """Only the fields affected by interpreting the same limit differently."""

    slot: int = Field(ge=0)
    group: Group
    confirmed: list[str]
    missing: list[str]
    conflicts: list[str]
    reviewable: bool


class AlternateBudget(ResultSummary):
    basis: PriceBasis
    rows: list[BudgetDecision]


class CallBudget(Model):
    limit: int
    remaining: int


class Sources(Model):
    dealer: bool
    dealer_save: bool
    autodev: bool
    autodev_budget: CallBudget | None = None
    practice_zip: Zip


Revision = Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{64}$")]
Section = Group | Literal["leads", "all", "exact"]
Order = Literal["best", "nearest", "price", "mileage", "recent"]


class DealerBrowse(Model):
    """A window within an existing dealer snapshot, never a supplier lookup."""

    filters: Filters
    revision: Revision
    section: Section
    order: Order
    page: int = Field(strict=True, ge=1, le=84)  # 5,000 rows in groups of 60.


class DealerPage(Model):
    state: Literal["ok", "changed", "unavailable", "invalid"]
    revision: Revision | None = None
    section: Section | None = None
    order: Order | None = None
    page: int | None = None
    total: int = 0
    rows: list[Candidate] = Field(default_factory=list, max_length=60)


class SearchResult(Model):
    source: Source
    status: Status
    interrupted: Status | None
    observed_at: AwareDatetime
    total: int | None
    pages: int
    skipped: int
    can_save: bool
    results: Results
    alternate: AlternateBudget | None = None
    revision: Revision | None = None


class Recheck(Model):
    search: Search
    previous: Ad


class Review(Model):
    state: (
        Status
        | Literal[
            "display_only",
            "not_found",
            "removed",
            "replaced",
            "blocked",
            "changed",
            "ready",
        ]
    )
    observed_at: AwareDatetime
    can_save: bool = False
    candidate: Candidate | None = None
    draft: str | None = None
