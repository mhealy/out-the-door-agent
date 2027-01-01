"""Compare two written orders for the same car and one payoff date."""

import json
from decimal import Decimal
from itertools import product

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.portable import dispatch

client = TestClient(app)
path = "/buyer/finance/trade"
example = {
    "no_trade_price": "40315",
    "trade_price": "39715",
    "trade_value": "14000",
    "sale_offer": "14500",
    "sale_costs": "150",
    "payoff": "16000",
}


def check(**changes):
    data = example | changes
    response = client.post(path, json=data)
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    assert json.loads(dispatch(path, json.dumps(data))) == {"data": response.json()}
    return response.json()


def test_a_larger_offer_isnt_enough_to_replace_the_trade_price_and_sale_costs():
    assert check() == {
        "trade": {"equity": "-2000", "balance": "41715", "break_even_offer": "13750"},
        "sale": {"equity": "-1650", "balance": "41965", "break_even_offer": "14750"},
        "trade_price_savings": "600",
        "sale_premium": "500",
        "sale_minus_trade": "250",
    }


@pytest.mark.parametrize(
    ("offer", "difference"),
    [("14749.99", "0.01"), ("14750.00", "0.00"), ("14750.01", "-0.01")],
)
def test_the_last_cent_can_flip_the_choice(offer, difference):
    result = check(sale_offer=offer)
    assert result["sale_minus_trade"] == difference
    assert Decimal(result["sale"]["break_even_offer"]) == Decimal(14750)


def test_payoff_affects_both_balances_equally_and_never_changes_the_comparison():
    result = check(payoff="10000.01")
    assert result["trade"]["equity"] == "3999.99"
    assert result["sale"]["equity"] == "4349.99"
    assert result["sale"]["balance"] == "35965.01"
    assert result["trade"]["balance"] == "35715.01"
    assert Decimal(result["sale_minus_trade"]) == Decimal(250)
    assert Decimal(result["trade"]["break_even_offer"]) == Decimal(13750)


def test_a_price_increase_is_a_cost_and_a_higher_allowance_can_be_misleading():
    result = check(trade_price="42315", trade_value="15500")
    assert result["sale_premium"] == "-1000"
    assert result["trade_price_savings"] == "-2000"
    assert result["sale_minus_trade"] == "-850"
    assert result["sale"]["break_even_offer"] == "13650"
    assert result["trade"]["break_even_offer"] == "16350"


def test_keeps_surplus_proceeds_and_a_shortfall_due_to_fees_visible():
    result = check(payoff="0", no_trade_price="3000", trade_price="2500")
    assert result["trade"]["balance"] == "-11500"
    assert result["sale"]["balance"] == "-11350"
    assert result["sale_minus_trade"] == "150"
    result = check(payoff="0", trade_value="0", sale_offer="50")
    assert result["sale"]["equity"] == "-100"
    assert result["sale"]["balance"] == "40415"


def test_zero_is_a_possible_tie_but_a_negative_bid_does_not_exist():
    result = check(trade_value="0", trade_price="40465", sale_offer="0")
    assert result["sale"]["break_even_offer"] == "0"
    assert result["sale_minus_trade"] == "0"
    assert (
        check(trade_price="54315.01", sale_costs="0")["sale"]["break_even_offer"]
        is None
    )
    assert check(trade_price="20000")["trade"]["break_even_offer"] is None


def test_unusually_high_payoff_and_costs_do_not_get_clipped_to_the_input_limit():
    maximum = "99999999.99"
    result = check(
        payoff=maximum,
        no_trade_price=maximum,
        trade_price="0.01",
        sale_offer="0",
        trade_value=maximum,
        sale_costs=maximum,
    )
    assert result["sale"]["balance"] == "299999999.97"
    assert result["trade"]["balance"] == "0.01"
    assert result["sale"]["break_even_offer"] == "299999999.96"


def test_both_break_even_values_reconcile_the_orders_without_counting_payoff_twice():
    for trade_price, trade_value, sale_offer, sale_costs in product(
        ("25000.99", "42000"), ("0", "21611.05"), ("0", "25892.47"), ("0", "187.50")
    ):
        data = {
            "trade_price": trade_price,
            "trade_value": trade_value,
            "sale_offer": sale_offer,
            "sale_costs": sale_costs,
            "payoff": "16011.52",
        }
        result = check(**data)
        delta = Decimal(result["sale_minus_trade"])
        assert delta == Decimal(result["sale"]["balance"]) - Decimal(
            result["trade"]["balance"]
        )
        for branch, field in (("trade", "trade_value"), ("sale", "sale_offer")):
            target = result[branch]["break_even_offer"]
            if target is None:
                target = "0"
            updated = check(**(data | {field: target}))
            changed = Decimal(updated["sale_minus_trade"])
            if result[branch]["break_even_offer"] is None:
                assert changed < 0 if branch == "sale" else changed > 0
            else:
                assert changed == 0


@pytest.mark.parametrize("field", list(example))
@pytest.mark.parametrize("bad", ["1.001", "-1", "1e3", "NaN", "", 1000, False, None])
def test_exact_inputs_only(field, bad):
    response = client.post(path, json=example | {field: bad})
    assert response.status_code == 422
    assert response.headers["cache-control"] == "no-store"


@pytest.mark.parametrize("field", list(example))
def test_all_values_are_explicit_including_zero_cost_or_payoff(field):
    response = client.post(path, json={k: v for k, v in example.items() if k != field})
    assert response.status_code == 422


@pytest.mark.parametrize("field", ["no_trade_price", "trade_price"])
def test_vehicle_prices_must_be_positive(field):
    assert client.post(path, json=example | {field: "0"}).status_code == 422


def test_keeps_identities_messages_and_unsupported_adjustments_out_of_inputs():
    body = example | {
        "dealer": "Private seller",
        "vin": "Private ID",
        "tax_rate": "6.25",
    }
    response = client.post(path, json=body)
    assert response.status_code == 422
    assert "Private" not in response.text
    local = json.loads(dispatch(path, json.dumps(body)))
    assert "error" in local and "Private" not in local["error"]
