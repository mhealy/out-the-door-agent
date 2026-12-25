from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.live_check import CHECKS, SingleResponse, run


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
