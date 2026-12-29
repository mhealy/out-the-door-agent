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
