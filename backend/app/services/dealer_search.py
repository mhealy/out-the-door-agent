"""Screen ads using explicit evidence. No price assumptions or fuzzy fallback."""

from collections import Counter, defaultdict
from datetime import datetime, timedelta
from decimal import Decimal
from math import ceil, floor
from typing import Literal

from app.domain.criteria import price_label
from app.domain.dealer_search import (
    EQUIPMENT,
    Ad,
    AlternateBudget,
    Alternative,
    BudgetDecision,
    Candidate,
    Equipment,
    EquipmentCount,
    Filters,
    Group,
    PriceBasis,
    ReferenceFit,
    ReferenceSummary,
    Results,
    VehicleChoice,
    feature_name,
)
from app.services.inventory import _color_words, _has_color
from app.services.model_browser import model_groups

FRESH_FOR = timedelta(hours=48)
GROUPS: tuple[Group, ...] = ("match", "check", "outside")
DISPLAY_LIMIT = 60  # Per group. Count everything, including ads beyond the display cap.


def _years(first: int | None, last: int | None) -> str:
    if first and last:
        return str(first) if first == last else f"{first}–{last}"
    return f"{first} or newer" if first else f"{last} or older"


def _choice_evidence(ad: Ad, choice: VehicleChoice) -> tuple[list[str], list[str]]:
    gaps: list[str] = []
    differences: list[str] = []
    first, last = choice.min_year, choice.max_year
    if not ad.year and (first or last):
        gaps.append("year")
    elif ad.year and not (first or 0) <= ad.year <= (last or 2100):
        differences.append("model year " + _years(first, last))
    for field in ("make", "model", "trim"):
        expected = getattr(choice, field)
        actual = getattr(ad, field)
        if expected and not actual:
            gaps.append(field)
        elif expected and actual.casefold() != expected.casefold():
            differences.append(f"{field} {expected}")
    return gaps, differences


def _join(items: list[str]) -> str:
    if len(items) < 3:
        return " and ".join(items)
    return ", ".join(items[:-1]) + ", and " + items[-1]


def _vehicle(ad: Ad, choices: list[VehicleChoice]) -> tuple[list[str], list[str]]:
    if not choices:
        return [], []
    # Keep each alternative intact in the explanation as well as the test.
    # A previous model year can only help when the other requirements agree.
    unresolved: dict[str, int] = {}
    conflicts = []
    for number, choice in enumerate(choices, 1):
        gaps, differences = _choice_evidence(ad, choice)
        if differences:
            prefix = (
                "You asked for" if len(choices) == 1 else f"Choice {number} requires"
            )
            conflicts.append(f"{prefix} {_join(differences)}.")
        elif gaps:
            unresolved.setdefault(_join(gaps), number)
        else:
            return [], []
    if unresolved:
        needed = (
            next(iter(unresolved))
            if len(unresolved) == 1
            else " or ".join(
                f"{fields} for choice {i}" for fields, i in unresolved.items()
            )
        )
        return [f"Confirm {needed}."], []
    return [], [" ".join(conflicts)]


def _distance_limit(ad: Ad, f: Filters) -> bool:
    distance = ad.distance_miles
    return distance is not None and (
        distance > f.radius or (f.under_radius and distance == f.radius)
    )


def freshness(ad: Ad, now: datetime) -> Literal["unknown", "fresh", "stale"]:
    if not ad.updated_at or ad.updated_at > now:
        return "unknown"
    return "fresh" if now - FRESH_FOR < ad.updated_at else "stale"


