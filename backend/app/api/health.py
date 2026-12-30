from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

from app.config import get_settings


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"


router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    return HealthResponse()


class Capabilities(BaseModel):
    demo_mode: Literal["sample", "live"]
    ai_available: bool


@router.get("/capabilities")
def capabilities() -> Capabilities:
    settings = get_settings()
    return Capabilities(demo_mode=settings.demo_mode, ai_available=settings.ai_available)
