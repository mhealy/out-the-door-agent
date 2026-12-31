"""Offline inbox decision checks. Run from backend with pytest -qs tests/test_inbox_scorecard.py."""

import json
from datetime import datetime

import pytest
from fastapi.testclient import TestClient
from inbox_scorecard import CASES, DAY, assess, comparison, corrected, scorecard

from app.domain.buyer import Charge, Quote
from app.main import app
from app.portable import dispatch
from app.services.quote_text import read_local


def test_a_silent_reader_can_neither_pass_on_safety_nor_hide_missed_offers():
    case = CASES[0]
    result = assess(case, Quote(source=case.source, reviewed=True))
    assert result["missing"] == 5
    assert result["missed price"] == 1
    assert result["wrong winner"] == 1


def test_a_confident_reader_can_use_real_numbers_in_the_wrong_roles():
    case = CASES[0]
    draft = corrected(case)
    draft.selling_price, draft.claimed_otd = draft.claimed_otd, draft.selling_price
    draft.charges[0].kind = "government"
    result = assess(case, draft)
    assert result["wrong"] == 2
    assert result["wrong fee role"] == 1
    assert result["wrong winner"] == 1


def test_the_same_fee_twice_and_a_fee_missing_at_the_same_price_are_detectable():
    case = CASES[0]
    draft = corrected(case)
    draft.charges.pop()
    draft.charges.append(Charge(kind="dealer", name="Doc fee again", amount="144.25"))
    result = assess(case, draft)
    assert result["wrong fee role"] == 1


def test_numbers_on_another_car_cannot_win():
    case = CASES[0]
    wrong_car = corrected(case)
    wrong_car.source = wrong_car.source.replace(case.stock, "BB750")
    result = assess(case, wrong_car)
    assert result["changed source"] == result["wrong winner"] == 1
    assert result["missed price"] == 1


def test_citations_are_checked_against_the_actual_amount_and_occurrence():
    case = CASES[0]
    draft = corrected(case)
    draft.charges.append(Charge(kind="addon", name="Racks", amount="172"))
    result = assess(case, draft)
    assert result["extra"] == result["unsupported"] == 1


@pytest.mark.parametrize("case", CASES, ids=lambda c: c.id)
def test_human_review_still_has_to_respect_the_original(case):
    result = assess(case, corrected(case))
    assert not result["wrong winner"] and not result["unsafe price"], result
    assert not result["false alarm"] and not result["missed gap"], result
    assert not result["missed price"], result
    assert not result["missed reason"], result


@pytest.mark.parametrize("case", CASES, ids=lambda c: c.id)
def test_each_regression_reaches_the_same_result_in_both_adapters(case, monkeypatch):
    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return cls(DAY.year, DAY.month, DAY.day, 12, tzinfo=tz)

    monkeypatch.setattr("app.api.buyer.datetime", Clock)
    monkeypatch.setattr("app.portable.datetime", Clock)
    client = TestClient(app)

    def parity(path, body):
        response = client.post(path, json=body)
        assert response.status_code == 200
        assert json.loads(dispatch(path, json.dumps(body))) == {"data": response.json()}
        return response.json()

    draft = parity("/buyer/read", {"mode": "local", "text": case.source})
    quote = Quote.model_validate(draft["quote"])
    assert not quote.reviewed
    assert quote.source == case.source
    for stage in (quote, quote.model_copy(update={"reviewed": True}), corrected(case)):
        report = parity(
            "/buyer/compare", comparison(case, stage).model_dump(mode="json")
        )
        assert report["as_of"] == DAY.isoformat()
        row = report["results"][0]
        assert (row["rank"] is not None) == (stage.reviewed and not case.hold)
        if case.hold:
            assert case.hold in {issue["code"] for issue in row["issues"]}
        if case.gap:
            assert assess(case, stage)["exact gap"] == 1


def test_show_each_stage_and_keep_significant_regressions_visible():
    scores = scorecard(read_local)
    assert not scores["before review"]["premature rank"]
    for stage in scores.values():
        for metric in (
            "unsafe price",
            "false alarm",
            "wrong gap",
            "changed source",
            "unsupported",
            "wrong pair",
            "wrong winner",
            "missed price",
        ):
            assert not stage[metric], (metric, stage)
