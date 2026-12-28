"""Adversarial model responses with real substrings but unsupported conclusions."""

from datetime import date

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.domain.message import DealerMessage
from app.providers.quote_extraction import QuoteExtractorOutput
from app.services.buyer import compare
from app.services.quote_reader import from_extraction
from app.services.quote_text import read_local


def extraction(
    finance="No financing required.",
    trade="No trade-in required.",
    products="No required add-ons.",
    expiry=None,
    addition="",
    accessory=None,
):
    cited = [
        ("sell", "selling_price", "Selling price $28,000."),
        ("doc", "dealer_fees", "Doc fee $250."),
        ("tax", "government_fees", "Tax, title and license $1,850."),
        ("total", "claimed_otd", "OTD $30,100."),
        ("bank", "financing_required", finance),
        ("trade", "trade_required", trade),
    ]
    if products:
        cited.append(("none", "explicit_no_addons_statement", products))
    if expiry:
        cited.append(("until", "expiration", expiry))
    if accessory:
        cited.append(("extra", "addons", accessory))
    body = " ".join(phrase for _, _, phrase in cited) + addition
    source = DealerMessage(
        id="buyer-copy",
        dealer_id="unspecified",
        source_provider="buyer",
        body=body,
        received_at="2026-12-27T00:01:00Z",
    )
    result = QuoteExtractorOutput.model_validate(
        {
            "extraction": {
                "selling_price": "28000",
                "claimed_otd": "30100",
                "financing_required": False,
                "trade_required": False,
                "explicit_no_addons_statement": bool(products),
                "expiration": "2027-11-15T00:00:00Z" if expiry else None,
                "dealer_fees": [
                    {"name": "Doc fee", "amount": "250", "evidence_id": "doc"}
                ],
                "government_fees": [
                    {"name": "State", "amount": "1850", "evidence_id": "tax"}
                ],
                "addons": [
                    {
                        "name": "Ceramic care",
                        "amount": "499",
                        "stated_mandatory": False,
                        "evidence_id": "extra",
                    }
                ]
                if accessory
                else [],
                "evidence_ids": [key for key, _, _ in cited],
                "extraction_confidence": 1,
            },
            "evidence": [
                {"id": key, "field_name": field, "excerpt": phrase}
                for key, field, phrase in cited
            ],
        }
    )
    return from_extraction(source, result)


def review(draft):
    draft.quote.reviewed = True
    return compare(
        CompareRequest(offers=[Offer(id="one", quote=draft.quote)]),
        today=date(2026, 12, 27),
    ).results[0]


@pytest.mark.parametrize(
    "field,text",
    [
        ("finance", "Financing options available."),
        ("finance", "No financing information was provided."),
        ("finance", "No financing offers apply."),
        ("finance", "No financing discount included."),
        ("finance", "Financing available upon approval."),
        ("trade", "Trade appraisals by appointment."),
        ("trade", "No trade value has been estimated."),
        ("trade", "No trade offers quoted here."),
        ("trade", "Trade-ins welcome."),
        ("products", "Accessory packages available."),
        ("products", "No add-ons are listed on this page."),
        ("products", "No required add-ons have been specified."),
    ],
)
def test_an_available_option_is_not_a_waiver(field, text):
    draft = extraction(**{field: text})
    assert not draft.quote.reviewed
    assert draft.quote.selling_price == 28000 and draft.quote.claimed_otd == 30100
    local = read_local(draft.quote.source)
    if field == "products":
        assert draft.quote.addons == local.quote.addons == "unknown"
    else:
        assert draft.quote.terms == local.quote.terms == "unknown"
    assert text in draft.fine_print and draft.notes
    assert review(draft).rank is None


def test_unrelated_citations_do_not_borrow_support_from_another_sentence():
    draft = extraction(
        "Financing options available.",
        "Trade appraisals by appointment.",
        "Accessory packages available.",
        addition=" No financing or trade-in required. No dealer-installed add-ons.",
    )
    assert draft.quote.terms == draft.quote.addons == "unknown"
    assert review(draft).rank is None


@pytest.mark.parametrize(
    "text",
    [
        "Quote prepared 11/15/2026.",
        "Appointment on 11/15/2027.",
        "Warranty ends 11/15/2027.",
        "Delivery scheduled for Nov. 15, 2027.",
        "No expiration.",
    ],
)
def test_unsupported_date_is_removed_not_shown_as_a_deadline(text):
    draft = extraction(expiry=text)
    assert draft.quote.expires_on is None
    assert text in draft.fine_print and any("expir" in note for note in draft.notes)


def test_disputed_expiry_uses_the_written_price_deadline():
    draft = extraction(expiry="Offer expires on November 15, 2028.")
    assert draft.quote.expires_on == date(2028, 11, 15)
    assert any("expir" in note for note in draft.notes)


def test_properly_cited_claims_stay_usable():
    draft = extraction(expiry="Offer expires 11/15/2027.")
    assert draft.quote.expires_on == date(2027, 11, 15)
    assert draft.quote.terms == "cash" and draft.quote.addons == "none"
    assert not draft.notes and review(draft).rank == 1


def test_suggested_optional_status_also_needs_support():
    draft = extraction(accessory="Ceramic coating $499.")
    assert draft.quote.charges[-1].kind == "unknown"
    assert review(draft).rank is None
    confirmed = extraction(accessory="Ceramic coating $499 optional.")
    assert confirmed.quote.charges[-1].kind == "optional"
    assert review(confirmed).rank == 1
