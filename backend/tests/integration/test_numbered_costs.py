"""Keep worksheet item numbers, dotted leaders and signed amounts distinct."""

import pytest

from app.services.quote_text import read_local, scan_source
from tests.integration.test_inbox_citations import check, worksheet
from tests.integration.test_included_costs import BASE, row


def numbered(index, leader, total="Out the door", *, dollars=False):
    header, *items, terms = BASE.splitlines()
    lines = [
        index.format(i)
        + item.replace("Out the door", total).replace(
            " $", leader + ("$" if dollars else "")
        )
        for i, item in enumerate(items, 1)
    ]
    return "\n".join([header, *lines, terms])


@pytest.mark.parametrize("index", ["({}) ", "{}) ", "{}. ", ""])
@pytest.mark.parametrize(
    "leader", [" .... ", " . . . . . . .    ", " · · · ·   ", ": "]
)
@pytest.mark.parametrize("dollars", [False, True])
def test_only_the_amount_beside_a_numbered_label_can_become_its_price(
    index, leader, dollars
):
    text = numbered(index, leader, dollars=dollars)
    draft = read_local(text)
    assert draft.quote.claimed_otd == 30500 and draft.quote.selling_price == 28320
    assert [c.amount for c in draft.quote.charges] == [225, 1770, 185]
    for typed in (True, False):
        r = row(text, typed=typed)
        assert r.rank == 1 and r.difference == 0 and r.budget_remaining == 1000
        for key, digits in [
            ("selling_price", "28,320"),
            ("claimed_otd", "30,500"),
            ("charges.0", "225"),
            ("charges.1", "1,770"),
            ("charges.2", "185"),
        ]:
            token = ("$" if dollars else "") + digits
            assert r.evidence[key] == token
            assert r.evidence_locations[key].start == text.index(token)


@pytest.mark.parametrize("index", ["({}) ", "{}) ", "{}. "])
def test_a_numbered_total_price_stays_unconfirmed_and_points_to_the_right_cell(index):
    text = numbered(index, " . . . . .   ", "Total price")
    local = read_local(text)
    assert local.quote.claimed_otd is None
    first = row(text)
    assert first.rank is None
    assert first.written_lines and first.written_lines.printed == 30500
    assert first.written_lines.lines[-1].token == "30,500"
    assert row(text, typed=True).rank == 1
    # The row index must not establish a low total or a $30,495 gap.
    fake = row(text, typed=True, total="5")
    assert fake.rank is fake.difference is None
    assert "claimed_otd" not in fake.evidence
    assert all(
        hit.role != "claimed_otd"
        for (group, amount), hits in scan_source(text).amounts.items()
        if amount == 5
        for hit in hits
    )


@pytest.mark.parametrize("index", ["1.", "1)"])
def test_a_registration_zip_ends_before_a_numbered_price_but_a_broken_price_still_stops(
    index,
):
    text = "Registration ZIP 85004.\r\n" + index + " Selling price 26,700.00"
    assert not any(
        i.code == "split_amount" for i in check(read_local(text).quote).issues
    )
    for line in (
        "Selling price $85004.",
        "Registration ZIP 85004. Selling price 85004.",
    ):
        damaged = line + "\r\n" + index + " Selling price 26,700.00"
        assert any(
            i.code == "split_amount" for i in check(read_local(damaged).quote).issues
        )


def test_a_dotted_price_on_the_line_after_a_buyer_bid_cannot_pass_as_a_dealer_answer():
    message, _ = worksheet(
        "Selling price {}", "Buyer offered\nOut the door . . . . ${}"
    )
    assert any(
        i.code == "history" for i in check(read_local(message.body).quote).issues
    )


@pytest.mark.parametrize("index", ["({}) ", "{}) ", "{}. "])
@pytest.mark.parametrize(
    "lead",
    [
        "Previous",
        "Buyer offered",
        "You asked for",
        "The dealer declined",
        "Finance price",
        "Estimated",
        "If approved,",
        "Your target",
        "Requested:",
    ],
)
def test_a_row_number_does_not_clear_the_qualification_of_a_total(index, lead):
    text = numbered(index, " . . . . . ", dollars=True)
    total = index.format(5) + "Out the door"
    text = text.replace(total, lead + "\n" + total)
    for typed in (False, True):
        result = row(text, typed=typed)
        assert result.rank is result.budget_remaining is result.finance_price is None


@pytest.mark.parametrize(
    "extra",
    [
        "(6) Extra service . . . 500",
        "(6) Service fee . . . 500",
        "6. Protection plan . . . 500",
        "6) Extra service . . . $500",
    ],
)
def test_dotted_cost_cannot_be_dropped_because_it_has_no_cents_or_has_an_index(extra):
    source = numbered("({}) ", " . . . . ") + "\n" + extra
    result = row(source, typed=True)
    assert result.rank is result.budget_remaining is None
    assert any("500" in i.detail or extra in i.excerpts for i in result.issues)


@pytest.mark.parametrize(
    "wording",
    [
        "Additional dealer credit ($500)",
        "Additional dealer discount (500)",
        "Doc fee . . . ($225.00)",
        "Sales tax . . . (1,770.00)",
    ],
)
def test_do_not_convert_signed_amounts_to_positive_printed_charges(wording):
    source = numbered("({}) ", " . . . . ")
    original = (
        "Sales tax . . . . 1,770"
        if wording.startswith("Sales")
        else "Doc fee . . . . 225"
    )
    assert original in source
    source = source.replace(original, wording)
    result = row(source, typed=True)
    assert result.rank is None
