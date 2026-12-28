"""The private search endpoints never start a purchase, a model or dealer outreach."""

from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends
from fastapi.concurrency import run_in_threadpool

from app.api.buyer import BuyerRoute
from app.config import Settings, get_settings
from app.domain.dealer_search import (
    Ad,
    CallBudget,
    DealerBrowse,
    DealerPage,
    InventoryPage,
    Lookup,
    Recheck,
    Review,
    Search,
    SearchResult,
    Sources,
)
from app.persistence.db import engine
from app.persistence.inventory_usage import calls_left, reserve_call
from app.providers.autodev import AutoDev
from app.providers.dealer_feed import DealerFeed, utcnow
from app.providers.inventory import InventorySearch
from app.providers.practice_market import PRACTICE_ZIP, PracticeMarket
from app.services.dealer_pages import browse_dealer, dealer_revision
from app.services.dealer_review import recheck
from app.services.dealer_search import budget_views

router = APIRouter(prefix="/inventory", tags=["inventory"], route_class=BuyerRoute)
Config = Annotated[Settings, Depends(get_settings)]


@router.get("/sources", response_model_exclude_none=True)
def sources(settings: Config) -> Sources:
    dealer = bool(settings.inventory_csv.strip())
    budget = None
    if settings.autodev_available:
        limit = settings.autodev_monthly_limit
        remaining = calls_left(engine, limit, utcnow())
        if remaining is not None:
            budget = CallBudget(limit=limit, remaining=remaining)
    return Sources(
        dealer=dealer,
        dealer_save=dealer and settings.inventory_allow_save,
        autodev=settings.autodev_available,
        autodev_budget=budget,
        practice_zip=PRACTICE_ZIP,
    )


def _provider(
    query: Search, settings: Settings
) -> InventorySearch[Lookup, InventoryPage] | None:
    if query.source == "sample":
        return PracticeMarket()
    if query.source == "dealer" and settings.inventory_csv.strip():
        return DealerFeed(Path(settings.inventory_csv))
    if (
        query.source == "autodev"
        and query.allow_external
        and settings.autodev_available
        and settings.autodev_api_key
    ):
        return AutoDev(
            settings.autodev_api_key,
            lambda: reserve_call(engine, settings.autodev_monthly_limit, utcnow()),
        )
    return None


@router.post("/search")
async def search(query: Search, settings: Config) -> SearchResult:
    return await _collect(query, settings)


async def _collect(
    query: Search, settings: Settings, reviewing: Ad | None = None
) -> SearchResult:
    provider = _provider(query, settings)
    batch = (
        await provider.search(query.lookup())
        if provider
        else InventoryPage(status="disabled", observed_at=utcnow())
    )
    results, alternate = await run_in_threadpool(
        budget_views,
        batch.ads,
        query.filters,
        batch.observed_at,
        reviewing=reviewing,
        example_totals=PracticeMarket.example_totals
        if query.source == "sample"
        else None,
    )
    revision = None
    if (
        query.source == "dealer"
        and not reviewing
        and sum(results.counts.values()) > len(results.rows)
    ):
        revision = await run_in_threadpool(
            dealer_revision, batch, query.filters, settings.inventory_allow_save
        )
    return SearchResult(
        source=query.source,
        status=batch.status,
        interrupted=batch.interrupted,
        observed_at=batch.observed_at,
        total=batch.total,
        pages=batch.pages,
        skipped=batch.skipped,
        can_save=query.source == "dealer"
        and settings.inventory_allow_save
        and batch.status == "ok",
        results=results,
        alternate=alternate,
        revision=revision,
    )


@router.post("/browse")
async def browse(view: DealerBrowse, settings: Config) -> DealerPage:
    # Paging never accepts a provider name, sends a paid request or remembers
    # the previous results. Only the local file can exceed the card limit.
    if not settings.inventory_csv.strip():
        return DealerPage(state="unavailable")
    provider = DealerFeed(Path(settings.inventory_csv))
    batch = await provider.search(
        Lookup(zip_code=view.filters.zip_code, radius=view.filters.radius)
    )
    return await run_in_threadpool(
        browse_dealer, batch, view, settings.inventory_allow_save
    )


@router.post("/recheck")
async def review(request: Recheck, settings: Config) -> Review:
    # No implicit paid lookup when opening a result, preparing a draft or saving.
    # Only the file provider can permit storage, and practice allows a preview.
    if request.search.source == "autodev":
        return Review(state="display_only", observed_at=utcnow())
    result = await _collect(request.search, settings, request.previous)
    return recheck(request.previous, request.search.filters, result)