def evaluate(
    ad: Ad,
    f: Filters,
    now: datetime,
    *,
    example_total: Decimal | None = None,
    conflicting_ads: bool = False,
    shared_vin: bool = False,
) -> Candidate:
    missing, conflicts = _vehicle(ad, f.choices)
    confirmed: list[str] = []
    if not missing and not conflicts and f.choices:
        confirmed.append("Vehicle choice")
    identifiable = bool(ad.dealer and ad.dealer_id and (ad.vin or ad.stock))
    if not ad.dealer or not ad.dealer_id:
        missing.append("Confirm the selling dealership.")
    if not ad.stock and not ad.vin:
        missing.append("Ask for the VIN or stock number.")
    if not (ad.make and ad.model and ad.year):
        missing.append("Check the full vehicle description.")
    if conflicting_ads:
        missing.append("Conflicting ads from this seller. Check the unit and terms.")
    reference_fit: ReferenceFit | None = None
    if f.reference:
        ref, name = (ad.vin, "VIN") if f.wants_vin else (ad.stock, "stock number")
        if not ref:
            reference_fit = "unreported"
            missing.append(f"Confirm the requested {name}.")
            identifiable = False
        elif f.reference.upper() == ref.upper():
            reference_fit = "exact"
            confirmed.append("Exact reference")
        else:
            reference_fit = "different"
            conflicts.append(f"Different {name}.")

    if ad.availability in ("sold", "removed"):
        conflicts.append(
            "Reported sold." if ad.availability == "sold" else "Listing removed."
        )

    if f.condition != "any":
        desired = "used" if f.condition == "cpo" else f.condition
        if ad.condition and ad.condition != desired:
            conflicts.append("Different vehicle condition.")
        elif f.condition == "cpo" and ad.certified is False:
            conflicts.append("Not certified pre-owned.")
        elif f.condition == "cpo" and not ad.certified:
            missing.append("Ask for proof of certification.")
        elif not ad.condition and not (f.condition == "cpo" and ad.certified):
            missing.append("Confirm whether this car is new or used.")
        else:
            confirmed.append(
                "Certified pre-owned" if f.condition == "cpo" else desired.title()
            )
    if f.body:
        if not ad.body:
            missing.append("Confirm the body style.")
        elif ad.body.casefold() != f.body.casefold():
            conflicts.append("Different body style.")
        else:
            confirmed.append(f.body)
    if f.max_mileage is not None:
        if ad.mileage is None:
            missing.append("Ask for the odometer reading.")
        elif ad.mileage > f.max_mileage:
            conflicts.append(
                f"{ad.mileage - f.max_mileage:,} miles over the odometer limit."
            )
        else:
            confirmed.append("Mileage in range")

    if ad.distance_miles is None:
        missing.append("Confirm the dealer location and distance.")
    elif _distance_limit(ad, f):
        bound = "under" if f.under_radius else "within"
        conflicts.append(f"Outside the search area ({bound} {f.radius} mi).")
    else:
        confirmed.append("Within radius")

    if f.price_limit is not None:
        final = f.price_basis == "otd"
        price = example_total if final else ad.price
        label = "Written total" if final else "Ad"
        if final and not price:
            missing.append("Get a written, itemized out-the-door total.")
        elif not price:
            missing.append("Ask for the advertised price without conditions.")
        else:
            # Unknown eligibility cannot establish a fit or erase a known
            # conflict with the posted amount. An OTD check uses only a total.
            terms_known = final or ad.price_terms == "unconditional"
            if not terms_known:
                missing.append(
                    "Get the price without a trade, financing or other conditions."
                )
            if price > f.price_limit:
                conflicts.append(
                    f"{label} is {price_label(price - f.price_limit)} over your limit."
                )
            elif f.under_price and price == f.price_limit:
                conflicts.append(f"{label} is exactly at your strict limit.")
            elif terms_known:
                confirmed.append(f"{label} fits")

    equipment: dict[str, Equipment] = {}
    if requested := f.required + f.avoided + f.preferred:
        present = set(map(feature_name, ad.features))
        absent = set(map(feature_name, ad.absent_features))
        for name in requested:
            key = feature_name(name)
            equipment[name] = (
                "listed" if key in present else "absent" if key in absent else "unknown"
            )
    for name in f.required:
        if equipment[name] == "absent":
            conflicts.append(f"Missing {name}.")
        elif equipment[name] == "listed":
            confirmed.append(name)
        else:
            missing.append(f"Confirm {name}.")
    for name in f.avoided:
        if equipment[name] == "listed":
            conflicts.append(f"Has {name}.")
        elif equipment[name] == "absent":
            confirmed.append("No " + name)
        else:
            missing.append(f"Confirm there is no {name}.")
    for expected, color, side, avoid in (
        (f.exterior, ad.exterior, "exterior", False),
        (f.avoid_interior, ad.interior, "interior", True),
    ):
        if not expected:
            continue
        words = _color_words(color)
        if not words or not _color_words(expected):
            missing.append(f"Confirm the {side} color.")
        elif _has_color(words, [expected]) == avoid:
            conflicts.append(f"Different {side} color than requested.")
        else:
            confirmed.append(f"{side.title()} color")
    # Surface the buyer's price and equipment questions before generic listing gaps.
    age = freshness(ad, now)
    if age == "unknown":
        missing.append("No reliable listing update time.")
    elif age == "stale":
        missing.append("Listing is at least 48 hours old. Recheck with the dealer.")
    if ad.availability == "in_transit":
        missing.append("In transit. Confirm the arrival date.")
    elif ad.availability == "unknown":
        missing.append("Listing status unknown.")
    preferences = [x for x in f.preferred if equipment[x] == "listed"]
    return Candidate(
        ad=ad,
        reference_fit=reference_fit,
        group="outside" if conflicts else "check" if missing else "match",
        confirmed=confirmed,
        missing=missing,
        conflicts=conflicts,
        preferences=preferences,
        equipment=equipment,
        example_total=example_total,
        conflicting_ads=conflicting_ads,
        shared_vin=shared_vin,
        reviewable=bool(
            identifiable
            and ad.make
            and ad.model
            and ad.year
            and age == "fresh"
            and ad.availability == "listed"
            and not conflicts
            and not conflicting_ads
        ),
    )


