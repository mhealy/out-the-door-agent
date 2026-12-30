"""Keep qualified tax amounts attached to the line a buyer can actually verify."""

from datetime import date

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

BODY = """Stock KJ287. ZIP 30901.
Selling price $20,000
Doc fee $200
{line}
{registration}
OTD {price}
No required add-ons. No dealer financing or trade-in required."""


def check(line, registration="Title $50", price="$21,650", note="", edited=False):
    text = BODY.format(line=line, registration=registration, price=price) + note
    quote = read_local(text).quote
    if edited:
        # Re-labelling a line cannot establish a tax that the dealer did not state.
        for charge in quote.charges:
            if charge.kind == "government":
                charge.name = "Sales tax"
    quote.reviewed = True
    result = compare(
        CompareRequest(offers=[Offer(id="current", quote=quote)]),
        today=date(2027, 2, 6),
    ).results[0]
    return quote, result


@pytest.mark.parametrize(
    "line",
    [
        "Tax for Pine County is $1,400",
        "Sales tax for St. Mary Parish: 1,400.00",
        "County sales tax (7%) $1,400",
        "1,400.00 - Tax (7.0% Laurel Cty)",
        "1,400.00 – sales tax (7.0%, St. Claire Parish)",
        "Sales tax (7% Laurel County): $1,400",
        "Tax (7.00% East Forest County) 1,400.00",
        "State sales tax, 7%     $1,400.00",
        "Highway use tax (HUT) 1,400.00",
        "TAVT (7%) $1,400",
        "Title ad valorem tax (TAVT): $1,400.00",
        "1,400.00 TAVT (7%)",
        "$1,400.00 highway use tax (HUT)",
    ],
)
def test_use_the_printed_tax_amount_without_calculating_it_from_a_rate(line):
    quote, result = check(line)
    assert result.rank == 1, result.issues
    assert result.subtotals.government == 1450
    assert result.evidence["charges.1"] in line
    assert quote.charges[1].amount == 1400


@pytest.mark.parametrize(
    "line",
    [
        "Tax (7% Laurel Cty): $1,400 on top",
        "Sales tax (7% Laurel County) $1,400 not included",
        "1,400.00 - Tax (7.0% Laurel Cty) due at registration",
        "Tax (7% extra) $1,400",
        "Tax (7% Laurel County, estimated) $1,400",
        "Tax (7% extra in Laurel County) $1,400",
    ],
)
def test_a_location_and_rate_cannot_hide_an_unconfirmed_tax(line):
    _, result = check(line, edited=True)
    assert result.rank is None


@pytest.mark.parametrize(
    "label",
    ["Title, transfer and filing fees", "Title and registration fees", "Tag & title"],
)
def test_a_single_registration_line_does_not_become_a_second_dealer_fee(label):
    quote, result = check("Sales tax $1,400", f"{label}: $50")
    assert [item.kind for item in quote.charges] == [
        "dealer",
        "government",
        "government",
    ]
    assert result.rank == 1
    assert result.subtotals.dealer == 200 and result.subtotals.government == 1450


def test_standalone_electronic_filing_charge_remains_a_dealer_fee():
    _, result = check("Sales tax $1,400", "Electronic filing fee $50")
    assert result.subtotals.dealer == 250


@pytest.mark.parametrize(
    "line",
    [
        "Dealer's inventory tax $32",
        "Dealer inventory tax (VIT) $32",
        "$32 Dealer’s vehicle inventory tax",
    ],
)
def test_a_dealers_own_tax_is_a_charge_but_does_not_prove_buyer_tax(line):
    _, result = check(line, price="$20,282")
    assert result.rank is None
    assert result.subtotals.dealer == 232 and result.subtotals.government == 50
    assert any(i.topic == "tax" for i in result.issues)
    _, with_buyer_tax = check(line + "\nSales tax $1,400", price="$21,682")
    assert with_buyer_tax.rank == 1


@pytest.mark.parametrize(
    "line",
    [
        "Sales tax 7%",
        "TAVT (7%)",
        "Sales tax for Pine County 7%",
        "Highway use tax (HUT) TBD",
        "Sales tax (not included)",
        "Sales tax for registration",
        "Estimated TAVT $1,400",
        "Tax for use of a rental is $1,400",
    ],
)
def test_a_rate_or_a_renamed_title_fee_is_not_tax_evidence(line):
    quote, result = check(line, price="$20,250", edited=True)
    assert result.rank is result.finance_price is None
    assert not any(line.amount == 1400 for line in quote.charges)


@pytest.mark.parametrize(
    "note",
    [
        "TAVT is extra.",
        "Buyer must pay TAVT at registration.",
        "The total excludes highway use tax.",
        "Tax for Pine County is due at registration.",
        "TAVT is only an estimate.",
        "This price excludes title ad valorem tax.",
        "The buyer must pay sales tax separately.",
    ],
)
def test_a_later_exclusion_wins_over_the_matching_arithmetic(note):
    _, result = check("TAVT (7%) $1,400", note="\n" + note)
    assert result.rank is result.finance_price is None
    exclusion = next(i for i in result.issues if i.code == "partial_total")
    assert exclusion.topic == "tax"
    assert any(note in excerpt for excerpt in exclusion.excerpts)


@pytest.mark.parametrize(
    "line",
    [
        "TAVT (7%) $1,400 extra",
        "Tax for Pine County (7%) $1,400 due at registration",
        "Sales tax, 7%: $1,400 (paid separately)",
        "Highway use tax (HUT) $1,400 payable separately",
        "TAVT $1,400 not included",
        "TAVT $1,400.00 is an estimate",
        "Sales tax $1,400 on top",
        "Tax $1,400 — not included in the OTD",
        "Highway use tax (HUT) is extra",
    ],
)
def test_a_qualification_on_the_tax_row_itself_cannot_be_discarded(line):
    _, result = check(line)
    assert result.rank is None
    exclusion = next(i for i in result.issues if i.code == "partial_total")
    assert exclusion.topic == "tax"
    assert any(line in excerpt for excerpt in exclusion.excerpts)


@pytest.mark.parametrize(
    "line",
    ["Tax $1,400 not included in selling price", "TAVT $1,400 included in total"],
)
def test_tax_outside_the_selling_price_can_still_be_inside_the_total(line):
    _, result = check(line)
    assert result.rank == 1
