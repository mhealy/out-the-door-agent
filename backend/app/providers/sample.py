"""Explicit sample adapters, scoped to the bundled training scenario only."""

import json

from app.domain.followup import (
    FollowupDraft,
    FollowupDraftContext,
    FollowupDraftRequest,
)
from app.domain.message import DealerMessage
from app.domain.research import ResearchFindingDraft, ResearchSource, ResearchTarget
from app.providers.dealer_messages import (
    DEFAULT_FIXTURE_PATH,
    FixtureDealerMessageProvider,
)
from app.providers.quote_extraction import QuoteExtractionError, QuoteExtractorOutput

EXPECTED_PATH = (
    DEFAULT_FIXTURE_PATH.parents[1] / "expected" / "quote_analysis_expected.json"
)


class SampleQuoteExtractor:
    """Replay reviewed labels only for the exact original dealer, vehicle and body."""

    def __init__(self) -> None:
        self._messages = FixtureDealerMessageProvider()
        self._labels = {
            row["case_id"]: QuoteExtractorOutput.model_validate(
                {"extraction": row["extraction"], "evidence": row["evidence"]}
            )
            for row in json.loads(EXPECTED_PATH.read_text(encoding="utf-8"))
        }

    async def extract(self, message: DealerMessage) -> QuoteExtractorOutput:
        # The persisted receipt has its own UUID and timestamp.
        for original in await self._messages.list_messages():
            if (
                message.source_provider == "fixture"
                and message.dealer_id == original.dealer_id
                and message.vehicle_id == original.vehicle_id
                and message.body == original.body
                and original.id in self._labels
            ):
                return self._labels[original.id].model_copy(deep=True)
        raise QuoteExtractionError("This message is outside the sample collection.")


class SampleFollowupDrafter:
    async def draft(self, context: FollowupDraftContext) -> FollowupDraft:
        return FollowupDraft(
            subject="Written quote clarification",
            requests=[
                FollowupDraftRequest(
                    requirement_id=item.id, text=item.wording_options[0]
                )
                for item in context.requirements
            ],
        )


class SampleResearchSynthesizer:
    async def synthesize(
        self, *, target: ResearchTarget, sources: list[ResearchSource]
    ) -> ResearchFindingDraft:
        # Surface the actual source excerpts without inferring package identity.
        return ResearchFindingDraft(
            target_id=target.target_id,
            target_name=target.canonical_name,
            summary=(
                f"The sources do not identify the exact {target.canonical_name} "
                "package on this vehicle. Ask for the product agreement before deciding."
            ),
            what_it_appears_to_include=[
                source.excerpt for source in sources if len(source.excerpt) <= 400
            ],
            limitations=[
                "The dealer has not confirmed the vendor, coverage, duration or exclusions."
            ],
            source_ids=[source.id for source in sources],
            support_status="INSUFFICIENT",
        )