def _seller_keys(ad: Ad) -> list[tuple[str, str, str]]:
    seller = ad.dealer_id or ""
    return [
        (seller, field, value)
        for field, value in (
            ("id", ad.listing_id),
            ("vin", ad.vin),
            ("stock", (ad.stock or "").upper()),
        )
        if value
    ]


def fit_rank(row: Candidate):
    car = row.ad
    return (
        GROUPS.index(row.group),
        row.reference_fit != "exact",
        len(row.conflicts),
        -len(row.preferences),
        car.distance_miles if car.distance_miles is not None else float("inf"),
        car.price
        if car.price_terms == "unconditional" and car.price
        else Decimal("Infinity"),
        car.dealer or "",
        car.listing_id,
    )


def _alternatives(
    ranked: list[Candidate],
    shown: list[Candidate],
    f: Filters,
    counts: dict[Group, int],
) -> list[Alternative]:
    # Exactly one reason can be removed. A check can become a match, or
    # a car with one conflict can join the leads with any other gaps intact.
    type Move = tuple[Candidate, Literal["match", "check"]]
    type Edit = tuple[Literal["radius", "prefer", "year"], str | int]
    moves: dict[Edit, list[Move]] = defaultdict(list)
    travel: dict[int, list[Move]] = defaultdict(list)
    required = (
        {feature_name(name): name for name in f.required}
        if len(f.preferred) < 10
        else {}
    )
    choice = f.choices[0] if len(f.choices) == 1 else None
    older = (
        choice.model_copy(update={"min_year": choice.min_year - 1})
        if choice and choice.min_year and choice.min_year > 1900
        else None
    )
    for row in ranked:
        ad = row.ad
        if row.group == "check" and len(row.missing) == 1 and required:
            unknown = required.keys() - set(map(feature_name, ad.features))
            if len(unknown) == 1:
                moves["prefer", required[unknown.pop()]].append((row, "match"))
        if len(row.conflicts) != 1:
            continue
        target = "check" if row.missing else "match"
        if ad.distance_miles is not None and _distance_limit(ad, f):
            miles = (
                floor(ad.distance_miles) + 1
                if f.under_radius
                else ceil(ad.distance_miles)
            )
            if miles <= 500:
                travel[miles].append((row, target))
        elif older and ad.year and ad.year == older.min_year:
            # A single mismatch may combine a year, model and trim. Verify
            # the entire choice before claiming the older car becomes a lead.
            gaps, differences = _choice_evidence(ad, older)
            if not differences:
                moves["year", ad.year].append((row, "check" if gaps else target))
        elif required:
            for name in required.keys() & set(map(feature_name, ad.absent_features)):
                moves["prefer", required[name]].append((row, target))

    if travel:
        # Choose the nearest radius yielding a match, or the nearest new
        # lead if all would still need proof. Count every stop along the way.
        nearest = min(
            (
                d
                for d, changes in travel.items()
                if any(g == "match" for _, g in changes)
            ),
            default=min(travel),
        )
        moves["radius", nearest] = [
            item for d, changes in travel.items() if d <= nearest for item in changes
        ]

    positions = {id(row): i for i, row in enumerate(shown)}
    options = []
    for (kind, value), changes in moves.items():
        matches, checks = counts["match"], counts["check"]
        example = None
        example_group = None
        for row, group in changes:
            matches += group == "match"
            checks += (group == "check") - (row.group == "check")
            if id(row) in positions and (
                example is None or (group == "match" and example_group != "match")
            ):
                example, example_group = positions[id(row)], group
        options.append(
            Alternative(
                kind=kind,
                value=value,
                matches=matches,
                checks=checks,
                example=example,
                example_group=example_group,
            )
        )
    return sorted(
        options,
        key=lambda item: (-item.matches, -item.checks, item.kind, str(item.value)),
    )


