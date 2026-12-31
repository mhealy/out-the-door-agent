"""What the local reader may and may not say about a dealer's own words. All texts are made up."""

import time
from datetime import date
from decimal import Decimal

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

TODAY = date(2026, 12, 28)
END = "No required add-ons. No dealer financing or trade-in required."


def check(*rows):
    quote = read_local("\n".join(["2026 Subaru Forester, stock S7712", *rows, END])).quote
    offer = Offer(id="a", quote=quote.model_copy(update={"reviewed": True}))
    return quote, compare(CompareRequest(offers=[offer]), today=TODAY).results[0]


def labeled(*extra, total="36,405.74", above=()):
    return check(
        *above,
        "Selling price: $33,980.00",
        "Doc fee: $199.00",
        "Sales tax: $2,050.74",
        "Title and registration: $176.00",
        f"Out the door: ${total}",
        *extra,
    )


def amounts(quote):
    return quote.selling_price, quote.claimed_otd, sorted(c.amount for c in quote.charges)


RIGHT = (
    Decimal("33980"),
    Decimal("36405.74"),
    [Decimal("176"), Decimal("199"), Decimal("2050.74")],
)


@pytest.mark.parametrize(
    "limit",
    [
        "Not included: title and registration",
        "Excl. title and registration",
        "Title and registration not included",
        "*plus title and registration",
        "+ TT&L",
        "plus DMV",
        "+ plates",
        "Subject to dealer fees",
        "Estimate, final figures at signing",
        "+ freight",
        "Before accessories",
        "including your $2,000 down",
    ],
)
def test_a_limit_on_the_next_line_keeps_the_total_open(limit):
    quote, row = check(
        "Selling price: $33,980.00",
        "Doc fee: $199.00",
        "Sales tax: $2,050.74",
        "Out the door: $36,229.74",
        limit,
    )
    assert quote.claimed_otd is None
    assert row.status == "incomplete"


@pytest.mark.parametrize(
    "line",
    [
        "Without any hidden fees.",
        "Without a trade-in, all taxes and fees included.",
        "Without dealer add-ons.",
        "Plus a free maintenance package for two years.",
        "Est. arrival March 3.",
        "$36,405.74 due at signing.",
        "Or about $589\nper month for 60 months. Your choice.",
    ],
)
def test_an_ordinary_line_under_a_sound_total_changes_nothing(line):
    quote, row = labeled(line)
    assert amounts(quote) == RIGHT
    assert (row.status, row.difference) == ("ready", 0)


@pytest.mark.parametrize("label", ["Total vehicle price", "Total selling price"])
def test_the_total_price_of_the_car_is_still_its_price(label):
    quote, row = check(
        f"{label}: $33,980.00",
        "Doc fee: $199.00",
        "Sales tax: $2,050.74",
        "Title and registration: $176.00",
        "Out the door: $36,405.74",
    )
    assert amounts(quote) == RIGHT and row.status == "ready"


@pytest.mark.parametrize(
    "removed",
    [
        "$500.00 - Market adjustment (removed)",
        "$500.00 - Market adjustment - no charge",
        "$500.00: Market adjustment, taken off",
        "500.00 Market adjustment removed",
        "$500.00 | Market adjustment | refunded",
        "$500.00 - Market adjustment (already in the price)",
    ],
)
def test_a_charge_that_is_not_owed_cannot_make_a_padded_total_add_up(removed):
    _, row = labeled(total="36,905.74", above=[removed])
    assert (row.status, row.difference) == ("mismatch", -500)


@pytest.mark.parametrize(
    "row",
    [
        "$36,405.74 - taxes and fees included.",
        "$33,980 - tax, title, license extra",
        "$33,980: tax and tags not included",
        "$36,405.74 - delivery is free within 50 miles.",
        "$33,980 - dealer fees are $199",
        "$1,200 - Tax savings with your trade",
        "$500 - Doc fee discount for you",
        "53703 tax rate is 5.5%",
    ],
)
def test_a_price_with_a_remark_is_not_a_tax_or_fee(row):
    quote = read_local("2026 Subaru Forester\n" + row).quote
    assert not quote.charges


