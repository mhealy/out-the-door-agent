from datetime import date
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient

from app.domain.buyer import CompareRequest, Offer, Quote
from app.main import app
from app.services.buyer import compare

TODAY = date(2026, 9, 1)
WRITTEN = {
    "selling_price": "28000.50",
    "claimed_otd": "30200.50",
    "charges": [
        {"kind": "dealer", "name": "Doc", "amount": "250"},
        {"kind": "government", "name": "Sales tax", "amount": "1850"},
        {"kind": "government", "name": "Title", "amount": "100"},
    ],
    "addons": "none",
    "terms": "cash",
    "reviewed": True,
    "source": (
        "Cash quote for VIN KM8JCDD10SU000001. Selling price: $28,000.50. "
        "Doc $250. Tax $1850. Title $100. Your OTD: $30,200.50. "
        "No add-ons, financing or trade required."
    ),
}


def offer(identifier="one", *, vin="KM8JCDD10SU000001", **overrides) -> Offer:
    written = WRITTEN | {"source": WRITTEN["source"].replace("KM8JCDD10SU000001", vin)}
    return Offer(
        id=identifier,
        reference=vin,
        advertised_price="27999",
        quote=Quote(**(written | overrides)),
    )


def result(*offers):
    return compare(CompareRequest(offers=list(offers), budget="31000"), today=TODAY)


def test_only_current_reviewed_written_cash_offers_enter_savings_and_ranking():
    report = result(
        offer("no-trade", vin="KM8JCDD11SU000002", terms="trade"),
        Offer(id="listing", advertised_price="16000"),
        offer("expired", vin="KM8JCDD12SU000003", expires_on="2026-08-31"),
        offer(
            "higher",
            vin="KM8JCDD13SU000004",
            selling_price="29000.50",
            claimed_otd="31200.50",
            source="",
        ),
        offer(expires_on="2026-09-01"),
    )
    assert report.best_ids == ["one"]
    assert report.savings == Decimal("1000.00")
    assert [row.id for row in report.results if row.rank] == ["higher", "one"]
    winner = report.results[-1]
    assert winner.rank == 1
    assert winner.delta_from_listing == Decimal("2201.50")
    assert winner.budget_remaining == Decimal("799.50")
    assert winner.status == "ready"
    assert winner.evidence["claimed_otd"] == "$30,200.50"
    assert [row.status for row in report.results[:3]] == [
        "conditional",
        "listing",
        "expired",
    ]


def test_rank_ties_share_first_place_and_never_claim_savings():
    report = result(offer("a"), offer("b", vin="KM8JCDD11SU000002"))
    assert report.best_ids == ["a", "b"]
    assert [item.rank for item in report.results] == [1, 1]
    assert report.savings == 0
    assert result(offer()).savings is None
    assert result().best_ids == []


@pytest.mark.parametrize(
    ("changes", "code"),
    [
        ({"reviewed": False}, "review"),
        ({"claimed_otd": None}, "total"),
        ({"selling_price": None}, "price"),
        ({"charges": WRITTEN["charges"][:1]}, "government"),
        ({"charges": WRITTEN["charges"][1:]}, "dealer"),
        ({"terms": "unknown"}, "terms"),
        ({"terms": "finance"}, "conditional"),
        ({"terms": "other"}, "conditional"),
        ({"addons": "unknown"}, "addons"),
        ({"addons": "listed"}, "addons"),
        ({"claimed_otd": "30200.51", "source": ""}, "math"),
        ({"source": WRITTEN["source"].replace("30,200.50", "130,200.50")}, "source"),
        (
            {
                "source": WRITTEN["source"].replace(
                    "KM8JCDD10SU000001", "KM8JCDD11SU000002"
                )
            },
            "identity",
        ),
    ],
)
def test_unresolved_claims_are_explained_and_left_out_of_the_recommendation(
    changes, code
):
    report = result(offer(**changes))
    assert not report.best_ids
    row = report.results[0]
    assert row.rank is None
    assert any(gap.code == code and gap.request for gap in row.issues)