def screen_ads(
    ads: list[Ad],
    f: Filters,
    now: datetime,
    *,
    example_totals: dict[str, Decimal] | None = None,
    reviewing: Ad | None = None,
) -> tuple[list[Candidate], int]:
    """Screen the full set and return the number of exact repeats removed."""
    # Only collapse exact repeats. Two stores can reuse a stock number and
    # two dealers can advertise a single VIN. Conflicts must remain visible.
    unique = {ad.model_dump_json(): ad for ad in ads}.values()
    keys = Counter(key for ad in unique for key in _seller_keys(ad))
    sellers: dict[str, set[str]] = defaultdict(set)
    for ad in unique:
        if ad.vin and ad.dealer_id:
            sellers[ad.vin].add(ad.dealer_id)
    candidates = []
    for ad in unique:
        # Re-evaluate this exact seller across the full snapshot before any
        # display cutoff. Keep conflicts and shared VINs from the whole feed.
        if reviewing and (ad.dealer_id, ad.listing_id) != (
            reviewing.dealer_id,
            reviewing.listing_id,
        ):
            continue
        row = evaluate(
            ad,
            f,
            now,
            example_total=(example_totals or {}).get(ad.listing_id),
            conflicting_ads=any(keys[key] > 1 for key in _seller_keys(ad)),
            shared_vin=bool(ad.vin and len(sellers[ad.vin]) > 1),
        )
        candidates.append(row)
    return candidates, len(ads) - len(unique)


def _equipment_counts(rows: list[Candidate]) -> list[EquipmentCount]:
    """Describe the evidence on current leads before the display limit."""
    total = 0
    listed: Counter[str] = Counter()
    absent: Counter[str] = Counter()
    for row in rows:
        if row.group == "outside":
            continue
        total += 1
        listed.update(set(map(feature_name, row.ad.features)))
        absent.update(set(map(feature_name, row.ad.absent_features)))
    if not total:
        return []
    items = []
    for name in EQUIPMENT:
        key = feature_name(name)
        items.append(
            EquipmentCount(
                name=name,
                listed=listed[key],
                absent=absent[key],
                unknown=total - listed[key] - absent[key],
            )
        )
    return items


