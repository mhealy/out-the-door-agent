"""A dealer may annotate the selling price separately from the final amount."""

import json

import pytest
from fastapi.testclient import TestClient

from app.domain.buyer import CompareRequest, Offer
from app.main import app
from app.portable import dispatch
from app.services.buyer import compare
from app.services.quote_text import read_local
from tests.integration.test_request_answers import (
    CASH,
    DAY,
    FIELD,
    SHEET,
    accepted,
    comparison,
    held,
)

LINE = "Selling price $28,320"
EXPLANATION = "[our price before tax and fees]"
SELLING = "Selling price:\n28,320.00 " + EXPLANATION
ANSWER = FIELD.rstrip() + "\nNo, same price for everybody."


def with_note(line=SELLING, answer=CASH):
    return SHEET.replace(LINE, line) + answer


@pytest.mark.parametrize(
    "line",
    [
        SELLING,
        LINE + " " + EXPLANATION,
        "Selling price: $28,320 [our price before taxes and fees].",
        "Selling price:\r\n  $28,320.00   (Our price before tax and fees)",
        "SELLING PRICE: 28,320.00 [OUR PRICE BEFORE TAX AND FEES]",
    ],
)
def test_price_field_explains_one_component_without_qualifying_the_total(line):
    text = with_note(line)
    accepted(text)
    row = comparison(text, typed=False).results[0]
    assert row.calculated_total == 30500
    assert row.evidence_locations["selling_price"].start == text.index("28,320") - int(
        "$" in line
    )


@pytest.mark.parametrize(
    "note",
    [
        "[our total before tax and fees]",
        "[our price before tax and fees, including delivery]",
        "[our price before tax and fees and required options]",
        "(our price before tax and fees]",
        "[our price before tax and fees",
        "[this price before tax and fees]",
        "[our price before tax and fees, buyer pays after delivery]",
        "[our price before tax and fees] plus $900 at delivery",
        "Our price before tax and fees.",
        "[our quoted price before tax and fees]",
    ],
)
def test_an_ambiguous_or_unfinished_annotation_cannot_supply_a_price(note):
    held(with_note(LINE + " " + note), "partial_total")


@pytest.mark.parametrize(
    "field",
    [
        "Doc fee $225",
        "Title and registration $185",
        "Sales tax $1,770",
        "Out the door $30,500",
        "No required add-ons.",
        "Stock QT-17.",
    ],
)
def test_price_annotation_on_any_other_field_does_not_get_the_waiver(field):
    held((SHEET + CASH).replace(field, field + " " + EXPLANATION), "partial_total")


@pytest.mark.parametrize(
    "extra",
    [
        "\nThis price is before tax.",
        "\nOur price before tax and fees.",
        "\nOur price excludes tax.",
        "\nSales tax is extra.",
        "\nDelivery is extra.",
        "\nYou still owe the registration fee.",
        "\nThe out the door price is an estimate.",
    ],
)
def test_full_price_still_has_to_cover_everything(extra):
    held(with_note() + extra, "partial_total")


@pytest.mark.parametrize(
    "source",
    [
        with_note().replace("Sales tax $1,770\n", "").replace("30,500", "28,730"),
        with_note().replace("Title and registration $185", "Title and registration:"),
        with_note().replace("Doc fee $225\n", ""),
        with_note().replace("Out the door $30,500\n", ""),
        with_note().replace("30,500", "30,700"),
        with_note().replace("Doc fee $225", "Selling price $28,820\nDoc fee $225"),
        with_note().replace("Sales tax $1,770", "Sales tax $1,770\nRequired tint $900"),
    ],
)
def test_ordinary_evidence_and_math_checks_still_apply(source):
    for typed in (False, True):
        west = comparison(source, typed=typed).results[0]
        assert west.rank is west.budget_remaining is west.finance_price is None


@pytest.mark.parametrize(
    "answer",
    [
        "No, same price for everybody.",
        "no, same price for everyone",
        "NO, THE SAME PRICE FOR EVERYBODY.",
        "No, everyone gets the same price!",
        "No, everybody gets the same price.",
        "No, same price for all buyers.",
    ],
)
def test_same_price_restatement_completes_the_written_answer(answer):
    accepted(SHEET + FIELD.rstrip() + "\n" + answer)


@pytest.mark.parametrize(
    "condition",
    [
        ", unless you pay cash.",
        " only if you use our lender.",
        "\nExcept for cash buyers.",
        " (for qualified customers only).",
        "\n**Unless you use your own bank.",
        ".\nBut a trade-in is required.",
        ".\nDealer financing: Yes.",
        "\nOnly for members.",
        ".\nFirst responders only.",
        ".\nCash customers pay $250 more.",
        "?",
        " if you buy the protection plan.",
        ".\nSubject to credit approval.",
    ],
)
def test_same_price_cannot_hide_a_condition_next_to_the_answer(condition):
    held(SHEET + ANSWER.rstrip(".") + condition, "conditional")


@pytest.mark.parametrize(
    "answer",
    [
        "Same price for everybody.",
        "Yes, same price for everybody.",
        "No, same price for our members.",
        "No, same price for everybody who qualifies.",
        "No, same price for everybody except you.",
        "No, everybody pays the same payment.",
    ],
)
def test_an_untethered_or_affirmative_answer_does_not_clear_the_question(answer):
    held(SHEET + FIELD + answer, "conditional")


def test_the_negative_answer_on_just_one_question_cannot_supply_both_terms():
    for prompt in ["Dealer financing", "Trade-in", "Special eligibility"]:
        text = SHEET + prompt + " required? No, same price for everybody."
        assert read_local(text).quote.terms != "cash"
        assert comparison(text, typed=False).results[0].rank is None


def test_annotated_inline_reply_through_both_engines():
    client = TestClient(app)
    for term in [ANSWER, ANSWER + "\nA trade-in is required."]:
        original = (
            with_note(SELLING, term)
            .replace("Sales tax $1,770", "Sales tax:\n1,770.00 [Sacramento rate]")
            .replace("85004", "95814")
        )
        draft = read_local(original)
        assert draft.quote.claimed_otd == 30500 and draft.quote.selling_price == 28320
        draft.quote.reviewed = True
        for supports in [False, True]:
            request = CompareRequest(
                offers=[Offer(id="west", quote=draft.quote)],
                tax_place_matches=[
                    {"id": "west", "start": original.index("Sacramento")}
                ]
                if supports
                else [],
                require_source=True,
            )
            eligible = term == ANSWER and supports
            assert compare(request, today=DAY).best_ids == (
                ["west"] if eligible else []
            )
            payload = request.model_dump(mode="json")
            online = client.post("/buyer/compare", json=payload)
            offline = json.loads(dispatch("/buyer/compare", json.dumps(payload)))
            assert online.status_code == 200 and online.json() == offline["data"]
            assert online.json()["best_ids"] == (["west"] if eligible else [])
