"""Inputs and read models for the buyer's private, browser-owned shopping file."""

import re
from datetime import date
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StrictBool,
    model_validator,
)

from app.domain.registration import RegistrationState


class BuyerModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


def _check_money(value: object) -> Decimal:
    # Wire amounts are decimal strings. Reject floating point, exponents, NaN and
    # excess precision rather than rounding a dealer's written number.
    if isinstance(value, Decimal) and value.is_finite():
        return value
    if not isinstance(value, str) or not re.fullmatch(
        r"[0-9]{1,8}(?:\.[0-9]{1,2})?", value
    ):
        raise ValueError("Use a dollar amount with at most two decimal places.")
    return Decimal(value)


Money = Annotated[
    Decimal,
    Field(ge=0, lt=100_000_000, decimal_places=2),
    BeforeValidator(_check_money, json_schema_input_type=str),
]
Price = Annotated[Money, Field(gt=0)]
Identifier = Annotated[str, Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")]
ChargeKind = Literal["dealer", "government", "addon", "optional", "credit", "unknown"]
Status = Literal["listing", "incomplete", "conditional", "mismatch", "expired", "ready"]
Terms = Literal["cash", "finance", "trade", "other", "unknown"]
Addons = Literal["none", "listed", "unknown"]


class Charge(BuyerModel):
    kind: ChargeKind
    name: str = Field(min_length=1, max_length=120)
    amount: Money | None = None


class Quote(BuyerModel):
    """The price after included incentives. Only *additional* credits are subtracted."""

    selling_price: Price | None = None
    claimed_otd: Price | None = None
    charges: list[Charge] = Field(default_factory=list, max_length=32)
    addons: Addons = "unknown"
    terms: Terms = "unknown"
    expires_on: date | None = None
    source: str = Field(default="", max_length=20_000)
    reviewed: StrictBool = False


class Offer(BuyerModel):
    id: Identifier
    reference: str = Field(default="", max_length=60)
    advertised_price: Price | None = None
    quote: Quote | None = None
    dealer_option: Quote | None = None

    @model_validator(mode="after")
    def separate_prices(self) -> "Offer":
        if self.dealer_option is not None and (
            not self.quote
            or not self.quote.claimed_otd
            or not self.dealer_option.claimed_otd
        ):
            raise ValueError("A lender comparison needs two written totals.")
        return self


class TaxPlaceMatch(BuyerModel):
    """The buyer's area matches a name in this source at this code-point offset."""

    id: Identifier
    dealer: StrictBool = False
    start: int = Field(ge=0, lt=20_000, strict=True)


class CompareRequest(BuyerModel):
    offers: list[Offer] = Field(max_length=25)
    # A shopping purchase cannot substitute a reviewed transcription for
    # written terms. Standalone manual comparisons keep their review policy.
    require_source: StrictBool = False
    # Only the buyer's registration area can support a state-specific claim.
    # Omission means unknown, including ZIP areas crossing a state boundary.
    registration_state: RegistrationState | None = None
    tax_place_matches: list[TaxPlaceMatch] = Field(default_factory=list, max_length=100)
    budget: Price | None = None
    # The browser can spot likely revisions using private dealer and vehicle
    # names. Send just the affected quote IDs, never the names themselves.
    possible_revisions: list[Identifier] = Field(default_factory=list, max_length=25)

    @model_validator(mode="after")
    def distinct_offers(self) -> "CompareRequest":
        if len({item.id for item in self.offers}) != len(self.offers):
            raise ValueError("Offer identifiers must be unique.")
        revisions = set(self.possible_revisions)
        quoted = {item.id for item in self.offers if item.quote}
        if (
            len(revisions) == 1
            or len(revisions) != len(self.possible_revisions)
            or not revisions <= quoted
        ):
            raise ValueError("Possible revisions must be distinct current quote IDs.")
        options = {item.id for item in self.offers if item.dealer_option}
        positions = set()
        for entry in self.tax_place_matches:
            key = (entry.id, entry.dealer, entry.start)
            if (
                entry.id not in (options if entry.dealer else quoted)
                or key in positions
            ):
                raise ValueError(
                    "Tax references must point to distinct places in current quotes."
                )
            positions.add(key)
        return self


CostTopic = Literal[
    "tax",
    "delivery",
    "added_charge",
    "trade_basis",
    "recurring",
    "percentage",
    "deposit_basis",
    "inspection",
    "membership",
    "loyalty",
    "film",
    "private_offer",
    "optional_products",
    "waiver",
    "prior_price",
    "quote_source",
    "linked_price",
    "lender",
]


class Issue(BuyerModel):
    code: str
    input: Literal["expires_on"] | None = None
    detail: str
    request: str | None = None
    excerpts: list[str] = Field(default_factory=list, max_length=3)
    topic: CostTopic | None = None


class Subtotals(BuyerModel):
    dealer: Decimal | None = None
    government: Decimal | None = None
    addon: Decimal | None = None
    optional: Decimal | None = None
    credit: Decimal | None = None


class AmountLocation(BuyerModel):
    """The start is a Unicode code point offset in the trimmed quote source."""

    start: int = Field(ge=0, lt=20_000)
    labeled: bool


class PaymentPitch(BuyerModel):
    """Illustration for one explicitly stated series of equal payments."""

    evidence: str = Field(min_length=1, max_length=220)
    monthly: Price
    months: int = Field(ge=1, le=120)
    scheduled: Decimal
    down: Money | None = None
    with_down: Decimal | None = None


LenderBlock = Literal[
    "duplicate", "identity", "expiry", "scope", "terms", "costs", "source", "math"
]


class LoanRate(BuyerModel):
    evidence: str = Field(min_length=1, max_length=80)
    percent: str = Field(pattern=r"^\d{1,2}(?:\.\d{1,3})?$")
    months: int = Field(ge=1, le=120)


class LenderComparison(BuyerModel):
    """Only the two hypothetical loan amounts. No rank, budget or visit eligibility."""

    reason: LenderBlock | None
    dealer_price: Price | None
    outside_price: Price | None
    dealer_valid_through: date | None
    dealer_issues: list[Issue]
    rate: LoanRate | None


class WrittenLine(BuyerModel):
    number: int = Field(ge=1, le=20_000)
    text: str = Field(min_length=1, max_length=200)
    token: str = Field(min_length=1, max_length=30)
    amount: Money
    kind: Literal["price", "charge", "credit", "total", "list", "discount", "subtotal"]


class WrittenLines(BuyerModel):
    """Arithmetic on the dealer's displayed rows only. Never a comparable total."""

    lines: list[WrittenLine] = Field(min_length=3, max_length=34)
    printed: Price
    sum: Price
    difference: Decimal


class CheckedOffer(BuyerModel):
    id: str
    status: Status
    effective_terms: Terms = "unknown"
    restrictions: list[Terms] = Field(default_factory=list)
    valid_through: date | None = None
    rank: int | None = None
    calculated_total: Decimal | None = None
    written_lines: WrittenLines | None = None
    difference: Decimal | None = None
    delta_from_listing: Decimal | None = None
    budget_remaining: Decimal | None = None
    finance_price: Decimal | None = None
    finance_review: bool = False
    lender_comparison: LenderComparison | None = None
    payment_pitch: PaymentPitch | None = None
    deposit_request: str | None = None
    subtotals: Subtotals = Field(default_factory=Subtotals)
    issues: list[Issue] = Field(default_factory=list)
    evidence: dict[str, str] = Field(default_factory=dict)
    evidence_locations: dict[str, AmountLocation] = Field(default_factory=dict)


class Comparison(BuyerModel):
    results: list[CheckedOffer]
    best_ids: list[str]
    savings: Decimal | None
    as_of: date


class ExampleListing(BuyerModel):
    dealer: str
    vehicle: str
    color: str
    miles_away: float | None
    offer: Offer


class Example(BuyerModel):
    name: str
    location: str
    budget: Decimal
    listings: list[ExampleListing]


class ReadRequest(BuyerModel):
    text: str = Field(min_length=1, max_length=20_000)
    mode: Literal["local", "openai"]
    keep_supported_fields: StrictBool = False


MoneyField = Literal[
    "selling_price", "claimed_otd", "dealer_fees", "government_fees", "addons"
]


class SuggestedQuote(BuyerModel):
    quote: Quote
    omitted_fields: list[MoneyField] = Field(default_factory=list, max_length=5)
    advertised_price: Price | None = None
    fine_print: list[str] = Field(default_factory=list)
    restrictions: list[Terms] = Field(default_factory=list)
    reference: str = ""
    references: list[str] = Field(default_factory=list, max_length=2)
    notes: list[str] = Field(default_factory=list)
    evidence: dict[str, str] = Field(default_factory=dict)
