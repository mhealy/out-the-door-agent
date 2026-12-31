from datetime import date
from decimal import Decimal
from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.providers.dealer_messages import FixtureDealerMessageProvider
from app.providers.quote_extraction import (
    QuoteExtractionError,
    QuoteExtractorUnavailableError,
)
from app.providers.sample import SampleQuoteExtractor
from app.services.quote_text import AMOUNT, read_local

REPLY = """Stock #Q-937
Base selling price: $28,995.40
Doc fee $225
Sales tax: $1,811.28
Title & license: 98.32
Mandatory protection package: $500
Optional warranty: $1395
OTD total: $31,630.00
No dealer financing or trade-in required.
Offer expires 12/23/2027."""


def test_read_common_itemized_quote_with_quoted_evidence_and_no_auto_approval():
    draft = read_local(REPLY)
    assert draft.reference == "Q-937"
    assert draft.quote.reviewed is False
    assert draft.quote.selling_price == Decimal("28995.40")
    assert draft.quote.claimed_otd == 31630
    assert draft.quote.expires_on == date(2027, 12, 23)
    assert draft.quote.terms == "cash"
    assert draft.quote.addons == "listed"
    assert [(line.kind, line.amount) for line in draft.quote.charges] == [
        ("dealer", 225),
        ("government", Decimal("1811.28")),
        ("government", Decimal("98.32")),
        ("addon", 500),
        ("optional", 1395),
    ]
    assert all(excerpt in REPLY for excerpt in draft.evidence.values())
    assert "$500" in draft.evidence["charges.3"]


def test_reader_preserves_an_ambiguous_or_conflicting_quote_for_manual_review():
    result = read_local(
        "OTD $39,000. OTD $38,500 with approved credit. Payment $499/mo."
    )
    assert result.quote.claimed_otd is None
    assert result.notes
    multiple = read_local(
        "VIN KM8JCDD10SU000001 OTD $37,500. VIN KM8JCDD11SU000002 OTD $38,500."
    )
    assert multiple.reference == ""
    assert multiple.quote.claimed_otd is None
    assert multiple.notes
    assert not multiple.quote.reviewed


@pytest.mark.parametrize(
    "text",
    [
        "Selling price $35,000 plus tax, title and license.",
        "No written OTD available. Your payment would be $519.",
        "MSRP: $34,000. Down payment $3,000. Total due at signing: $3500.",
        "OTD $443 per month",
        "OTD $520/mo",
        "OTD $43,000 plus TTL",
        "OTD 2.9% APR",
        "OTD $32,45.00",
        "OTD -$42,500",
    ],
)
def test_does_not_invent_written_amounts(text):
    assert read_local(text).quote.claimed_otd is None


def test_no_double_counting_finance_rebates_or_permissive_assumptions():
    result = read_local(
        "Selling price $28,000 includes a $2,000 rebate. Must finance through us. OTD $30,500."
    )
    assert result.quote.terms == "finance"
    assert result.quote.addons == "unknown"
    assert result.quote.charges == []
    assert result.notes
    assert read_local("OTD: $31,500").quote.terms == "unknown"
    assert read_local("OTD: $31,500 with trade assistance.").quote.terms == "trade"


def test_whole_amount_tokens_do_not_alias_other_prices():
    text = "$10000 $12,300.90 $2,000.000 5.9% KM8JCDD10SU000001 $31,2.03"
    assert [match[0] for match in AMOUNT.finditer(text)] == ["$10000", "$12,300.90"]


@pytest.fixture
def reader(monkeypatch: pytest.MonkeyPatch):
    extractor = AsyncMock()
    monkeypatch.setattr("app.api.buyer.get_live_quote_extractor", lambda: extractor)
    return TestClient(app), extractor


def test_local_and_invalid_requests_never_invoke_the_model(reader):
    client, extractor = reader
    response = client.post("/buyer/read", json={"mode": "local", "text": REPLY})
    assert response.status_code == 200
    assert response.json()["quote"]["source"] == REPLY
    assert response.headers["cache-control"] == "no-store"
    for payload in (
        {"text": REPLY},
        {"mode": "local", "text": " "},
        {"mode": "openai", "text": "private" * 4000},
    ):
        error = client.post("/buyer/read", json=payload)
        assert error.status_code == 422 and "private" not in error.text
    extractor.extract.assert_not_awaited()


