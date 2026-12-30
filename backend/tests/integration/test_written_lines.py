"""A printed worksheet can be checked without making it a usable cash quote."""

from datetime import date
from decimal import Decimal

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

DAY = date(2027, 2, 14)
SHEET = """Your offer for stock AJ543. ZIP 85004.

Vehicle price                    $32,040.50
Document preparation fee            $255.00
Safety inspection                    $27.25
County title                         $27.25
State sales tax (6.0%)              $1,922.43
Grand total                        $34,772.43

Let us know if you want the car."""


def check(text=SHEET, **edits):
    draft = read_local(text).quote
    offer = Offer(id="road", quote=draft.model_copy(update=edits))
    return compare(CompareRequest(offers=[offer], budget="35000"), today=DAY).results[0]


@pytest.mark.parametrize(
    "label",
    [
        "State fees (estimated)",
        "State tax est.",
        "Electronic submission charge",
        "Tire / battery disposal",
        "Protective coating",
        "Window tint",
        "Accessories",
        "Transportation charge",
        "Theft protection (3 years)",
        "Title and plates, 2 yr",
        "Sales & use tax (8.25%)",
        "Dealer admin",
        "Motor vehicle excise",
        "Dealer-added accessories",
        "Vin etching",
        "Regional transit assessment",
        "License and weight",
        "Inspection",
    ],
)
def test_a_separate_priced_row_can_be_added_without_assuming_it_is_required(label):
    source = f"""Your worksheet for stock RE-871

2027 Meadow Sport
Your price   $20,021.13
Filing fee              $98
{label}                  $734.16
Total delivered price  $20,853.29
Through 12/31/2027. Call (555) 555-0105"""
    row = check(source)
    assert row.written_lines.difference == 0
    assert row.written_lines.lines[2].text.startswith(label)
    assert row.rank is None and row.budget_remaining is None


def test_car_description_dates_rates_and_separate_zip_cannot_supply_price_rows():
    source = """Stock number: QT-55
2027 Sample Sport 2.0L
Date: 02/14/2027
ZIP: 85004
Worksheet for QT-55
Cash price of vehicle ..... 20,000.00
Sales tax @ 7.5% .......... 1,500
Inspections ............... 92.24
Registration fee .......... 200
TOTAL DRIVE OUT ........... 21792.24
Expires 2/21/2027
"""
    row = check(source)
    assert row.written_lines.difference == 0
    assert len(row.written_lines.lines) == 5


@pytest.mark.parametrize(
    "line",
    [
        "Stock AB827 with $250 option",
        "ZIP 75432 hauling charge 299",
        "VIN YX1234 extra charge 59",
        "MSRP plus 595",
        "Doc fee free up to $799",
        "Insurance rebate 2027",
        "Your second price 25000",
        "Tax rate 8.25%",
        "Reimbursement 50",
        "Adjustment may change $300",
        "From 2027 prices + 199 shipping",
        "200 extra accessories",
    ],
)
def test_metadata_must_never_hide_other_money(line):
    source = SHEET.replace("Grand total", line + "\nGrand total")
    assert check(source).written_lines is None


def test_difference_has_its_own_row_evidence_and_does_not_unlock_a_cash_price():
    row = check()
    amount = row.written_lines
    assert amount is not None
    assert amount.printed == Decimal("34772.43")
    assert amount.sum == Decimal("34272.43")
    assert amount.difference == Decimal(-500)
    assert [line.kind for line in amount.lines] == ["price", *(["charge"] * 4), "total"]
    assert [line.number for line in amount.lines] == list(range(3, 9))
    for line in amount.lines:
        assert line.text == SHEET.splitlines()[line.number - 1].strip()
        assert line.token in line.text
    assert row.rank is None
    assert row.finance_price is None
    assert row.budget_remaining is None
    assert row.calculated_total is None
    assert row.difference is None
    assert not any(issue.code == "math" for issue in row.issues)


def test_no_line_sum_claim_when_the_buyer_changed_the_price():
    assert check(claimed_otd=Decimal("32040.50")).written_lines is None
    assert check(selling_price=Decimal(30000)).written_lines is None


