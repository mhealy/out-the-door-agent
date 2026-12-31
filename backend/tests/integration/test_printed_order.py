"""An amount on a printed order must remain tied to its original row."""

from datetime import date
from decimal import Decimal

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_arithmetic import written_lines
from app.services.quote_text import read_local

ORDER = """CUST Lane SLSP Harper STK ACE-197
NEW 2027 Alder Cove AWD Blue / Charcoal mi 31
MSRP 32,250.00
Dealer Disc -1,900.00
Sale Price 30,350.00
Doc Fee 75.00
Title 29.00
30 Day Temp Tag 30.00
County Sales Tax 6% 1,821.00
OTD $32,905.00"""


def check(text):
    draft = read_local(text)
    req = CompareRequest(offers=[Offer(id="car", quote=draft.quote)])
    return draft, compare(req, today=date(2027, 3, 6)).results[0]


@pytest.mark.parametrize(
    "tag",
    ["30 Day Temp Tag", "60-day temporary tags", "15 Day Temporary Plate"],
)
@pytest.mark.parametrize(
    "discount",
    ["Dealer Disc -1,900.00", "DEALER DISC. ($1,900.00)", "Dealer Discount −$1,900.00"],
)
def test_an_included_markdown_and_a_timed_registration_printed_with_a_discrepancy(
    tag, discount
):
    source = ORDER.replace("30 Day Temp Tag", tag).replace(
        "Dealer Disc -1,900.00", discount
    )
    draft, result = check(source)
    assert draft.quote.selling_price == 30350
    assert not any(c.kind == "credit" for c in draft.quote.charges)
    assert "1900" not in "".join(draft.notes).replace(",", "")
    assert not any("1,900" in issue.detail for issue in result.issues)
    # These names also allow the regular itemized check. The independent
    # printed-row proof must agree even when only one is shown in the UI.
    proof = written_lines(draft.quote)
    assert proof is not None
    assert proof.printed == Decimal(32905)
    assert proof.sum == Decimal(32305)
    assert proof.difference == Decimal(-600)
    assert proof.lines[1].kind == "discount" and proof.lines[1].text == discount
    line = proof.lines[5]
    assert line.number == 8 and line.kind == "charge" and line.text == tag + " 30.00"
    assert line.token == "30.00"
    assert result.calculated_total == proof.sum
    assert result.difference == proof.difference
    assert result.rank is None


@pytest.mark.parametrize(
    "row",
    [
        "Dealer Disc -1,899.99",
        "Disc -1,900.00",
        "Disc player -1,900.00",
        "Dealer Disc pending -1,900.00",
        "Dealer Disc 1,900.00",
        "Dealer Disc if financed -1,900.00",
        "Dealer Disc (1,900.00",
        "Dealer Disc -1,900.00\nDiscount check 50",
    ],
)
def test_a_similar_or_unresolved_line_never_proves_the_discount_or_an_extra_credit(row):
    source = ORDER.replace("Dealer Disc -1,900.00", row)
    draft, result = check(source)
    assert result.written_lines is written_lines(draft.quote) is None
    assert not any(c.kind == "credit" for c in draft.quote.charges)
    assert result.rank is None


@pytest.mark.parametrize(
    "row",
    [
        "CUST Lane STK ACE-197 delivery 95",
        "STK ACE-197 950.00",
        "SLSP Mina 795 STK ACE-197",
        "CUST Lane tax STK ACE-197",
        "New 2027 Alder Cove AWD mi 31 500",
        "New 2027 Alder Cove AWD add-on 795 mi 31",
        "New 2027 Alder Cove AWD mi $790",
        "STK ACE-197\n30 Day Temp Tag",
        "VIN 1ABCDEFG2XH343636 plus paint 500",
        "Stock AX12 permit 595",
        "ZIP 85004 service 120",
    ],
)
def test_headers_and_numbers_on_the_left_never_hide_another_obligation(row):
    source = ORDER.replace("CUST Lane SLSP Harper STK ACE-197", row)
    draft, result = check(source)
    assert result.written_lines is written_lines(draft.quote) is None


@pytest.mark.parametrize(
    "row",
    [
        "30 Day Temp Tag",
        "30-day course 30.00",
        "30 days to pay 30.00",
        "30 Days interest 30.00",
        "30 Day Temp Tag extra 30.00",
        "30 Day Temp Tag 30.00 45.00",
    ],
)
def test_a_term_is_not_a_charge_and_a_missing_fee_does_not_prove_a_gap(row):
    source = ORDER.replace("30 Day Temp Tag 30.00", row)
    draft, result = check(source)
    assert result.written_lines is written_lines(draft.quote) is None
    assert result.difference is None
    assert not any(issue.code == "math" for issue in result.issues)


@pytest.mark.parametrize(
    "row",
    [
        "Shop package 200.00",
        "Document retainer 97.00",
        "295.00 Park permit",
        "2027 prep charge 395.00",
        "Next day paperwork 44.00",
        "Shelf price 20.50",
    ],
)
def test_unidentified_decimal_money_cannot_make_an_unfounded_math_claim(row):
    # There is enough itemization for the normal reader to make a claim if it
    # considers only the figures it recognized.
    actual = ORDER.replace("OTD $32,905.00", row + "\nOTD $32,905.00")
    _, result = check(actual)
    assert result.difference is None
    # A document or permit can be included in the fully evidenced separate
    # column sum. Its amount is never silently left out of the primary one.
    if row.startswith(("Document retainer", "295.00")):
        extra = Decimal(97 if row.startswith("Document") else 295)
        assert result.written_lines.sum == Decimal(32305) + extra
        assert result.written_lines.lines[-2].text == row
        assert result.written_lines.lines[-2].amount == extra
    else:
        assert result.written_lines is None
    assert result.rank is None
    assert not any(issue.code == "math" for issue in result.issues)