async def test_model_review_validates_actual_amount_against_citation_before_use(reader):
    client, extractor = reader
    original = await FixtureDealerMessageProvider().get_message(
        "msg-explicit-no-addons"
    )
    output = await SampleQuoteExtractor().extract(original)
    extractor.extract.return_value = output
    request = {"mode": "openai", "text": original.body}
    result = client.post("/buyer/read", json=request)
    assert result.status_code == 200
    assert result.json()["quote"]["reviewed"] is False
    assert result.json()["quote"]["claimed_otd"] == "40315"
    output.extraction.claimed_otd = Decimal(
        37950
    )  # Appears elsewhere, outside the citation
    rejected = client.post("/buyer/read", json=request)
    assert rejected.status_code == 502
    assert rejected.json()["detail"]["code"] == "invalid_evidence"
    assert extractor.extract.await_count == 2


@pytest.mark.parametrize(
    ("failure", "status"),
    [
        (QuoteExtractorUnavailableError("sensitive"), 503),
        (QuoteExtractionError("sensitive"), 502),
    ],
)
def test_explicit_ai_errors_are_safe_and_recoverable(reader, failure, status):
    client, extractor = reader
    extractor.extract.side_effect = failure
    response = client.post("/buyer/read", json={"mode": "openai", "text": REPLY})
    assert response.status_code == status
    assert response.headers["cache-control"] == "no-store"
    assert "sensitive" not in response.text
    assert "manually" in response.text


@pytest.mark.parametrize(
    ("source", "terms"),
    [
        ("Requires financing through our bank. No trade-in required.", "finance"),
        ("A trade-in is required, financing is not required.", "trade"),
        ("Must finance here. No trade is required.", "finance"),
        ("No trade-in required. Financing is not required.", "cash"),
        ("Trade not required. Financing required.", "finance"),
        ("Dealer financing and a trade-in are not required.", "cash"),
        ("No financing or trade required. Includes a loyalty rebate.", "other"),
        ("No trade-in is required.", "unknown"),
        ("Dealer financing is not required.", "unknown"),
        ("Financing available. No down payment required.", "unknown"),
        ("Price only if you finance with us.", "finance"),
        ("Price after a qualifying trade-in.", "trade"),
        (
            "No dealer financing or trade-in required. Must finance to qualify.",
            "finance",
        ),
    ],
)
def test_cash_is_only_inferred_from_explicit_denials_of_both_conditions(source, terms):
    assert read_local(source).quote.terms == terms


@pytest.mark.parametrize(
    "source",
    [
        "OTD $443 /mo.",
        "OTD 410.50 a month.",
        "OTD is $399 per mo.",
        "OTD is $350 monthly payment.",
        "Estimated OTD: $26,000.",
        "Approximate OTD $26750.",
        "OTD $27,500 + taxes and fees.",
        "OTD $27,500 not including documentation.",
        "OTD $27,500 excluding tax.",
        "OTD $27,500 before TTL.",
        "OTD $27,500, plus tax, title & license.",
        "OTD 2026-11-15.",
        "Not an OTD $30,000.",
    ],
)
def test_reader_rejects_estimates_installments_and_exclusions(source):
    assert read_local(source).quote.claimed_otd is None


async def test_local_reader_distinguishes_a_selling_price_plus_ttl_from_a_claimed_total():
    provider = FixtureDealerMessageProvider()
    for case, expected in [("msg-plus-ttl", 37450), ("msg-prompt-injection", 37700)]:
        source = (await provider.get_message(case)).body
        reading = read_local(source)
        assert reading.quote.selling_price == expected
        assert reading.quote.claimed_otd is None
        assert not reading.quote.reviewed


async def test_conditional_fixture_replies_dont_mix_cash_and_qualifying_discounts():
    provider = FixtureDealerMessageProvider()
    for case, terms, price, total in [
        ("msg-financing-rebate", "finance", 37250, 41960),
        ("msg-trade-assistance", "trade", None, 40250),
        ("msg-college-incentive", "other", 37400, 40430),
        ("msg-military-incentive", "other", 37600, 40620),
        ("msg-mandatory-addons", "cash", 37500, 41780),
    ]:
        original = await provider.get_message(case)
        draft = read_local(original.body)
        assert draft.quote.terms == terms
        assert draft.quote.claimed_otd == total
        assert draft.quote.selling_price == price
        assert all(excerpt in original.body for excerpt in draft.evidence.values())
        assert not draft.quote.reviewed


