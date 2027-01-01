"""Browse the full local snapshot without retaining ads or search history."""

from datetime import datetime
from decimal import Decimal
from hashlib import sha256

from app.domain.dealer_search import (
    Candidate,
    DealerBrowse,
    DealerPage,
    Filters,
    InventoryPage,
    Order,
    Section,
)
from app.services.dealer_search import DISPLAY_LIMIT, fit_rank, freshness, screen_ads


def dealer_revision(batch: InventoryPage, filters: Filters, allow_save: bool) -> str:
    # Keep the revision stable between reads until evidence changes, including
    # an ad crossing a time boundary even when the CSV bytes stay the same.
    digest = sha256(batch.model_dump_json(exclude={"observed_at"}).encode())
    digest.update(filters.model_dump_json().encode())
    digest.update(bytes([allow_save]))
    for ad in batch.ads:
        digest.update(freshness(ad, batch.observed_at).encode())
    return digest.hexdigest()


def _belongs(row: Candidate, section: Section) -> bool:
    if section == "all":
        return True
    if section == "leads":
        return row.group != "outside"
    if section == "exact":
        return row.reference_fit == "exact"
    return row.group == section


def _order(row: Candidate, sort: Order, now: datetime):
    # Preserve the groups in the combined view. The regular fit ranking
    # breaks ties and Python's stable sort then preserves the file order.
    rank = fit_rank(row)
    ad = row.ad
    missing = float("inf")
    if sort == "price":
        return (
            rank[0],
            ad.price is None or ad.price_terms != "unconditional",
            ad.price if ad.price is not None else Decimal("Infinity"),
            rank,
        )
    if sort == "mileage":
        return (rank[0], ad.mileage if ad.mileage is not None else missing, rank)
    if sort == "nearest":
        return (
            rank[0],
            ad.distance_miles if ad.distance_miles is not None else missing,
            rank,
        )
    if sort == "recent":
        key = (
            -ad.updated_at.timestamp()
            if ad.updated_at and ad.updated_at <= now
            else missing
        )
        return (rank[0], key, rank)
    return rank


def browse_dealer(
    batch: InventoryPage, view: DealerBrowse, allow_save: bool
) -> DealerPage:
    if batch.status not in {"ok", "partial"}:
        return DealerPage(state="unavailable")
    if dealer_revision(batch, view.filters, allow_save) != view.revision:
        return DealerPage(state="changed")
    if view.section == "exact" and not view.filters.reference:
        return DealerPage(state="invalid")
    rows, _ = screen_ads(batch.ads, view.filters, batch.observed_at)
    selected = [row for row in rows if _belongs(row, view.section)]
    start = (view.page - 1) * DISPLAY_LIMIT
    if start >= len(selected):
        return DealerPage(state="invalid")
    selected.sort(key=lambda row: _order(row, view.order, batch.observed_at))
    return DealerPage(
        state="ok",
        revision=view.revision,
        order=view.order,
        section=view.section,
        page=view.page,
        total=len(selected),
        rows=selected[start : start + DISPLAY_LIMIT],
    )