def test_only_extra_credits_reduce_price_and_optional_products_are_separate():
    charges = [
        *WRITTEN["charges"],
        {"kind": "addon", "name": "Tint", "amount": "550"},
        {"kind": "optional", "name": "Warranty", "amount": "1200"},
        {"kind": "credit", "name": "Additional discount", "amount": "100.50"},
    ]
    row = result(
        offer(charges=charges, addons="listed", claimed_otd="30650", source="")
    ).results[0]
    assert row.status == "ready"
    assert row.calculated_total == Decimal(30650)
    assert row.subtotals.government == 1950
    assert row.subtotals.addon == 550
    assert row.subtotals.optional == 1200
    mismatch = result(offer(charges=charges, claimed_otd="31850", source="")).results[0]
    assert mismatch.difference == -1200
    assert mismatch.rank is None
    assert {"math", "addons"} <= {issue.code for issue in mismatch.issues}


def test_missing_data_is_not_equivalent_to_zero():
    partial = result(offer(charges=[], source="")).results[0]
    assert partial.calculated_total is None
    assert partial.subtotals.dealer is None
    assert partial.difference is None
    no_fees = [
        {"name": "No fee", "amount": "0", "kind": kind}
        for kind in ("dealer", "government")
    ]
    no_fee_offer = offer(charges=no_fees, claimed_otd="28000.50", source="")
    assert result(no_fee_offer).results[0].rank == 1


def test_api_rejects_unsafe_amounts_and_duplicate_ids_without_echoing_quote_text():
    client = TestClient(app)
    for price in ["NaN", "-1", "0.001", "1e999", "0", 123.45, True, "1000000000000"]:
        bad = WRITTEN | {"selling_price": price}
        response = client.post(
            "/buyer/compare", json={"offers": [{"id": "one", "quote": bad}]}
        )
        assert response.status_code == 422
        assert "KM8JCDD" not in response.text
    identical = {"id": "my-offer", "quote": WRITTEN}
    response = client.post("/buyer/compare", json={"offers": [identical, identical]})
    assert response.status_code == 422
    assert "KM8JCDD" not in response.text


def test_sample_reconciles_two_dealers_but_keeps_a_cheaper_trade_quote_visible():
    client = TestClient(app)
    sample = client.get("/buyer/example").json()
    comparison = client.post(
        "/buyer/compare",
        json={
            "offers": [listing["offer"] for listing in sample["listings"]],
            "budget": sample["budget"],
        },
    )
    assert comparison.status_code == 200
    body = comparison.json()
    assert body["best_ids"] == ["baytown-blue"]
    assert Decimal(body["savings"]) == 1465
    by_id = {row["id"]: row for row in body["results"]}
    assert Decimal(by_id["houston-white"]["subtotals"]["addon"]) == 1895
    assert by_id["katy-blue"]["rank"] is None
    assert by_id["katy-blue"]["status"] == "conditional"


@pytest.mark.parametrize(
    ("extra", "expected"),
    [
        (" This price requires financing through us.", "conditional"),
        (" The price assumes a qualifying trade-in.", "conditional"),
        (" Valid through 08/30/2026.", "expired"),
        (" Revised OTD $32,700.", "source"),
        (" Mandatory protection package $900.", "addons"),
    ],
)
def test_manual_confirmation_does_not_cancel_contradictions_in_the_written_offer(
    extra, expected
):
    row = result(offer(source=WRITTEN["source"] + extra)).results[0]
    assert row.rank is None
    assert any(issue.code == expected for issue in row.issues)


def test_source_amount_matching_requires_distinct_occurrences_and_respects_labels():
    amount = WRITTEN["source"].replace("Doc $250.", "Doc amount unknown.") + " 250 mo."
    wrong_field = WRITTEN["source"].replace(
        "Your OTD: $30,200.50.", "Your OTD: $33,000. MSRP $30,200.50."
    )
    for body in [amount, wrong_field]:
        row = result(offer(source=body)).results[0]
        assert row.status == "mismatch"
        assert row.rank is None
        assert any(item.code == "source" for item in row.issues)

    charges = [
        {"kind": "dealer", "name": "Documentation", "amount": "250"},
        {"kind": "dealer", "name": "Processing", "amount": "250"},
        {"kind": "government", "name": "Tax", "amount": "1700"},
    ]
    text = "Selling price $28000.50. Doc $250. Tax $1700. OTD $30200.50."
    row = result(offer(source=text, charges=charges)).results[0]
    assert row.status == "mismatch" and row.rank is None
    with_two_charges = result(offer(source=text + " Processing $250.", charges=charges))
    assert with_two_charges.best_ids == ["one"]


