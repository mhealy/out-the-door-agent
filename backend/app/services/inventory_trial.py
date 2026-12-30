"""Aggregate evidence from two approved snapshots without returning any individual ad."""

from collections import defaultdict
from datetime import datetime
from decimal import ROUND_HALF_UP, Decimal

from app.domain.dealer_search import Ad, Filters
from app.services.dealer_search import FRESH_FOR, screen_ads

type Pair = tuple[str, str]
_VEHICLE = ("year", "make", "model", "trim", "condition", "dealer_zip")


def _identity(ad: Ad):
    return tuple(
        value.casefold() if isinstance(value, str) else value
        for value in (getattr(ad, k) for k in _VEHICLE)
    )


class _Snapshot:
    def __init__(self, ads: list[Ad], filters: Filters, now: datetime):
        rows, repeats = screen_ads(ads, filters, now)
        self.pairs: set[Pair] = set()
        self.clear: dict[Pair, Ad] = {}
        self.usable: set[Pair] = set()
        self.stock: dict[Pair, set[str]] = defaultdict(set)
        for row in rows:
            ad = row.ad
            if not ad.vin or not ad.dealer_id:
                continue
            key = (ad.dealer_id, ad.vin)
            self.pairs.add(key)
            if ad.stock:
                self.stock[ad.dealer_id, ad.stock.upper()].add(ad.vin)
            # Do not resolve a conflicting ID, VIN or stock number by picking a row.
            if row.conflicting_ads:
                continue
            self.clear[key] = ad
            if (
                row.group == "match"
                and ad.price is not None
                and ad.price_terms == "unconditional"
                and all(_identity(ad))
            ):
                self.usable.add(key)
        self.summary = {
            "rows": len(ads),
            "exact_repeats": repeats,
            "without_seller_or_vin": sum(
                not (r.ad.dealer_id and r.ad.vin) for r in rows
            ),
            "dealer_locations": len({r.ad.dealer_id for r in rows if r.ad.dealer_id}),
            "distinct_vins": len({r.ad.vin for r in rows if r.ad.vin}),
            "shared_vins": len({r.ad.vin for r in rows if r.shared_vin}),
            "seller_vin_pairs": len(self.pairs),
            "ambiguous_pairs": len(self.pairs) - len(self.clear),
            "usable_pairs": len(self.usable),
            "unknown_time": sum(
                r.ad.updated_at is None or r.ad.updated_at > now for r in rows
            ),
            "stale": sum(
                r.ad.updated_at is not None and r.ad.updated_at <= now - FRESH_FOR
                for r in rows
            ),
            "unknown_availability": sum(r.ad.availability == "unknown" for r in rows),
            "missing_price": sum(r.ad.price is None for r in rows),
            "conditional_price": sum(r.ad.price_terms == "conditional" for r in rows),
            "unknown_terms": sum(r.ad.price_terms == "unknown" for r in rows),
            "unconfirmed": sum(r.group == "check" for r in rows),
            "ruled_out": sum(r.group == "outside" for r in rows),
        }


def compare_feeds(
    candidate: list[Ad],
    reference: list[Ad],
    filters: Filters,
    as_of: datetime,
    total_cost: Decimal | None = None,
) -> dict:
    """The unit of comparison is one dealer location and VIN, including beyond the UI cutoff."""
    source = _Snapshot(candidate, filters, as_of)
    truth = _Snapshot(reference, filters, as_of)
    paired = source.pairs & truth.pairs
    clear = source.clear.keys() & truth.clear.keys()
    metrics = dict.fromkeys(
        (
            "vehicle_incomplete",
            "vehicle_differences",
            "stock_differences",
            "price_incomplete",
            "price_differences",
            "terms_incomplete",
            "terms_differences",
            "listed_against_inactive",
            "verified_usable",
        ),
        0,
    )
    for key in clear:
        a, b = source.clear[key], truth.clear[key]
        x, y = _identity(a), _identity(b)
        vehicle_diff = any(
            left is not None and right is not None and left != right
            for left, right in zip((*x, a.certified), (*y, b.certified), strict=True)
        )
        stock_diff = bool(a.stock and b.stock and a.stock.upper() != b.stock.upper())
        terms_unknown = "unknown" in (a.price_terms, b.price_terms)
        metrics["vehicle_incomplete"] += not (all(x) and all(y))
        metrics["vehicle_differences"] += vehicle_diff
        metrics["stock_differences"] += stock_diff
        metrics["price_incomplete"] += a.price is None or b.price is None
        metrics["price_differences"] += (
            a.price is not None and b.price is not None and a.price != b.price
        )
        metrics["terms_incomplete"] += terms_unknown
        metrics["terms_differences"] += not terms_unknown and (
            a.price_terms,
            a.price_note,
        ) != (b.price_terms, b.price_note)
        metrics["listed_against_inactive"] += (
            a.availability == "listed" and b.availability in {"sold", "removed"}
        )
        metrics["verified_usable"] += (
            key in truth.usable
            and key in source.usable
            and not vehicle_diff
            and not stock_diff
            and a.price == b.price
        )
    verified = metrics["verified_usable"]
    return {
        "as_of": as_of.isoformat(),
        "candidate": source.summary,
        "reference": truth.summary,
        "candidate_only": len(source.pairs - truth.pairs),
        "reference_only": len(truth.pairs - source.pairs),
        "usable_reference_missing": len(truth.usable - source.pairs),
        "paired": len(paired),
        "paired_ambiguous": len(paired) - len(clear),
        "stock_with_different_vin": sum(
            len(source.stock[k]) == len(truth.stock[k]) == 1
            and source.stock[k] != truth.stock[k]
            for k in source.stock.keys() & truth.stock.keys()
        ),
        **metrics,
        "total_cost_usd": str(total_cost) if total_cost is not None else None,
        "cost_per_verified_usd": (
            format(
                (total_cost / verified).quantize(
                    Decimal("0.00000001"), rounding=ROUND_HALF_UP
                ),
                "f",
            )
            if total_cost is not None and verified
            else None
        ),
    }
