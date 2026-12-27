"""A written loan is checked against the order and the disclosure itself."""

from decimal import Decimal

import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)
path = "/buyer/finance/contract"
example = {
    "price": "40315",
    "down": "5000",
    "trade_value": "12000",
    "trade_payoff": "14000",
    "additions": "0",
    "credits": "0",
    "amount_financed": "38210",
    "finance_charge": "6790",
    "total_of_payments": "45000",
    "payments": [{"count": 59, "amount": "725"}, {"count": 1, "amount": "2225"}],
}


def check(**changes):
    response = client.post(path, json=example | changes)
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    return response.json()


@pytest.mark.parametrize(
    ("apr", "charge", "payment", "total", "warning"),
    [
        ("0", "3000", "550", "33000", "zero_apr"),
        ("0.000", "3000.00", "550", "33000", "zero_apr"),
        ("5.75", "0", "500", "30000", "zero_charge"),
        ("0", "0", "500", "30000", None),
        ("4.5", "3000", "550", "33000", None),
        (None, "3000", "550", "33000", None),
    ],
)
def test_zero_rate_or_charge_disagreement_is_independent_of_balanced_disclosures(
    apr, charge, payment, total, warning
):
    result = check(
        price="30000",
        down="0",
        trade_value="0",
        trade_payoff="0",
        amount_financed="30000",
        finance_charge=charge,
        total_of_payments=total,
        payments=[{"count": 60, "amount": payment}],
        terms={"expected_apr": apr, "actual_apr": apr, "expected_months": 60}
        if apr
        else None,
    )
    for group in ("borrowing", "disclosure", "schedule"):
        assert Decimal(result[group]["difference"]) == 0
    assert result["rate_issue"] == warning


def level_schedule(**changes):
    return check(
        **{
            "price": "32000",
            "down": "2000",
            "trade_value": "0",
            "trade_payoff": "0",
            "amount_financed": "30000",
            "finance_charge": "9000",
            "total_of_payments": "39000",
            "payments": [{"count": 60, "amount": "650"}],
            "terms": {
                "actual_apr": "0.9",
                "expected_apr": "0.9",
                "expected_months": 60,
            },
            **changes,
        }
    )


def test_contract_can_add_up_but_exceed_a_monthly_estimate_by_thousands():
    result = level_schedule()
    for line in ("borrowing", "disclosure", "schedule"):
        assert Decimal(result[line]["difference"]) == 0
    assert result["terms"] == {"apr_change": "0.0", "month_change": 0}
    assert result["rate_estimate"] == {
        "regular_payment": "511.52",
        "expected": "30691.31",
        "actual": "39000",
        "difference": "8308.69",
        "flagged": True,
    }


def test_contract_apr_alone_is_useful_without_an_earlier_promise():
    result = level_schedule(terms={"actual_apr": "12"})
    assert result["terms"] is None
    assert result["rate_estimate"] == {
        "regular_payment": "667.33",
        "expected": "40040.08",
        "actual": "39000",
        "difference": "-1040.08",
        "flagged": True,
    }
    assert level_schedule(terms={"actual_apr": "0"})["rate_issue"] == "zero_apr"


@pytest.mark.parametrize(
    ("total", "last", "flag"),
    [
        ("30691.31", "511.63", False),
        ("31202.82", "520.46", False),
        ("31202.83", "520.47", True),
    ],
)
def test_only_call_out_at_least_one_full_estimated_payment(total, last, flag):
    amount = "511.52" if total == "30691.31" else "520.04"
    result = level_schedule(
        payments=[{"count": 59, "amount": amount}, {"count": 1, "amount": last}],
        finance_charge=str(Decimal(total) - 30000),
        total_of_payments=total,
        terms={"actual_apr": "0.9", "expected_apr": "9.9", "expected_months": 48},
    )
    assert result["rate_estimate"]["flagged"] is flag
    assert result["rate_estimate"]["expected"] == "30691.31"


@pytest.mark.parametrize(
    "last,expected",
    [
        ("648", True),
        ("648.99", True),
        ("643.50", True),
        ("656.50", True),
        ("643.49", False),
        ("656.51", False),
        ("2200", False),
    ],
)
def test_a_small_final_adjustment_does_not_hide_an_apr_gap(last, expected):
    total = Decimal(last) + 59 * 650
    report = level_schedule(
        payments=[{"count": 59, "amount": "650"}, {"count": 1, "amount": last}],
        total_of_payments=str(total),
        finance_charge=str(total - 30000),
    )
    estimate = report["rate_estimate"]
    if not expected:
        assert estimate is None
    else:
        assert estimate["flagged"] is True
        assert Decimal(estimate["difference"]) == total - Decimal("30691.31")


@pytest.mark.parametrize(
    "changes",
    [
        {"terms": None},
        {"terms": {"actual_apr": "0"}},
        {"total_of_payments": "39000.01"},
        {"finance_charge": "8999.99"},
        {"payments": [{"count": 1, "amount": "39000"}]},
        {"payments": [{"count": 59, "amount": "600"}, {"count": 1, "amount": "3600"}]},
        {
            "payments": [
                {"count": 30, "amount": "649.99"},
                {"count": 30, "amount": "650.01"},
            ]
        },
    ],
)
def test_skip_a_rate_estimate_when_we_cannot_assume_regular_payments(changes):
    assert level_schedule(**changes)["rate_estimate"] is None


