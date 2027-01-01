"""Real-looking arithmetic does not turn an illustration into a dealer offer."""

import json

import pytest
from fastapi.testclient import TestClient

from app.domain.buyer import CompareRequest, Offer
from app.main import app
from app.portable import dispatch
from app.services.buyer import compare
from app.services.quote_text import read_local
from tests.integration.test_repeated_questions import FORM
from tests.integration.test_request_answers import (
    CASH,
    DAY,
    SHEET,
    accepted,
    comparison,
)

DISCLAIMERS = [
    "Only an example.",
    "Just an example.",
    "Example only.",
    "For illustration only.",
    "For illustrative purposes only.",
    "This is a sample quote.",
    "This quote is a sample.",
    "This is only an illustration.",
    "The figures are illustrative only.",
    "These numbers are just an example.",
    "Sample worksheet:",
    "Hypothetical quote:",
    "This is hypothetical.",
    "This isn't a final offer.",
    "This isn’t our offer.",
    "These aren't our prices.",
    "Not our price.",
    "That is your suggested price.",
    "Your proposed price.",
    "This is the price you suggested.",
    "We have not confirmed this price.",
    "This price is not confirmed.",
    "The quote hasn't been confirmed.",
    "Not confirmed.",
    "Not an offer to sell.",
    "This is not an actual quote.",
]


def held(text, clause):
    for typed in (False, True):
        result = comparison(text, typed=typed)
        left = result.results[0]
        assert result.best_ids == ["east"]
        assert left.rank is left.finance_price is left.budget_remaining is None
        assert result.savings is None and not left.finance_review
        issue = next(i for i in left.issues if i.code == "unconfirmed")
        assert issue.request
        assert any(clause in item and item in text for item in issue.excerpts)


@pytest.mark.parametrize("clause", DISCLAIMERS)
@pytest.mark.parametrize("kind", ["heading", "closing", "answer"])
def test_example_or_customer_proposal_is_no_offer(clause, kind):
    if kind == "heading":
        text = clause + "\n" + SHEET + CASH
    elif kind == "closing":
        text = SHEET + CASH + "\n" + clause
    else:
        text = FORM.replace("$30,500.00", "$30,500.00. " + clause)
    held(text, clause)


@pytest.mark.parametrize(
    "extra",
    [
        "Payment illustration only.",
        "This payment is only an example.",
        "The website shows a sample quote.",
        "See the example worksheet in our brochure.",
        "The monthly payment is hypothetical.",
        "An illustration of the optional warranty is attached.",
        "This price is confirmed.",
        "We confirmed your requested price.",
        "The test drive is not confirmed.",
        "Pickup time is not confirmed.",
        "I have not confirmed the appointment.",
        "That isn't your only payment option.",
        "This is our actual offer, not an example.",
        "This quote is not a sample.",
        "Your old trade estimate was just an example.",
        "Your proposed price was accepted.",
        "This is not our only vehicle.",
        "The example on page two is for the monthly payment.",
    ],
)
def test_unrelated_examples_and_explicit_confirmation_leave_a_firm_offer(extra):
    accepted(SHEET + CASH + "\n" + extra)


@pytest.mark.parametrize(
    "clause",
    ["Only an example.", "This isn’t our offer.", "This price is not confirmed."],
)
def test_example_supplies_no_conditional_order_or_loan(clause):
    client = TestClient(app)
    text = SHEET + "Dealer financing only.\n" + clause
    for reviewed in (False, True):
        quote = read_local(text).quote
        quote.reviewed = reviewed
        request = CompareRequest(
            offers=[Offer(id="west", quote=quote)], require_source=True
        )
        row = compare(request, today=DAY).results[0]
        assert row.rank is row.finance_price is None
        assert not row.finance_review
        payload = request.model_dump(mode="json")
        online = client.post("/buyer/compare", json=payload)
        offline = json.loads(dispatch("/buyer/compare", json.dumps(payload)))
        assert online.status_code == 200 and online.json() == offline["data"]
        first = online.json()["results"][0]
        assert not first["finance_review"] and first["finance_price"] is None


@pytest.mark.parametrize(
    "suffix",
    [
        " (illustration only)",
        " (sample quote)",
        " — example only.",
        " for illustration only.",
        " (not our price)",
        " (your suggested price)",
        "\n** These numbers are only an example.",
        " — hypothetical price.",
    ],
)
def test_only_a_demonstration_cannot_be_attached_to_a_total(suffix):
    text = SHEET.replace("$30,500", "$30,500" + suffix) + CASH
    held(text, suffix.strip("\n ()*—."))


@pytest.mark.parametrize(
    "extra",
    [
        "The $500 monthly payment is for illustration only.",
        "The payment is a sample.",
        "Optional payment $420 (illustration only)",
        "Payment example only.",
        "Your sample quote was helpful.",
        "Your proposed price is confirmed.",
        "The tax is confirmed.",
        "Example only for the monthly payment.",
        "This is a sample payment.",
    ],
)
def test_a_price_disclaimer_cannot_be_inferred_from_a_single_word(extra):
    accepted(SHEET + CASH + "\n" + extra)


@pytest.mark.parametrize(
    "signature",
    [
        "sales@dealer.example",
        "Casey | sales@dealer.example | 602-555-0100",
        "Sales: sam.ortiz@stonebrooktoyota.example.",
        "https://cars.dealer.example/",
        "Visit https://www.example.com.",
        "www.example.test",
        "Your salesperson is Alex Example.",
        "Sam Sample, West Motors",
        "Example Motors",
        "Example.com",
        "Sample.net",
        "Example@west.example",
        "Sales@west.example\n\nMon-Fri 9am to 6pm",
    ],
)
def test_a_signature_address_or_domain_is_not_illustrative_pricing(signature):
    accepted(SHEET + CASH + "\n" + signature)


@pytest.mark.parametrize(
    "disclaimer",
    [
        "This is an example.",
        "Example:",
        "These are sample prices.",
        "Example prices only.",
        "For illustration only.",
    ],
)
def test_a_signature_and_disclaimer_are_both_read(disclaimer):
    signature = "sales@dealer.example"
    for end in [signature + "\n" + disclaimer, disclaimer + "\n" + signature]:
        held(SHEET + CASH + "\n" + end, disclaimer)
