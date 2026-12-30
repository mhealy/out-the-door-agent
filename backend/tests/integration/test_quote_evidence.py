"""Source locations are Unicode code point offsets into the buyer quote's text."""

from datetime import date

import pytest
from fastapi.testclient import TestClient

from app.domain.buyer import CompareRequest, Offer
from app.main import app
from app.services.buyer import compare
from app.services.quote_text import read_local

SOURCE = (
    "🔎 Lot 26 · Other vehicle MSRP $30,100. Optional deposit $250.\n"
    "$28,000 selling price\n"
    "$250 doc fee\n"
    "$250 processing fee\n"
    "$1,600 sales tax\n"
    "No required add-ons. No trade or financing required.\n"
    "Cash OTD $30,100. Your payment might be $250/mo."
)


def checked(quote):
    quote.reviewed = True
    result = compare(
        CompareRequest(offers=[Offer(id="car", quote=quote)]),
        today=date(2026, 7, 7),
    ).results[0]
    assert result.evidence_locations.keys() == result.evidence.keys()
    starts = {loc.start for loc in result.evidence_locations.values()}
    assert len(starts) == len(result.evidence)
    for key, location in result.evidence_locations.items():
        assert quote.source.startswith(result.evidence[key], location.start)
    return result


def test_source_locations_survive_reordering_equal_fees_and_ignore_installments():
    quote = read_local(SOURCE).quote
    quote.charges[0], quote.charges[1] = quote.charges[1], quote.charges[0]
    result = checked(quote)
    assert result.status == "ready"
    assert result.evidence["charges.0"] == result.evidence["charges.1"] == "$250"
    assert result.evidence_locations["claimed_otd"].start == SOURCE.rindex("$30,100")
    assert result.evidence_locations["charges.0"].start == SOURCE.index(
        "$250 processing"
    )
    assert result.evidence_locations["charges.1"].start == SOURCE.index("$250 doc")
    assert all(loc.labeled for loc in result.evidence_locations.values())


def test_an_edited_charge_name_cannot_steal_a_later_named_match():
    quote = read_local(SOURCE).quote
    quote.charges[1].name = "Paperwork"
    quote.charges.reverse()
    result = checked(quote)
    assert result.rank == 1
    assert result.evidence_locations["charges.1"].start == SOURCE.index(
        "$250 processing"
    )
    assert result.evidence_locations["charges.2"].start == SOURCE.index("$250 doc")


def test_a_buyer_identified_price_has_a_distinct_amount_only_location():
    quote = read_local(SOURCE).quote
    quote.source = SOURCE.replace("$1,600 sales tax", "Local collections $1,600")
    result = checked(quote)
    assert result.status == "ready"
    assert not result.evidence_locations["charges.2"].labeled
    assert result.evidence_locations["charges.0"].labeled


def test_multiple_charges_cannot_share_one_occurrence_even_when_the_price_is_balanced():
    quote = read_local(SOURCE).quote
    quote.source = SOURCE.replace("$250 processing fee\n", "")
    result = checked(quote)
    assert result.status == "mismatch" and result.rank is None
    assert "charges.1" not in result.evidence_locations


def test_optional_and_required_products_with_the_same_price_are_distinct():
    text = (
        "Selling price $20,000. No dealer fees. Tax $1,200.\n"
        "Optional warranty $500. Required wheel locks $500.\n"
        "OTD $21,700. No trade or financing required."
    )
    quote = read_local(text).quote
    quote.charges[-1], quote.charges[-2] = quote.charges[-2], quote.charges[-1]
    result = checked(quote)
    assert result.rank == 1
    assert result.evidence_locations["charges.0"].start == text.index("No dealer fees")
    assert result.evidence_locations["charges.2"].start == text.rindex("$500")
    assert result.evidence_locations["charges.3"].start == text.index("$500")


@pytest.mark.parametrize(
    "other",
    [
        "$250 deposit",
        "$250 MSRP",
        "$250 trade-in allowance",
        "$250 down payment",
        "$250 monthly payment",
        "$250 cash down",
        "$250 per week",
        "$250 due at signing",
        "$250 refundable deposit",
        "$250 documentation rebate",
        "$250 offered for a trade",
        "$250 loan balance",
        "$250 payment",
        "$250 interest",
        "250 deposit",
        "250 trade-in value",
        "Payment $250",
        "Interest charge $250",
    ],
)
def test_an_unrelated_amount_does_not_supply_a_missing_fee(other):
    quote = read_local(SOURCE).quote
    quote.source = SOURCE.replace("$250 processing fee", other)
    result = checked(quote)
    assert "charges.1" not in result.evidence
    assert result.rank is None


@pytest.mark.parametrize("source", ["", "Selling price $25,000. No dealer fees."])
def test_missing_price_is_never_given_a_location(source):
    quote = read_local(source).quote
    result = checked(quote)
    assert "claimed_otd" not in result.evidence_locations


def test_api_exposes_the_exact_locations_relative_to_the_returned_text():
    client = TestClient(app)
    read = client.post(
        "/buyer/read", json={"mode": "local", "text": "\n \t" + SOURCE + "  "}
    )
    quote = read.json()["quote"]
    result = client.post(
        "/buyer/compare", json={"offers": [{"id": "one", "quote": quote}]}
    )
    assert result.status_code == 200
    row = result.json()["results"][0]
    assert row["evidence_locations"]["charges.1"] == {
        "start": quote["source"].index("$250 processing"),
        "labeled": True,
    }
    assert SOURCE not in result.text