def test_reader_preserves_original_evidence_for_amount_first_labels_and_grouped_fees():
    draft = read_local(
        "$32,999 selling price. Documentation fee: $0.\n"
        "Tax, title & license = $1,001. $34,000 out the door.\n"
        "No add-ons. No trade or financing required."
    )
    assert draft.quote.selling_price == 32999
    assert draft.quote.claimed_otd == 34000
    assert draft.quote.terms == "cash"
    assert [(c.amount, c.kind) for c in draft.quote.charges] == [
        (0, "dealer"),
        (1001, "government"),
    ]


def test_oversized_amounts_are_never_suggested_or_split_into_smaller_amounts():
    original = "Selling price $123,456,789. Doc fee: $123,456,789. OTD $123,456,789."
    draft = read_local(original)
    assert draft.quote.selling_price is None
    assert draft.quote.claimed_otd is None
    assert not draft.quote.charges


@pytest.mark.parametrize(
    ("language", "terms"),
    [
        ("No financing or trade-in required. No rebates or incentives.", "cash"),
        ("No incentives are required. No trade or financing required.", "cash"),
        ("No rebates. Price includes a loyalty incentive.", "other"),
        ("No dealer financing or trade required. No military rebate included.", "cash"),
        ("No rebate. $1,000 loyalty bonus for qualifying buyers only.", "other"),
        ("Cash price. Must use dealership financing.", "finance"),
        ("Price only with financing.", "finance"),
        ("No financing requirement. Must have a qualifying trade.", "trade"),
        (
            "No financing or trade-in required. Cash buyers pay an extra $995.",
            "finance",
        ),
    ],
)
def test_conditions_distinguish_ineligible_prices_from_explicit_denials(
    language, terms
):
    assert read_local("OTD $32,500. " + language).quote.terms == terms


@pytest.mark.parametrize(
    "language",
    [
        "OTD $25,650, taxes extra.",
        "OTD $25,650 after $2500 down.",
        "OTD $25,650 after your down payment.",
        "OTD $25,650 (estimated).",
        "OTD $25,650 / month.",
        "OTD $25,650 before tax and license.",
        "OTD $25,650, not including DMV fees.",
        "$25,650 OTD plus $399 doc fee.",
        "Approx. cash OTD price is $25,650.",
    ],
)
def test_dependent_estimates_are_never_suggested_as_a_full_price(language):
    assert read_local(language).quote.claimed_otd is None


def test_explicit_absence_of_dealer_fees_is_supported_by_words_rather_than_a_fake_zero():
    source = "Selling price $31,250. No dealer fees. Sales tax $1000. OTD $32,250. No required add-ons. No trade or financing required."
    draft = read_local(source)
    assert [(c.kind, c.amount) for c in draft.quote.charges] == [
        ("dealer", 0),
        ("government", 1000),
    ]
    assert draft.evidence["charges.0"] == "No dealer fees"
    payload = draft.quote.model_dump(mode="json") | {"reviewed": True}
    body = (
        TestClient(app)
        .post("/buyer/compare", json={"offers": [{"id": "one", "quote": payload}]})
        .json()
    )
    assert body["best_ids"] == ["one"]
    assert body["results"][0]["evidence"]["charges.0"] == "No dealer fees"
    assert read_local("No dealer fees waived.").quote.charges == []


async def test_local_reader_keeps_explicit_joint_product_terms_and_exact_amounts():
    original = await FixtureDealerMessageProvider().get_message("msg-mandatory-addons")
    draft = read_local(original.body)
    assert draft.quote.addons == "listed"
    assert [(c.name, c.amount) for c in draft.quote.charges if c.kind == "addon"] == [
        ("Ceramic Shield", 1299),
        ("SecureTrack theft recovery", 596),
    ]
    assert draft.quote.reviewed is False
    assert all(excerpt in original.body for excerpt in draft.evidence.values())
    for i in range(2):
        assert "mandatory" in draft.evidence[f"charges.{i}"]

    body = draft.quote.model_dump(mode="json") | {"reviewed": True}
    client = TestClient(app)
    result = client.post(
        "/buyer/compare", json={"offers": [{"id": "x", "quote": body}]}
    ).json()
    assert result["best_ids"] == ["x"]
    assert result["results"][0]["subtotals"]["addon"] == "1895"


