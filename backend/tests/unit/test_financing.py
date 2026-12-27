from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.domain.financing import Loan
from app.main import app
from app.services.financing import plan_payments


def loan(**overrides):
    return Loan(
        **({"price": "35000", "down": "5000", "apr": "6", "months": 60} | overrides)
    )


@pytest.mark.parametrize(
    ("apr", "balance", "interest"),
    [("7", "162", "0.95"), ("13", "6", "0.07"), ("6.375", "320", "1.70")],
)
def test_interest_rounds_half_cents_up_before_each_principal_reduction(
    apr, balance, interest
):
    result = plan_payments(loan(price=balance, down="0", apr=apr, months=1))
    assert result.schedule[0].interest == Decimal(interest)
    assert (
        result.minimum
        == result.schedule[0].payment
        == Decimal(balance) + Decimal(interest)
    )


def test_standard_amortization_reconciles_principal_interest_and_final_payment():
    result = plan_payments(loan())
    assert result.financed == 30000
    assert result.minimum == Decimal("579.98")
    assert result.schedule[0].interest == 150
    assert result.schedule[0].principal == Decimal("429.98")
    assert result.schedule[-1].balance == 0
    assert len(result.schedule) == 60
    assert sum(item.principal for item in result.schedule) == 30000
    assert sum(item.interest for item in result.schedule) == result.interest
    assert sum(item.payment for item in result.schedule) + 5000 == result.total_cost
    assert result.total_cost == Decimal(35000) + result.interest
    assert result.interest_saved == result.months_saved == 0


def test_zero_apr_last_payment_and_paying_cash():
    result = plan_payments(loan(price="10000", down="0", apr="0.00", months=36))
    assert result.minimum == Decimal("277.78")
    assert result.schedule[-1].payment == Decimal("277.70")
    assert result.interest == 0
    cash = plan_payments(loan(down="35000"))
    assert cash.minimum == 0
    assert cash.schedule == []
    assert cash.interest == 0
    assert cash.total_cost == 35000


def test_underwater_trade_is_not_a_discount_or_double_counted_in_the_vehicle_cost():
    underwater = plan_payments(loan(trade_value="10000", trade_payoff="13000"))
    assert underwater.trade_equity == -3000
    assert underwater.financed == 33000
    assert underwater.total_cost == 35000 + underwater.interest
    equity = plan_payments(loan(trade_value="15000", trade_payoff="13000"))
    assert equity.financed == 28000
    assert equity.total_cost == 35000 + equity.interest
    assert equity.minimum < underwater.minimum


def test_extra_principal_reduces_cost_and_term_without_changing_minimum():
    normal = plan_payments(loan())
    result = plan_payments(loan(extra="200"))
    assert result.minimum == normal.minimum
    assert result.schedule[0].payment == result.minimum + 200
    assert result.months_saved == len(normal.schedule) - len(result.schedule) > 0
    assert result.interest_saved == normal.interest - result.interest > 0
    assert result.schedule[-1].balance == 0
    assert all(0 < item.payment <= result.minimum + 200 for item in result.schedule)
    assert [item.months for item in result.alternatives] == [36, 48, 60, 72, 84]
    assert result.alternatives[2].minimum == normal.minimum
    assert result.alternatives[2].interest == normal.interest


@pytest.mark.parametrize(
    ("apr", "price", "months", "extra"),
    [
        ("0", "0.01", 120, "0"),
        ("0.001", "0.45", 36, "0"),
        ("99.999", "2000000.55", 120, "50"),
        ("1.99", "40235.67", 63, "50000"),
        ("12.499", "4934.50", 1, "0"),
    ],
)
def test_schedule_never_overpays_or_uses_fractional_cents(apr, price, months, extra):
    result = plan_payments(
        loan(apr=apr, price=price, months=months, extra=extra, down="0")
    )
    assert 0 < len(result.schedule) <= months
    assert sum(row.principal for row in result.schedule) == Decimal(price)
    assert all(
        row.balance >= 0 and row.interest >= 0 and row.principal > 0
        for row in result.schedule
    )
    assert all(
        row.principal + row.interest
        == row.payment
        == row.payment.quantize(Decimal(".01"))
        for row in result.schedule
    )
    assert result.schedule[-1].balance == 0


@pytest.mark.parametrize(
    "values",
    [
        {"months": 0},
        {"months": 121},
        {"months": 1.25},
        {"months": True},
        {"down": "35000.01"},
        {"apr": "-1"},
        {"apr": "100"},
        {"extra": "-1"},
        {"apr": "1e2"},
    ],
)
def test_unsupported_terms_are_rejected(values):
    with pytest.raises(ValidationError):
        loan(**values)