def test_source_conflicting_stock_reference_fails_closed_for_non_vin_listings():
    item = offer(
        source=WRITTEN["source"].replace("VIN KM8JCDD10SU000001", "stock #OTD-345")
    )
    item.reference = "OTD-654"
    assert result(item).results[0].status == "mismatch"
    item.reference = "otd-345"
    assert result(item).results[0].status == "ready"


def test_explicit_eligibility_requirement_fails_closed_even_after_manual_review():
    row = result(
        offer(source=WRITTEN["source"] + " Must qualify for the military rebate.")
    ).results[0]
    assert row.status == "conditional" and row.rank is None


@pytest.mark.parametrize(
    "instead",
    [
        "Estimated OTD: $30,200.50.",
        "OTD $30,200.50 plus taxes and fees.",
        "OTD $30,200.50, title and registration extra.",
        "OTD $30,200.50 excluding DMV charges.",
        "OTD $30,200.50 after $3,000 down.",
        "OTD -$30,200.50.",
        "MSRP $30,200.50.",
        "Amount financed: $30,200.50.",
        "Total due at signing: $30,200.50.",
    ],
)
def test_review_cannot_convert_a_different_kind_of_price_to_otd(instead):
    source = WRITTEN["source"].replace("Your OTD: $30,200.50.", instead)
    row = result(offer(source=source)).results[0]
    assert row.rank is None
    assert "claimed_otd" not in row.evidence
    assert any(issue.code == "source" for issue in row.issues)


def test_equal_itemized_total_does_not_hide_swapped_dealer_and_government_fees():
    source = WRITTEN["source"].replace("Doc $250. Tax $1850.", "Doc $1850. Tax $250.")
    row = result(offer(source=source)).results[0]
    assert row.difference == 0
    assert row.status == "mismatch" and row.rank is None
    assert "charges.0" not in row.evidence and "charges.1" not in row.evidence


def test_a_negative_discount_is_evidence_for_a_credit_only():
    source = WRITTEN["source"].replace("Doc $250.", "Dealer discount -$250.")
    row = result(offer(source=source)).results[0]
    assert row.rank is None and "charges.0" not in row.evidence
    source = WRITTEN["source"].replace(
        "Your OTD: $30,200.50.", "Dealer discount -$250. Your OTD $29,950.50."
    )
    discount = {"kind": "credit", "name": "Dealer discount", "amount": "250"}
    row = result(
        offer(
            source=source,
            claimed_otd="29950.50",
            charges=[*WRITTEN["charges"], discount],
        )
    ).results[0]
    assert row.rank == 1


def test_expired_statement_is_not_hidden_by_a_later_expiration_on_another_line():
    source = (
        WRITTEN["source"]
        + " Dealer price valid until December 1, 2026. Fees good thru Aug 21, 2026."
    )
    assert result(offer(source=source)).results[0].status == "expired"


def test_comparison_displays_the_restrictive_terms_and_first_deadline_it_actually_applied():
    body = WRITTEN["source"] + " Requires dealer financing. Price expires Sep 10, 2026."
    row = result(offer(source=body, terms="cash", expires_on="2026-12-31")).results[0]
    assert row.status == "conditional"
    assert row.effective_terms == "finance"
    assert row.valid_through == date(2026, 9, 10)
    assert result(offer()).results[0].effective_terms == "cash"
    assert result(offer(terms="unknown")).results[0].effective_terms == "unknown"
    assert result(offer(expires_on="2026-09-02")).results[0].valid_through == date(
        2026, 9, 2
    )


