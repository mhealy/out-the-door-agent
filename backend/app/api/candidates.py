from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.dependencies import get_criteria_interpreter, get_inventory_provider
from app.domain.criteria import CriteriaExtractionResult
from app.domain.vehicle import UnverifiedCandidate, VehicleListing
from app.providers.criteria import (
    MAX_GOAL_LENGTH,
    CriteriaInterpreter,
    UnsupportedCriteriaError,
    interpret_search_goal,
)
from app.providers.inventory import InventoryProvider
from app.services.inventory import screen_candidates, shortlist_candidates

router = APIRouter(prefix="/candidates", tags=["candidates"])


class CandidateSearchRequest(BaseModel):
    goal: str = Field(min_length=1, max_length=MAX_GOAL_LENGTH)


class CandidateSearchResponse(BaseModel):
    interpretation: CriteriaExtractionResult
    candidates: list[VehicleListing]
    qualified_count: int
    needs_confirmation: list[UnverifiedCandidate]
    confirmation_count: int


@router.post("/search", response_model=CandidateSearchResponse)
async def search_candidates(
    request: CandidateSearchRequest,
    interpreter: Annotated[CriteriaInterpreter, Depends(get_criteria_interpreter)],
    inventory_provider: Annotated[InventoryProvider, Depends(get_inventory_provider)],
) -> CandidateSearchResponse:
    try:
        interpretation = await interpret_search_goal(interpreter, request.goal)
    except UnsupportedCriteriaError as error:
        raise HTTPException(
            status_code=422,
            detail={
                "code": "unsupported_fixture_criteria",
                "message": str(error),
            },
        ) from error
    inventory = await inventory_provider.search(interpretation.criteria)
    qualified, questions = screen_candidates(interpretation.criteria, inventory)
    candidates = shortlist_candidates(interpretation.criteria, qualified)
    return CandidateSearchResponse(
        interpretation=interpretation,
        candidates=candidates,
        qualified_count=len(qualified),
        needs_confirmation=questions[:5],
        confirmation_count=len(questions),
    )
