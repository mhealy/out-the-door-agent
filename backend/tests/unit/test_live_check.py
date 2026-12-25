from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.live_check import CHECKS, SingleResponse, run
from app.providers.followup_drafting import OpenAIFollowupDrafter
from app.providers.quote_extraction import OpenAIQuoteExtractor
from app.providers.research_synthesis import OpenAIResearchSynthesizer


@pytest.mark.parametrize("task", tuple(CHECKS))
async def test_synthetic_input_reaches_provider_once_even_on_an_invalid_response(task):
    check, limit = CHECKS[task]
    sdk = SimpleNamespace(
        responses=SimpleNamespace(
            parse=AsyncMock(return_value=SimpleNamespace(status="incomplete"))
        )
    )
    client = SimpleNamespace(responses=SingleResponse(sdk, limit))
    with pytest.raises(RuntimeError):
        await check(client, "test-model")
    sdk.responses.parse.assert_awaited_once()
    kwargs = sdk.responses.parse.await_args.kwargs
    assert kwargs["store"] is False
    assert kwargs["max_output_tokens"] == limit


async def test_missing_credential_stops_before_client_construction(monkeypatch):
    monkeypatch.setattr(
        "app.live_check.get_settings", lambda: SimpleNamespace(ai_available=False)
    )
    assert await run(["quote"], "test-model") == 2


@pytest.mark.parametrize(
    "factory",
    (OpenAIQuoteExtractor, OpenAIFollowupDrafter, OpenAIResearchSynthesizer),
)
async def test_in_app_clients_have_bounded_timeouts_and_no_extra_sdk_retries(factory):
    provider = factory.from_api_key(api_key="unused-test-key", model="test-model")
    async with provider._client as client:
        assert client.max_retries == 0
        assert 0 < client.timeout <= 75