@pytest.mark.parametrize("separator", ["   ", " : ", " ........ ", "\t", " — "])
@pytest.mark.parametrize("amount_first", [True, False])
@pytest.mark.parametrize("symbol", ["$", ""])
def test_order_currency_and_whitespace_do_not_change_an_explicit_row(
    separator, amount_first, symbol
):
    parts = [
        ("Grand total", "26,891.30"),
        ("Vehicle price", "25000"),
        ("Sales tax 6%", "1,500.00"),
        ("County registration", "201.30"),
        ("Doc fee", "190.00"),
    ]
    text = "\n".join(
        separator.join(
            [symbol + value, name] if amount_first else [name, symbol + value]
        )
        for name, value in parts
    )
    result = check(text, reviewed=True)
    assert result.written_lines is not None
    assert result.written_lines.sum == Decimal("26891.30")
    assert result.written_lines.difference == 0
    assert result.rank is None


@pytest.mark.parametrize("dots", [" ........ ", "····", "…"])
def test_amount_first_dot_leaders_cannot_move_tax_into_the_selling_price(dots):
    text = "\n".join(
        amount + dots + label
        for amount, label in [
            ("$25,000", "Vehicle price"),
            ("$1,500.00", "Sales tax 6%"),
            ("$201.30", "Registration"),
            ("$190.00", "Doc fee"),
            ("$26,891.30", "Out the door"),
        ]
    )
    draft = read_local(text)
    assert draft.quote.selling_price == Decimal(25000)
    assert draft.quote.claimed_otd == Decimal("26891.30")
    assert [item.amount for item in draft.quote.charges] == [
        Decimal(1500),
        Decimal("201.30"),
        Decimal(190),
    ]
    assert draft.evidence["charges.0"] == "$1,500.00" + dots + "Sales tax 6%"


def test_printed_credit_and_same_amount_fee_remain_separate_even_if_they_cancel():
    sheet = """Vehicle price $29,000.00
Dealer fee $199
Additional dealer discount -$199.00
Local sales tax $1,450.00
Title and registration $113.72
Total cash price $30,562.72"""
    result = check(sheet)
    assert result.written_lines.sum == Decimal("30563.72")
    assert result.written_lines.difference == 1
    assert result.written_lines.lines[2].kind == "credit"
    assert result.rank is None


REFERENCE = """Stock JS788. ZIP 85004.
MSRP $36,500.00
Dealer discount -$1,400.00
Net selling price $35,100.00
Doc fee $335
Subtotal $35,435.00
Sales tax (6%) $2,126.10
Title and plates $148.90
Grand total $38,210.00"""


@pytest.mark.parametrize(
    "discount",
    [
        "Dealer discount -$1,400.00",
        "Dealer discount: ($1,400.00)",
        "Dealer discount $1,400.00",
        "-$1,400.00 Dealer discount",
        "($1,400.00) - Dealer discount",
        "Dealer discount −$1,400.00",
    ],
)
def test_a_verified_net_price_does_not_subtract_an_already_applied_discount_twice(
    discount,
):
    text = REFERENCE.replace("Dealer discount -$1,400.00", discount)
    result = check(text)
    proof = result.written_lines
    assert proof is not None
    assert [line.kind for line in proof.lines] == [
        "list",
        "discount",
        "price",
        "charge",
        "subtotal",
        "charge",
        "charge",
        "total",
    ]
    assert proof.lines[1].token == "$1,400.00"
    assert proof.lines[1].text == discount
    assert proof.printed == Decimal("38210.00")
    assert proof.sum == Decimal("37710.00")
    assert proof.difference == Decimal("-500.00")
    assert result.rank is None and result.budget_remaining is None


@pytest.mark.parametrize(
    "before,after",
    [
        ("1,400.00", "1,499.00"),
        ("Net selling price", "Unverified amount"),
        ("$35,435.00", "$35,434.99"),
        ("MSRP $36,500.00\n", ""),
        ("MSRP", "Balance due"),
        ("Dealer discount", "Down payment"),
        ("Dealer discount", "Estimated discount"),
        ("Dealer discount", "Discount if eligible"),
        ("Dealer discount", "Customer deposit"),
        ("-$1,400.00", "($1,400.00"),
        ("-$1,400.00", "$1,400.00)"),
        ("-$1,400.00", "+$1,400.00"),
        ("-$1,400.00", "-$1,400.00\nDealer discount -$0.00"),
        ("-$1,400.00", "-$1,400.00\nTotal savings $1,400.00"),
        ("Net selling price $35,100.00", "Doc fee $20\nNet selling price $35,100.00"),
        ("Title and plates", "With loan, title and plates"),
        ("Sales tax", "Included sales tax"),
        ("Grand total", "Amount financed"),
        ("Grand total", "Subtotal $37,710\nGrand total"),
        ("Title and plates $148.90", "Title and plates ($148.90)"),
    ],
)
def test_uncertain_reference_or_subtotal_cannot_support_a_dollar_challenge(
    before, after
):
    assert before in REFERENCE
    assert check(REFERENCE.replace(before, after)).written_lines is None


