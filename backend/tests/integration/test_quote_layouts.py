"""Line labels in emails and PDF worksheets can come on either side of a price."""

from datetime import date
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient

from app.domain.buyer import CompareRequest, Offer
from app.main import app
from app.services.buyer import compare
from app.services.quote_text import read_local

CASH = "No financing or trade-in required."
TERMS = "No required add-ons. " + CASH
VALUES = (
    """$27,850.00 selling price
$225 doc fee
$1,575.00 sales tax
$125 title and registration
$500 required window tint
$999 optional warranty
$30,275.00 out‑the‑door
"""
    + CASH
)


def reviewed(draft):
    draft.quote.reviewed = True
    return compare(
        CompareRequest(offers=[Offer(id="one", quote=draft.quote)]),
        today=date(2026, 7, 1),
    ).results[0]


def charges(draft):
    return [(row.kind, row.amount) for row in draft.quote.charges]


@pytest.mark.parametrize(
    "prices",
    [
        "$24,500\n$225\n$2,400\n$27,125",
        "$24,500.00\r\n 225.00\r\n 2,400.00\r\n 27,125.00",
        "24500\n225\n2400\n27125",
    ],
)
def test_detached_price_column_is_not_attached_to_the_last_label(prices):
    source = "Selling price\nDocumentation fee\nTax, title and registration\nCash out the door\n"
    draft = read_local(source + prices + "\n" + TERMS)
    assert not draft.quote.claimed_otd
    assert not draft.quote.selling_price
    assert not draft.evidence
    assert reviewed(draft).rank is None


def test_a_single_wrapped_price_is_safe_before_a_labeled_charge():
    draft = read_local(
        "Selling price\n$24,500\n$225 doc fee\nTax $2400\nOTD\n$27,125\n" + TERMS
    )
    assert draft.quote.claimed_otd == 27125
    assert draft.quote.selling_price == 24500
    assert reviewed(draft).rank == 1


def test_amount_first_rows_never_assign_a_price_to_the_previous_line():
    draft = read_local(VALUES)
    assert draft.quote.selling_price == 27850
    assert draft.quote.claimed_otd == 30275
    assert charges(draft) == [
        ("dealer", 225),
        ("government", 1575),
        ("government", 125),
        ("addon", 500),
        ("optional", 999),
    ]
    assert draft.quote.addons == "listed"
    assert draft.evidence == {
        "selling_price": "$27,850.00 selling price",
        "charges.0": "$225 doc fee",
        "charges.1": "$1,575.00 sales tax",
        "charges.2": "$125 title and registration",
        "charges.3": "$500 required window tint",
        "charges.4": "$999 optional warranty",
        "claimed_otd": "$30,275.00 out‑the‑door",
    }
    assert not draft.quote.reviewed
    result = reviewed(draft)
    assert result.rank == 1 and result.calculated_total == 30275
    assert result.subtotals.optional == 999


@pytest.mark.parametrize("separator", ["\n", "\r\n", ". ", ", ", " | ", " • ", "; "])
def test_mixed_amount_and_label_order_on_the_same_worksheet(separator):
    source = (
        separator.join(
            [
                "Selling price $28,000",
                "$250 documentation fee",
                "Sales tax $1,850",
                "$90 in registration fees",
                "$30,190 cash OTD",
            ]
        )
        + ". "
        + TERMS
    )
    draft = read_local(source)
    assert draft.quote.claimed_otd == 30190
    assert draft.quote.selling_price == 28000
    assert charges(draft) == [("dealer", 250), ("government", 1850), ("government", 90)]
    assert all(value in source for value in draft.evidence.values())
    assert reviewed(draft).rank == 1


def test_common_pdf_spacing_is_normalized_only_for_matching():
    source = (
        "Selling  Price ...... $27,000.00\n"
        "Doc\t Fee ... $225\n"
        "Tax, title\u00a0  and registration   $1,625\n"
        "Out‑the‑Door … $28,850.\n" + TERMS
    )
    draft = read_local(source)
    assert draft.evidence == {
        "selling_price": "Selling  Price ...... $27,000.00",
        "charges.0": "Doc\t Fee ... $225",
        "charges.1": "Tax, title\u00a0  and registration   $1,625",
        "claimed_otd": "Out‑the‑Door … $28,850",
    }
    assert reviewed(draft).rank == 1


def test_prefix_labels_in_wrapped_text_can_still_reach_the_price_below():
    source = (
        "Selling\nprice\n$28,000\nDoc fee\n$250\n"
        "Sales tax (6.25%):\n$1,750\nOut the\ndoor\n$30,000\n" + TERMS
    )
    draft = read_local(source)
    assert draft.quote.selling_price == 28000 and draft.quote.claimed_otd == 30000
    assert charges(draft) == [("dealer", 250), ("government", 1750)]
    assert draft.evidence["selling_price"] == "Selling\nprice\n$28,000"
    assert reviewed(draft).rank == 1


