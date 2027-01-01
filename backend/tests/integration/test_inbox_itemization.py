from datetime import date
from decimal import Decimal
from itertools import permutations

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

LABELS = [
    ("37,505.25", "Out the door price"),
    ("34,500", "Selling price"),
    ("499", "Doc fee"),
    ("2,156.25", "Sales tax"),
    ("350", "Title and registration"),
]


@pytest.mark.parametrize("sep", [" - ", ": ", " "])
@pytest.mark.parametrize("symbol", ["$", ""])
def test_each_amount_stays_on_its_own_row(sep, symbol):
    for rows in permutations(LABELS):
        input_text = "\n".join(symbol + value + sep + name for value, name in rows)
        draft = read_local(input_text)
        assert draft.quote.selling_price == Decimal(34500), input_text
        assert draft.quote.claimed_otd == Decimal("37505.25")
        assert {c.amount for c in draft.quote.charges} == {
            Decimal(499),
            Decimal(350),
            Decimal("2156.25"),
        }
        assert (
            draft.evidence["claimed_otd"]
            == symbol + "37,505.25" + sep + "Out the door price"
        )


@pytest.mark.parametrize(
    "extra",
    [
        "Before you come in, ask about the color.",
        "Plus you get two keys.",
        "Excluding holidays, we're open every day.",
        "Estimated arrival is next week.",
        "Not including any trade-in you may have.",
        "+ free delivery to your door.",
        "Est. delivery Tuesday.",
        "Down payment is not needed.",
        "Savings $2,000",
    ],
)
def test_new_sentence_is_not_a_label_suffix(extra):
    q = read_local(
        "Selling price: $30,000\nSavings: $1,000\nOut the door: $31,000\n" + extra
    ).quote
    assert q.selling_price == Decimal(30000)
    assert q.claimed_otd == Decimal(31000)


@pytest.mark.parametrize(
    "extra", ["plus tax", "excluding fees", "before freight", "plus $950 shipping"]
)
def test_wrapped_exclusion_does_not_become_total(extra):
    assert read_local("Out the door $31,000\n" + extra).quote.claimed_otd is None


def test_unknown_extras_do_not_hide_a_gap_in_otherwise_complete_visible_lines():
    source = """Stock QT-17, ZIP 77002.
Cash with no financing, trade-in or rebate required.
Selling price $28,080.
Doc fee $210.
Sales tax $1,755.
Title and registration $160.
Plate filing $35.
Cash out the door $30,540.
This amount includes all mandatory items."""
    quote = read_local(source).quote
    quote.reviewed = True
    row = compare(
        CompareRequest(offers=[Offer(id="q", quote=quote)]), today=date(2027, 3, 5)
    ).results[0]
    assert row.calculated_total == Decimal(30240)
    assert row.difference == Decimal(-300)
    assert row.rank is None and row.budget_remaining is None
    assert {"addons", "math"} <= {i.code for i in row.issues}


def test_source_reports_a_changed_worksheet_total_without_challenging_the_dealer():
    source = """Selling price $24,500.
Doc fee $225.
Tax, title and registration $2,400.
No required add-ons.
No financing or trade-in required.
Your cash OTD is $27,125."""
    quote = read_local(source).quote
    quote.claimed_otd = Decimal(27000)
    result = compare(
        CompareRequest(offers=[Offer(id="a", quote=quote)]), today=date(2027, 3, 5)
    ).results[0]
    warning = next(i for i in result.issues if i.code == "source")
    assert "$125.00 difference" in warning.detail
    assert "$27,125.00" in warning.detail and "$27,000.00" in warning.detail
    assert "worksheet" in warning.detail
    assert not any(i.code == "math" for i in result.issues)
    assert result.rank is None and result.difference is None


def test_known_line_and_unassigned_line_do_not_accuse_dealer():
    quote = """Selling price: $29,640.00
Highway use tax: $889.20
Title: $66.75
Plates: $38.75
Admin fee: $799.00
Total out the door: $31,433.70
No financing or trade-in required. No required add-ons."""
    for source in (quote, quote.replace("Plates:", "Other nonstandard item:")):
        q = read_local(source).quote
        q.reviewed = True
        result = compare(
            CompareRequest(offers=[Offer(id="a", quote=q)]), today=date(2027, 3, 5)
        ).results[0]
        assert all(i.code != "math" for i in result.issues)
        if "Plates" in source:
            assert result.calculated_total == Decimal("31433.70") and result.rank == 1
        else:
            assert result.rank is None and result.difference is None
            assert "unassigned" in {i.code for i in result.issues}
