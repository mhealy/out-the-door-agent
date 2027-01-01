"""Compare the local browser adapter with the public buyer API."""

import json
from datetime import UTC, datetime
from decimal import Decimal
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


FOLLOWUP = json.loads(
    (Path(__file__).parent / "examples" / "buyer_review_followup.json").read_text()
)


def _checked_source(name, message):
    reading = check("/buyer/read", {"mode": "local", "text": message})
    return {
        "id": name,
        "reference": reading["reference"] or "",
        "quote": reading["quote"] | {"reviewed": True},
    }


@pytest.mark.parametrize(
    "case", FOLLOWUP["pairs"] + FOLLOWUP["contributions"], ids=lambda row: row["id"]
)
def test_followup_decisions_in_both_editions(case):
    # Keep the reviewer’s expectations intact. A specific APR with approved
    # credit or a minimum financed amount is outside our simple loan path.
    key = case["id"]
    expected = "hold" if key in {"S19", "S21"} else case["expected"]
    candidate = _checked_source("candidate", case["text"])
    other = _checked_source("other", FOLLOWUP["reference"]["text"])
    pair = check(
        "/buyer/compare",
        {"budget": FOLLOWUP["budget"], "offers": [other, candidate]},
    )
    control, row = pair["results"]
    assert control["status"] == "ready"
    assert Decimal(control["calculated_total"]) == Decimal("30962.00")
    assert row["finance_review"] is False
    if expected == "cash":
        assert row["status"] == "ready", row["issues"]
        assert pair["best_ids"] == ["candidate"] and row["rank"] == 1
        assert Decimal(row["budget_remaining"]) == Decimal("50.00")
        assert Decimal(pair["savings"]) == Decimal("212.00")
    else:
        assert row["rank"] is row["budget_remaining"] is pair["savings"] is None
        assert control["rank"] == 1 and pair["best_ids"] == ["other"]
    if expected == "finance_only":
        assert row["finance_price"] and Decimal(row["finance_price"]) == Decimal(
            "30750.00"
        )
    else:
        assert row["finance_price"] is None
    if expected != "hold":
        return
    # A financial issue must have inspectable evidence even if the worksheet
    # balances. Never put dealer prose directly into a suggested question.
    issues = {issue["code"]: issue for issue in row["issues"]}
    if key == "S24":
        assert "math" in issues
    else:
        reason = (
            "conditional"
            if key in {"S06", "S08", "S16", "S20"}
            else "finance_terms"
            if key in {"S19", "S21"}
            else "partial_total"
        )
        assert reason in issues, issues
        issue = issues[reason]
        assert issue["request"]
        assert issue["excerpts"] and all(
            phrase in case["text"] and phrase not in issue["request"]
            for phrase in issue["excerpts"]
        )
        if reason == "conditional":
            assert "other" in row["restrictions"]
    # Preview and manual confirmation are separate gates. A user changing
    # the payment dropdown cannot undo the warning in the original text.
    for reviewed, terms in ((False, candidate["quote"]["terms"]), (True, "cash")):
        offer = candidate | {
            "quote": candidate["quote"] | {"terms": terms, "reviewed": reviewed}
        }
        retry = check("/buyer/compare", {"offers": [offer]})
        result = retry["results"][0]
        assert not retry["best_ids"] and not result["finance_review"]
        assert result["rank"] is result["finance_price"] is None


def test_prior_payment_and_upfront_cash_comparisons_agree_across_editions():
    result = check(
        "/buyer/finance/contract",
        {
            "price": "28000",
            "down": "4000",
            "actual_down": "5500",
            "trade_value": "0",
            "trade_payoff": "0",
            "additions": "0",
            "credits": "0",
            "amount_financed": "24000",
            "finance_charge": "7062.24",
            "total_of_payments": "31062.24",
            "payments": [{"count": 72, "amount": "431.42"}],
            "terms": {
                "expected_apr": "5.9",
                "expected_months": 60,
                "actual_apr": "8.9",
                "expected_payment": "462.87",
            },
        },
    )
    assert result["contributions"]["cash"]["difference"] == "1500"
    assert result["baseline"]["first_payment"]["difference"] == "-31.45"
    assert result["baseline"]["outlay"]["difference"] == "4790.04"


