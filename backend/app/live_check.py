"""Opt-in smoke check for synthetic data. Never opens the buyer's shopping files."""

import argparse
import asyncio
import re
from collections.abc import Sequence
from decimal import Decimal
from types import SimpleNamespace

from openai import AsyncOpenAI

from app.config import get_settings
from app.domain.followup import FollowupConversationMessage, FollowupDraftContext
from app.domain.quote import QuoteAssessment
from app.domain.research import ResearchRequest, ResearchTarget
from app.providers.dealer_messages import FixtureDealerMessageProvider
from app.providers.followup_drafting import OpenAIFollowupDrafter
from app.providers.quote_extraction import OpenAIQuoteExtractor
from app.providers.research import FixtureResearchProvider
from app.providers.research_synthesis import OpenAIResearchSynthesizer
from app.services.followups import derive_followup_requirements, validate_followup_draft
from app.services.quote_reader import from_extraction
from app.services.research_validation import validate_research_finding


class SingleResponse:
    """One call per task, including when an adapter tries to repair malformed output."""

    def __init__(self, client: AsyncOpenAI, token_limit: int) -> None:
        self.client = client
        self.token_limit = token_limit
        self.used = False

    async def parse(self, **kwargs):
        if self.used:
            raise RuntimeError("The one-request budget for this task is exhausted.")
        self.used = True
        kwargs["max_output_tokens"] = min(
            self.token_limit, kwargs.get("max_output_tokens", self.token_limit)
        )
        return await self.client.responses.parse(**kwargs)


async def check_quote(client, model: str) -> None:
    message = await FixtureDealerMessageProvider().get_message("msg-explicit-no-addons")
    output = await OpenAIQuoteExtractor(client=client, model=model).extract(message)
    result = from_extraction(message, output)
    if (
        result.reference != "KM8JCDD10SU000001"
        or result.quote.claimed_otd != Decimal(40315)
        or result.quote.selling_price != Decimal(37950)
        or result.quote.terms != "cash"
        or result.quote.addons != "none"
        or {c.amount for c in result.quote.charges} != {Decimal(225), Decimal(2140)}
    ):
        raise ValueError("Quote did not agree with the labeled transaction.")


async def check_followup(client, model: str) -> None:
    requirements = derive_followup_requirements(
        QuoteAssessment(
            comparable=False,
            transparent=False,
            missing_for_comparison=["claimed_otd", "addon_status"],
        )
    )
    request = FollowupDraftContext(
        interaction_id="synthetic",
        dealer_id="example",
        dealer_name="Example Motors",
        vehicle_description="New hybrid SUV",
        target_stock_number="B1001",
        latest_inbound=FollowupConversationMessage(
            direction="INBOUND", body="Our price for B1001 is $37,500 plus TTL."
        ),
        requirements=requirements,
    )
    draft = await OpenAIFollowupDrafter(client=client, model=model).draft(request)
    validate_followup_draft(
        draft, requirements, target_stock_number=request.target_stock_number
    )


async def check_research(client, model: str) -> None:
    target = ResearchTarget(
        target_id="synthetic",
        purchase_run_id="example",
        agent_run_id="example",
        interaction_id="example",
        source_message_id="example",
        dealer_id="example",
        dealer_name="Example Motors",
        vehicle_id="example",
        canonical_name="Ceramic Shield",
        dealer_stated_amount=Decimal(1299),
        source_evidence_ids=["example"],
    )
    data = await FixtureResearchProvider().research(
        ResearchRequest(
            target_id=target.target_id,
            target_type=target.target_type,
            canonical_name=target.canonical_name,
        )
    )
    draft = await OpenAIResearchSynthesizer(client=client, model=model).synthesize(
        target=target,
        sources=data.sources,
    )
    result = validate_research_finding(target, data.sources, draft)
    if not result.limitations or not result.source_ids:
        raise ValueError("Expected cited sources and dealer-specific limitations.")


CHECKS = {
    "quote": (check_quote, 1800),
    "followup": (check_followup, 650),
    "research": (check_research, 1000),
}


def _error_label(error: Exception) -> str:
    # Do not print provider messages, headers, request bodies or error reprs.
    original = error.__cause__ or error
    status = getattr(original, "status_code", None)
    code = getattr(original, "code", None)
    label = type(original).__name__
    if isinstance(status, int):
        label += f" HTTP {status}"
    if isinstance(code, str) and re.fullmatch("[a-z_]{1,64}", code):
        label += f" ({code})"
    return label


async def run(checks: Sequence[str], model: str) -> int:
    settings = get_settings()
    if not settings.ai_available or settings.openai_api_key is None:
        print("OTD_OPENAI_API_KEY is missing. No requests made.")
        return 2
    failed = False
    async with AsyncOpenAI(
        api_key=settings.openai_api_key.get_secret_value(),
        timeout=45,
        max_retries=0,
    ) as sdk:
        for name in dict.fromkeys(checks):
            check, limit = CHECKS[name]
            adapter = SimpleNamespace(responses=SingleResponse(sdk, limit))
            try:
                await check(adapter, model)
            except Exception as exc:  # noqa: BLE001 - never leak an SDK error or payload via traceback
                stage = (
                    "provider attempted"
                    if adapter.responses.used
                    else "before provider"
                )
                print(f"FAIL {name} · {stage} · {_error_label(exc)}", flush=True)
                failed = True
            else:
                print(f"PASS {name} · {model}", flush=True)
    return int(failed)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--allow-paid", action="store_true", required=True)
    parser.add_argument("--model", default="gpt-5.4-mini")
    parser.add_argument("checks", choices=tuple(CHECKS), nargs="+")
    args = parser.parse_args()
    return asyncio.run(run(args.checks, args.model))


if __name__ == "__main__":
    raise SystemExit(main())
