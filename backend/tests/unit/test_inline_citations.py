"""Offline contract tests for the SDK adapter using the live-check transaction."""

import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest
from openai import AsyncOpenAI

from app.live_check import check_quote
from app.providers.dealer_messages import FixtureDealerMessageProvider
from app.providers.quote_extraction import OpenAIQuoteExtractor, QuoteExtractionError
from app.services.evidence_validation import EvidenceValidationError, validate_evidence
from app.services.quote_reader import from_extraction


def example_output() -> dict:
    unconditional = "No dealer financing or trade-in is required."
    return {
        "vehicle_vin": {
            "value": "KM8JCDD10SU000001",
            "excerpt": "For VIN KM8JCDD10SU000001",
        },
        "stock_number": None,
        "selling_price": {"value": "37950", "excerpt": "the selling price is $37,950."},
        "claimed_otd": {
            "value": "40315.00",
            "excerpt": "Your written cash OTD is $40,315.",
        },
        "dealer_fees": [
            {
                "name": "Documentation fee",
                "amount": "225",
                "stated_mandatory": True,
                "excerpt": "The required documentation fee is $225",
            }
        ],
        "government_fees": [
            {
                "name": "Tax, title and license",
                "amount": "2140",
                "stated_mandatory": None,
                "excerpt": "tax, title, and license total $2,140.",
            }
        ],
        "addons": [],
        "incentives": [],
        "financing_required": {"value": False, "excerpt": unconditional},
        "trade_required": {"value": False, "excerpt": unconditional},
        "expiration": None,
        "no_addons_excerpt": "We have no dealer-installed products or add-ons.",
        "all_fees_included_excerpt": None,
        "unresolved_questions": [],
        "extraction_confidence": 0.96,
    }


async def test_sdk_parses_inline_citations_and_application_owns_the_references():
    calls = []

    async def offline(request: httpx.Request):
        calls.append(json.loads(request.content))
        return httpx.Response(
            200,
            json={
                "id": "resp_test",
                "object": "response",
                "created_at": 1787133600,
                "status": "completed",
                "model": "test-model",
                "parallel_tool_calls": False,
                "tools": [],
                "tool_choice": "none",
                "output": [
                    {
                        "id": "msg_test",
                        "role": "assistant",
                        "status": "completed",
                        "type": "message",
                        "content": [
                            {
                                "type": "output_text",
                                "annotations": [],
                                "text": json.dumps(example_output()),
                            }
                        ],
                    }
                ],
            },
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(offline)) as http:
        client = AsyncOpenAI(
            api_key="offline", base_url="https://mock.invalid/", http_client=http
        )
        await check_quote(client, "test-model")
    assert len(calls) == 1
    schema = calls[0]["text"]["format"]["schema"]
    assert "evidence_id" not in json.dumps(schema)
    assert schema["additionalProperties"] is False
    assert calls[0]["store"] is False
    assert "tools" not in calls[0]


async def ask_mock(data):
    async def parse(**kwargs):
        parsed = kwargs["text_format"].model_validate(data)
        return SimpleNamespace(status="completed", output_parsed=parsed)

    client = SimpleNamespace(responses=SimpleNamespace(parse=parse))
    message = await FixtureDealerMessageProvider().get_message("msg-explicit-no-addons")
    output = await OpenAIQuoteExtractor(client=client, model="test-model").extract(
        message
    )
    return message, output


async def test_collection_and_conditional_facts_remain_individually_cited():
    data = example_output()
    incentive = "With $750 loyalty credit if you finance."
    missing = "The terms are not available yet."
    data["incentives"] = [
        {
            "name": "Loyalty",
            "amount": "750",
            "eligibility_condition": "loyalty",
            "requires_trade": None,
            "requires_financing": True,
            "excerpt": incentive,
        }
    ]
    data["unresolved_questions"] = [{"value": "Terms unavailable", "excerpt": missing}]
    message, output = await ask_mock(data)
    message = message.model_copy(
        update={"body": message.body + " " + incentive + " " + missing}
    )
    evidence = validate_evidence(message, output)
    citations = {e.id: e for e in evidence}
    assert len(citations) == len(output.extraction.evidence_ids) == 10
    assert citations[output.extraction.incentives[0].evidence_id].excerpt == incentive
    assert output.extraction.unresolved_questions == ["Terms unavailable"]
    assert from_extraction(message, output).quote.terms == "finance"


@pytest.mark.parametrize(
    "bad", ["Your cash total is $40,315.", "the selling price is $37,950."]
)
async def test_inline_citation_cannot_substitute_a_fabricated_excerpt_or_amount(bad):
    data = example_output()
    data["claimed_otd"]["excerpt"] = bad
    message, output = await ask_mock(data)
    with pytest.raises(EvidenceValidationError):
        from_extraction(message, output)


async def test_personal_quote_read_never_buys_a_second_attempt():
    responses = SimpleNamespace(
        parse=AsyncMock(return_value=SimpleNamespace(status="incomplete"))
    )
    extractor = OpenAIQuoteExtractor(
        client=SimpleNamespace(responses=responses), model="test-model"
    )
    source = await FixtureDealerMessageProvider().get_message("msg-explicit-no-addons")
    with pytest.raises(QuoteExtractionError):
        await extractor.extract(source.model_copy(update={"source_provider": "buyer"}))
    responses.parse.assert_awaited_once()
    assert 1 <= responses.parse.call_args.kwargs["max_output_tokens"] <= 4096


@pytest.mark.parametrize(
    "claim",
    ["Estimated OTD is $40,315.", "MSRP $40,315.", "OTD $40,315 plus TTL."],
)
async def test_citing_just_the_number_cannot_hide_the_written_qualification(claim):
    data = example_output()
    before = data["claimed_otd"]["excerpt"]
    data["claimed_otd"]["excerpt"] = "$40,315"
    message, output = await ask_mock(data)
    message = message.model_copy(update={"body": message.body.replace(before, claim)})
    with pytest.raises(EvidenceValidationError):
        from_extraction(message, output)


async def test_quotation_of_part_of_a_stock_number_is_not_an_identifier_match():
    data = example_output()
    data["stock_number"] = {"value": "345", "excerpt": "Stock: NEW-3450"}
    message, output = await ask_mock(data)
    message = message.model_copy(update={"body": message.body + "\nStock: NEW-3450"})
    with pytest.raises(EvidenceValidationError):
        from_extraction(message, output)


async def test_a_zero_fee_in_the_model_output_can_be_supported_by_an_explicit_denial():
    data = example_output()
    data["dealer_fees"][0].update(amount="0", excerpt="No dealer fees.")
    message, output = await ask_mock(data)
    message = message.model_copy(
        update={
            "body": message.body.replace(
                "The required documentation fee is $225,", "No dealer fees."
            )
        }
    )
    draft = from_extraction(message, output)
    assert draft.quote.charges[0].amount == 0
    assert not draft.quote.reviewed