BIRCH_AD = (
    "$24,490 internet price! New '26 Civic Sport sedan. "
    "Includes $1,250 loyalty + $750 when financed through us. "
    "Plus tax, tags and $799 admin fee."
)
PINE_AD = (
    "New 2026 Civic Sport sedan $25,920 plus tax, tag, $699 doc fee. "
    "Window film already installed $399."
)


@pytest.mark.parametrize(
    "text,amount,excerpt",
    [
        (BIRCH_AD, "24490", "$24,490 internet price"),
        (PINE_AD, "25920", "New 2026 Civic Sport sedan $25,920"),
        (
            "Stock C421. Advertised price: $19,899.95. MSRP $22,000.",
            "19899.95",
            "Advertised price: $19,899.95",
        ),
        (
            "Online price $27,150. Selling price $26,500.",
            "27150",
            "Online price $27,150",
        ),
        (
            "$31,800 advertised price. Our best price today.",
            "31800",
            "$31,800 advertised price",
        ),
    ],
)
def test_ad_is_a_separate_lead_with_evidence(text, amount, excerpt):
    draft = check("/buyer/read", {"mode": "local", "text": text})
    assert draft["advertised_price"] == amount
    assert draft["evidence"]["advertised_price"] == excerpt
    assert excerpt in text
    quote = draft["quote"]
    assert quote["selling_price"] == ("26500" if "Selling price" in text else None)
    assert quote["claimed_otd"] is None and not quote["reviewed"]
    offer = {
        "id": "one",
        "advertised_price": amount,
        "quote": quote | {"reviewed": True},
    }
    report = check("/buyer/compare", {"budget": "28000", "offers": [offer]})
    row = report["results"][0]
    assert not row["rank"] and not row["finance_price"] and not row["budget_remaining"]
    assert not row["calculated_total"] and not report["best_ids"]
    if text == BIRCH_AD:
        assert set(row["restrictions"]) == {"finance", "other"}
        restriction = next(
            issue for issue in row["issues"] if issue["code"] == "conditional"
        )
        assert restriction["topic"] == "loyalty"
        assert "loyalty" in restriction["request"]
        assert "loyalty" in " ".join(restriction["excerpts"])
    if text == PINE_AD:
        film = next(i for i in row["issues"] if i["topic"] == "film")
        assert "399" in film["detail"]
        assert "optional" in film["request"] and "film" in film["request"]
        assert "Window film already installed $399." in film["excerpts"]


@pytest.mark.parametrize(
    "text",
    [
        "Advertised price $399/mo. Zero down. 72 months.",
        "Advertised price $500 down.",
        "Advertised price $2,500 rebate. MSRP $31,000.",
        "Internet price $30,000 off MSRP.",
        "Internet price $3,000 cash back.",
        "Online price $399 for 72 months.",
        "New 2026 Civic Sport sedan $399/mo plus tax.",
        "New 2026 Civic Sport sedan $4,000 down plus tax.",
        "New 2026 Civic Sport sedan $24,000 rebate plus fees.",
        "New 2026 Civic Sport value $25,000 plus tax.",
        "New 2026 Civic Sport trade $25,000 plus tax.",
        "New 2026 Civic discount $1,000 plus tax.",
        "New 2026 Civic Sport MSRP $26,000 plus tax.",
        "New 2026 Civic Sport balance $25,000 plus tax.",
        "New 2026 Civic Sport $499 plus tax for 72 months.",
        "New 2026 Civic Sport $21,000 plus tax with $3,000 down.",
        "Internet price $25,000 or Internet price $26,000.",
        "Stock C1 Internet price $22,000. Stock C2 Internet price $23,000.",
        "Estimated internet price $22,000.",
        "Suggested retail price $27,995.",
        "Estimated monthly payment $499. Balance due $20,000. Cash down $6,000.",
    ],
)
def test_no_advertised_price_for_payments_incentives_or_ambiguous_mentions(text):
    draft = check("/buyer/read", {"mode": "local", "text": text})
    assert draft.get("advertised_price") is None
    assert "advertised_price" not in draft["evidence"]
    assert draft["quote"]["selling_price"] is None
    assert draft["quote"]["claimed_otd"] is None


