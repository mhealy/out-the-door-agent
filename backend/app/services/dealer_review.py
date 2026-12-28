"""Recheck the selected seller and vehicle before preparing an unsent question."""

from app.domain.dealer_search import Ad, Filters, Review, SearchResult, feature_name

_IDENTITY = ("dealer", "year", "make", "model", "trim", "vin", "stock", "condition")

# Only known equipment names can enter a prepared question. No search text,
# seller condition notes, target amounts or other personal filters.
_QUESTIONS = (
    "heated seats",
    "heated front seats",
    "heated steering wheel",
    "ventilated seats",
    "AWD",
    "4WD",
    "sunroof",
    "third row",
    "Apple CarPlay",
    "Android Auto",
    "blind spot monitor",
    "adaptive cruise control",
    "towing package",
    "hybrid",
    "plug-in hybrid",
    "electric",
    "leather seats",
)


def _draft(ad: Ad, f: Filters) -> str:
    car = " ".join(str(x) for x in (ad.year, ad.make, ad.model, ad.trim) if x)
    ref = ", ".join(
        f"{label} {value}"
        for label, value in (("VIN", ad.vin), ("stock", ad.stock))
        if value
    )
    parts = [
        f"Hello {ad.dealer},",
        f"Is the {car} ({ref}) still available at your location?",
    ]
    requirements = {feature_name(x) for x in f.required + f.avoided}
    if options := [opt for opt in _QUESTIONS if feature_name(opt) in requirements]:
        parts.append(
            "Could you confirm whether this exact car has each of these options? "
            + ", ".join(options)
            + "."
        )
    if f.condition == "cpo":
        parts.append("Please confirm certification and include the warranty details.")
    if f.max_mileage is not None:
        parts.append("What is the current odometer reading?")
    parts.extend(
        [
            (
                "Please send an itemized, written out-the-door total without a trade-in, "
                "dealer financing or conditional rebates. Include the selling price, all required "
                "accessories, dealer fees, taxes, title and registration."
            ),
            "Please confirm the VIN, any price conditions and how long the offer is valid.",
            "Thank you!",
        ]
    )
    return "\n\n".join(parts)


def recheck(previous: Ad, f: Filters, result: SearchResult) -> Review:
    now = result.observed_at
    if result.status != "ok":
        return Review(state=result.status, observed_at=now)
    if not result.can_save and result.source != "sample":
        return Review(state="display_only", observed_at=now)

    matches = [
        row
        for row in result.results.rows
        if row.ad.listing_id == previous.listing_id
        and row.ad.dealer_id == previous.dealer_id
    ]
    if not matches:
        return Review(state="not_found", observed_at=now)
    if len(matches) != 1:
        return Review(state="blocked", observed_at=now)
    row = matches[0]
    current = row.ad
    if any(getattr(previous, key) != getattr(current, key) for key in _IDENTITY):
        return Review(state="replaced", observed_at=now)
    if current.availability in ("sold", "removed"):
        return Review(state="removed", observed_at=now)
    if not row.reviewable:
        return Review(state="blocked", observed_at=now, candidate=row)
    if previous != current:
        return Review(state="changed", observed_at=now, candidate=row)
    return Review(
        state="ready",
        observed_at=now,
        candidate=row,
        can_save=result.can_save,
        draft=_draft(current, f),
    )
