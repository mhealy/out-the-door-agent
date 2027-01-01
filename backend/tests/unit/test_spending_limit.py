"""Round-trip affordable prices through the actual payment schedule."""

from decimal import Decimal

import pytest
from fastapi.testclient import TestClient

from app.domain.financing import Loan
from app.main import app
from app.services.financing import plan_payments

client = TestClient(app)
path = "/buyer/finance/limit"
terms = {
    "monthly": "500",
    "apr": "0",
    "months": 60,
    "trade_payoff": "7000",
    "trade_value": "4000",
    "down": "2000",
}
CENT = Decimal("0.01")


def limits(values):
    response = client.post(path, json=values)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    return response.json()


def test_spending_limit_includes_negative_equity_and_returns_all_terms():
    result = limits(terms)
    assert result["trade_equity"] == "-3000.00"
    assert result["selected"]["price"] == "29000.00"
    assert result["selected"]["financed"] == "30000.00"
    assert result["selected"]["interest"] == "0.00"
    assert result["selected"]["first_payment"] == "500.00"
    assert result["selected"]["last_payment"] == "500.00"
    assert result["selected"]["extra"] == "0.00"
    assert [row["months"] for row in result["alternatives"]] == [36, 48, 60, 72, 84]
    assert result["alternatives"][0]["price"] == "17000.00"
    assert result["alternatives"][2] == result["selected"]


def test_ordinary_monthly_payment_can_hide_a_larger_final_payment():
    desired = {"monthly": "579.98", "apr": "6", "months": 60}
    at_price = plan_payments(Loan(price="30000", apr="6", months=60))
    assert at_price.minimum == Decimal("579.98")
    assert at_price.schedule[-1].payment == Decimal("580.27")
    estimate = limits(desired)["selected"]
    assert Decimal(estimate["price"]) < Decimal(30000)
    assert Decimal(estimate["last_payment"]) <= Decimal("579.98")


@pytest.mark.parametrize(
    ("monthly", "apr", "months", "down", "trade_value", "trade_payoff"),
    [
        ("579.98", "6", 60, "5000", "0", "0"),
        ("400.01", "3.999", 62, "2420", "10000", "8500.21"),
        ("0.01", "0", 120, "0", "0", "0"),
        ("0.01", "0.001", 119, "10", "0", "0.01"),
        ("0.07", "7", 12, "0", "0", "0"),
        ("162.94", "7", 1, "0", "0", "0"),
        ("345", "99.999", 120, "750", "0", "1500"),
        ("1250", "8.5", 37, "999", "0.02", "2.79"),
        ("0", "11.872", 1, "25000", "7000", "10000"),
        ("275.04", "0.001", 91, "3000", "12000", "22550"),
    ],
)
def test_every_payment_fits_and_one_more_cent_would_break_the_limit(
    monthly, apr, months, down, trade_value, trade_payoff
):
    common = {
        "apr": apr,
        "months": months,
        "down": down,
        "trade_value": trade_value,
        "trade_payoff": trade_payoff,
    }
    row = limits({**common, "monthly": monthly})["selected"]
    loan = Loan(**common, price=row["price"], extra=row["extra"])
    plan = plan_payments(loan)
    assert plan.financed == Decimal(row["financed"])
    assert plan.interest == Decimal(row["interest"])
    assert (plan.schedule[0].payment if plan.schedule else 0) == Decimal(
        row["first_payment"]
    )
    assert (plan.schedule[-1].payment if plan.schedule else 0) == Decimal(
        row["last_payment"]
    )
    assert all(item.payment <= Decimal(monthly) for item in plan.schedule)
    higher = Loan(**common, price=loan.price + CENT)
    standard = plan_payments(higher)
    if standard.minimum <= Decimal(monthly):
        higher.extra = Decimal(monthly) - standard.minimum
        assert plan_payments(higher).schedule[-1].payment > Decimal(monthly)


def test_debt_can_consume_all_of_the_budget():
    result = limits(terms | {"monthly": "100", "months": 8})["selected"]
    assert result["price"] is None
    assert result["debt_shortfall"] == "200.00"
    assert result["interest"] is None
    assert limits(terms | {"monthly": "100", "months": 10})["selected"]["price"] is None


def test_transfer_includes_small_extra_when_default_payoff_would_exceed_cap():
    data = {"apr": "6", "months": 60, "down": "99969999.99"}
    row = limits(data | {"monthly": "579.99"})["selected"]
    assert row["price"] == "99999999.99"
    assert row["extra"] == "0.01"
    plans = plan_payments(Loan(**data, price=row["price"], extra=row["extra"]))
    assert max(item.payment for item in plans.schedule) <= Decimal("579.99")
    assert plans.interest == Decimal(row["interest"])


def test_ceiling_is_bounded_to_prices_representable_in_the_garage():
    result = limits({"monthly": "99999999.99", "apr": "0", "months": 2})
    assert result["selected"]["price"] == "99999999.99"
    assert result["selected"]["at_price_limit"] is True
    assert result["selected"]["extra"] == "0.00"


@pytest.mark.parametrize(
    "invalid",
    [
        {"months": False},
        {"months": 0},
        {"months": 121},
        {"monthly": -1},
        {"monthly": "1.234"},
        {"monthly": "1e2"},
        {"monthly": "999999999"},
        {"apr": "100.00"},
        {"apr": "-1.1"},
        {"extra": "100"},
        {"price": "30000"},
        {"trade_value": "99999999.99", "down": "7001"},
    ],
)
def test_invalid_targets_do_not_echo_private_inputs(invalid):
    response = client.post(path, json=terms | invalid)
    assert response.status_code == 422
    assert response.headers["cache-control"] == "no-store"
    assert all("input" not in error for error in response.json()["detail"])
