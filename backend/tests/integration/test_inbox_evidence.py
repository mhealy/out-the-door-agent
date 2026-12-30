"""Hand-entered figures can coexist with written offers without leading an inbox."""

import json
from datetime import date
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient

from app.domain.buyer import CompareRequest, Offer
from app.main import app
from app.portable import dispatch
from app.services.buyer import compare
from app.services.quote_text import read_local

DAY = date(2027, 1, 3)
BODY = """Selling price ${price:,}
Documentation fee $250
Sales tax $1,440
Title $60
Out the door ${total:,}
No required add-ons.
{terms}"""


def worksheet(price=24000, *, finance=False, source=True, reviewed=True):
    terms = (
        "Dealer financing required."
        if finance
        else "No dealer financing or trade-in required."
    )
    text = BODY.format(price=price, total=price + 1750, terms=terms)
    quote = read_local(text).quote
    quote.reviewed = reviewed
    if not source:
        quote.source = ""
    return quote


def check(*offers, require=True):
    payload = {
        "offers": [item.model_dump(mode="json") for item in offers],
        "budget": "29000",
    }
    if require:
        payload["require_source"] = True
    return compare(CompareRequest.model_validate(payload), today=DAY)


def test_a_cheaper_typed_offer_keeps_its_figures_without_a_rank_gap_or_budget_claim():
    typed = Offer(id="typed", quote=worksheet(source=False))
    current = Offer(id="written", quote=worksheet(price=24500))
    third = Offer(id="third", quote=worksheet(price=25000))
    before = check(typed, current, third, require=False)
    assert before.best_ids == ["typed"]
    report = check(typed, current, third)
    assert report.best_ids == ["written"]
    assert [row.rank for row in report.results] == [None, 1, 2]
    assert report.savings == 500
    row = report.results[0]
    assert row.status == "incomplete"
    assert row.calculated_total == 25750 and row.difference == 0
    assert row.finance_price is row.budget_remaining is None
    assert row.evidence == {}
    assert [issue.code for issue in row.issues] == ["missing_source"]
    assert "dealer text" in row.issues[0].detail.lower()
    assert typed.quote.reviewed


@pytest.mark.parametrize("source", ["", "   ", "\n\t"])
def test_one_number_without_dealer_text_does_not_become_the_only_cash_price(source):
    quote = worksheet()
    quote.source = source
    body = {
        "offers": [Offer(id="typed", quote=quote).model_dump(mode="json")],
        "require_source": True,
    }
    response = TestClient(app).post("/buyer/compare", json=body)
    assert response.status_code == 200
    report = response.json()
    offline = json.loads(dispatch("/buyer/compare", json.dumps(body)))["data"]
    assert report["results"] == offline["results"]
    assert report["best_ids"] == offline["best_ids"]
    assert report["best_ids"] == [] and report["savings"] is None
    assert report["results"][0]["rank"] is None


def test_missing_evidence_does_not_trigger_a_question_about_a_calculation():
    quote = worksheet(source=False)
    quote.claimed_otd = Decimal(25700)
    row = check(Offer(id="typed", quote=quote)).results[0]
    assert row.difference is row.calculated_total is None
    assert [item.code for item in row.issues] == ["missing_source"]


@pytest.mark.parametrize("reviewed", [True, False])
def test_a_financing_only_price_also_needs_its_conditions(reviewed):
    row = check(
        Offer(id="car", quote=worksheet(finance=True, source=False, reviewed=reviewed))
    ).results[0]
    assert row.finance_price is None and not row.finance_review
    assert any(i.code == "missing_source" for i in row.issues)
    assert row.rank is None


@pytest.mark.parametrize(
    "cash,finance", [(False, True), (True, False), (False, False), (True, True)]
)
def test_linked_dealer_and_outside_prices_both_need_written_terms(cash, finance):
    offer = Offer(
        id="both",
        quote=worksheet(price=25000, source=cash),
        dealer_option=worksheet(price=24000, finance=True, source=finance),
    )
    row = check(offer).results[0]
    assert row.rank == (1 if cash else None)
    pair = row.lender_comparison
    assert pair is not None
    if cash and finance:
        assert pair.reason is None
        assert pair.dealer_price == 25750 and pair.outside_price == 26750
    else:
        assert pair.reason == "source"
        assert pair.dealer_price is pair.outside_price is pair.rate is None
    assert any(i.code == "missing_source" for i in pair.dealer_issues) == (not finance)


def test_adding_written_conditions_requires_review_and_does_not_override_a_dealer_loan():
    current = Offer(id="car", quote=worksheet(reviewed=False))
    assert [i.code for i in check(current).results[0].issues] == ["review"]
    current.quote.reviewed = True
    assert check(current).best_ids == ["car"]
    current.quote.source += "\nA loan through us is required."
    blocked = check(current).results[0]
    assert blocked.rank is None
    assert any(i.code == "conditional" for i in blocked.issues)


def test_a_listing_does_not_gain_a_second_issue_and_an_empty_offer_stays_incomplete():
    listing = Offer(id="listing", advertised_price="30000")
    missing = Offer(id="empty", quote=worksheet(reviewed=False, source=False))
    result = check(listing, missing)
    assert [issue.code for issue in result.results[0].issues] == ["quote"]
    assert {issue.code for issue in result.results[1].issues} == {
        "review",
        "missing_source",
    }
    assert result.best_ids == []


def test_source_policy_never_accepts_a_string_that_looks_like_a_boolean():
    response = TestClient(app).post(
        "/buyer/compare", json={"offers": [], "require_source": "false"}
    )
    assert response.status_code == 422