@pytest.mark.parametrize(
    ("line", "kind", "amount"),
    [
        ("$125 processing charge.", "dealer", 125),
        ("$250 mandatory destination fee.", "dealer", 250),
        ("$150 in dealer fees.", "dealer", 150),
        ("$50 for registration.", "government", 50),
        ("$125 county tax and $500 deposit.", "government", 125),
        ("$1,200 tax, title & license.", "government", 1200),
        ("$695 paint protection (required).", "addon", 695),
        ("$295 wheel locks (optional).", "optional", 295),
        ("$599 protection package.", "unknown", 599),
        ("$299 optional dealer prep fee.", "optional", 299),
        ("$299 dealer processing fee.", "dealer", 299),
        ("$150 dealer doc fee.", "dealer", 150),
        ("$425 dealer documentation charge.", "dealer", 425),
        ("$995 destination and handling.", "dealer", 995),
        ("$1,111 TT&L.", "government", 1111),
        ("$1,535 tax and registration.", "government", 1535),
        ("$95 DMV / registration fee.", "government", 95),
        ("$100 optional paint protection (required).", "unknown", 100),
        ("$0 doc fee.", "dealer", 0),
    ],
)
def test_charges_after_currency_are_identified_by_their_own_terms(line, kind, amount):
    draft = read_local(line)
    assert charges(draft) == [(kind, amount)]
    assert draft.evidence["charges.0"] in line
    if kind in ("addon", "optional") and "(" in line:
        assert ")" in draft.evidence["charges.0"]


@pytest.mark.parametrize(
    "clause",
    [
        "$500 dealer cash.",
        "$1,200 tax credit.",
        "$2,500 dealer incentive.",
        "$250 dealer discount.",
        "$250 dealer rebate.",
        "$250 doc fee waived.",
        "Waived $250 processing fee.",
        "Waived documentation fee: $250.",
        "Doc fee $250 waived.",
        "$125 estimated tax.",
        "$225 deposit.",
        "$450 per month.",
        "Registration number 1234.",
        "Estimated $1,000 tax.",
        "$200 delivery available on request.",
        "$225 fee could be added.",
        "$100 tax deductible.",
        "$575 monthly payment.",
        "Up to $100 in tax.",
        "Stock 455 processing fee.",
        "Your $500 dealer rewards balance.",
        "$225 off the doc fee.",
        "No dealer fees on this model.",
    ],
)
def test_incentives_waivers_and_unrelated_numbers_are_not_charges(clause):
    assert not read_local(clause).quote.charges


@pytest.mark.parametrize(
    "text",
    [
        "$1,200 MSRP. $225 documentation fee. $700 deposit.",
        "$1,200 dealer cash. $225 doc fee. $700 down.",
        "MSRP $1,200. Doc fee $225. $700 tax credit.",
        "$1,200 military rebate. $225 doc fee. Registration $700 waived.",
    ],
)
def test_amount_first_charges_are_not_mistaken_for_incentives(text):
    assert charges(read_local(text)) == [("dealer", Decimal(225))]


def test_labeled_amounts_are_not_reusable_as_another_charge_or_price():
    text = "Selling price $28000. $250 doc fee. $1850 sales tax. $30100 OTD. " + TERMS
    draft = read_local(text)
    assert charges(draft) == [("dealer", 250), ("government", 1850)]
    assert reviewed(draft).rank == 1
    draft.quote.charges[0].kind = "government"
    draft.quote.charges[1].kind = "dealer"
    result = reviewed(draft)
    assert result.status == "mismatch" and result.difference == 0
    assert all(f"charges.{i}" not in result.evidence for i in range(2))


@pytest.mark.parametrize(
    "item",
    [
        "$250 required processing fee (optional).",
        "Optional warranty $250 (required).",
        "Required wheel locks $250 (removable).",
    ],
)
def test_conflicting_extra_terms_are_never_assumed_optional(item):
    assert charges(read_local(item)) == [("unknown", 250)]


def test_labels_include_the_full_group_to_avoid_distorting_the_written_name():
    source = "$1,450 taxes and registration. $995 destination and handling."
    draft = read_local(source)
    assert draft.evidence == {
        "charges.0": "$1,450 taxes and registration",
        "charges.1": "$995 destination and handling",
    }


def test_omitting_an_amount_first_fee_blocks_an_otherwise_balanced_total():
    text = "Selling price $28,000. Doc fee $250. Tax $1850. OTD $30,100. " + TERMS
    draft = read_local(text)
    assert reviewed(draft).rank == 1
    draft.quote.source += " There is also a $135 mandatory processing charge."
    result = reviewed(draft)
    assert result.rank is None and result.difference == 0
    assert "source" in {i.code for i in result.issues}


def test_actual_http_reader_and_checker_preserve_the_written_amounts():
    client = TestClient(app)
    reply = client.post("/buyer/read", json={"mode": "local", "text": VALUES})
    assert reply.status_code == 200
    draft = reply.json()
    assert draft["quote"]["source"] == VALUES
    assert draft["quote"]["claimed_otd"] == "30275.00"
    draft["quote"]["reviewed"] = True
    response = client.post(
        "/buyer/compare", json={"offers": [{"id": "written", "quote": draft["quote"]}]}
    )
    assert response.status_code == 200
    assert response.json()["best_ids"] == ["written"]