@pytest.mark.parametrize(
    "rows",
    [
        "{0} - Selling price|{1} - Doc fee|{2} - Sales tax|{3} - Title and registration|{4} - Out the door",
        "$35,480.00 - MSRP|$1,500.00 - Dealer discount|{0} - Selling price|{1} - Doc fee|{2} - Sales tax|"
        "{3} - Title and registration|{4} - Out the door",
        "{0} - Selling price|Dealer fees:|{1} - Doc fee|Government fees:|{2} - Sales tax 6%|"
        "{3} - Title, plates and registration|{4} - OTD, no hidden fees",
        "1) {0} - Selling price|2) {1} - Doc fee|3) {2} - Sales tax|4) {3} - Title and registration|"
        "5) {4} - Out the door",
        "- {0} Selling price|- {1} Doc fee|- {2} Sales tax|- {3} Title and registration|- {4} Out the door",
        "{0} Selling price|{1} Doc fee|{2} Sales tax|{3} Title and registration|{4} Out the door",
    ],
)
@pytest.mark.parametrize("sign", ["$", ""])
def test_a_row_that_starts_with_its_amount_keeps_its_own_label(rows, sign):
    values = ("33,980.00", "199.00", "2,050.74", "176.00", "36,405.74")
    quote, _ = check(*rows.format(*(sign + value for value in values)).split("|"))
    assert amounts(quote) == RIGHT


def test_a_row_code_is_not_money():
    quote, _ = check(
        "101 Vehicle price, unit S7712 33,980.00", "105 Out the door, all in 36,405.74"
    )
    assert quote.selling_price is None and quote.claimed_otd is None


@pytest.mark.parametrize(
    "line",
    [
        "So $36,905.74 and it is yours.",
        "That $33,980.00 is the best price in the state.",
        "The $199.00 covers paperwork and is the same for everyone.",
        "M.S.R.P. $35,480.00",
        "Retail price: $35,480.00",
        "Your trade is worth about $14,500.00.",
        "$36,905.74 due at delivery.",
    ],
)
def test_the_gap_is_not_ours_when_every_line_was_counted(line):
    _, row = labeled(line, total="36,905.74")
    detail = next(issue.detail for issue in row.issues if issue.code == "math")
    assert detail == "Line items add up to $36,405.74, a $500.00 difference."


def test_the_gap_may_be_ours_when_a_line_was_not_counted():
    _, row = labeled("$249.00 Electronic registration filing charge", total="36,654.74")
    detail = next(issue.detail for issue in row.issues if issue.code == "math")
    assert "did not count $249.00, so the gap may be ours" in detail


def test_a_fee_before_tax_is_never_dropped_in_silence():
    _, row = labeled(above=["Other charges before tax: $99.00"])
    assert any("$99.00" in issue.detail for issue in row.issues)


def test_a_padded_line_is_read_in_a_moment():
    start = time.perf_counter()
    read_local("Out the door: $36,405.74" + " " * 159 + "\nThank you.")
    assert time.perf_counter() - start < 1


@pytest.mark.parametrize(
    "words",
    [
        "No trade-in required. This price isn't available without dealer financing.",
        "No dealer financing required. The price isn't valid without a trade-in.",
    ],
)
def test_without_financing_is_no_promise(words):
    text = "\n".join(
        [
            "2026 Subaru Forester, stock S7712",
            "Selling price: $33,980.00",
            "Doc fee: $199.00",
            "Sales tax: $2,050.74",
            "Title and registration: $176.00",
            "Out the door: $36,405.74",
            "No required add-ons. " + words,
        ]
    )
    quote = read_local(text).quote.model_copy(update={"reviewed": True})
    offers = [Offer(id="a", quote=quote)]
    row = compare(CompareRequest(offers=offers), today=TODAY).results[0]
    assert "terms" in {issue.code for issue in row.issues}