def test_two_discounts_an_extra_credit_and_a_subtotal_are_distinct():
    text = REFERENCE.replace(
        "Dealer discount -$1,400.00", "Dealer discount -$900\nCustomer cash ($500)"
    ).replace("Doc fee $335", "Doc fee $435\nAdditional dealer credit ($100)")
    proof = check(text).written_lines
    assert proof is not None
    assert [line.kind for line in proof.lines].count("discount") == 2
    assert [line.kind for line in proof.lines].count("credit") == 1
    assert proof.sum == Decimal("37710.00")
    assert proof.difference == Decimal("-500.00")


@pytest.mark.parametrize(
    "line", ["6% sales tax", "Sales & use tax (6.000%)", "State tax @ 6%"]
)
def test_a_verified_subtotal_without_reference_rows_is_only_a_checkpoint(line):
    text = REFERENCE.split("Net ", 1)[1].replace("Sales tax (6%)", line)
    proof = check(text).written_lines
    assert proof is not None
    assert proof.sum == Decimal("37710.00")
    assert proof.difference == Decimal("-500.00")


def test_a_conditional_rebate_in_a_net_price_does_not_make_a_cash_offer():
    text = (
        REFERENCE.replace("38,210", "37,710")
        + "\nOnly available with dealer financing."
    )
    result = check(text, reviewed=True)
    assert result.written_lines.difference == 0
    assert result.rank is None
    assert any(issue.code == "conditional" for issue in result.issues)


def test_financing_condition_cannot_be_overruled_by_balanced_rows():
    text = (
        SHEET.replace("34,772", "34,272")
        + "\nThis price is only available with dealer financing."
    )
    row = check(text, reviewed=True)
    assert row.written_lines.difference == 0
    assert row.rank is None
    assert row.budget_remaining is None
    assert any(issue.code == "conditional" for issue in row.issues)


@pytest.mark.parametrize(
    "addition",
    [
        "Deposit $500",
        "Down payment: $1,000",
        "Less trade allowance $3,000",
        "With your trade $33,250",
        "Other option: $36,500 cash",
        "Balance due 30,000",
        "Optional protection $499",
        "Doc fee included $255",
        "Sales tax due separately",
        "TBD tax",
        "Extra insurance 49",
        "Additional discount $300",
        "Discount already included ($199)",
        "Vehicle price $22,000",
        "APR 2.99% for 60 months, $519 per month",
        "Rebate if eligible: $500",
        "Subtotal $32,100",
        "Admin -$122",
        "Environmental fee 1,2.34",
        "Unknown line 751.00",
        "$199",
        "€35.40 tax",
        "$2,999.001 sales tax",
        "Tire fee $50 or $60",
        "Out the door $34,700",
        "Vehicle sold",
        "On Sunday, T wrote:\n> $20,000",
        "All prices in CAD",
        "Tag fee 50 monthly",
    ],
)
def test_uncertain_rows_do_not_turn_into_a_dollar_accusation(addition):
    text = SHEET.replace("Grand total", addition + "\nGrand total")
    assert check(text).written_lines is None


@pytest.mark.parametrize(
    "extra",
    [
        "License and filing estimate 195",
        "Permit collection 195",
        "Road safety and state fees 195.00",
        "195.00 .... County inspection",
        "$195 License estimate",
        "County permit collection\n195",
        "County permit collection:\r\n\r\n  195.00",
        "5) County permit collection 195.00",
        "5. County permit collection\n195.00",
    ],
)
def test_a_missing_charge_can_never_create_a_question_about_the_dealers_math(extra):
    source = f"""Stock XT90.
Selling price 21000.00
Doc fee 150
Sales tax 1050.00
Title 56.00
{extra}
OTD 22451.00
No required add-ons. Cash price, no financing or trade required."""
    result = check(source, reviewed=True)
    assert result.rank is None
    assert not any(i.code == "math" for i in result.issues)
    if result.calculated_total is None:
        assert any(
            i.code == "unassigned" and "195.00" in i.detail for i in result.issues
        )
    else:
        assert result.difference == 0


