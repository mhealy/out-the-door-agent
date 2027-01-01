"""A quoted percentage applies to a base. Only the written tax is a charge."""

from datetime import date
from decimal import Decimal

import pytest

from app.domain.buyer import Charge, CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

BODY = """Stock AB582. ZIP 85004.
Selling price $20,000
Doc fee $200
{tax}
Title $50
Out the door {total}
No required add-ons. No dealer financing or trade-in required."""


def check(line, total="$21,650", omit_price=False, title="Title", **changes):
    text = BODY.format(tax=line, total=total).replace("Title $50", title + " $50")
    if omit_price:
        text = text.replace("Selling price $20,000\n", "")
    quote = read_local(text).quote.model_copy(update={"reviewed": True, **changes})
    request = CompareRequest(offers=[Offer(id="car", quote=quote)])
    return quote, compare(request, today=date(2027, 2, 6)).results[0]


@pytest.mark.parametrize(
    "line",
    [
        "Sales tax (7% of $20,000)",
        "Sales tax (7% of\n$20,000)",
        "Sales tax\n(7% of $20,000)",
        "Sales tax (7%\n of $20,000)",
        "7% of $20,000\nsales tax",
        "Sales tax 7% on $20,000\n$1,400",
        "Sales tax (7% of $20,000) $1,400 plus shipping",
        "Sales tax (7% of $20,000) not included",
        "Sales tax 7% on $20,000",
        "7% of $20,000 sales tax",
        "Sales tax 7 percent of $20,000",
        "Sales tax (7% of $20,000) TBD",
        "Sales tax on $20,000 at 7%",
        "Sales tax 7% × $20,000",
        "Sales tax 7% * $20,000",
        "Sales tax 7% of USD 20,000",
        "Sales tax on $20,000 * 7%",
        "Sales tax 7% of the $20,000 selling price",
        "Sales tax 7% on $20,000: $1,400 extra",
        "Sales tax (7% of $20,000) $1,400 not included",
        "Sales tax (7% of $20,000) 1,400 with another fee",
        "Sales tax 7% on the first $20,000",
        "Estimated sales tax (7% of $20,000) $1,400",
    ],
)
def test_a_taxable_base_is_never_the_tax_even_if_an_inflated_total_balances(line):
    quote, result = check(line, total="$40,250")
    assert result.rank is result.finance_price is None
    assert not any(c.amount == Decimal(20000) for c in quote.charges)
    warning = next(i for i in result.issues if i.topic == "tax")
    assert warning.excerpts and any("20,000" in e for e in warning.excerpts)
    assert "math" not in {i.code for i in result.issues}


@pytest.mark.parametrize(
    ("line", "token"),
    [
        ("Sales tax (7% of $20,000) $1,400", "$1,400"),
        ("Sales tax 7% on $20,000: $1,400.00", "$1,400.00"),
        ("State sales tax (7.00% of $20,000.00) .... $1,400.00", "$1,400.00"),
        ("Sales tax 7% × $20,000 = $1,400", "$1,400"),
        ("Sales tax on $20,000 at 7%: $1,400", "$1,400"),
        ("Sales tax at 7 percent on $20,000: $1,400", "$1,400"),
        ("Sales tax (7% of $20,000) 1400", "1400"),
        ("Tax: $1,400 (7% of $20,000)", "$1,400"),
        ("\tCounty sales tax\t (7% of $20,000)\t$1,400", "$1,400"),
    ],
)
def test_explicit_tax_amount_has_its_own_evidence_instead_of_the_rate_or_base(
    line, token
):
    quote, result = check(line)
    assert result.rank == 1
    assert [c.amount for c in quote.charges] == [200, 1400, 50]
    assert result.subtotals.government == 1450
    assert result.calculated_total == 21650
    assert result.evidence["charges.1"] == token
    assert result.evidence_locations["charges.1"].start == quote.source.index(token)


@pytest.mark.parametrize(
    "text",
    [
        "Sales tax 7 percent",
        "Sales tax rate: 7 percent",
        "Sales tax: 7 percent",
        "Sales tax is 7 per cent",
        "Sales tax 7%",
        "Sales tax (7%)",
        "Sales tax rate is 7.0%",
        "Sales tax: 7 percent. The total reflects this rate.",
        "Sales tax (7 percent) is calculated here.",
        "State sales tax: 7 per cent, included.",
        "Your sales tax is 7 percent for this ZIP.",
        "Sales tax: 7%. You can collect today.",
        "Sales tax is 7 per\ncent in this state.",
        "State tax rate is 7 percent for buyers in this county.",
    ],
)
def test_a_rate_without_a_charge_cannot_be_ranked_as_seven_dollars(text):
    quote, result = check(text, "$20,257")
    assert result.rank is result.difference is None
    assert not any(c.amount == 7 for c in quote.charges)
    assert [i.code for i in result.issues if i.topic == "tax"] == ["tax_calculation"]


