"""Layout can establish which number belongs to a label, never the price."""

from datetime import date
from itertools import permutations

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

DAY = date(2026, 12, 31)
LABELS = [
    ("Selling price", "28,320"),
    ("Doc fee", "225"),
    ("Sales tax", "1,770"),
    ("Title and registration", "185"),
    ("Out the door", "30,500"),
]
HEAD = "Stock QT-17. Registration ZIP 85004.\n"
END = "\nNo required add-ons. No dealer financing or trade-in required. Valid through January 8, 2027."
ADD = (
    "$28,320 price + $225 doc + $1,770 tax + $185 title and tag = $30,500 out the door"
)


def column(sep=" - ", symbol="$", rows=LABELS):
    return "\n".join(name + sep + symbol + amount for name, amount in rows)


def checked(body, *, typed=False):
    source = HEAD + body + END
    quote = read_local(HEAD + column(": ") + END if typed else source).quote
    quote.source = source
    quote.reviewed = True
    offer = Offer(id="qt", reference="QT-17", quote=quote)
    request = CompareRequest(offers=[offer], require_source=True, budget="31500")
    return compare(
        CompareRequest.model_validate_json(request.model_dump_json()), today=DAY
    ).results[0]


@pytest.mark.parametrize("sep", [" - ", " – ", " — "])
@pytest.mark.parametrize("symbol", ["$", ""])
def test_dashes_work_as_separators_in_a_column_of_explicitly_labeled_rows(sep, symbol):
    for rows in permutations(LABELS):
        text = HEAD + column(sep, symbol, rows) + END
        draft = read_local(text)
        assert draft.quote.selling_price == 28320, text
        assert draft.quote.claimed_otd == 30500, text
        assert draft.evidence["claimed_otd"] == "Out the door" + sep + symbol + "30,500"
        assert (
            draft.evidence["selling_price"] == "Selling price" + sep + symbol + "28,320"
        )
        assert sorted((c.kind, c.amount) for c in draft.quote.charges) == [
            ("dealer", 225),
            ("government", 185),
            ("government", 1770),
        ]


@pytest.mark.parametrize(
    "rows",
    [
        column(),
        column(" – ", ""),
        column("  -  ", "$"),
        column("\t—\t"),
        ADD,
        ADD.replace("price +", "selling price +"),
        ADD.replace(" + ", "+").replace(" = ", "="),
        ADD.replace("title and tag", "registration").replace("out the door", "OTD"),
        ADD.replace("doc", "doc fee").replace("title and tag", "title & plates") + ".",
        ADD.replace(
            "$1,770 tax + $185 title and tag", "$185 title and tag + $1,770 sales tax"
        ),
    ],
)
def test_read_the_explicit_terms_and_result_even_if_the_printed_result_is_wrong(rows):
    text = HEAD + rows + END
    draft = read_local(text)
    assert draft.quote.claimed_otd == 30500
    assert draft.quote.selling_price == 28320
    assert sorted((c.kind, c.amount) for c in draft.quote.charges) == [
        ("dealer", 225),
        ("government", 185),
        ("government", 1770),
    ]
    for typed in [True, False]:
        result = checked(rows, typed=typed)
        assert result.rank == 1 and result.calculated_total == 30500
        assert result.budget_remaining == 1000
        for field, value in [("claimed_otd", "30,500"), ("selling_price", "28,320")]:
            hit = result.evidence_locations[field]
            assert hit.labeled and hit.start == text.index(value) - int("$" in text)
    over = rows.replace("30,500", "31,000")
    gap = checked(over)
    assert gap.rank is gap.budget_remaining is None
    assert gap.difference == -500 and any(i.code == "math" for i in gap.issues)
    assert checked(over, typed=True).rank is None


@pytest.mark.parametrize("rows", [column(), ADD])
@pytest.mark.parametrize(
    "extra",
    [
        "Plus tax.",
        "Subject to final approval.",
        "Only with dealer financing.",
        "Mandatory GPS $500 due at pickup.",
        "Valid through January 8, 2024.",
        "Correction: the out the door price is $31,500.",
        "This quote is withdrawn.",
        "The total should read 30995.",
        "Sales tax is extra.",
        "This offer is for stock QT-23.",
    ],
)
def test_an_explicit_layout_cannot_erase_a_disqualifying_sentence(rows, extra):
    for typed in [True, False]:
        result = checked(rows + "\n" + extra, typed=typed)
        assert result.rank is result.budget_remaining is None


