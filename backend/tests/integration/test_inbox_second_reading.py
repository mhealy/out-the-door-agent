"""Buyer-requested correction mode uses the same response and original citations."""

from decimal import Decimal
from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.buyer import amount_fields
from app.services.quote_reader import from_extraction
from tests.integration.test_inbox_citations import check, worksheet


@pytest.fixture
def model(monkeypatch):
    extractor = AsyncMock()
    monkeypatch.setattr("app.api.buyer.get_live_quote_extractor", lambda: extractor)
    client = TestClient(app)

    def read(message, output, *, keep=True, status=200):
        extractor.extract.return_value = output
        extractor.extract.reset_mock()
        request = {"text": message.body, "mode": "openai"}
        if keep:
            request["keep_supported_fields"] = True
        result = client.post("/buyer/read", json=request)
        assert result.status_code == status, result.text[:100]
        assert result.headers["cache-control"] == "no-store"
        extractor.extract.assert_awaited_once()
        assert extractor.extract.call_args.args[0].body == message.body
        return result.json()

    return read


def example():
    return worksheet("Selling price {}", "OTD {}")


def test_honors_the_original_strict_contract_and_never_buys_a_retry(model):
    message, output = example()
    baseline = output.model_copy(deep=True)
    assert model(message, output, keep=False) == model(message, output)
    assert baseline == output
    output.extraction.claimed_otd += Decimal(1)
    assert (
        model(message, output, keep=False, status=502)["detail"]["code"]
        == "invalid_evidence"
    )
    partial = model(message, output)
    assert partial["omitted_fields"] == ["claimed_otd"]
    assert partial["quote"]["claimed_otd"] is None
    assert "claimed_otd" not in partial["evidence"]
    assert Decimal(partial["quote"]["selling_price"]) == 26700
    assert len(partial["quote"]["charges"]) == 3
    assert partial["quote"]["reviewed"] is False
    assert partial["quote"]["terms"] == "unknown"
    assert partial["quote"]["source"] == message.body
    assert "29401" not in str(partial)


@pytest.mark.parametrize("error", ["invented", "borrowed", "wrong_role", "whole_reply"])
def test_discard_one_bad_charge_and_keep_separate_fee_evidence_in_order(model, error):
    message, output = example()
    bad = output.evidence[2]
    if error == "invented":
        bad.excerpt = "Tax at this address 2,325.00"
    if error == "borrowed":
        bad.excerpt = "Title 150.00"
    if error == "wrong_role":
        bad.excerpt = output.evidence[1].excerpt
        output.extraction.government_fees[0].amount = Decimal(225)
    if error == "whole_reply":
        bad.excerpt = "225.00"
        output.extraction.government_fees[0].amount = Decimal(225)
    original = output.model_copy(deep=True)
    partial = model(message, output)
    assert original == output
    assert partial["omitted_fields"] == ["government_fees"]
    assert partial["quote"]["terms"] == "unknown"
    assert [r["name"] for r in partial["quote"]["charges"]] == ["Doc fee", "Title"]
    assert partial["evidence"] == {
        "selling_price": "Selling price 26,700.00",
        "claimed_otd": "OTD 29,400.00",
        "charges.0": "Doc Fee 225.00",
        "charges.1": "Title 150.00",
    }
    assert "Tax at this address" not in str(partial)
    assert all(e in message.body for e in partial["evidence"].values())


def test_only_the_name_of_an_omitted_group_is_exposed():
    message, output = example()
    duplicate = output.extraction.dealer_fees[0].model_copy(deep=True)
    duplicate.name = "Made up thing"
    output.extraction.dealer_fees.append(duplicate)
    draft = from_extraction(message, output, keep_supported_fields=True)
    assert draft.omitted_fields == ["dealer_fees"]
    assert "Made up thing" not in draft.model_dump_json()
    assert len(draft.quote.charges) == 3
    assert set(amount_fields(draft.quote)) == set(draft.evidence)
    # Even when the supported numbers add up, checking review alone must fail.
    assert check(draft.quote).rank is None


def test_transposed_amounts_do_not_destroy_independent_charges_or_become_an_offer(
    model,
):
    message, output = worksheet("Price {}", "Total {}", swapped=True, cropped=True)
    partial = model(message, output)
    assert set(partial["omitted_fields"]) == {"selling_price", "claimed_otd"}
    assert partial["quote"]["selling_price"] is partial["quote"]["claimed_otd"] is None
    assert [Decimal(c["amount"]) for c in partial["quote"]["charges"]] == [
        225,
        2325,
        150,
    ]
    assert len(partial["evidence"]) == 3


def test_restores_exact_whitespace_span_without_mutating_the_model_output(model):
    message, output = example()
    message.body = message.body.replace("Doc Fee 225.00", "Doc\tFee  \n225.00")
    response = model(message, output)
    assert not response["omitted_fields"]
    assert response["evidence"]["charges.0"] == "Doc\tFee  \n225.00"
    assert output.evidence[1].excerpt == "Doc Fee 225.00"


@pytest.mark.parametrize(
    "diff", ["Doc fee 225.00", "DocFee 225.00", "Doc Fee 22 5.00", "Doc Fee 225,00"]
)
def test_normalizing_spacing_never_joins_words_or_changes_digits_or_punctuation(
    model, diff
):
    message, output = example()
    output.evidence[1].excerpt = diff
    response = model(message, output)
    assert response["omitted_fields"] == ["dealer_fees"]
    assert {e["name"] for e in response["quote"]["charges"]} == {"Sales tax", "Title"}


def test_ambiguous_space_repair_does_not_pick_one_of_two_rows(model):
    message, output = example()
    message.body = message.body.replace(
        "Doc Fee 225.00", "Doc  Fee 225.00\nDoc Fee\t225.00"
    )
    response = model(message, output)
    assert response["omitted_fields"] == ["dealer_fees"]


@pytest.mark.parametrize("broken", ["structure", "term", "identifier", "all"])
def test_do_not_relax_structural_or_identity_checks_or_offer_empty_data(model, broken):
    message, output = example()
    if broken == "structure":
        output.evidence[0].id = output.evidence[1].id
    if broken == "term":
        output.evidence[5].excerpt = "A trade is never required."
    if broken == "identifier":
        output.extraction.stock_number = "X345"
        output.extraction.evidence_ids.append("extra")
        output.evidence.append(
            output.evidence[0].model_copy(
                update={
                    "field_name": "stock_number",
                    "excerpt": "Stock #X345",
                    "id": "extra",
                }
            )
        )
    if broken == "all":
        for row in output.evidence[:5]:
            row.excerpt = "Wrong excerpt"
    response = model(message, output, status=502)
    assert response["detail"]["code"] == "invalid_evidence"
    assert not any(
        text in str(response) for text in ["X345", "Wrong excerpt", "26,700"]
    )


def test_adverse_terms_survive_a_missing_money_citation(model):
    message, output = example()
    output.evidence[3].excerpt = "Title Fee 150.00"
    message.body = message.body.replace("No financing required.", "Financing required.")
    output.extraction.financing_required = True
    output.evidence[6].excerpt = "Financing required."
    response = model(message, output)
    assert response["quote"]["terms"] == "finance"
    assert "finance" in response["restrictions"]
    assert response["omitted_fields"] == ["government_fees"]
