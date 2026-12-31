"""A pasted chat clock must not hide the charge that follows it."""

from datetime import date
from decimal import Decimal

import pytest

from app.domain.buyer import Charge, CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

SHEET = """Cash price for stock A771.
Selling price $20,000
Doc fee $200
Sales tax $1,400
{lines}
{total}
No required add-ons. No dealer financing or trade required."""


def checked(lines, total="Cash OTD $21,600", extra=None):
    source = SHEET.format(lines=lines, total=total)
    draft = read_local(source).quote
    draft.terms = "cash"
    draft.addons = "none"
    draft.reviewed = True
    if extra:
        draft.charges.append(extra)
    report = compare(
        CompareRequest(
            offers=[Offer(id="one", reference="A771", quote=draft)],
            require_source=True,
        ),
        today=date(2027, 1, 2),
    )
    return report.results[0]


@pytest.mark.parametrize(
    "stamp",
    [
        "",
        "[4:12 PM] Alex (Elk Street Motors): ",
        "4:12 PM Alex: ",
        "4:12 PM • Sales: ",
        "[1/2/27, 15:22] Desk: ",
        "[01/02/2027, 08:12:14 AM] Pat: ",
        "08:12:14 - Sam: ",
    ],
)
@pytest.mark.parametrize("total", ["", "Cash OTD $21,600", "Cash OTD $21,862"])
def test_omitted_chat_charges_hold_a_match_and_a_gap_without_accusing_the_dealer(
    stamp, total
):
    lines = f"{stamp}DMV title/reg/plates approx 240\n{stamp}inspection 22"
    result = checked(lines, total)
    assert result.rank is None and result.finance_price is None
    # Preserve the existing worksheet balance when its own lines match.
    # Missing items still keep that amount out of every recommendation.
    assert result.difference == (0 if total == "Cash OTD $21,600" else None)
    assert result.written_lines is None
    assert not any(i.code == "math" for i in result.issues)
    issue = next(i for i in result.issues if i.code == "unassigned")
    assert "$240.00, $22.00" in issue.detail
    assert any("plates approx 240" in s for s in issue.excerpts)
    assert any("inspection 22" in s for s in issue.excerpts)
    if not total:
        assert result.calculated_total is None


@pytest.mark.parametrize(
    "stamp", ["[2:21 PM] Morgan: ", "14:28 ", "[12/26/2026, 2:17:36 PM] Desk: "]
)
def test_corrected_cost_has_its_own_location_after_a_chat_prefix(stamp):
    line = stamp + "State inspection 22"
    assert checked(line).rank is None
    total = "Cash OTD $21,622"
    result = checked(
        line, total, Charge(name="Inspection", kind="government", amount="22")
    )
    source = SHEET.format(lines=line, total=total)
    assert result.rank == 1 and result.calculated_total == Decimal(21622)
    assert result.evidence_locations["charges.2"].start == source.index("22\n")


@pytest.mark.parametrize(
    "line",
    [
        "4:22 PM Alex: State inspection 22.",
        "[1/2/27, 4:22 PM] Alex: State inspection 22!",
        "State inspection 22.",
        "[12:34] Title inspection: 22",
        "[2027-01-02 12:13] Alex: inspection 22",
    ],
)
def test_standalone_fee_with_sentence_punctuation_is_still_an_omission(line):
    row = checked(line)
    assert row.rank is None
    assert any(i.code == "unassigned" and "$22.00" in i.detail for i in row.issues)


@pytest.mark.parametrize(
    "line",
    [
        "[2:22 PM] Morgan: The inspection is scheduled at 4:30.",
        "[1/2/27, 11:32:22] Morgan: The inspection is complete.",
        "[4:10 PM] Desk: Phone (520) 555-0122",
        "[10:02 AM] Sam: Inspected at 22 miles",
        "[5:01 PM] Desk: Office opens at 10",
    ],
)
def test_a_chat_date_or_clock_is_not_a_charge_and_cannot_back_a_correction(line):
    assert checked(line).rank == 1
    result = checked(
        line, "Cash OTD $21,622", Charge(name="Inspection", kind="dealer", amount="22")
    )
    assert result.rank is None
    assert "charges.2" not in result.evidence


