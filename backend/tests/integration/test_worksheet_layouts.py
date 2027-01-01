"""Keep a worksheet row usable without losing its qualifiers or source."""

from datetime import date
from decimal import Decimal

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

DAY = date(2026, 12, 31)
TOTAL = "Out the door $30,500"
BASE = """Stock QT-17. Registration ZIP 85004.
Selling price $28,320
Doc fee $225
Sales tax $1,770
Title and registration $185
Out the door $30,500
No required add-ons. No dealer financing or trade-in required. Valid through January 8, 2027."""


def checked(text, *, typed=False, total="30500"):
    quote = read_local(BASE if typed else text).quote
    quote.source = text
    if typed:
        quote.claimed_otd = Decimal(total)
    quote.reviewed = True
    request = CompareRequest(
        offers=[Offer(id="qt", reference="QT-17", quote=quote)],
        require_source=True,
        budget="31000",
    )
    return compare(
        CompareRequest.model_validate_json(request.model_dump_json()), today=DAY
    ).results[0]


@pytest.mark.parametrize(
    "label",
    [
        "Total purchase price",
        "Total with tax and fees",
        "TOTAL WITH TAXES & FEES",
        "Total including sales tax and fees",
    ],
)
@pytest.mark.parametrize(
    "format", ["{} $30,500", "{}: 30,500.00", "$30,500 {}", "{}\n$30,500"]
)
def test_a_generic_total_can_be_confirmed_but_does_not_enter_as_a_price_or_a_fee(
    label, format
):
    line = format.format(label)
    text = BASE.replace(TOTAL, line)
    draft = read_local(text).quote
    assert draft.selling_price == 28320
    assert draft.claimed_otd is None
    assert [c.amount for c in draft.charges] == [225, 1770, 185]
    original = checked(text)
    assert original.rank is original.budget_remaining is None
    assert original.written_lines.difference == 0
    assert original.written_lines.lines[-1].text == line
    reviewed = checked(text, typed=True)
    assert reviewed.rank == 1
    assert reviewed.calculated_total == 30500 and reviewed.difference == 0
    hit = reviewed.evidence_locations["claimed_otd"]
    assert hit.start == text.index("30,500") - int("$" in line)
    assert checked(text, typed=True, total="30499.99").rank is None


@pytest.mark.parametrize("label", ["Total with tax and fees", "Total purchase price"])
def test_a_generic_total_still_exposes_a_different_printed_price(label):
    line = label + " $31,000"
    text = BASE.replace(TOTAL, line)
    result = checked(text)
    assert result.written_lines.difference == -500
    assert result.written_lines.sum == 30500
    assert result.rank is result.budget_remaining is None
    typed = checked(text, typed=True, total="31000")
    assert typed.difference == -500
    assert any(
        i.code == "math" and "500.00 difference" in i.detail for i in typed.issues
    )
    conflict = checked(BASE + "\n" + line)
    assert conflict.rank is None
    assert any(
        i.code == "price_conflict" and line in i.excerpts for i in conflict.issues
    )


@pytest.mark.parametrize(
    "stem",
    ["Total purchase price", "Total with tax and fees", "Grand total", "Out the door"],
)
@pytest.mark.parametrize(
    "qualifier",
    [
        "plus inspection.",
        "before title and registration.",
        "excluding tax.",
        "before mandatory products.",
        "(estimate)",
        "(not final)",
        "if we finance.",
        "+ tax",
    ],
)
def test_typing_a_total_cannot_strip_an_exclusion_or_condition(stem, qualifier):
    line = stem + " $30,500 " + qualifier
    text = BASE.replace(TOTAL, line)
    result = checked(text, typed=True)
    assert result.rank is result.budget_remaining is None
    assert any(
        i.code in {"partial_total", "conditional", "unconfirmed"} and line in i.excerpts
        for i in result.issues
    )


@pytest.mark.parametrize("label", ["Purchase price", "Vehicle price", "Cash price"])
def test_the_purchase_price_alone_may_still_be_the_selling_price(label):
    text = BASE.replace("Selling price", label)
    assert checked(text).rank == 1


