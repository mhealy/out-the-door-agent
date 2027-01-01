"""A filled request can repeat a heading. A question alone cannot quote a price."""

import json

import pytest
from fastapi.testclient import TestClient

from app.domain.buyer import CompareRequest, Offer
from app.main import app
from app.portable import dispatch
from app.services.buyer import compare
from app.services.quote_text import read_local
from tests.integration.test_request_answers import DAY, FIELD, accepted, comparison

COSTS = {
    "Selling price": "$28,320.00",
    "Dealer fees": "$225.00",
    "Sales tax": "$1,770.00",
    "Title and registration": "$185.00",
    "Cash out-the-door total": "$30,500.00",
}
TERMS = (
    FIELD.rstrip()
    + "\nDealer financing required? No."
    + "\nTrade-in required? No."
    + "\nSpecial eligibility required? No."
)
PRODUCTS = "Required add-ons:\nRequired add-ons? None."


def answer(key: str) -> str:
    return f"{key}:\n{key}? {COSTS[key]}"


FORM = "\n\n".join(
    [
        "Re: Written cash price · QT-17",
        "Here’s what we can do for registration in 85004.",
        "Stock number:\nStock number? QT-17. VIN JM3KFBCM9V0123456.",
        answer("Selling price"),
        answer("Dealer fees"),
        PRODUCTS,
        answer("Sales tax"),
        answer("Title and registration"),
        answer("Cash out-the-door total"),
        "Price good until:\nPrice good until? January 8, 2097.",
        TERMS,
        "Please let me know if you have questions.",
    ]
)


def withheld(text: str) -> None:
    for typed in (False, True):
        summary = comparison(text, typed=typed)
        first = summary.results[0]
        assert first.rank is first.budget_remaining is first.finance_price is None
        assert summary.best_ids == ["east"] and summary.savings is None


@pytest.mark.parametrize(
    "text",
    [
        FORM,
        FORM.replace(
            "$225.00",
            "$225.00. This is our documentation fee, there is no other dealer fee.",
        ).replace("$30,500.00", "$30,500.00. I added it up twice to be sure."),
        FORM.replace("? $", "?  $").replace("\n", "\r\n"),
        FORM.replace("Selling price?", "SELLING PRICE?"),
        FORM.replace("$225.00", "$225").replace("$30,500.00", "$30,500"),
        FORM.replace("None.", "None required."),
    ],
)
def test_each_number_comes_from_its_own_answer(text):
    accepted(text)
    draft = read_local(text)
    assert str(draft.quote.expires_on) == "2097-01-08"
    assert draft.quote.terms == "cash"
    assert [fee.kind for fee in draft.quote.charges] == [
        "dealer",
        "government",
        "government",
    ]
    result = comparison(text, typed=False).results[0]
    locations = result.evidence_locations.values()
    for value in COSTS.values():
        start = text.index(value.removesuffix(".00"))
        assert sum(loc.start == start for loc in locations) == 1
    assert result.calculated_total == 30500


@pytest.mark.parametrize("key", list(COSTS))
@pytest.mark.parametrize(
    "defect",
    ["missing", "wrong", "distant", "buyer", "question", "tentative", "option", "bare"],
)
def test_a_question_does_not_supply_or_relabel_an_unconfirmed_amount(key, defect):
    amount = COSTS[key]
    updated = {
        "missing": "",
        "wrong": "Different amount? " + amount,
        "distant": "\n" + key + "? " + amount,
        "buyer": "> " + key + "? " + amount,
        "question": key + "? " + amount + "?",
        "tentative": key + "? " + amount + " maybe.",
        "option": key + "? " + amount + " if you pay cash.",
        "bare": key + "? " + amount.strip("$"),
    }[defect]
    withheld(FORM.replace(key + "? " + amount, updated))


@pytest.mark.parametrize("key", list(COSTS))
def test_no_question_mark_shortcut_for_a_bare_question(key):
    withheld(FORM.replace(key + ":\n", ""))


@pytest.mark.parametrize("term", TERMS.splitlines()[1:])
@pytest.mark.parametrize(
    "change", ["yes", "unclear", "qualified", "omitted", "unfinished"]
)
def test_every_part_of_the_combined_question_needs_a_firm_answer(term, change):
    updated = {
        "yes": term.replace("No.", "Yes."),
        "unclear": term.replace("No.", "No?"),
        "qualified": term.replace("No.", "No, except for this price."),
        "omitted": "",
        "unfinished": term.replace("No.", ""),
    }[change]
    withheld(FORM.replace(term, updated))


@pytest.mark.parametrize(
    "suffix",
    [
        " Unless you pay cash.",
        "\nExcept on this car.",
        "\n\nOnly for returning customers.",
        "\nIf you use our lender.",
        "\nBut this requires a qualifying trade-in.",
        "\nDealer financing required? Yes.",
        "\nYou need a trade for this price.",
        "\nFor qualified buyers only.",
        "\nThis price excludes delivery.",
    ],
)
def test_an_exception_still_controls_the_offer(suffix):
    withheld(FORM.replace(TERMS, TERMS + suffix))


@pytest.mark.parametrize(
    "products",
    [
        "Required add-ons?",
        "Optional add-ons? None.",
        "Required add-ons? None?",
        "Required add-ons? None\nexcept tint.",
        "Required add-ons? None.\nUnless you take delivery.",
        "Required add-ons? None for returning buyers.",
        "Required add-ons? Yes.",
        "Required add-ons? None.\nRequired protection $500.",
    ],
)
def test_missing_or_qualified_product_answers_are_not_absence(products):
    withheld(FORM.replace("Required add-ons? None.", products))


@pytest.mark.parametrize(
    "extra",
    [
        "Previous quote:\nSelling price $27,900",
        "Sales tax:\nSales tax? $1,990.00",
        "Dealer fees:",
        "This offer was withdrawn.",
        "Freight will be extra.",
        "The out-the-door price is now $31,000.",
        "Car sold.",
        "Price good until January 2, 2023.",
        "Stock QT-99.",
    ],
)
def test_an_extra_amount_condition_or_message_is_not_discarded(extra):
    withheld(FORM + "\n" + extra)


def test_repeated_fields_use_the_same_cash_evidence_in_both_readers():
    client = TestClient(app)
    for text in (
        FORM,
        FORM + "\nDealer financing required.",
        FORM + "\nCorrection: total $32,000.",
    ):
        quote = read_local(text).quote
        quote.reviewed = True
        request = CompareRequest(
            offers=[Offer(id="west", reference="QT-17", quote=quote)],
            require_source=True,
        )
        ids = ["west"] if text == FORM else []
        assert compare(request, today=DAY).best_ids == ids
        payload = request.model_dump(mode="json")
        online = client.post("/buyer/compare", json=payload)
        offline = json.loads(dispatch("/buyer/compare", json.dumps(payload)))
        assert online.status_code == 200 and online.json() == offline["data"]
        assert online.json()["best_ids"] == ids