def _references(candidates: list[Candidate], f: Filters) -> ReferenceSummary | None:
    if not f.reference:
        return None
    exact = [row for row in candidates if row.reference_fit == "exact"]
    by_group = Counter(row.group for row in exact)
    return ReferenceSummary(
        kind="vin" if f.wants_vin else "stock",
        counts={group: by_group[group] for group in GROUPS},
        sellers=len({row.ad.dealer_id for row in exact if row.ad.dealer_id}),
        inactive=sum(row.ad.availability in ("sold", "removed") for row in exact),
        unreported=sum(row.reference_fit == "unreported" for row in candidates),
    )


def budget_views(
    ads: list[Ad],
    f: Filters,
    now: datetime,
    *,
    example_totals: dict[str, Decimal] | None = None,
    reviewing: Ad | None = None,
) -> tuple[Results, AlternateBudget | None]:
    """Offer both interpretations when every ad fits into either view."""
    first = search_ads(ads, f, now, reviewing=reviewing, example_totals=example_totals)
    if reviewing or not f.price_limit or not 0 < len(ads) <= DISPLAY_LIMIT:
        return first, None
    basis: PriceBasis = "otd" if f.price_basis == "ad" else "ad"
    other = search_ads(
        ads,
        f.model_copy(update={"price_basis": basis}),
        now,
        example_totals=example_totals,
    )
    # The key must include the entire ad. Sellers may share a VIN and two
    # conflicting rows can even share a dealer and listing ID.
    slots = {row.ad.model_dump_json(): i for i, row in enumerate(first.rows)}
    return first, AlternateBudget(
        basis=basis,
        **other.model_dump(exclude={"rows"}),
        rows=[
            BudgetDecision(
                slot=slots[row.ad.model_dump_json()],
                group=row.group,
                confirmed=row.confirmed,
                missing=row.missing,
                conflicts=row.conflicts,
                reviewable=row.reviewable,
            )
            for row in other.rows
        ],
    )


def search_ads(
    ads: list[Ad],
    f: Filters,
    now: datetime,
    *,
    example_totals: dict[str, Decimal] | None = None,
    reviewing: Ad | None = None,
) -> Results:
    candidates, repeated = screen_ads(
        ads, f, now, example_totals=example_totals, reviewing=reviewing
    )
    counts: dict[Group, int] = {group: 0 for group in GROUPS}
    rows = []
    candidates.sort(key=fit_rank)
    for row in candidates:
        counts[row.group] += 1
        if counts[row.group] <= DISPLAY_LIMIT:
            rows.append(row)
    alternatives = _alternatives(candidates, rows, f, counts)
    wider = next(
        (
            item
            for item in alternatives
            if item.kind == "radius" and item.matches > counts["match"]
        ),
        None,
    )
    # A single year window can be carried over to every model choice. Never
    # replace a buyer's make, trim, ID or alternative year-and-model pairs.
    year_only = len(f.choices) == 1 and not any(
        (f.choices[0].make, f.choices[0].model, f.choices[0].trim)
    )
    return Results(
        rows=rows,
        counts=counts,
        reference=_references(candidates, f),
        coverage=_equipment_counts(candidates)
        if not (f.reference or reviewing)
        else [],
        repeated=repeated,
        distinct_vins=len({ad.vin for ad in ads if ad.vin}),
        alternatives=alternatives,
        catalog=model_groups(candidates)
        if (not f.choices or year_only) and not (f.reference or reviewing)
        else None,
        extend_to=wider.value if wider else None,
        extend_count=wider.matches - counts["match"] if wider else 0,
    )