def test_api_formats_money_as_decimal_strings_for_the_browser():
    response = TestClient(app).post(
        "/buyer/finance", json=loan().model_dump(mode="json")
    )
    assert response.status_code == 200
    assert response.json()["minimum"] == "579.98"
    assert response.headers["cache-control"] == "no-store"


def test_saved_options_compare_actual_payouts_not_monthly_payments():
    offers = [
        loan(price="32000", apr="0", months=48, down="2000"),
        loan(price="30000", apr="7.25", months=72, down="2000"),
        loan(price="32000", apr="0", months=48, down="2000", extra="625"),
        loan(price="32000", down="32000"),
    ]
    response = TestClient(app).post(
        "/buyer/finance/compare",
        json={"loans": [offer.model_dump(mode="json") for offer in offers]},
    )
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    promo, rebate, extra, cash = response.json()
    assert promo["first_payment"] == "625.00"
    assert Decimal(rebate["first_payment"]) < Decimal(promo["first_payment"])
    assert Decimal(rebate["premium"]) == plan_payments(offers[1]).total_cost - 32000 > 0
    assert extra["first_payment"] == "1250.00" and extra["payoff_months"] == 24
    assert cash["payoff_months"] == 0 and cash["first_payment"] == "0.00"
    for row in [promo, extra, cash]:
        assert row["premium"] == "0.00"
        assert row["total_cost"] == row["total_cash"] == "32000.00"
    assert all("schedule" not in row for row in response.json())


def test_cash_outlay_accounts_for_trade_equity_without_counting_it_as_savings():
    loans = [
        loan(trade_value="12000", trade_payoff="9000", extra="125.05"),
        loan(trade_value="12000", trade_payoff="13500"),
    ]
    response = TestClient(app).post(
        "/buyer/finance/compare",
        json={"loans": [item.model_dump(mode="json") for item in loans]},
    )
    assert response.status_code == 200
    for item, row in zip(loans, response.json(), strict=True):
        plan = plan_payments(item)
        assert Decimal(row["total_cash"]) == item.down + sum(
            p.payment for p in plan.schedule
        )
        assert Decimal(row["trade_equity"]) == plan.trade_equity
        assert (
            Decimal(row["total_cost"]) == Decimal(row["total_cash"]) + plan.trade_equity
        )
        assert Decimal(row["interest"]) == plan.interest
        assert row["payoff_months"] == len(plan.schedule)


def test_the_price_and_interest_leader_can_take_more_cash_with_a_different_trade():
    choices = [
        loan(price="30000", down="0", trade_value="10000", trade_payoff="6000"),
        loan(price="31000", down="0", trade_value="13000", trade_payoff="6000"),
    ]
    response = TestClient(app).post(
        "/buyer/finance/compare",
        json={"loans": [item.model_dump(mode="json") for item in choices]},
    )
    a, b = response.json()
    assert a["total_cash"] == "30159.17" and b["total_cash"] == "27839.23"
    assert a["trade_basis_differs"] and b["trade_basis_differs"]
    assert a["premium"] == "0.00" and b["premium"] == "680.06"
    assert a["cash_premium"] == "2319.94" and b["cash_premium"] == "0.00"


@pytest.mark.parametrize(
    ("value", "payoff", "differs"),
    [
        ("10000", "14000", False),
        ("10000.00", "14000.00", False),
        ("11000", "15000", True),
        ("10000", "15000", True),
        ("0", "0", True),
    ],
)
def test_even_offsetting_changes_in_a_trade_are_not_comparable_by_price_alone(
    value, payoff, differs
):
    choices = [
        loan(trade_value="10000", trade_payoff="14000"),
        loan(trade_value=value, trade_payoff=payoff),
    ]
    result = (
        TestClient(app)
        .post(
            "/buyer/finance/compare",
            json={"loans": [item.model_dump(mode="json") for item in choices]},
        )
        .json()
    )
    low = min(Decimal(row["total_cash"]) for row in result)
    for row in result:
        assert row["trade_basis_differs"] is differs
        assert Decimal(row["cash_premium"]) == Decimal(row["total_cash"]) - low


@pytest.mark.parametrize("count", [0, 5])
def test_scenario_comparison_is_bounded(count):
    response = TestClient(app).post(
        "/buyer/finance/compare",
        json={"loans": [loan().model_dump(mode="json")] * count},
    )
    assert response.status_code == 422