@pytest.mark.parametrize(
    ("line", "charge_type", "amount"),
    [
        ("Mandatory destination fee $575.", "dealer", "575"),
        ("Required county tax $35.", "government", "35"),
        ("A required processing charge of $250.", "dealer", "250"),
    ],
)
def test_review_cannot_discard_explicitly_required_fees(line, charge_type, amount):
    row = result(offer(source=WRITTEN["source"] + " " + line)).results[0]
    assert not row.rank
    assert "source" in {issue.code for issue in row.issues}
    assert row.difference == 0

    new_total = Decimal(WRITTEN["claimed_otd"]) + Decimal(amount)
    corrected = result(
        offer(
            source=WRITTEN["source"].replace("$30,200.50", f"${new_total}")
            + " "
            + line,
            claimed_otd=str(new_total),
            charges=[
                *WRITTEN["charges"],
                {"kind": charge_type, "name": "Extra fee", "amount": amount},
            ],
        )
    )
    assert corrected.best_ids == ["one"]


def test_repeated_mention_of_one_labeled_fee_does_not_double_count_it():
    row = result(
        offer(source=WRITTEN["source"] + " Fee recap. DOC $250. Tax $1,850.")
    ).results[0]
    assert row.rank == 1
    assert row.calculated_total == Decimal("30200.50")


@pytest.mark.parametrize(
    ("fine_print", "condition"),
    [
        ("Price includes a $750 dealer finance discount.", "finance"),
        ("Discount requires you to finance with our lender.", "finance"),
        ("With approved financing.", "finance"),
        ("Price is contingent on financing through the dealer.", "finance"),
        ("Price includes $2,500 trade-in credit.", "trade"),
        ("A minimum trade-in allowance of $500 is required.", "trade"),
        ("Trade-in bonus included.", "trade"),
        ("Must trade your current car to qualify.", "trade"),
        ("Only valid for residents of Texas.", "other"),
        ("Dealer discount only for local buyers.", "other"),
    ],
)
def test_price_dependencies_in_a_footnote_survive_a_cash_label(fine_print, condition):
    row = result(offer(source=WRITTEN["source"] + "\n* " + fine_print)).results[0]
    assert row.status == "conditional"
    assert row.effective_terms == condition
    assert row.rank is None


@pytest.mark.parametrize(
    "fine_print",
    [
        "Price assumes $2,000 down.",
        "All prices shown after $1,999 down.",
        "Excludes title and registration.",
        "Freight, fees and tax not included.",
        "Tax, title and license extra.",
        "OTD total is an estimate only.",
    ],
)
def test_a_reconciled_subtotal_is_not_the_final_cost(fine_print):
    row = result(offer(source=WRITTEN["source"] + "\n* " + fine_print)).results[0]
    assert row.rank is None
    assert any(issue.code == "partial_total" and issue.request for issue in row.issues)


@pytest.mark.parametrize(
    "statement",
    [
        "Selling price excludes taxes and dealer fees. They are included in the OTD.",
        "You can finance with us or pay cash.",
        "No finance discount. No trade credit.",
        "Dealer financing available on request.",
        "This is before any down payment or trade-in.",
        "No deposit required.",
        "This offer does not expire.",
    ],
)
def test_optional_financing_or_explanations_of_the_breakdown_are_allowed(statement):
    row = result(offer(source=WRITTEN["source"] + " " + statement)).results[0]
    assert row.status == "ready" and row.rank == 1


@pytest.mark.parametrize(
    "deadline", ["Only valid today.", "Expires 8/30.", "Expires in 48 hours."]
)
def test_do_not_anchor_an_undated_deadline_to_the_current_day(deadline):
    body = WRITTEN["source"] + "\n" + deadline
    unclear = result(offer(source=body)).results[0]
    assert unclear.valid_through is None and unclear.rank is None
    assert any(issue.code == "deadline" for issue in unclear.issues)
    # The buyer must supply the actual calendar date from the written reply.
    assert (
        result(offer(source=body, expires_on="2026-08-31")).results[0].status
        == "expired"
    )
    today = result(offer(source=body, expires_on="2026-09-01")).results[0]
    if deadline == "Expires 8/30.":
        assert today.rank is None and today.valid_through is None
        assert any(issue.input == "expires_on" for issue in today.issues)
        assert result(offer(source=body, expires_on="2027-08-30")).results[0].rank == 1
    else:
        assert today.rank == 1
