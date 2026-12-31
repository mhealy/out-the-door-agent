import re
from decimal import Decimal

from app.domain.criteria import VehicleSearchCriteria, price_label
from app.domain.vehicle import UnverifiedCandidate, VehicleListing


def _clean(value: str | None) -> str:
    return " ".join((value or "").casefold().split())


def _normalized(values: list[str]) -> set[str]:
    return {_clean(value) for value in values if value.strip()}


_UNKNOWN = {
    "",
    "unknown",
    "n a",
    "n/a",
    "--",
    "not available",
    "not stated",
    "not specified",
    "unspecified",
    "tbd",
}


def _color_words(value: str | None) -> str:
    # "Red" matches "Red/Black" but not "Textured Black" or "Redwood".
    words = re.findall(r"[^\W_]+", _clean(value))
    name = " ".join("gray" if word == "grey" else word for word in words)
    return "" if name in _UNKNOWN else name


def _has_color(description: str, colors: list[str]) -> bool:
    return any(
        f" {name} " in f" {description} "
        for color in colors
        if (name := _color_words(color))
    )


def _questions(
    criteria: VehicleSearchCriteria, listing: VehicleListing
) -> list[str] | None:
    """Return None for a conflict, [] for a match, otherwise the gaps to verify.

    A known conflict excludes the car even if another field is missing.
    """
    if listing.make.casefold() != criteria.make.casefold():
        return None
    if listing.model.casefold() != criteria.model.casefold():
        return None
    if criteria.condition != "either" and listing.condition != criteria.condition:
        return None
    if criteria.years and listing.year not in criteria.years:
        return None

    questions: list[str] = []
    if all(_clean(value) in _UNKNOWN for value in (listing.vin, listing.stock_number)):
        questions.append("Ask for the VIN or stock number to identify this car.")
    if criteria.trims:
        trim = _clean(listing.trim)
        if trim in _UNKNOWN:
            questions.append("Confirm the trim.")
        elif trim not in _normalized(criteria.trims):
            return None

    radius = criteria.max_distance_miles
    strict_radius = "distance" in criteria.strict_limits
    if listing.distance_miles is None:
        bound = "less than" if strict_radius else "within"
        questions.append(f"Confirm the dealer is {bound} {radius} miles away.")
    elif listing.distance_miles > radius or (
        strict_radius and listing.distance_miles == radius
    ):
        return None

    if criteria.max_advertised_price is not None:
        if not listing.advertised_price:
            questions.append("Ask for the advertised price.")
        elif listing.advertised_price > criteria.max_advertised_price or (
            "advertised" in criteria.strict_limits
            and listing.advertised_price == criteria.max_advertised_price
        ):
            return None
    if criteria.max_otd_price is not None:
        cap = price_label(criteria.max_otd_price)
        bound = "under" if "otd" in criteria.strict_limits else "at or below"
        questions.append(f"Ask for a written out-the-door total {bound} {cap}.")

    present = _normalized(listing.features)
    absent = _normalized(listing.absent_features)
    for feature in criteria.required_features:
        key = _clean(feature)
        if key in absent:
            return None
        if key not in present:
            questions.append(f"Confirm the car includes {feature}.")
    for feature in criteria.excluded_features:
        key = _clean(feature)
        if key in present:
            return None
        if key not in absent:
            questions.append(f"Confirm the car has no {feature}.")

    for side, color, excluded in (
        ("exterior", listing.exterior_color, criteria.excluded_exterior_colors),
        ("interior", listing.interior_color, criteria.excluded_interior_colors),
    ):
        words = _color_words(color)
        if _has_color(words, excluded):
            return None
        if excluded and not words:
            questions.append(f"Confirm the {side} color.")
    return questions


def screen_candidates(
    criteria: VehicleSearchCriteria, listings: list[VehicleListing]
) -> tuple[list[VehicleListing], list[UnverifiedCandidate]]:
    qualified: list[VehicleListing] = []
    pending: list[UnverifiedCandidate] = []
    for car in listings:
        questions = _questions(criteria, car)
        if questions is None:
            continue
        if questions:
            pending.append(UnverifiedCandidate(listing=car, questions=questions))
        else:
            qualified.append(car)
    return qualified, pending


def filter_candidates(
    criteria: VehicleSearchCriteria, listings: list[VehicleListing]
) -> list[VehicleListing]:
    return screen_candidates(criteria, listings)[0]


def shortlist_candidates(
    criteria: VehicleSearchCriteria,
    listings: list[VehicleListing],
    limit: int = 5,
) -> list[VehicleListing]:
    def key(item: VehicleListing) -> tuple[int, Decimal, float, str]:
        preference_misses = sum(
            1
            for color, preferred in (
                (item.exterior_color, criteria.preferred_exterior_colors),
                (item.interior_color, criteria.preferred_interior_colors),
            )
            if preferred and not _has_color(_color_words(color), preferred)
        )
        return (
            preference_misses,
            item.advertised_price or Decimal("Infinity"),
            item.distance_miles if item.distance_miles is not None else float("inf"),
            item.id,
        )

    return sorted(listings, key=key)[:limit]