def test_contract_keeps_three_independent_checks_and_exposes_last_increase():
    result = check()
    assert result["trade_equity"] == "-2000"
    assert result["borrowing"] == {
        "expected": "37315",
        "actual": "38210",
        "difference": "895",
    }
    assert result["disclosure"] == {
        "expected": "45000",
        "actual": "45000",
        "difference": "0",
    }
    assert result["schedule"] == {
        "expected": "45000",
        "actual": "45000",
        "difference": "0",
    }
    assert result["periods"] == [
        {"start": 1, "end": 59, "amount": "725", "subtotal": "42775", "change": None},
        {
            "start": 60,
            "end": 60,
            "amount": "2225",
            "subtotal": "2225",
            "change": "1500",
        },
    ]
    assert result["months"] == 60
    assert result["highest_payment"] == "2225"
    assert result["cash_outlay"] == "50000"
    assert result["terms"] is None


def test_schedule_must_match_the_paper_even_if_other_discrepancies_cancel():
    # Actual payments match the order plus charge, yet the three disclosures differ.
    result = check(
        price="25000.01",
        down="5000",
        trade_value="0",
        trade_payoff="0",
        amount_financed="20200.01",
        finance_charge="3999.99",
        total_of_payments="24100.01",
        payments=[{"count": 48, "amount": "500"}],
    )
    assert result["borrowing"]["difference"] == "200.00"
    assert result["disclosure"]["difference"] == "-99.99"
    assert result["schedule"]["difference"] == "-100.01"
    assert result["cash_outlay"] == "29000"


def test_trade_equity_additions_and_credits_are_each_counted_once():
    result = check(
        trade_value="12000.10",
        trade_payoff="7500.98",
        additions="1500.15",
        credits="250.11",
        amount_financed="32065.92",
        finance_charge="0",
        total_of_payments="32065.92",
        payments=[{"count": 1, "amount": "32065.92"}],
    )
    assert result["trade_equity"] == "4499.12"
    assert result["periods"][0]["change"] is None
    assert all(
        Decimal(result[key]["difference"]) == 0
        for key in ("borrowing", "disclosure", "schedule")
    )


def test_compare_apr_and_months_only_with_an_explicit_baseline():
    terms = {"expected_apr": "5.125", "actual_apr": "5.100", "expected_months": 48}
    result = check(terms=terms)
    assert result["terms"] == {"apr_change": "-0.025", "month_change": 12}
    assert result["borrowing"]["difference"] == "895"


def test_equally_sized_steps_and_a_smaller_last_bill_keep_the_actual_cents():
    result = check(
        payments=[
            {"count": 1, "amount": "600.00"},
            {"count": 118, "amount": "600"},
            {"count": 1, "amount": "599.99"},
        ]
    )
    assert result["months"] == 120
    assert result["periods"][1]["end"] == 119
    assert result["periods"][2]["change"] == "-0.01"
    assert result["schedule"]["actual"] == "71999.99"
    assert Decimal(result["highest_payment"]) == 600


@pytest.mark.parametrize(
    "changes",
    [
        {"price": 40315},
        {"down": 0.0},
        {"trade_value": "-0.01"},
        {"credits": "1.001"},
        {"additions": "1e8"},
        {"price": "0"},
        {"down": "42315.01"},
        {"amount_financed": "0"},
        {"finance_charge": "NaN"},
        {"total_of_payments": "PRIVATE"},
        {"payments": []},
        {"payments": [{"count": True, "amount": "700"}]},
        {"payments": [{"count": "60", "amount": "700"}]},
        {"payments": [{"count": 60, "amount": "0"}]},
        {"payments": [{"count": 120, "amount": "400"}, {"count": 1, "amount": "1"}]},
        {"payments": [{"count": 1, "amount": "2"}] * 13},
        {"terms": {"expected_apr": "3", "expected_months": 48}},
        {"terms": {"actual_apr": "3", "expected_apr": "3"}},
        {"terms": {"actual_apr": "3", "expected_months": 48}},
        {"terms": {"actual_apr": "3", "rate_estimate": {"flagged": False}}},
        {"terms": {"expected_apr": "1.0001", "actual_apr": "2", "expected_months": 60}},
        {"terms": {"expected_apr": "1", "actual_apr": "100", "expected_months": 60}},
        {"vin": "PRIVATE"},
    ],
)
def test_only_exact_dollars_and_complete_monthly_groups_are_accepted(changes):
    response = client.post(path, json=example | changes)
    assert response.status_code == 422
    assert "PRIVATE" not in response.text
    assert response.headers["cache-control"] == "no-store"


@pytest.mark.parametrize("key", list(example))
def test_missing_figures_are_not_silently_assumed_zero(key):
    response = client.post(
        path, json={name: value for name, value in example.items() if name != key}
    )
    assert response.status_code == 422
