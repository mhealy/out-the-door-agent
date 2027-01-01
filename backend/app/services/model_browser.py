"""Group already screened ads. No additional inventory call or guessed trims."""

from collections import defaultdict

from app.domain.dealer_search import Candidate, Catalog, ModelGroup, Variant

MODEL_LIMIT = 100
VARIANT_LIMIT = 12


def _variants(group: list[Candidate]) -> list[Variant]:
    pairs: dict[tuple[int, str], list[Candidate]] = defaultdict(list)
    for row in group:
        if row.ad.year and row.ad.trim:
            pairs[row.ad.year, row.ad.trim.casefold()].append(row)
    variants = []
    for (year, _), cars in pairs.items():
        matches = sum(row.group == "match" for row in cars)
        variants.append(
            Variant(
                year=year,
                trim=cars[0].ad.trim,
                matches=matches,
                checks=len(cars) - matches,
            )
        )
    return sorted(
        variants, key=lambda v: (-v.matches, -v.checks, -v.year, v.trim.casefold())
    )


def model_groups(rows: list[Candidate]) -> Catalog:
    groups: dict[tuple[str, str], list[Candidate]] = defaultdict(list)
    unnamed = 0
    for row in rows:
        if row.group == "outside":
            continue
        if not row.ad.make or not row.ad.model:
            unnamed += 1
            continue
        groups[row.ad.make.casefold(), row.ad.model.casefold()].append(row)

    items = []
    for group in groups.values():
        ad = group[0].ad
        matches = sum(row.group == "match" for row in group)
        options = _variants(group)
        items.append(
            ModelGroup(
                make=ad.make,
                model=ad.model,
                matches=matches,
                checks=len(group) - matches,
                variants=len(options),
                options=options[:VARIANT_LIMIT],
            )
        )
    items.sort(
        key=lambda m: (-m.matches, -m.checks, m.make.casefold(), m.model.casefold())
    )
    return Catalog(models=len(items), unnamed=unnamed, items=items[:MODEL_LIMIT])
