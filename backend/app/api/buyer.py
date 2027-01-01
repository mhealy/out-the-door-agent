"""Stateless buyer tools. Personal seller messages never enter the demo database."""

from datetime import UTC, datetime
from decimal import Decimal

from fastapi import APIRouter, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
from pydantic import ValidationError

from app.dependencies import get_live_quote_extractor
from app.domain.buyer import (
    CompareRequest,
    Comparison,
    Example,
    ExampleListing,
    Offer,
    ReadRequest,
    SuggestedQuote,
)
from app.domain.contract import ContractRequest, ContractReview
from app.domain.financing import (
    DiscountRequest,
    DiscountResult,
    Loan,
    LoanComparison,
    LoanPlan,
    LoanSummary,
    MonthlyLimit,
    PriceLimits,
)
from app.domain.message import DealerMessage
from app.domain.trade import TradeRequest, TradeReview
from app.providers.dealer_messages import (
    DEMO_RESPONSE_FIXTURE_IDS,
    FixtureDealerMessageProvider,
)
from app.providers.inventory import FixtureInventoryProvider
from app.providers.quote_extraction import (
    QuoteExtractionError,
    QuoteExtractorUnavailableError,
)
from app.providers.sample import SampleQuoteExtractor
from app.services.buyer import compare
from app.services.contract import check_contract
from app.services.evidence_validation import EvidenceValidationError
from app.services.financing import (
    check_discount,
    compare_loans,
    plan_payments,
    price_limits,
)
from app.services.quote_reader import from_extraction
from app.services.quote_text import read_local
from app.services.trade import compare_trade


class BuyerRoute(APIRoute):
    """Keep raw input out of validation responses and shared caches."""

    def get_route_handler(self):
        handle = super().get_route_handler()

        async def private_response(request: Request):
            try:
                response = await handle(request)
            except HTTPException as exc:
                exc.headers = {**(exc.headers or {}), "Cache-Control": "no-store"}
                raise
            except RequestValidationError as exc:
                response = JSONResponse(
                    status_code=422,
                    content={
                        "detail": [
                            {"loc": e["loc"], "type": e["type"], "msg": e["msg"]}
                            for e in exc.errors()[:10]
                        ]
                    },
                )
            response.headers["Cache-Control"] = "no-store"
            return response

        return private_response


router = APIRouter(prefix="/buyer", tags=["buyer"], route_class=BuyerRoute)


@router.post("/compare")
def compare_quotes(request: CompareRequest) -> Comparison:
    return compare(request, today=datetime.now(UTC).date())


@router.post("/finance")
def estimate_payments(loan: Loan) -> LoanPlan:
    return plan_payments(loan)


@router.post("/finance/limit")
def calculate_price_limits(limit: MonthlyLimit) -> PriceLimits:
    return price_limits(limit)


@router.post("/finance/discount")
def financing_discount(request: DiscountRequest) -> DiscountResult:
    return check_discount(request)


@router.post("/finance/trade")
def trade_comparison(request: TradeRequest) -> TradeReview:
    return compare_trade(request)


@router.post("/finance/contract")
def review_contract(request: ContractRequest) -> ContractReview:
    return check_contract(request)


@router.post("/finance/compare")
def compare_payments(options: LoanComparison) -> list[LoanSummary]:
    return compare_loans(options)


@router.post("/read")
async def read_quote(request: ReadRequest) -> SuggestedQuote:
    if request.mode == "local":
        return read_local(request.text)
    message = DealerMessage(
        id="buyer-copy",
        dealer_id="unspecified",
        source_provider="buyer",
        body=request.text,
        received_at=datetime.now(UTC),
    )
    try:
        # FastAPI resolves dependencies before validating the request body.
        # Only construct a paid provider for an explicit, valid model request.
        extractor = get_live_quote_extractor()
        return from_extraction(
            message,
            await extractor.extract(message),
            keep_supported_fields=request.keep_supported_fields,
        )
    except QuoteExtractorUnavailableError as exc:
        raise HTTPException(
            503,
            detail={
                "code": "unavailable",
                "message": "OpenAI is not configured. Use the local reader or enter the quote manually.",
            },
        ) from exc
    except (EvidenceValidationError, ValidationError) as exc:
        raise HTTPException(
            502,
            detail={
                "code": "invalid_evidence",
                "message": "We couldn't match the AI result to your text. Use the local reader or check it manually.",
            },
        ) from exc
    except QuoteExtractionError as exc:
        raise HTTPException(
            502,
            detail={
                "code": "provider_error",
                "message": "OpenAI couldn't read this quote. Use the local reader or enter the quote manually.",
            },
        ) from exc


@router.get("/example")
async def example() -> Example:
    inventory = FixtureInventoryProvider()
    messages = FixtureDealerMessageProvider()
    labels = SampleQuoteExtractor()
    listings = []
    for (_, vehicle_id), message_id in DEMO_RESPONSE_FIXTURE_IDS.items():
        vehicle = await inventory.get_by_id(vehicle_id)
        if vehicle is None:
            raise RuntimeError("The example inventory is incomplete.")
        message = await messages.get_message(message_id)
        suggestion = from_extraction(message, await labels.extract(message))
        listings.append(
            ExampleListing(
                dealer=vehicle.dealer_name,
                vehicle=f"{vehicle.year} {vehicle.make} {vehicle.model} {vehicle.trim}",
                color=vehicle.exterior_color or "",
                miles_away=vehicle.distance_miles,
                offer=Offer(
                    id=vehicle_id,
                    advertised_price=vehicle.advertised_price,
                    reference=vehicle.vin or "",
                    quote=suggestion.quote.model_copy(update={"reviewed": True}),
                ),
            )
        )
    return Example(
        name="Hyundai Tucson Hybrid",
        location="Houston, TX",
        budget=Decimal(42000),
        listings=listings,
    )
