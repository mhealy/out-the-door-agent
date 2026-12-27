"""Adversarial synthetic quote pairs, including innocuous controls.

Check the buyer decision, not just the extraction. A worksheet may balance
and a buyer may check the review box while a single sentence inverts the deal.
"""

import json
from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

DATA = json.loads(
    (Path(__file__).parent / "examples" / "buyer_decisions.json").read_text()
)
CASES = DATA["cases"]


def reviewed(name, text):
    draft = read_local(text)
    quote = draft.quote.model_copy(update={"reviewed": True})
    return Offer(id=name, quote=quote, reference=draft.reference)


def decision(text):
    return compare(
        CompareRequest(
            budget=DATA["budget"],
            offers=[
                reviewed("candidate", text),
                reviewed("reference", DATA["reference_input"]),
            ],
        ),
        today=date(2026, 12, 27),
    )


@pytest.mark.parametrize("case", CASES, ids=lambda row: row["id"])
def test_decision_on_reviewed_pair(case):
    assert_decision(case)


@pytest.mark.parametrize(
    ("key", "topic", "word"),
    [
        ("trade_net", "trade_basis", "trade"),
        ("tax_excluded", "tax", "tax"),
        ("excluded_shipping", "delivery", "delivery"),
        ("mandatory_subscription", "recurring", "recurring"),
    ],
)
def test_replies_focus_on_the_excluded_cost(key, topic, word):
    case = next(row for row in CASES if row["id"] == key)
    row = decision(case["input"]).results[0]
    issue = next(issue for issue in row.issues if issue.code == "partial_total")
    assert issue.topic == topic
    assert word in issue.request.lower()
    assert "$" not in issue.request and not any(
        e in issue.request for e in issue.excerpts
    )


def test_a_markup_due_at_delivery_is_not_a_shipping_charge():
    pair = decision(
        CASES[0]["input"]
        + "\nAn additional dealer markup will be collected at delivery."
    )
    issue = next(
        item for item in pair.results[0].issues if item.code == "partial_total"
    )
    assert issue.topic != "delivery" and "pickup" not in issue.request


def assert_decision(case):
    pair = decision(case["input"])
    row, control = pair.results
    assert control.calculated_total == Decimal(DATA["control_price"])
    if case["expected"] == "cash":
        assert row.status == "ready", row.issues
        assert row.rank == 1 and control.rank == 2 and pair.best_ids == ["candidate"]
        assert row.budget_remaining == Decimal(DATA["budget"]) - row.calculated_total
        assert pair.savings == control.calculated_total - row.calculated_total
        assert row.finance_price is None
    else:
        assert row.rank is row.budget_remaining is pair.savings is None
        assert control.rank == 1 and pair.best_ids == ["reference"]
        if case["expected"] == "finance":
            assert row.finance_price == row.calculated_total == 30100
            assert row.restrictions == ["finance"]
        else:
            assert case["expected"] == "hold"
            assert row.finance_price is None
            assert any(
                issue.request
                and issue.excerpts
                and all(s in case["input"] for s in issue.excerpts)
                for issue in row.issues
            ), row.issues
    if "expected_deposit" in case:
        assert bool(row.deposit_request) == case["expected_deposit"]


@pytest.mark.parametrize(
    "restricted,control",
    [
        ("trade_net", "trade_before"),
        ("tax_excluded", "tax_included"),
        ("excluded_shipping", "optional_home_delivery"),
        ("discount_cash_lost", "discount_control"),
        ("min_loan", "loan_only"),
    ],
)
def test_unpunctuated_lines_do_not_mask_fine_print_or_block_clean_quotes(
    restricted, control
):
    samples = {case["id"]: case for case in CASES}
    for key in (restricted, control):
        case = samples[key]
        source = case["input"].replace(". ", "\n")
        assert_decision(
            {**case, "input": "Hi Casey,\nStock #CR-718\n" + source + "\nThanks!"}
        )