@pytest.mark.parametrize(
    "rows",
    [
        column(": ").replace(": $30,500", " - $30,500"),
        column(": ").replace(": $28,320", " - $28,320"),
        column().replace(" - $30,500", " -$30,500"),
        column().replace(" - $28,320", " -$28,320"),
        column(" − "),
        column().replace(" - $225", " -$225"),
        column().replace(" - $185", " − $185"),
        column().replace("Doc fee - $225", "Dealer credit - $225"),
        column().replace("Doc fee - $225", "Transport - $225"),
        column().replace("Doc fee - $225", "Doc fee waived - $225"),
        column().replace("Sales tax - $1,770", "Sales tax - ($1,770)"),
        column().replace("Selling price", "Proposed selling price"),
    ],
)
def test_do_not_turn_an_unresolved_sign_or_a_credit_into_a_positive_amount(rows):
    for typed in [True, False]:
        result = checked(rows, typed=typed)
        assert result.rank is result.budget_remaining is None


@pytest.mark.parametrize(
    "rows",
    [
        ADD.replace("title and tag", "loan payment"),
        ADD.replace("title and tag", "advertised rebate"),
        ADD.replace("out the door", "due now"),
        ADD.replace("out the door", "total before tax"),
        ADD.replace("+ $225", "- $225"),
        ADD.replace("$225", "-$225"),
        ADD.replace("$225 doc", "$225 rebate"),
        ADD.replace("price", "payment"),
        ADD.replace("price", "trade-in value"),
        ADD.replace("$28,320 price", "$28,320"),
        ADD.replace("title and tag", "mystery"),
        ADD.replace("title and tag", "optional tint"),
        ADD.replace("$1,770 tax", "$1,770 estimated tax"),
        ADD.replace("$30,500 out the door", "$30,500"),
        ADD.split(" = ")[0],
        ADD.replace(" + $225 ", " or $225 "),
        ADD.replace(" = $30,500", " = -$30,500"),
    ],
)
def test_malformed_or_ambiguous_addition_cannot_be_used_to_force_a_total(rows):
    result = checked(rows)
    assert result.rank is result.budget_remaining is None
    assert not any(i.code == "math" for i in result.issues)
    assert checked(rows, typed=True).rank is None


@pytest.mark.parametrize("total", ["30,500", "30,315", "31,000"])
def test_an_optional_charge_inside_a_sum_needs_the_price_without_it(total):
    rows = ADD.replace("title and tag", "optional tint").replace("30,500", total)
    for typed in [True, False]:
        result = checked(rows, typed=typed)
        assert result.rank is result.calculated_total is result.difference is None
        issue = next(i for i in result.issues if i.code == "optional_total")
        assert "$185 optional tint" in issue.excerpts[0]
        assert "without optional" in issue.request


def test_a_real_excluded_option_leaves_both_the_sum_and_a_genuine_gap_visible():
    rows = ADD + "\nOptional wheel locks $299."
    assert checked(rows).rank == 1
    assert checked(rows.replace("30,500", "31,000")).difference == -500


@pytest.mark.parametrize("total", ["30,685", "30,686", "30,500"])
def test_the_same_amount_as_an_optional_product_is_a_question_not_a_deduction(total):
    rows = column().replace("30,500", total) + "\nOptional wheel locks $185."
    result = checked(rows)
    if total == "30,500":
        assert result.rank == 1 and result.subtotals.optional == 185
        return
    assert result.rank is None
    issue = next(i for i in result.issues if i.code == "math")
    if total == "30,685":
        assert issue.topic == "optional_products"
        assert "without optional" in issue.request and "reconcile" not in issue.request
        assert any("wheel locks $185" in e for e in issue.excerpts)
    else:
        assert issue.topic is None and result.difference == -186


@pytest.mark.parametrize(
    "extra",
    [
        "$225 doc",
        "$185 title and tag",
        "$28,320 price",
        "$28,320 selling price",
        "$185 off",
        "$185 trade in",
        "$185 cash down",
        "$400 deposit",
        "$185 rebate",
        "$185 APR",
        "$185 payment",
        "$400 mileage",
        "$185 loan",
        "$225 optional tint",
        "$185 title credit",
    ],
)
def test_a_second_explicit_operand_cannot_be_ignored_even_after_manual_entry(extra):
    rows = ADD.replace(" = ", " + " + extra + " = ")
    for typed in (False, True):
        result = checked(rows, typed=typed)
        assert result.rank is result.budget_remaining is None
        assert not any(i.code == "math" for i in result.issues)


def test_distinct_obligations_of_equal_value_can_both_be_itemized():
    rows = ADD.replace(" = $30,500", " + $225 admin fee = $30,725")
    result = checked(rows)
    assert (
        result.rank == 1
        and result.calculated_total == 30725
        and result.subtotals.dealer == 450
    )
    assert checked(rows, typed=True).rank is None