@pytest.mark.parametrize("case", FOLLOWUP["messages"], ids=lambda row: row["id"])
def test_first_contact_keeps_the_original_evidence_and_requires_confirmed_terms(case):
    key, message = case["id"], case["text"]
    draft = check("/buyer/read", {"mode": "local", "text": message})
    quote = draft["quote"]
    assert not quote["reviewed"] and quote["source"] == message
    assert all(excerpt in message for excerpt in draft["evidence"].values())
    assert draft.get("advertised_price") is None
    if key in {"01", "05", "07", "09", "10", "11", "13", "16", "17", "21", "23"}:
        assert Decimal(quote["claimed_otd"]) == Decimal(str(case["expected_price"]))
    if key in {"12", "18", "19", "20"}:
        assert quote["claimed_otd"] is quote["selling_price"] is None
    offer = {
        "id": "one",
        "reference": draft["reference"],
        "quote": quote | {"reviewed": True},
    }
    report = check("/buyer/compare", {"budget": "28000", "offers": [offer]})
    row = report["results"][0]
    assert row["rank"] is row["finance_price"] is row["budget_remaining"] is None
    assert not report["best_ids"]
    codes = {issue["code"] for issue in row["issues"]}
    if key in {"02", "24"}:
        issue = next(i for i in row["issues"] if i["code"] == "partial_total")
        assert issue["topic"] == "trade_basis"
        assert issue["excerpts"] and issue["excerpts"][0] in message
    if key in {"03", "04"}:
        assert draft["reference"] == "H64"
        assert draft["evidence"]["selling_price"] == "car $25,200"
        assert draft["evidence"]["charges.2"] == "registration and title $198"
        assert quote["addons"] == "none"
        assert quote["terms"] == "unknown"  # cash does not exclude a trade requirement
        assert row["calculated_total"] == "27175"
        assert codes == ({"terms"} if key == "03" else {"terms", "math"})
        offer["quote"]["terms"] = (
            "cash"  # buyer confirms no trade or special eligibility
        )
        checked = check("/buyer/compare", {"offers": [offer]})["results"][0]
        if key == "03":
            assert checked["rank"] == 1
        else:
            assert checked["rank"] is None
            assert abs(Decimal(checked["difference"])) == Decimal(1000)


@pytest.mark.parametrize(
    "label", ["Tags", "Tag fee", "Title/tag", "Registration and title"]
)
def test_tag_label_is_a_government_cost_but_never_enough_to_cover_tax(label):
    text = (
        f"Unit H64. Selling price $26,490 + doc $799 + {label} $137 = $27,426 OTD. "
        "No financing or trade-in required. No extras to buy."
    )
    offer = _checked_source("one", text)
    charge = offer["quote"]["charges"][-1]
    assert charge == {"amount": "137", "kind": "government", "name": label}
    row = check("/buyer/compare", {"offers": [offer]})["results"][0]
    assert any("tax" in i["detail"].lower() for i in row["issues"])
    assert row["rank"] is None

    full = _checked_source(
        "one", text.replace("+ doc", "+ tax $819 + doc").replace("27,426", "28,245")
    )
    row = check("/buyer/compare", {"offers": [full]})["results"][0]
    assert row["rank"] == 1 and not row["issues"]


@pytest.mark.parametrize(
    "text",
    [
        "Rental car $250",
        "Your trade-in car $4,000",
        "Last car $24,500",
        "Put down on this car $3,500",
        "Unit 2026. No extras to buy today, except a maintenance plan.",
        "Unit cost $1400. No extras to buy if you finance.",
    ],
)
def test_unrelated_car_and_unit_and_qualified_extras_are_not_confirmations(text):
    draft = check("/buyer/read", {"mode": "local", "text": text})
    assert draft["quote"]["selling_price"] is None
    assert draft["quote"]["addons"] == "unknown"
    assert not draft["reference"]


