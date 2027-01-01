"""The bundled walkthrough is a named provider, independent of API billing."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.demo import preflight_demo, reset_demo
from app.dependencies import (
    get_followup_drafter,
    get_live_quote_extractor,
    get_quote_extractor,
    get_research_synthesizer,
)
from app.main import app
from app.providers.dealer_messages import FixtureDealerMessageProvider
from app.providers.quote_extraction import (
    QuoteExtractionError,
    QuoteExtractorUnavailableError,
)
from app.services.evidence_validation import validate_evidence


@pytest.fixture(autouse=True)
def isolate_settings(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("OTD_DEMO_MODE", "sample")
    monkeypatch.setenv("OTD_OPENAI_API_KEY", "")
    providers = (
        get_settings,
        get_quote_extractor,
        get_live_quote_extractor,
        get_followup_drafter,
        get_research_synthesizer,
    )
    for provider in providers:
        provider.cache_clear()
    yield
    for provider in providers:
        provider.cache_clear()


async def test_every_example_preserves_source_evidence_even_with_new_receipt_id() -> (
    None
):
    extractor = get_quote_extractor()
    messages = await FixtureDealerMessageProvider().list_messages()
    assert len(messages) == 15
    for original in messages:
        received = original.model_copy(update={"id": "new-receipt-id"})
        output = await extractor.extract(received)
        assert {item.source_id for item in validate_evidence(received, output)} <= {
            received.id
        }
    for edit in (
        {"body": "Another price"},
        {"dealer_id": "other"},
        {"source_provider": "user"},
    ):
        with pytest.raises(QuoteExtractionError):
            await extractor.extract(messages[0].model_copy(update=edit))


def test_sample_preflight_and_quote_review_do_not_require_or_expose_a_key(
    tmp_path: Path,
) -> None:
    settings = Settings(
        database_url=f"sqlite:///{tmp_path / 'main.db'}",
        langgraph_checkpoint_path=tmp_path / "graph.db",
    )
    reset_demo(settings)
    report = preflight_demo(settings)
    assert report.ready
    assert "sample" in report.render()
    client = TestClient(app)
    assert client.get("/capabilities").json() == {
        "demo_mode": "sample",
        "ai_available": False,
    }
    quote = client.post(
        "/quotes/analyze", json={"message_id": "msg-explicit-no-addons"}
    )
    assert quote.status_code == 200
    result = quote.json()
    assert result["assessment"]["reconciled"] is True
    assert result["extraction"]["claimed_otd"] == "40315"


async def test_live_mode_never_silently_substitutes_sample_answers(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv("OTD_DEMO_MODE", "live")
    message = (await FixtureDealerMessageProvider().list_messages())[0]
    with pytest.raises(QuoteExtractorUnavailableError):
        await get_quote_extractor().extract(message)


def test_free_reader_and_sample_paths_ignore_even_a_configured_model(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv("OTD_OPENAI_API_KEY", "sentinel-disabled-no-network")

    def forbidden(**kwargs):
        pytest.fail("A free or invalid request constructed a paid client")

    monkeypatch.setattr(
        "app.providers.quote_extraction.OpenAIQuoteExtractor.from_api_key", forbidden
    )
    client = TestClient(app)
    caps = client.get("/capabilities")
    assert caps.json() == {"demo_mode": "sample", "ai_available": True}
    assert "sentinel" not in caps.text
    assert client.get("/buyer/example").status_code == 200
    assert (
        client.post(
            "/buyer/read", json={"mode": "local", "text": "OTD $23,220"}
        ).status_code
        == 200
    )
    assert (
        client.post("/buyer/read", json={"mode": "openai", "text": ""}).status_code
        == 422
    )
    assert client.post("/buyer/read", json={"text": "OTD $23,220"}).status_code == 422
    assert (
        client.post(
            "/quotes/analyze", json={"message_id": "msg-explicit-no-addons"}
        ).status_code
        == 200
    )