@pytest.mark.parametrize(
    "extra",
    [
        "County permit fee 175",
        "County permit fee\n175",
        "5) County permit fee 175",
        "5. County permit fee\n175",
        "County permit fee\n\n175",
        "5) County permit fee:\r\n\r\n 175.00",
    ],
)
def test_a_balance_with_unassigned_bare_fees_does_not_pass_review(extra):
    row = check(
        f"""Selling price 20000
Doc fee 100
Sales tax 1000
Title 40
{extra}
Out the door 21140
No required add-ons. Cash price with no financing or trade-in required.""",
        reviewed=True,
    )
    assert row.rank is None
    assert any(i.code == "unassigned" and "175" in i.detail for i in row.issues)
    if not extra[0].isdigit():
        # The partial worksheet matches only because it omits a printed fee.
        assert row.calculated_total is None and row.difference is None
        assert row.written_lines and row.written_lines.difference == Decimal(175)
        assert row.written_lines.lines[4].text == extra
        assert not any(i.code == "math" for i in row.issues)


@pytest.mark.parametrize(
    "text",
    [
        "Phone 602 555 1123",
        "VIN ends 6285",
        "Stock ID 2521",
        "Hours 9 to 5",
        "Model year 2027",
    ],
)
def test_an_identifier_is_not_an_unassigned_fee(text):
    row = check(
        f"""Selling price 20000
Doc fee 100
Sales tax 1000
Title 40
Out the door 21140
No required add-ons. Cash price with no financing or trade-in required.
{text}""",
        reviewed=True,
    )
    assert row.rank == 1


@pytest.mark.parametrize("wrap", ["\n", "\r\n  ", "\n\n", "\n   \n"])
@pytest.mark.parametrize("shift", ["0.00", "32.25"])
def test_adjacent_amount_under_its_label_keeps_original_lines_and_exact_cents(
    wrap, shift
):
    printed = Decimal("26065.87") + Decimal(shift)
    parts = [
        ("Vehicle price", "$24,120"),
        ("Doc fee:", "$90"),
        ("Inspection", "$32.25"),
        ("Title", "$32.25"),
        ("Local sales tax", "$1,791.37"),
        ("Grand total", "$" + format(printed, ",.2f")),
    ]
    source = "\n".join(label + wrap + token for label, token in parts)
    result = check(source)
    proof = result.written_lines
    assert proof is not None
    assert proof.difference == -Decimal(shift)
    assert result.rank is None and result.calculated_total is None
    stride = 1 + wrap.count("\n")
    assert [row.number for row in proof.lines] == [1 + i * stride for i in range(6)]
    for row, (label, token) in zip(proof.lines, parts, strict=True):
        assert row.text == label + wrap + token
        assert row.token == token


@pytest.mark.parametrize(
    "item",
    [
        "Before tax\n$199",
        "Charges\n$199",
        "Phone\n800",
        "Stock number\n800",
        "Deposit\n$3,000",
        "Doc fee\nMay change\n$100",
        "Optional doc fee\n$100",
        "Insurance\n$249",
        "Inspection waived\n$27.25",
        "Tax paid separately\n$940",
        "Second offer\n$39,000",
        "Extra fee\n$99",
        "Dealer fee\n0% APR\n$699",
        "Finance charge\n$750",
        "Dealer fee\n\n\n$500",
        "Registration\n$80\n$60",
    ],
)
def test_a_stray_number_cannot_be_attached_to_an_unrelated_line(item):
    assert (
        check(SHEET.replace("Grand total", item + "\nGrand total")).written_lines
        is None
    )


def test_a_numbered_table_needs_a_single_ordered_list_of_named_rows():
    sheet = """1. Vehicle price    $24,500.00
2. Processing fee        $200.00
3. Sales tax           $1,715.00
4. Tag and title          $90.00
5. Grand total        $26,505.00"""
    result = check(sheet)
    assert result.written_lines.difference == 0
    for mistake in (
        "8.",
        "3.",
        "1.5",
        "40%",
        "1 yr",
        "4 months",
        "4. Dealer option or",
    ):
        assert check(sheet.replace("4. Tag", mistake + " Tag")).written_lines is None