@pytest.mark.parametrize(
    ("sentence", "clear"),
    [
        ("No required extras.", True),
        ("No mandatory extras!", True),
        ("No extras are required.", True),
        ("No extras required", True),
        ("No required extras if you finance.", False),
        ("No required extras\nexcept for film protection.", False),
        ("No extras required for repeat customers.", False),
        ("No extras required? Let me check.", False),
        ("I can't promise no mandatory extras.", False),
        ("No extras required. A protection package is mandatory.", False),
        ("No extras included.", False),
    ],
)
def test_only_a_clear_statement_can_rule_out_required_extras(sentence, clear):
    text = (
        "Stock PJ81. Selling price $24,700. Doc fee $200. Sales tax $1,800. "
        "OTD $26,700. No financing or trade-in required. " + sentence
    )
    offer = _checked_source("one", text)
    row = check("/buyer/compare", {"offers": [offer]})["results"][0]
    assert (row["rank"] == 1) is clear
    assert (offer["quote"]["addons"] == "none") is clear


@pytest.mark.parametrize("financing", [False, True])
@pytest.mark.parametrize("hour", ["", " at 5:00 PM ET"])
def test_midnight_changes_the_visible_basis_without_guessing_a_seller_time(
    monkeypatch, financing, hour
):
    now = datetime(2027, 1, 16, 23, 59, tzinfo=UTC)

    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return now.astimezone(tz)

    monkeypatch.setattr("app.api.buyer.datetime", Clock)
    monkeypatch.setattr("app.portable.datetime", Clock)
    footer = f"I can do this figure through January 16, 2027{hour}."
    source = text + "\nThe service plan was valid through January 4, 2027. " + footer
    if financing:
        source = source.replace(
            "No financing or trade-in required.", "Dealer financing required."
        ).replace("cash ", "")
    read = check("/buyer/read", {"mode": "local", "text": source})
    offer = {"id": "offer", "quote": read["quote"] | {"reviewed": True}}
    assert offer["quote"]["expires_on"] == "2027-01-16"
    request = {"offers": [offer]}
    before = check("/buyer/compare", request)["results"][0]
    if hour:
        assert before["rank"] is before["finance_price"] is None
        issue = next(i for i in before["issues"] if i["code"] == "deadline")
        assert "UTC" in issue["detail"] and issue["excerpts"] == [footer]
    elif financing:
        assert before["finance_price"] == "27125"
    else:
        assert before["rank"] == 1
    now = datetime(2027, 1, 17, 0, 1, tzinfo=UTC)
    after = check("/buyer/compare", request)["results"][0]
    assert after["status"] == "expired"
    assert after["rank"] is after["finance_price"] is None
    issue = next(i for i in after["issues"] if i["code"] == "expired")
    assert "2027-01-16" in issue["detail"] and "2027-01-17" in issue["detail"]
    assert "UTC" in issue["detail"] and issue["excerpts"] == [footer]


def test_a_payment_option_is_an_estimate_with_the_same_two_sources_in_both_editions():
    first = check("/buyer/read", {"mode": "local", "text": text})["quote"]
    second = check(
        "/buyer/read",
        {
            "mode": "local",
            "text": "Stock SS-345. $26,000 OTD only if you finance with us at 7.9% for 60 months.",
        },
    )["quote"]
    offer = {"id": "one", "quote": first, "dealer_option": second}
    row = check("/buyer/compare", {"offers": [offer]})["results"][0]
    assert row["rank"] is None
    options = row["lender_comparison"]
    assert options["outside_price"] == "27125"
    assert options["dealer_price"] == "26000"
    assert options["rate"]["percent"] == "7.9"
    second["source"] += " This price is after a $500 deposit."
    blocked = check("/buyer/compare", {"offers": [offer]})["results"][0]
    assert blocked["lender_comparison"]["reason"] == "costs"
    assert blocked["lender_comparison"]["dealer_price"] is None


@pytest.mark.parametrize(
    "footer, code",
    [
        ("Through Friday at 5.", "deadline"),
        ("Thru 01/01/01.", "expired"),
        ("Price good until: 4 Jan 2001.", "expired"),
        ("Offer expires: 5 pm on 4 Jan 2001.", "expired"),
    ],
)
@pytest.mark.parametrize("financing", [False, True])
def test_short_price_endings_hold_rank_and_financial_transfers(footer, code, financing):
    source = text + " " + footer
    if financing:
        source = source.replace(
            "No financing or trade-in required.", "Dealer financing required."
        ).replace("cash ", "")
    read = check("/buyer/read", {"text": source, "mode": "local"})
    assert footer in read["fine_print"]
    result = check(
        "/buyer/compare",
        {
            "offers": [{"id": "short", "quote": read["quote"] | {"reviewed": True}}],
            "budget": "31000",
        },
    )
    (row,) = result["results"]
    assert not result["best_ids"]
    assert row["rank"] is row["finance_price"] is row["budget_remaining"] is None
    if code == "expired":
        edited = read["quote"] | {"reviewed": True, "expires_on": "2099-12-31"}
        updated = check(
            "/buyer/compare", {"offers": [{"id": "short", "quote": edited}]}
        )
        assert updated["results"][0]["status"] == "expired"
    issue = next(issue for issue in row["issues"] if issue["code"] == code)
    assert issue["excerpts"] == [footer]
    assert issue.get("input") == ("expires_on" if code == "deadline" else None)


