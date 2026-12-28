"""Compare the local browser adapter with the public buyer API."""

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.portable import dispatch

client = TestClient(app)
DECISIONS = json.loads(
    (Path(__file__).parent / "examples" / "buyer_decisions.json").read_text()
)
text = (
    "Stock #SS-345. Selling price $24,500. Doc fee $225. Tax $2,400. "
    "No required add-ons. No financing or trade-in required. "
    "Your cash OTD is $27,125."
)
loan = {
    "price": "40315.99",
    "down": "5000",
    "trade_value": "12000",
    "trade_payoff": "14321.67",
    "apr": "6.125",
    "months": 61,
    "extra": "11.25",
}


def check(path, body):
    expected = client.post(path, json=body)
    assert expected.status_code == 200
    actual = json.loads(dispatch(path, json.dumps(body)))
    assert actual == {"data": expected.json()}
    return actual["data"]


@pytest.mark.parametrize("case", DECISIONS["cases"], ids=lambda case: case["id"])
def test_both_editions_reach_the_same_decision_on_the_reviewer_pairs(case):
    def offer(name, source):
        reading = check("/buyer/read", {"mode": "local", "text": source})
        return {
            "id": name,
            "reference": reading["reference"] or "",
            "quote": reading["quote"] | {"reviewed": True},
        }

    result = check(
        "/buyer/compare",
        {
            "budget": DECISIONS["budget"],
            "offers": [
                offer("candidate", case["input"]),
                offer("reference", DECISIONS["reference_input"]),
            ],
        },
    )
    row = result["results"][0]
    assert result["best_ids"] == [
        "candidate" if case["expected"] == "cash" else "reference"
    ]
    assert (row["finance_price"] is not None) is (case["expected"] == "finance")
    assert not row["finance_review"]
    if "expected_deposit" in case:
        assert bool(row["deposit_request"]) is case["expected_deposit"]


def test_portable_contract_check_preserves_the_extra_cent_on_the_final_payment():
    result = check(
        "/buyer/finance/contract",
        {
            "price": "30000.00",
            "down": "2500",
            "trade_value": "0",
            "trade_payoff": "0",
            "additions": "0",
            "credits": "0",
            "amount_financed": "27500.00",
            "finance_charge": "2500.00",
            "total_of_payments": "30000.00",
            "payments": [
                {"count": 59, "amount": "500"},
                {"count": 1, "amount": "500.01"},
            ],
        },
    )
    assert result["schedule"]["difference"] == "0.01"


def test_portable_identity_mismatch_includes_the_verbatim_conflicting_reference():
    dealer = "VIN # 1HG CM8263 3A004352"
    reading = check("/buyer/read", {"mode": "local", "text": dealer + ". " + text})
    assert reading["references"] == ["1HGCM82633A004352", "SS-345"]
    report = check(
        "/buyer/compare",
        {
            "offers": [
                {
                    "id": "one",
                    "reference": "VIN 1HGCM82633A004353",
                    "quote": reading["quote"] | {"reviewed": True},
                }
            ]
        },
    )
    row = report["results"][0]
    assert row["status"] == "mismatch" and row["rank"] is None
    assert any(dealer in issue["excerpts"] for issue in row["issues"])


def test_portable_checks_match_api_including_expiry_evidence_and_penny_mismatch():
    draft = check("/buyer/read", {"mode": "local", "text": text})
    quote = draft["quote"] | {"reviewed": True}
    assert quote["claimed_otd"] == "27125"
    quotes = {
        "normal": quote,
        "expired": quote | {"expires_on": "2000-01-01"},
        "penny": quote | {"claimed_otd": "27125.01"},
        "finance": quote | {"source": text + " Requires dealer financing."},
    }
    result = check(
        "/buyer/compare",
        {
            "offers": [{"id": i, "quote": q} for i, q in quotes.items()],
            "budget": "30000",
        },
    )
    assert result["best_ids"] == ["normal"]
    assert [r["status"] for r in result["results"]] == [
        "ready",
        "expired",
        "mismatch",
        "conditional",
    ]


def test_portable_financing_matches_every_payment_and_scenario():
    check("/buyer/finance", loan)
    limits = check(
        "/buyer/finance/limit",
        {"monthly": "579.98", "apr": "6", "months": 60},
    )
    assert limits["selected"]["price"] == "29999.78"
    check("/buyer/finance/compare", {"loans": [loan, loan | {"apr": "0"}]})
    check(
        "/buyer/finance/discount",
        {
            "cash_price": "32000",
            "finance_price": "30000",
            "apr": "7.25",
            "months": 60,
            "down": "3000",
            "early": {"after": 6, "fee": "100"},
        },
    )


@pytest.mark.parametrize(
    ("path", "payload"),
    [
        ("/buyer/read", {"mode": "openai", "text": "private text"}),
        ("/buyer/read", {"text": "private text"}),
        ("/buyer/finance", loan | {"price": "private text"}),
        ("/buyer/finance/compare", {"loans": []}),
        ("/buyer/finance/limit", {"monthly": "private text"}),
        ("/buyer/compare", {"offers": [{"id": "one"}, {"id": "one"}]}),
        ("/agent", {"goal": "private text"}),
    ],
)
def test_out_of_scope_and_invalid_requests_are_local_errors(path, payload):
    result = json.loads(dispatch(path, json.dumps(payload)))
    assert set(result) == {"error"}
    assert result["error"] and "private text" not in result["error"]


def test_portable_missing_gps_charge_survives_a_balanced_total():
    draft = check("/buyer/read", {"mode": "local", "text": text})
    source = text + " GPS $899 (required)."
    quote = draft["quote"] | {"source": source, "reviewed": True}
    report = check("/buyer/compare", {"offers": [{"id": "one", "quote": quote}]})
    row = report["results"][0]
    assert row["difference"] == "0" and row["rank"] is None
    assert "GPS $899 (required)." in row["issues"][0]["excerpts"]
