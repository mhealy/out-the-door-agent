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
    assert result.total_cost == Decimal("35000") + result.interest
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
