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


# Frozen signing review, fictional case E. The baseline may come from the
# actual prior payment schedule or from a regular-payment illustration.
AGREED = {
    "expected_apr": "5.9",
    "expected_months": 60,
    "expected_payment": "462.87",
    "actual_apr": "8.9",
}
DEAL = {
    **example,
    "price": "28000",
    "down": "4000",
    "trade_value": "0",
    "trade_payoff": "0",
    "amount_financed": "24000",
    "finance_charge": "7062.24",
    "total_of_payments": "31062.24",
    "payments": [{"count": 72, "amount": "431.42"}],
    "terms": AGREED,
}


def assert_change(row, expected, actual, difference):
    assert Decimal(row["expected"]) == Decimal(expected)
    assert Decimal(row["actual"]) == Decimal(actual)
    assert Decimal(row["difference"]) == Decimal(difference)


@pytest.mark.parametrize(
    "apr,months,payment,charge,total,first_gap,total_gap",
    [
        ("8.9", 72, "431.42", "7062.24", "31062.24", "-31.45", "3290.04"),
        ("4.9", 48, "551.62", "2477.76", "26477.76", "88.75", "-1294.44"),
    ],
)
def test_contrasting_monthly_and_overall_cost_from_a_prior_schedule(
    apr, months, payment, charge, total, first_gap, total_gap
):
    result = check(
        **(
            DEAL
            | {
                "terms": AGREED | {"actual_apr": apr},
                "finance_charge": charge,
                "total_of_payments": total,
                "payments": [{"count": months, "amount": payment}],
            }
        )
    )
    prior = result["baseline"]
    assert prior["source"] == "written"
    assert_change(prior["first_payment"], "462.87", payment, first_gap)
    assert_change(prior["payments"], "27772.20", total, total_gap)
    assert_change(prior["outlay"], "31772.20", Decimal(total) + 4000, total_gap)
    assert result["contributions"] is None


def test_only_use_the_entered_final_adjustment_on_the_prior_schedule():
    order = DEAL | {"terms": AGREED | {"expected_final_payment": "462.80"}}
    prior = check(**order)["baseline"]
    assert_change(prior["payments"], "27772.13", "31062.24", "3290.11")


def test_earlier_rate_and_term_are_an_estimate_if_no_prior_payments_were_supplied():
    order = DEAL | {
        "terms": {"expected_months": 60, "expected_apr": "5.9", "actual_apr": "8.9"}
    }
    prior = check(**order)["baseline"]
    assert prior["source"] == "estimate"
    assert_change(prior["first_payment"], "462.87", "431.42", "-31.45")
    assert_change(prior["payments"], "27772.34", "31062.24", "3289.90")
    zero = check(**(order | {"terms": order["terms"] | {"expected_apr": "0"}}))
    assert_change(zero["baseline"]["payments"], "24000", "31062.24", "7062.24")


def test_a_product_paid_in_cash_is_a_single_increase_not_new_borrowing():
    result = check(
        **(
            DEAL
            | {
                "actual_down": "5500",
                "terms": AGREED | {"actual_apr": "5.9"},
                "finance_charge": "3772.20",
                "total_of_payments": "27772.20",
                "payments": [{"count": 60, "amount": "462.87"}],
            }
        )
    )
    assert_change(result["borrowing"], "24000", "24000", "0")
    contributions = result["contributions"]
    assert_change(contributions["cash"], "4000", "5500", "1500")
    assert_change(contributions["before_interest"], "28000", "29500", "1500")
    assert_change(result["baseline"]["payments"], "27772.20", "27772.20", "0")
    assert_change(result["baseline"]["outlay"], "31772.20", "33272.20", "1500")
    assert Decimal(result["cash_outlay"]) == Decimal("33272.20")


def test_more_cash_and_less_borrowing_can_cancel_before_interest():
    result = check(
        **(
            DEAL
            | {
                "actual_down": "5500",
                "amount_financed": "22500",
                "finance_charge": "8562.24",
            }
        )
    )
    assert_change(result["borrowing"], "24000", "22500", "-1500")
    assert_change(result["contributions"]["cash"], "4000", "5500", "1500")
    assert_change(result["contributions"]["before_interest"], "28000", "28000", "0")
    assert_change(result["baseline"]["outlay"], "31772.20", "36562.24", "4790.04")


def test_explicit_zero_cash_is_not_replaced_by_the_agreed_down_payment():
    result = check(**(DEAL | {"actual_down": "0"}))
    assert_change(result["contributions"]["cash"], "4000", "0", "-4000")
    assert_change(result["baseline"]["outlay"], "31772.20", "31062.24", "-709.96")


def test_a_balloon_is_part_of_the_outlay_not_extrapolated_from_the_first_payment():
    result = check(
        **(
            DEAL
            | {
                "payments": [
                    {"count": 71, "amount": "425"},
                    {"count": 1, "amount": "887.24"},
                ],
            }
        )
    )
    assert result["rate_estimate"] is None
    assert_change(result["baseline"]["first_payment"], "462.87", "425", "-37.87")
    assert_change(result["baseline"]["payments"], "27772.20", "31062.24", "3290.04")


@pytest.mark.parametrize(
    "patch",
    [
        {"terms": {"actual_apr": "5.9"}},
        {"terms": None},
        {"total_of_payments": "31062.22"},
        {"finance_charge": "7062.23"},
        {"payments": [{"amount": "430.99", "count": 72}]},
        {
            "price": "4000",
            "terms": {
                "actual_apr": "8.9",
                "expected_apr": "5.9",
                "expected_months": 60,
            },
        },
    ],
)
def test_no_automatic_cost_comparison_when_a_baseline_or_balanced_schedule_is_missing(
    patch,
):
    result = check(**(DEAL | patch))
    assert result["baseline"] is None


@pytest.mark.parametrize(
    "patch",
    [
        {"terms": {"actual_apr": "5", "expected_payment": "462.87"}},
        {
            "terms": {
                "actual_apr": "5",
                "expected_apr": "4",
                "expected_months": 48,
                "expected_final_payment": "462.87",
            }
        },
        {"terms": AGREED | {"expected_payment": "399.99"}},
        {
            "terms": AGREED
            | {
                "expected_months": 1,
                "expected_payment": "24000",
                "expected_final_payment": "24002",
            }
        },
        {"terms": AGREED | {"expected_payment": "123.554"}},
        {"actual_down": -1},
        {"actual_down": "0.001"},
        {"actual_down": "NaN"},
    ],
)
def test_reject_unusable_earlier_schedules_and_invalid_upfront_cash(patch):
    assert client.post(path, json=DEAL | patch).status_code == 422
