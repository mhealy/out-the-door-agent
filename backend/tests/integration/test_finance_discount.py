"""The incentive scenario is independent of garage rankings and loan approval."""

from decimal import Decimal

import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)
path = "/buyer/finance/discount"
example = {
    "cash_price": "32000",
    "finance_price": "30000",
    "apr": "7.25",
    "months": 60,
    "down": "3000",
}


def calculate(**overrides):
    response = client.post(path, json=example | overrides)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    return response.json()


def test_discount_disappears_long_before_the_last_payment():
    result = calculate()
    assert result["discount"] == "2000.00"
    assert result["financed"] == "27000.00"
    assert result["first_payment"] == "537.82"
    assert result["last_payment"] == "538.02"
    assert result["interest"] == "5269.40"
    assert result["total_cost"] == "35269.40"
    assert result["difference"] == "3269.40"
    assert result["offset_month"] == 14
    assert result["schedule"][12]["interest_paid"] == "1940.09"
    assert result["schedule"][13]["interest_paid"] == "2072.70"
    assert all(row["payoff"] is None for row in result["schedule"][:-1])
    assert result["last_lower_month"] is None


def test_timing_and_fee_control_early_payoff_including_the_final_month():
    result = calculate(early={"after": 6, "fee": "100"})
    rows = result["schedule"]
    assert len(rows) == 60
    assert all(item["payoff"] is None for item in rows[:5])
    assert rows[5] == {
        "month": 6,
        "interest_paid": "944.52",
        "payments": "3226.92",
        "balance": "24717.60",
        "payoff": {"total_cost": "31044.52", "fee": "100.00", "difference": "-955.48"},
    }
    assert result["last_lower_month"] == 12
    assert rows[-1]["payoff"] == {
        "total_cost": "35269.40",
        "fee": "0.00",
        "difference": "3269.40",
    }

    for row in rows:
        if (payout := row["payoff"]) is None:
            continue
        cost = Decimal(payout["total_cost"])
        assert cost == (
            3000
            + Decimal(row["payments"])
            + Decimal(row["balance"])
            + Decimal(payout["fee"])
        )
        assert cost == 30000 + Decimal(row["interest_paid"]) + Decimal(payout["fee"])
        assert cost - 32000 == Decimal(payout["difference"])


def test_interest_catching_the_discount_exactly_is_a_tie():
    result = calculate(
        cash_price="101",
        finance_price="100",
        apr="12",
        months=2,
        down="0",
        early={"after": 1, "fee": "0"},
    )
    assert result["offset_month"] == 1
    assert result["last_lower_month"] is None
    assert result["schedule"][0]["payoff"]["difference"] == "0.00"
    assert result["difference"] == "0.50"


def test_at_zero_apr_a_penalty_can_make_early_payoff_more_expensive():
    result = calculate(apr="0", early={"after": 1, "fee": "2500"})
    assert result["offset_month"] is None
    assert result["schedule"][0]["payoff"]["difference"] == "500.00"
    assert result["difference"] == "-2000.00"
    assert result["last_lower_month"] is None


@pytest.mark.parametrize("cash_price", ["29999.99", "30000"])
def test_no_discount_or_already_higher_price_never_implies_a_break_even(cash_price):
    result = calculate(cash_price=cash_price, early={"after": 1, "fee": "0"})
    assert result["offset_month"] is None
    assert Decimal(result["difference"]) > 0
    assert result["last_lower_month"] is None


def test_no_early_payoff_for_a_one_payment_loan():
    result = calculate(months=1, apr="0", early={"after": 1, "fee": "200"})
    assert result["schedule"][0]["payoff"]["fee"] == "0.00"
    assert result["last_lower_month"] is None


@pytest.mark.parametrize(
    "bad",
    [
        {"months": False},
        {"months": 121},
        {"cash_price": "0"},
        {"finance_price": "0"},
        {"down": "30000"},
        {"down": "30001"},
        {"early": {"after": 61, "fee": "0"}},
        {"early": {"after": 0, "fee": "0"}},
        {"early": {"after": 1}},
        {"early": {"after": 1, "fee": "-1"}},
        {"early": {"after": 1, "fee": 0.1}},
        {"early": {"after": "2", "fee": "0"}},
        {"apr": "1e-3"},
        {"trade_value": "0"},
        {"extra": "100"},
    ],
)
def test_invalid_discount_inputs_are_rejected_without_echoing_the_body(bad):
    response = client.post(path, json=example | bad)
    assert response.status_code == 422
    assert response.headers["cache-control"] == "no-store"
    assert all("input" not in issue for issue in response.json()["detail"])