@pytest.mark.parametrize(
    "label",
    [
        "Total purchase price $30,500",
        "Total with tax and fees $30,500",
        "$30,500 total with tax and fees",
        "$30,500 out the door",
    ],
)
@pytest.mark.parametrize(
    "clause",
    [
        "subject to final tax.",
        "subject to final approval.",
        "not guaranteed.",
        "(not final)",
        "plus protection package.",
        "before inspection.",
        "if we finance it.",
        "Tax will be calculated when you register.",
        "Taxes not final.",
        "The tax is provisional.",
    ],
)
def test_move_the_amount_across_the_label_without_losing_the_qualification(
    label, clause
):
    text = BASE.replace(TOTAL, label + " " + clause)
    result = checked(text, typed=True)
    assert result.rank is result.budget_remaining is None
    assert any(
        clause in e
        for i in result.issues
        if i.code in {"partial_total", "conditional", "unconfirmed"}
        for e in i.excerpts
    )


@pytest.mark.parametrize(
    "clause",
    [
        "Ask if we finance first-time buyers.",
        "A payment illustration if we finance it is available.",
        "Our trade-in estimate is provisional.",
        "Accessory prices are not guaranteed.",
        "The visit time is not final.",
        "We do not require final approval.",
        "The price is final, including all sales tax and fees.",
    ],
)
def test_a_separate_conversation_about_payment_or_timing_does_not_change_the_cash_price(
    clause,
):
    assert checked(BASE + "\n" + clause).rank == 1


@pytest.mark.parametrize(
    "summary", ["Total before tax: $28,730", "$28,730 Total before tax"]
)
def test_the_rows_before_and_after_a_pretax_summary_remain_distinct(summary):
    text = BASE.replace(TOTAL, "Total purchase price $30,500\n" + summary)
    assert checked(text, typed=True).rank == 1
    other = "$30,500 total purchase price plus inspection."
    held = checked(text + "\n" + other, typed=True)
    assert held.rank is None
    assert any(i.code == "partial_total" and other in i.excerpts for i in held.issues)


@pytest.mark.parametrize(
    "unproven", ["$30,500", "Vehicle value $30,500", "Amount due $30,500"]
)
def test_pretax_summary_does_not_make_a_payment_or_an_unlabeled_number_a_total(
    unproven,
):
    text = BASE.replace(TOTAL, "Total before tax: $28,730\n" + unproven)
    assert checked(text, typed=True).rank is None


@pytest.mark.parametrize(
    "line",
    [
        "Estimated delivery January 14, 2027.",
        "Estimated delivery Thursday.",
        "Estimated delivery date Jan 14.",
        "Estimated delivery in 3 weeks.",
        "Estimated delivery by 1/14/2027.",
        "Estimated arrival in 2 weeks.",
        "Estimated pickup Friday.",
        "Estimated APR 7%.",
    ],
)
def test_a_separate_timing_or_apr_estimate_does_not_qualify_a_fixed_cash_total(line):
    text = BASE.replace(TOTAL, TOTAL + "\n" + line)
    for typed in [False, True]:
        result = checked(text, typed=typed)
        assert result.rank == 1 and result.calculated_total == 30500
    assert checked(BASE + "\nOn the truck, " + line.lower()).rank == 1


@pytest.mark.parametrize(
    "line",
    [
        "Estimated delivery fee $500.",
        "Estimated delivery cost.",
        "Estimated delivery charges may change.",
        "Estimated delivery January 14, 2027. Tax is provisional.",
        "Estimated delivery January 14, 2027. Plus delivery fees.",
        "Estimated arrival Friday. Subject to final approval.",
        "Estimate only.",
        "Estimated based on registration address.",
    ],
)
def test_timing_and_cost_estimates_stay_separate(line):
    text = BASE.replace(TOTAL, TOTAL + "\n" + line)
    result = checked(text, typed=True)
    assert result.rank is result.budget_remaining is None
    assert any(
        issue.code in {"partial_total", "unconfirmed"} for issue in result.issues
    )
