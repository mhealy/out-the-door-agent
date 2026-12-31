"""Replay reviewed labels through the real SDK and FastAPI without a network.

This tests serialization and policy, never the accuracy of a hosted model.
"""

import json
from datetime import date

import httpx
import pytest
from openai import AsyncOpenAI

from app.domain.buyer import CompareRequest, Offer, SuggestedQuote
from app.main import app
from app.providers.dealer_messages import FixtureDealerMessageProvider
from app.providers.quote_extraction import OpenAIQuoteExtractor, QuoteExtractorOutput
from app.providers.sample import SampleQuoteExtractor
from app.services.buyer import compare
from app.services.quote_reader import from_extraction


def inline_facts(labels: QuoteExtractorOutput) -> dict:
    """Encode the reviewed fixture in the provider's wire format, without IDs."""
    facts = labels.extraction.model_dump(mode="json", exclude={"evidence_ids"})
    excerpts = {e.id: e.excerpt for e in labels.evidence}

    def one(field):
        return next(e.excerpt for e in labels.evidence if e.field_name == field)

    for field in (
        "vehicle_vin",
        "stock_number",
        "selling_price",
        "claimed_otd",
        "financing_required",
        "trade_required",
        "expiration",
    ):
        if facts[field] is not None:
            facts[field] = {"value": facts[field], "excerpt": one(field)}
    for field in ("dealer_fees", "government_fees", "addons", "incentives"):
        for line in facts[field]:
            line["excerpt"] = excerpts[line.pop("evidence_id")]
    for name in ("no_addons", "all_fees_included"):
        field = f"explicit_{name}_statement"
        facts[f"{name}_excerpt"] = one(field) if facts.pop(field) else None
    questions = [
        e.excerpt for e in labels.evidence if e.field_name == "unresolved_questions"
    ]
    facts["unresolved_questions"] = [
        {"value": value, "excerpt": excerpt}
        for value, excerpt in zip(facts["unresolved_questions"], questions, strict=True)
    ]
    return facts


@pytest.mark.parametrize(
    ("case_id", "after_review"),
    [
        ("msg-fully-itemized", "ready"),
        ("msg-otd-without-itemization", "incomplete"),
        ("msg-plus-ttl", "incomplete"),
        ("msg-financing-rebate", "conditional"),
        ("msg-trade-assistance", "conditional"),
        ("msg-military-incentive", "conditional"),
        ("msg-college-incentive", "conditional"),
        ("msg-mandatory-addons", "ready"),
        ("msg-explicit-no-addons", "ready"),
        ("msg-inconsistent-math", "mismatch"),
        ("msg-wrong-vin", "mismatch"),
        ("msg-multiple-vehicles", "mismatch"),
        ("msg-expiring-quote", "expired"),
        ("msg-refusal-store-visit", "incomplete"),
        ("msg-prompt-injection", "incomplete"),
    ],
)
async def test_buyer_read_with_offline_sdk(case_id, after_review, monkeypatch):
    message = await FixtureDealerMessageProvider().get_message(case_id)
    labels = await SampleQuoteExtractor().extract(message)
    content = json.dumps(inline_facts(labels))
    requests = []

    async def simulate(request: httpx.Request):
        requests.append(json.loads(request.content))
        return httpx.Response(
            200,
            json={
                "id": "resp_example",
                "object": "response",
                "model": "offline",
                "created_at": 1787133600,
                "status": "completed",
                "output": [
                    {
                        "id": "example",
                        "role": "assistant",
                        "status": "completed",
                        "type": "message",
                        "content": [
                            {"type": "output_text", "annotations": [], "text": content}
                        ],
                    }
                ],
            },
        )

    async with (
        httpx.AsyncClient(transport=httpx.MockTransport(simulate)) as http,
        AsyncOpenAI(
            api_key="offline",
            base_url="https://mock.invalid/",
            http_client=http,
            max_retries=0,
        ) as sdk,
        httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as browser,
    ):
        extractor = OpenAIQuoteExtractor(client=sdk, model="offline")
        monkeypatch.setattr("app.api.buyer.get_live_quote_extractor", lambda: extractor)
        response = await browser.post(
            "/buyer/read", json={"mode": "openai", "text": message.body}
        )

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    [sent] = requests
    assert (
        sent["store"] is False
        and "tools" not in sent
        and sent["max_output_tokens"] == 4096
    )
    assert json.loads(sent["input"][1]["content"]) == {
        "message_id": "buyer-copy",
        "dealer_id": "unspecified",
        "subject": None,
        "vehicle_id": None,
        "dealer_message_body": message.body,
    }

    draft = SuggestedQuote.model_validate(response.json())
    assert draft == from_extraction(message, labels)
    assert draft.quote.reviewed is False
    reference = "KM8JCDD10SU000001" if case_id == "msg-wrong-vin" else draft.reference
    offer = Offer(id="entry", reference=reference, quote=draft.quote)
    query = CompareRequest(offers=[offer])
    today = date(2026, 8, 25)  # After the short offer, before the full quote expires.
    assert compare(query, today=today).best_ids == []
    draft.quote.reviewed = True
    [row] = compare(query, today=today).results
    assert row.status == after_review
    if after_review == "ready":
        assert row.rank == 1
        assert row.calculated_total == labels.extraction.claimed_otd
    else:
        assert row.rank is None