@pytest.mark.parametrize("financed", [True, False])
@pytest.mark.parametrize(
    ("risk", "control"),
    [
        ("This is a finance-only offer.", "It's not a finance-only offer."),
        (
            "This price is for a financed purchase only.",
            "The finance department is open until 6.",
        ),
        (
            "The total goes up if you bring your own financing.",
            "Outside financing does not increase this price.",
        ),
        ("The cash price would be higher.", "The cash price is not higher."),
        (
            "We deducted your trade-in credit.",
            "The price is before any trade-in credit.",
        ),
        (
            "Your deposit is included in this total.",
            "This price is before any deposit.",
        ),
    ],
)
def test_reconfirming_an_unavailable_payment_method_in_either_edition(
    financed, risk, control
):
    body = text
    if financed:
        body = body.replace(
            "No financing or trade-in required.", "Dealer financing required."
        ).replace("cash ", "")
    saved = check("/buyer/read", {"text": body, "mode": "local"})["quote"]
    for footer, held in ((risk, True), (control, False)):
        quote = saved | {"reviewed": True, "source": body.rstrip(".") + "\n* " + footer}
        report = check(
            "/buyer/compare",
            {"offers": [{"id": "car", "quote": quote}], "budget": "28000"},
        )
        (row,) = report["results"]
        if held:
            assert not report["best_ids"] and not row["finance_review"]
            assert (
                row["finance_price"] is row["budget_remaining"] is row["rank"] is None
            )
            assert any(
                i.get("request") and any(footer in piece for piece in i["excerpts"])
                for i in row["issues"]
            )
        elif financed:
            assert row["rank"] is None and row["finance_price"] == "27125"
        else:
            assert row["rank"] == 1 and row["budget_remaining"] == "875"


@pytest.mark.parametrize(
    ("total", "last_line", "hold"),
    [
        ("OTD for ZIP 85004: $27,125", "", ""),
        ("27,125 out the door for 85004.", "", ""),
        ("OTD $27,125", "Taxes are calculated for Phoenix, AZ 85004.", ""),
        ("OTD $27,125", "Registration ZIP 85004. Total 27125.", ""),
        ("OTD $27,125", "Registration ZIP 85004. Total 31500.", "price_conflict"),
        ("OTD $27,125", "Registration ZIP 85004. Service fee 350", "unassigned"),
        ("OTD $27,125", "5. Total .... $31,500", "price_conflict"),
        ("OTD $27,125", "Dealer has not waived the required GPS $899.", "unassigned"),
    ],
)
def test_a_location_and_a_second_amount_stay_distinct_in_both_editions(
    total, last_line, hold
):
    source = text.replace("Your cash OTD is $27,125.", "\n" + total) + "\n" + last_line
    west = _checked_source("west", source)
    east = _checked_source(
        "east", text.replace("24,500", "25,000").replace("27,125", "27,625")
    )
    assert Decimal(west["quote"]["claimed_otd"]) == 27125
    result = check("/buyer/compare", {"offers": [west, east]})
    assert result["best_ids"] == ["east" if hold else "west"]
    item = result["results"][0]
    place = item["evidence_locations"]["claimed_otd"]
    token = item["evidence"]["claimed_otd"]
    assert (
        "27,125" in token
        and source[place["start"] : place["start"] + len(token)] == token
    )
    if hold:
        assert item["rank"] is item["finance_price"] is None
        assert {issue["code"] for issue in item["issues"]} == {hold}
        assert "85,004" not in json.dumps(item["issues"])
    else:
        assert item["rank"] == 1 and Decimal(item["calculated_total"]) == 27125