@pytest.mark.parametrize(
    "label", ["Taxable base", "Tax base", "Taxable amount", "Amount subject to tax"]
)
def test_a_reference_to_the_tax_base_cannot_also_substantiate_a_fee(label):
    line = f"{label} $20,200\nSales tax $1,414"
    quote, result = check(line, "$21,664")
    assert result.rank == 1
    assert result.subtotals.government == 1464
    # The same base must not stand in for a government charge after an edit.
    charges = [
        *quote.charges,
        Charge(name="County tax", amount="20200", kind="government"),
    ]
    _, edited = check(line, "$41,864", charges=charges)
    assert edited.rank is None
    assert f"charges.{len(quote.charges)}" not in edited.evidence


@pytest.mark.parametrize(
    "line",
    [
        "The amount is subject to tax.",
        "Amount subject to tax $20,200 plus local charges.",
        "Final amount subject to tax $20,200",
        "Total is subject to tax.",
        "Taxable base $20,200. Shipping $300 extra.",
    ],
)
def test_a_note_or_exclusion_beside_the_base_never_disappears(line):
    _, result = check(line + "\nSales tax $1,400")
    assert result.rank is None


def test_a_labeled_charge_on_the_next_line_is_still_a_charge():
    quote, row = check("Sales tax (7%)\n$1,400")
    assert row.rank == 1
    assert quote.charges[1].amount == 1400


def test_separately_stating_a_rate_does_not_hide_an_explicit_tax():
    quote, row = check("Your sales tax is 7 percent for this ZIP.\nSales tax $1,400")
    assert row.rank == 1
    assert [c.amount for c in quote.charges] == [200, 1400, 50]


@pytest.mark.parametrize(
    "line", ["Taxable amount $20,200", "Amount subject to tax $20,200"]
)
def test_only_a_tax_basis_and_generic_government_fees_need_confirmation(line):
    _, row = check(line, "$20,250", title="Government fees")
    assert row.rank is None
    issue = next(i for i in row.issues if i.topic == "tax")
    assert line in issue.excerpts
    # A written exemption can still explain why there is no separate charge.
    _, clear = check(
        line + "\nNo sales tax is due.", "$20,250", title="Government fees"
    )
    assert clear.rank == 1


def test_do_not_infer_which_items_are_taxable():
    # The dealer used the selling price plus the doc fee. The app can
    # verify the multiplication without deciding which base is legal.
    quote, result = check("Sales tax (7% of $20,200) $1,414", "$21,664")
    assert result.rank == 1
    assert quote.charges[1].amount == 1414


@pytest.mark.parametrize("written", ["$1,399.99", "$1,450.00", "0.00", "$20,000"])
def test_a_mismatched_calculation_is_a_neutral_question_even_if_the_total_matches(
    written,
):
    price = Decimal(written.replace(",", "").lstrip("$")) + 20250
    _, result = check(f"Sales tax (7% of $20,000) {written}", f"${price}")
    assert result.rank is None
    issue = next(i for i in result.issues if i.topic == "tax")
    assert "tax" in issue.request.casefold()
    assert "math" not in {i.code for i in result.issues}


@pytest.mark.parametrize(
    "row",
    [
        "State sales tax (7.0% of $20,000) $1,400",
        "Sales tax on $20,000 at 7%: $1,400",
        "Sales tax 7% × $20,000 = $1,400",
    ],
)
def test_a_generic_printed_total_counts_the_checked_tax_charge_once(row):
    body = BODY.replace("Out the door", "Grand total").format(tax=row, total="$21,650")
    quote = read_local(body).quote
    result = compare(
        CompareRequest(offers=[Offer(id="car", quote=quote)]), today=date(2027, 2, 6)
    ).results[0]
    table = result.written_lines
    assert result.rank is None and table is not None
    assert table.sum == 21650 and table.difference == 0
    assert table.lines[2].text == row
    assert table.lines[2].token == "$1,400"
    assert [line.amount for line in table.lines] == [20000, 200, 1400, 50, 21650]


def test_buyer_cannot_reuse_the_taxable_base_as_a_missing_selling_price():
    _, row = check(
        "Sales tax (7% of $20,200) $1,414",
        "$21,864",
        omit_price=True,
        selling_price=Decimal(20200),
    )
    assert row.rank is None
    assert "selling_price" not in row.evidence


def test_buyer_cannot_use_the_taxable_base_to_back_an_extra_charge():
    line = "Sales tax (7% of $20,000) $1,400"
    quote, _ = check(line)
    charges = [
        *quote.charges,
        Charge(name="Vehicle tax", amount="20000", kind="government"),
    ]
    _, row = check(line, "$41,650", charges=charges)
    assert row.rank is None
    assert f"charges.{len(quote.charges)}" not in row.evidence


@pytest.mark.parametrize(
    "extra",
    [
        "This price excludes sales tax.",
        "You pay the tax separately.",
        "A loan through us is required.",
        "Cargo net $100",
    ],
)
def test_receiving_a_matching_tax_calculation_never_clears_other_holds(extra):
    _, row = check("Sales tax (7% of $20,000) $1,400\n" + extra)
    assert row.rank is None
