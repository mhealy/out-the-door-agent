"""Distinguish an invoice row from routing and heading details in a dealer email."""

from datetime import date
from decimal import Decimal

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

BLOCK = """Mesa Auto
Stock RR822
Vehicle price  $29,643.23
Doc fee  $180.00
State sales tax $1,852.70
Plates $45.50
Grand total $32,116.43"""


def check(text: str):
    draft = read_local(text).quote
    offer = Offer(id="island", quote=draft.model_copy(update={"reviewed": True}))
    return compare(CompareRequest(offers=[offer]), today=date(2027, 1, 3)).results[0]


@pytest.mark.parametrize(
    "heading",
    [
        "787 Oak Hollow Drive, Lakeville, MN 55044",
        "1800 River Rd., St. Paul, MN 55101-0002   (651) 555-0192",
        "222 W. Second St., Tucson, AZ 85701    Phone 520-555-0135",
        "Address: 89 Bluff Highway, North Bend, WA 98045",
        "21 Elm Lane, Bridge City, TX 77611",
        "Quote #QW-5213  Date 2027-01-03",
        "Proposal No. 77108    Quote date: 1/3/27",
        "Deal #4121          01-03-2027",
        "Worksheet ID: 728                   Date: 01/03/2027",
        "Deal number: 77821",
        "Quote date: January 3, 2027",
        "Buyer’s order                             Date 01-03-2027",
        "Odometer: 15 mi",
        "12,550 miles",
    ],
)
def test_narrow_header_formats_preserve_original_positions_and_difference(heading):
    row = check(heading + "\n" + BLOCK)
    table = row.written_lines
    assert table is not None
    assert table.sum == Decimal("31721.43")
    assert table.difference == Decimal(-395)
    assert [(line.number, line.text) for line in table.lines] == list(
        enumerate(BLOCK.splitlines()[2:], 4)
    )
    assert row.rank is None and row.calculated_total is None


@pytest.mark.parametrize(
    "heading",
    [
        "789 Main Street, Madison, WI 53703",
        "Quote #9128  Date 2027-01-03",
        "12,550 miles",
    ],
)
@pytest.mark.parametrize(
    "extra",
    [
        "$300",
        "plus 195",
        "discount -125",
        "County permit 129",
        "Other 300.22",
        "or 395",
        "dealer prep $220",
        "2nd price 35000",
        "freight 900",
    ],
)
def test_a_heading_cannot_erase_money_elsewhere_on_the_line(heading, extra):
    for line in (heading + " " + extra, extra + " " + heading):
        assert check(line + "\n" + BLOCK).written_lines is None


@pytest.mark.parametrize(
    "ambiguous",
    [
        "Quote 29500",
        "Quote #$29500",
        "Sales price, TN 37932",
        "150 Dealer Prep Road, Newport, TN 37821",
        "125 Delivery charge, Waco, TX 76701",
        "42 Freight Street, Yuma, AZ 85364",
        "$125 New Street, Seattle, WA 98101",
        "Additional charge #33854",
        "Registration 01-03-27 and $55",
        "Odometer fee 255",
        "Mileage surcharge 211",
    ],
)
def test_address_and_metadata_rules_never_swallow_ambiguous_money(ambiguous):
    row = check(ambiguous + "\n" + BLOCK)
    # A separately recognized fee still has to be part of the sum.
    if row.written_lines:
        assert row.written_lines.lines[0].text == ambiguous
        assert row.written_lines.sum > Decimal("31721.43")


@pytest.mark.parametrize(
    "label",
    [
        "Arizona VLT",
        "AZ VLT",
        "California TIF",
        "CA VLF",
        "Vehicle license fee",
        "State vehicle license tax",
        "Dealer processing",
        "Electronic filing",
        "Dealer documentation",
        "DMV processing",
        "Dealer conveyance",
    ],
)
@pytest.mark.parametrize("amount", ["$395.00", "395"])
def test_separate_charges_keep_their_name_without_certifying_their_category(
    label, amount
):
    text = BLOCK.replace("Plates", f"{label}  {amount}\nPlates")
    row = check(text)
    table = row.written_lines
    assert table and table.difference == 0
    assert table.lines[3].kind == "charge"
    assert table.lines[3].text == f"{label}  {amount}"
    assert row.rank is None
    assert row.calculated_total is None


@pytest.mark.parametrize(
    "line",
    [
        "CA VLF",
        "Dealer conveyance",
        "AZ VLT",
        "Arizona VLT already included $395.00",
        "CA TIF or registration $395",
        "Dealer processing minus rebate $30",
        "AZ VLT -$395.00",
        "Stock VLT 395.00",
        "CA TIF $300 or $395",
        "Lost value 32.11",
    ],
)
def test_no_difference_if_the_new_fee_is_unclear_or_unpriced(line):
    assert check(BLOCK.replace("Plates", line + "\nPlates")).written_lines is None