@pytest.mark.parametrize(
    "extra",
    [
        "Quote date: 12/17/2027   Expires: 12/31/2027",
        "Sales: (602) 555-0100",
        "Contact us at 602.555.0100",
        "Text me at 602-555-0100.",
        "Offer valid through 12/19/2027.",
        "Please contact our office at (602) 555-0107.",
        "Quote prepared 12/08/2027 at 2:45 PM",
    ],
)
def test_formatted_contact_details_and_dates_do_not_hide_other_evidence(extra):
    assert check(SHEET + "\n" + extra).written_lines.difference == -500
    for added in (" $195", " plus 195", " charge 195", " or fee 290.00"):
        assert check(SHEET + "\n" + extra + added).written_lines is None


def test_no_repeated_labels_unless_a_human_resolves_the_lines():
    duplicate = SHEET.replace("County title", "Safety inspection")
    assert check(duplicate).written_lines is None


@pytest.mark.parametrize(
    "missing",
    [
        "DOC FEE\n\nWINDOW TINT",
        "License and registration",
        "Safety inspection:",
        "Documentation fee .....",
        "Wheel locks",
        "Dealer preparation fee\nCounty permit fee",
    ],
)
def test_unpriced_rows_are_not_a_discrepancy_or_an_implied_zero(missing):
    source = f"""Stock JK838
Selling price 27,250.00
{missing}
Sales tax 1,635.00
Title and registration 122.00
Out the door price 29,509.00"""
    row = check(source, reviewed=True)
    assert row.written_lines is row.calculated_total is row.rank is None
    warning = next(i for i in row.issues if i.code == "unpriced_line")
    assert warning.excerpts[0] in missing
    assert all(part in warning.excerpts for part in missing.splitlines() if part)
    assert not any(i.code == "math" for i in row.issues)


@pytest.mark.parametrize(
    "extra",
    [
        "Dealer handling fee",
        "Dealer prep",
        "Window tint",
        "Required package",
    ],
)
@pytest.mark.parametrize("total", ["21140", "21640"])
def test_a_standalone_unpriced_product_or_fee_blocks_an_otherwise_cash_offer(
    extra, total
):
    source = f"""Selling price $20000
Doc fee $100
{extra}
Sales tax $1000
Title $40
Out the door ${total}
No required add-ons. No dealer financing or trade-in required."""
    row = check(source, reviewed=True)
    assert row.rank is row.written_lines is row.calculated_total is None
    assert "unpriced_line" in [i.code for i in row.issues]
    assert not any(i.code == "math" for i in row.issues)


@pytest.mark.parametrize(
    "line",
    [
        "No extra fees.",
        "Window tint included",
        "TAX EXEMPT",
        "Sales tax 6%",
        "No dealer fees",
        "Doc fee waived",
        "Dealer fees are included.",
        "Finance charges may apply.",
        "Titles and fees vary by location.",
        "Inspection\n$400",
        "Inspection\n\n400.00",
        "Doc fee\n($10)",
        "Dealer documentation fee\n$0.00",
    ],
)
def test_unpriced_label_controls_do_not_create_a_false_missing_line(line):
    assert not any(i.code == "unpriced_line" for i in check(SHEET + "\n" + line).issues)


def test_cannot_fill_a_missing_fee_from_an_invoice_difference():
    text = "Vehicle price $20,000.00\nGrand total $22,000.00"
    assert check(text).written_lines is None
    assert (
        check(SHEET.replace("Safety inspection", "Dealer charge pending")).written_lines
        is None
    )
    assert (
        check(SHEET.replace("Safety inspection", "Customer bonus")).written_lines
        is None
    )


def test_exact_source_even_with_unusual_spaces_and_other_numbers():
    text = "🚙 2027 Porter Cove\n" + SHEET.replace(
        "County title", "County\u00a0title"
    ).replace("\n", "\r\n")
    row = check(text)
    assert row.written_lines.lines[3].text.startswith("County\u00a0title")
    assert row.written_lines.difference == Decimal(-500)