@pytest.mark.parametrize(
    "extra",
    [
        "22 inspection",
        "22 state inspection",
        "State inspection - 22",
        "Inspection —22",
        "Inspection – 22",
        "State inspection 22 (required)",
        "Inspection (2 years) 22",
        "DOT inspection 22 (not included)",
        "DMV title/reg/plates approx 22",
        "Inspection 22.",
        "State inspection: 22",
    ],
)
@pytest.mark.parametrize(
    "speaker", ["", "Alex: ", "[1:20 PM] Alex: ", "[1:20 PM] Route 27 Motors: "]
)
def test_fee_position_or_a_number_in_the_speaker_cannot_hide_a_charge(speaker, extra):
    row = checked(speaker + extra)
    assert row.rank is row.finance_price is None
    issue = next(i for i in row.issues if i.code == "unassigned")
    assert "$22.00" in issue.detail and "$27.00" not in issue.detail
    assert not any(i.code == "math" for i in row.issues)


@pytest.mark.parametrize(
    ("line", "amount"),
    [
        ("[9:32 AM] Route 27 Motors: Thanks for your message.", 27),
        ("[9:32 AM] Desk: Inspection (2 years) 22", 2),
    ],
)
def test_the_speaker_and_duration_do_not_verify_a_fee(line, amount):
    charge = Charge(name="Filing", kind="dealer", amount=str(amount))
    result = checked(line, f"Cash OTD ${21600 + amount}", charge)
    assert "charges.2" not in result.evidence
    assert "source" in {i.code for i in result.issues}


@pytest.mark.parametrize(
    "line",
    [
        "Inspection 21600",
        "Alex: 21600 inspection",
        "[1:20 PM] Route 27: inspection 21600",
    ],
)
def test_a_cost_row_is_not_proof_of_an_unrelated_cash_total(line):
    draft = read_local(SHEET.format(lines=line, total="")).quote
    draft.reviewed = True
    draft.claimed_otd = Decimal(21600)
    draft.addons = "none"
    draft.terms = "cash"
    result = compare(
        CompareRequest(offers=[Offer(id="one", quote=draft)], require_source=True),
        today=date(2027, 1, 2),
    ).results[0]
    assert result.rank is None
    assert "claimed_otd" not in result.evidence


@pytest.mark.parametrize(
    "price",
    [
        "  - Vehicle price, freight included: $20,000",
        "Vehicle price (freight included) $20,000",
        "Selling price including freight $20,000",
        "[3:19 PM] Lee: Selling price, destination included: $20,000",
        "Vehicle price: $20,000 including freight",
    ],
)
def test_a_price_including_freight_is_not_a_separate_charge(price):
    source = SHEET.format(lines="", total="Cash OTD $21,600").replace(
        "Selling price $20,000", price
    )
    draft = read_local(source).quote
    assert draft.selling_price == Decimal(20000)
    assert [line.amount for line in draft.charges] == [200, 1400]
    draft.reviewed = True
    row = compare(
        CompareRequest(offers=[Offer(id="one", quote=draft)], require_source=True),
        today=date(2027, 1, 2),
    ).results[0]
    assert row.rank == 1
    assert row.evidence_locations["selling_price"].start == source.index("$20,000")


def test_a_separate_freight_amount_is_still_a_charge():
    separate = checked("Freight $340", "Cash OTD $21,940")
    assert separate.rank == 1
    assert separate.subtotals.dealer == 540
    assert checked("Freight $340").rank is None
    assert checked("Freight not included").rank is None


@pytest.mark.parametrize(
    "label",
    ["Estimated vehicle price, freight included", "Vehicle price before freight"],
)
def test_qualified_prices_do_not_inherit_an_inclusive_selling_price(label):
    source = SHEET.format(lines="", total="Cash OTD $21,600").replace(
        "Selling price $20,000", label + ": $20,000"
    )
    assert read_local(source).quote.selling_price is None