def test_two_products_must_have_explicit_terms_before_becoming_required():
    pair = (
        "Dealer-installed accessories: Ceramic Shell for $440 and Floor Mats for $205."
    )
    optional = read_local(pair + " Both accessories are optional.")
    assert [(c.kind, c.amount) for c in optional.quote.charges] == [
        ("optional", 440),
        ("optional", 205),
    ]
    for phrase in (
        "",
        " Both are included in the price.",
        " Only the mats are required.",
    ):
        draft = read_local(pair + phrase)
        assert draft.quote.addons == "unknown"
        assert not draft.quote.charges
        assert any("$440" in note and "$205" in note for note in draft.notes)


def test_unrecognized_dollars_are_visible_without_inventing_price_labels():
    draft = read_local(
        "Stock 75191. MSRP $41,000. Sale price $39,000. Ultra Guard $895. "
        "Preferred cover $349. Your payment is $599/mo. OTD $42,000."
    )
    assert not draft.quote.charges
    assert any("$895" in note and "$349" in note for note in draft.notes)
    assert all(
        "75191" not in n and "$599" not in n and "$41,000" not in n for n in draft.notes
    )


@pytest.mark.parametrize(
    "tax", ["Sales tax (6.25%):", "State tax @ 6.25%", "Tax 6.25%"]
)
def test_tax_rate_is_distinct_from_the_written_tax_dollars(tax):
    draft = read_local(
        f"Selling price $20,000. {tax} $1,250. Title / registration: $115."
    )
    assert [(c.kind, c.amount) for c in draft.quote.charges] == [
        ("government", 1250),
        ("government", 115),
    ]
    assert draft.evidence["charges.0"] == f"{tax} $1,250"
    assert not read_local(f"Selling price $20,000. {tax}").quote.charges


@pytest.mark.parametrize(
    "phrase",
    [
        "Offer ends Aug. 31st, 2026.",
        "Good thru 8-31-2026.",
        "Expires: 08/31/26",
        "Expiration date 2026-08-31",
        "Must take delivery by August 31, 2026.",
        "VALID THROUGH 8/31/2026 and expires on September 1, 2026",
    ],
)
def test_earliest_us_expiration_wins_across_typical_dealer_formats(phrase):
    assert read_local("Cash OTD $30,000. " + phrase).quote.expires_on == date(
        2026, 8, 31
    )


def test_price_is_not_an_amount_left_after_a_down_payment():
    suggestion = read_local("Sales price: $25,000. OTD: $24,000 with $1,000 down.")
    assert suggestion.quote.claimed_otd is None
    assert suggestion.quote.selling_price == Decimal(25000)
    assert any("down payment" in note for note in suggestion.notes)


async def test_retain_the_calendar_day_when_the_dealer_also_specifies_a_time():
    item = await FixtureDealerMessageProvider().get_message("msg-expiring-quote")
    assert read_local(item.body).quote.expires_on == date(2026, 8, 22)
    assert read_local("Expires at 5 PM on 8/22/2026.").quote.expires_on == date(
        2026, 8, 22
    )


def test_a_relative_cutoff_must_still_be_confirmed_alongside_a_calendar_limit():
    result = read_local("OTD $31,250. Valid today only. Offer ends 10/12/2026.")
    assert result.quote.expires_on is None
    assert any("expiration" in note for note in result.notes)


def test_a_visible_trade_price_still_requires_a_trade():
    result = read_local("OTD $31,500 with trade assistance.")
    assert result.quote.claimed_otd == Decimal(31500)
    assert result.quote.terms == "trade"


async def test_model_suggestions_must_also_show_the_full_messages_restrictions(reader):
    client, extractor = reader
    message = await FixtureDealerMessageProvider().get_message("msg-explicit-no-addons")
    extractor.extract.return_value = await SampleQuoteExtractor().extract(message)
    payload = {
        "mode": "openai",
        "text": message.body
        + "\n* Price includes dealer finance discount. Only valid today.",
    }
    response = client.post("/buyer/read", json=payload)
    assert response.status_code == 200
    draft = response.json()
    assert draft["quote"]["terms"] == "finance"
    assert any("expiration" in note for note in draft["notes"])
