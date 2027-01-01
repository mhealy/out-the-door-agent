"""A second copy or an explanatory breakdown is not a new charge."""

from datetime import date
from decimal import Decimal

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_arithmetic import written_lines
from app.services.quote_text import read_local

DAY = date(2026, 12, 31)
BASE = """Stock QT-17. Registration ZIP 85004.
Selling price $28,320
Doc fee $225
Sales tax $1,770
Title and registration $185
Out the door $30,500
No required add-ons. No dealer financing or trade-in required."""


def add_row(line, before="Out the door"):
    return BASE.replace(before, line + "\n" + before)


def checked(text, *, typed=None, reviewed=True):
    quote = read_local(typed or text).quote
    quote.source = text
    quote.reviewed = reviewed
    offer = Offer(id="blue", reference="QT-17", quote=quote)
    request = CompareRequest(offers=[offer], require_source=True, budget="31000")
    saved = CompareRequest.model_validate_json(request.model_dump_json())
    return compare(saved, today=DAY).results[0]


@pytest.mark.parametrize(
    "text",
    [
        BASE + "\n\n" + BASE,
        add_row("Doc fee $225"),
        add_row("DOC FEE $225.00").replace("30,500", "30,725"),
        add_row("Title $15\nRegistration $170"),
        add_row("Title $15\nRegistration $170", "Title and registration"),
        add_row("Title $16\nRegistration $170"),
        add_row("Title $15\nRegistration $170").replace("30,500", "30,685"),
        add_row("Registration $170"),
    ],
)
def test_check_overlapping_lines_before_claiming_a_discrepancy(text):
    for reviewed in [False, True]:
        result = checked(text, reviewed=reviewed)
        issues = {i.code: i for i in result.issues}
        assert "charge_overlap" in issues
        assert "math" not in issues
        assert (
            result.difference is result.calculated_total is result.written_lines is None
        )
        assert result.rank is result.budget_remaining is result.finance_price is None
        assert issues["charge_overlap"].request is None
        assert len(issues["charge_overlap"].excerpts) >= 2
        assert all(phrase in text for phrase in issues["charge_overlap"].excerpts)


def test_a_buyer_can_correct_a_repeated_copy_without_throwing_out_the_source():
    text = BASE + "\n\n" + BASE
    result = checked(text, typed=BASE)
    assert result.rank == 1
    assert result.calculated_total == Decimal(30500)
    assert len(result.evidence_locations) == 5


@pytest.mark.parametrize(
    "line", ["DMV $225", "County tax $225", "Electronic filing fee $225"]
)
def test_two_different_charges_can_be_exactly_the_same_amount(line):
    text = add_row(line).replace("30,500", "30,725")
    result = checked(text)
    assert result.rank == 1
    assert result.calculated_total == Decimal(30725)
    assert len({item.start for item in result.evidence_locations.values()}) == 6
    assert checked(text, typed=BASE.replace("30,500", "30,725")).rank is None


@pytest.mark.parametrize(
    "written,delta",
    [("31,000", -500), ("30,725", -225), ("30,685", -185), ("30,000", 500)],
)
def test_a_true_difference_may_match_a_charge_or_go_in_either_direction(written, delta):
    result = checked(BASE.replace("30,500", written))
    assert result.difference == Decimal(delta)
    assert result.calculated_total == Decimal(30500)
    assert [i.code for i in result.issues] == ["math"]


def test_renaming_a_fee_after_an_import_cannot_clear_source_overlap():
    scanned = add_row("Title $15\nRegistration $170").replace("30,500", "30,685")
    entry = read_local(scanned).quote
    for i, line in enumerate(entry.charges):
        line.name = f"Item {i + 1}"
    entry.reviewed = True
    dealer = read_local(
        BASE.replace(
            "No dealer financing or trade-in required.", "Dealer financing required."
        )
    ).quote
    dealer.reviewed = True
    request = CompareRequest(
        offers=[Offer(id="new", reference="QT-17", quote=entry, dealer_option=dealer)],
        require_source=True,
    )
    row = compare(request, today=DAY).results[0]
    assert "charge_overlap" in {i.code for i in row.issues}
    assert (
        row.lender_comparison.outside_price
        is row.lender_comparison.dealer_price
        is None
    )
    assert row.rank is None


@pytest.mark.parametrize(
    "label,where",
    [
        ("Subtotal $28,545", "Sales tax"),
        ("Sub total 28,545.00", "Sales tax"),
        ("3. SUBTOTAL: $28,545", "Sales tax"),
        ("$28,545.00   Subtotal", "Sales tax"),
        ("Total taxable 28545", "Sales tax"),
        ("Taxable subtotal $28,320.00", "Out the door"),
        ("Taxable total $28,545.00", "Sales tax"),
        ("Total fees $2,180", "Out the door"),
        ("Total of fees $2,180", "Out the door"),
        ("Total taxes and fees $2,180", "Out the door"),
        ("Taxes & fees $2,180", "Out the door"),
        ("Total fees $410", "Out the door"),
        ("Total before tax: $28,730", "Out the door"),
        ("Total before tax: $28,730", "No required"),
    ],
)
def test_confirmed_summary_is_never_another_charge(label, where):
    text = add_row(label, where)
    draft = read_local(text)
    assert [c.amount for c in draft.quote.charges] == [225, 1770, 185]
    assert not any("left out" in note.lower() for note in draft.notes)
    for corrected in [None, BASE]:
        result = checked(text, typed=corrected)
        assert result.rank == 1, result.issues
        assert result.difference == 0
        assert result.calculated_total == 30500
        assert len(result.evidence_locations) == 5
        assert all(
            not text.index(label) <= where.start < text.index(label) + len(label)
            for where in result.evidence_locations.values()
        )


@pytest.mark.parametrize(
    "label",
    [
        "Subtotal $28,545.01",
        "Total taxable $28,535",
        "Total before tax: $28,730.01",
        "Total fees $2,179.99",
        "Total fees $411",
        "Total taxes and fees $410",
    ],
)
def test_a_mismatched_summary_blocks_both_workflows_without_a_made_up_gap(label):
    text = add_row(label, "Sales tax" if "28,5" in label else "No required")
    for corrected in [None, BASE]:
        result = checked(text, typed=corrected)
        assert result.rank is result.budget_remaining is result.finance_price is None
        assert result.calculated_total is result.difference is None
        issues = {issue.code: issue for issue in result.issues}
        assert "math" not in issues
        assert label in issues["subtotal"].excerpts
        assert result.written_lines is None


@pytest.mark.parametrize(
    "label",
    [
        "Total fees due at pickup $410",
        "Appearance plan $410",
        "Total fees plus tax $410",
    ],
)
def test_a_charge_equal_to_a_fee_summary_still_needs_its_own_evidence(label):
    text = add_row(label)
    assert checked(text).rank is None
    assert checked(text, typed=BASE).rank is None


def test_subtotal_does_not_hide_an_unpriced_charge_or_a_higher_total():
    text = add_row("Subtotal 28,545.00", "Sales tax")
    hidden = checked(text + "\nVehicle protection 599 (required)", typed=BASE)
    assert hidden.rank is None
    assert any("599" in issue.detail for issue in hidden.issues)
    result = checked(text.replace("30,500", "31,000"))
    assert result.difference == -500
    assert result.calculated_total == 30500
    assert [issue.code for issue in result.issues] == ["math"]


def test_the_tax_exclusion_must_be_a_separate_reconciled_row():
    text = add_row("Total before tax: $28,730")
    assert checked(text.replace("30,500", "31,000")).difference == -500
    for incomplete in [
        text + "\nThis price is before tax.",
        text + "\nRegistration is extra.",
        text.replace("Out the door $30,500", ""),
        text.replace("Sales tax $1,770", ""),
        text.replace("$28,730", "$30,500"),
        BASE.replace("Out the door $30,500", "Total before tax $30,500"),
        BASE + "\nYour total before tax is $28,730.",
    ]:
        result = checked(incomplete)
        assert result.rank is result.finance_price is None
        assert "math" not in {i.code for i in result.issues}


@pytest.mark.parametrize(
    "line",
    [
        "This price is before tax.",
        "Your quote is before fees.",
        "These prices are before sales tax.",
        "This total is plus registration.",
        "The total price is before tax.",
        "This is before sales tax.",
        "That amount is before sales tax.",
        "Our OTD is before tax.",
        "The price quoted here is before tax.",
        "That is our OTD price before tax.",
        "It’s before tax.",
        "Final price is before title and registration.",
        "Heads up, this amount is before tax.",
        "The above total is before tax.",
        "Subject: This price is before tax.",
        "Our figures are before sales tax.",
        "The price we sent you is before tax.",
        "These amounts exclude tax.",
        "The out the door figure is before sales tax.",
        "This is the quoted price before tax.",
    ],
)
def test_a_separate_price_exclusion_wins_over_a_balanced_subtotal(line):
    for source in [BASE, add_row("Total before tax: $28,730")]:
        for typed in [None, BASE]:
            result = checked(source + "\n" + line, typed=typed)
            assert (
                result.rank is result.budget_remaining is result.finance_price is None
            )
            issue = next(
                issue for issue in result.issues if issue.code == "partial_total"
            )
            assert any(line in quote for quote in issue.excerpts)


@pytest.mark.parametrize(
    "line",
    [
        "The vehicle price is before tax.",
        "Selling price is before tax. The cash OTD includes all tax.",
        "Our sale price is before registration.",
        "The sticker price is before sales tax.",
        "Vehicle base price is before title.",
        "All taxes are included in this price.",
        "This price is not before tax.",
        "The advertised price is before fees. These are in your OTD.",
        "The appointment is before tax season.",
        "The selling price we sent you is before tax.",
        "The sale amount excludes tax. It is in the OTD.",
        "Our numbers include all taxes.",
    ],
)
def test_an_exclusion_from_the_selling_price_is_not_an_exclusion_from_otd(line):
    assert checked(BASE + "\n" + line).rank == 1


DEALER_CUT = "Less dealer discount $1,300"
ONLINE_CUT = "Less internet discount $500"


def from_list(*discounts, sticker="MSRP $30,120"):
    return add_row("\n".join((sticker, *discounts)), "Selling price")


@pytest.mark.parametrize(
    "discounts",
    [
        [DEALER_CUT, ONLINE_CUT],
        [ONLINE_CUT, DEALER_CUT],
        ["Dealer savings: $1,300", "Internet discount: ($500)"],
        ["Less dealer discount 1300", "Less internet discount 500"],
        ["Dealer discount -$1,300.00", "Customer cash ($500.00)"],
        ["Dealer discount $300", "Store savings $1,000", ONLINE_CUT],
        ["Less dealer discount\n$1,300", "Less internet discount\n$500"],
        ["-$1,300 Dealer discount", "($500) Internet discount"],
        ["Less dealer discount $900", "Less internet discount $900"],
    ],
)
def test_all_discounts_in_the_price_column_must_explain_the_selling_price(discounts):
    text = from_list(*discounts)
    draft = read_local(text)
    assert not draft.quote.reviewed
    assert not any(line.kind == "credit" for line in draft.quote.charges)
    for typed in [None, BASE]:
        result = checked(text, typed=typed)
        assert result.rank == 1, result.issues
        assert result.difference == 0
        assert result.calculated_total == 30500
        assert len(result.evidence_locations) == 5
        assert result.evidence["selling_price"] == "$28,320"
    assert any("hasn't been subtracted again" in note for note in draft.notes)


def test_an_actual_error_in_the_otd_still_matters_when_all_discounts_are_included():
    text = from_list(DEALER_CUT, ONLINE_CUT).replace("30,500", "31,000")
    result = checked(text)
    assert result.rank is None and result.difference == -500
    proof = written_lines(read_local(text).quote)
    assert proof.sum == result.calculated_total == 30500
    assert [line.kind for line in proof.lines][:4] == [
        "list",
        "discount",
        "discount",
        "price",
    ]
    assert "discount" not in next(i.detail for i in result.issues if i.code == "math")


@pytest.mark.parametrize(
    "amount, total",
    [("1,300", "29,200"), ("500", "30,000")],
)
def test_even_a_balanced_manual_worksheet_cannot_reuse_a_discount(amount, total):
    text = from_list(DEALER_CUT, ONLINE_CUT).replace("30,500", total)
    typed = add_row("Additional discount $" + amount).replace("30,500", total)
    result = checked(text, typed=typed)
    assert result.rank is result.calculated_total is result.budget_remaining is None
    credit = next(i for i in result.issues if i.code == "credit")
    assert "already" in credit.detail
    assert any(amount in phrase and phrase in text for phrase in credit.excerpts)


@pytest.mark.parametrize(
    "discounts",
    [
        [DEALER_CUT, "Less internet discount $499.99"],
        [DEALER_CUT, "Internet discount -$500.01"],
        [DEALER_CUT, "Additional charge $225", ONLINE_CUT],
        [DEALER_CUT, "Less loyalty discount $500"],
        [DEALER_CUT, "Less internet discount $500 (if eligible)"],
        [DEALER_CUT, "Subject to approval.", ONLINE_CUT],
    ],
)
def test_unverified_discount_breakdowns_do_not_create_a_cash_price_or_a_false_gap(
    discounts,
):
    text = from_list(*discounts)
    for typed in [None, BASE]:
        result = checked(text, typed=typed)
        assert result.rank is result.budget_remaining is result.finance_price is None
        assert result.difference is None
        assert not any(i.code == "math" for i in result.issues)
        assert any(
            i.code == "credit" and i.excerpts and i.request for i in result.issues
        )


def test_a_separate_discount_can_match_an_amount_already_included():
    text = from_list(DEALER_CUT, ONLINE_CUT)
    text = text.replace("Doc fee", "Additional discount $500\nDoc fee").replace(
        "30,500", "30,000"
    )
    result = checked(text)
    assert result.rank == 1 and result.subtotals.credit == 500
    saved = next(k for k, v in result.evidence.items() if v == "$500")
    assert result.evidence_locations[saved].start == text.rindex("$500")
    assert checked(text.replace("30,000", "30,500"), typed=BASE).rank is None


def test_two_separate_published_reductions_below_the_price_still_come_off_once():
    text = add_row(f"{DEALER_CUT}\n{ONLINE_CUT}", "Doc fee").replace("30,500", "28,700")
    result = checked(text)
    assert result.rank == 1 and result.subtotals.credit == 1800
    assert result.calculated_total == 28700
    assert checked(text.replace("28,700", "30,500"), typed=BASE).rank is None


def test_recognizing_stock_and_zip_together_cannot_discard_a_charge():
    text = from_list(DEALER_CUT, ONLINE_CUT).replace(
        "Registration ZIP 85004.", "Registration ZIP 85004. Filing fee $100"
    )
    assert written_lines(read_local(text).quote) is None
    assert checked(text, typed=BASE).rank is None


@pytest.mark.parametrize(
    "clause",
    [
        "Only if you qualify for these discounts.",
        "This price is valid only if you qualify.",
        "Price assumes you qualify for everything.",
        "The $500 discount was withdrawn yesterday.",
        "The dealer discount has been withdrawn.",
        "Internet discount is no longer available.",
        "Can't honor either discount.",
        "Both discounts have expired.",
        "With a cash purchase you lose the internet discount.",
        "If paying cash you forfeit both discounts.",
        "You lose your dealer discount with your own lender.",
    ],
)
def test_a_balanced_discount_calculation_cannot_resolve_eligibility(clause):
    text = from_list(DEALER_CUT, ONLINE_CUT) + "\n" + clause
    for typed in [None, BASE]:
        result = checked(text, typed=typed)
        assert result.rank is result.finance_price is result.budget_remaining is None
        issue = next(i for i in result.issues if i.code == "conditional")
        assert issue.request and clause in issue.excerpts


@pytest.mark.parametrize(
    "clause",
    [
        "You qualify for both of these discounts.",
        "The price does not assume you qualify for anything.",
        "The dealer discount was not withdrawn.",
        "The discounts have not expired.",
        "The factory warranty expired yesterday.",
        "You don't lose the internet discount paying cash.",
        "You won't lose your dealer discount with your own lender.",
        "You may lose the parking space if you arrive late.",
        "The discount is included in the price.",
    ],
)
def test_an_unconditional_price_can_include_more_than_one_discount(clause):
    assert checked(from_list(DEALER_CUT, ONLINE_CUT) + "\n" + clause).rank == 1


@pytest.mark.parametrize(
    "text",
    [
        add_row(f"{DEALER_CUT}\n{ONLINE_CUT}", "Selling price"),
        from_list(DEALER_CUT, ONLINE_CUT).replace("MSRP", "MSRP including delivery"),
        from_list(DEALER_CUT, ONLINE_CUT).replace("$28,320", "$28,320 if approved"),
    ],
)
def test_less_before_the_price_without_a_verified_calculation_needs_clarification(text):
    for source in [text, text.replace("30,500", "28,700")]:
        result = checked(source)
        assert result.rank is result.calculated_total is result.difference is None
        assert "credit" in {i.code for i in result.issues}
        assert not any(c.kind == "credit" for c in read_local(source).quote.charges)


def test_losing_one_of_the_reductions_holds_the_earlier_discounted_price():
    text = from_list(DEALER_CUT, ONLINE_CUT)
    for line in [
        "If you pay cash you lose the first discount.",
        "You lose your second discount if you pay cash.",
        "I can't honor the second internet discount.",
        "You won't get the dealer discount with cash.",
    ]:
        result = checked(text + "\n" + line)
        assert result.rank is result.finance_price is None
        assert "conditional" in {i.code for i in result.issues}


def test_a_withdrawn_included_discount_can_explain_a_higher_total():
    text = from_list(DEALER_CUT, ONLINE_CUT).replace("30,500", "31,000")
    line = "The $500 internet discount was withdrawn."
    result = checked(text + "\n" + line)
    assert result.rank is result.calculated_total is result.difference is None
    assert result.written_lines is None
    assert not any(issue.code == "math" for issue in result.issues)
    warning = next(i for i in result.issues if i.code == "conditional")
    assert line in warning.excerpts and "discount" in warning.detail.lower()


@pytest.mark.parametrize(
    "label",
    [
        "Less dealer discount $500 (if eligible)",
        "Less dealer discount $500 (if approved)",
        "Internet discount ($500) (if you qualify)",
        "Dealer discount: -$500.00 – subject to approval",
        "Dealer savings $500 - subject to verification",
        "Dealer discount $500 (available only to returning buyers)",
    ],
)
def test_a_qualifier_attached_to_just_one_discount_still_applies(label):
    text = from_list(label, sticker="MSRP $28,820")
    result = checked(text, typed=BASE)
    assert result.rank is result.budget_remaining is None
    issue = next(i for i in result.issues if i.code == "conditional")
    assert label in issue.excerpts


@pytest.mark.parametrize("suffix", [" (approved)", " (included)", " (no conditions)"])
def test_an_included_discount_can_also_be_confirmed_in_parentheses(suffix):
    text = from_list(ONLINE_CUT + suffix, sticker="MSRP $28,820")
    assert checked(text).rank == 1


@pytest.mark.parametrize(
    "sticker", ["MSRP", "M.S.R.P.", "M.S.R.P", "List price", "Sticker price"]
)
@pytest.mark.parametrize(
    "cuts",
    [
        ["Dealer Discount        1,750.00-"],
        ["Dealer Discount $1,750.00−"],
        ["Dealer Discount 1,750.00 -"],
        ["Dealer Discount 1,250.00-", "Internet Discount 500.00-"],
        ["Dealer Discount -$1,750.00"],
    ],
)
def test_the_accounting_minus_stays_with_the_printed_discount(sticker, cuts):
    source = from_list(*cuts, sticker=sticker + "        30,070.00").replace(
        "Selling price", "Sale Price"
    )
    for typed in (None, BASE):
        result = checked(source, typed=typed)
        assert result.rank == 1 and result.budget_remaining == 500, result.issues
        assert result.difference == 0 and result.subtotals.credit is None
        assert result.evidence_locations["selling_price"].start == source.index(
            "$28,320"
        )
        assert len(result.evidence_locations) == 5
    quote = read_local(source).quote
    assert quote.selling_price == 28320
    proof = written_lines(quote)
    assert proof and proof.sum == 30500
    assert proof.lines[0].kind == "list" and proof.lines[0].amount == 30070
    assert [line.text for line in proof.lines if line.kind == "discount"] == cuts
    assert sum(line.amount for line in proof.lines if line.kind == "discount") == 1750


@pytest.mark.parametrize("sticker", ["MSRP", "M.S.R.P.", "List price"])
@pytest.mark.parametrize(
    "bad",
    [
        "Dealer discount 1,750.01-",
        "Dealer discount 1,749.99−",
        "Dealer discount -1,750.00-",
        "Dealer discount 1,750.00--",
        "Dealer discount 1,750.00-\nSubject to approval",
        "Dealer discount 1,750.00-\nService charge",
        "Dealer discount 1,750.00-\nAdditional fee $700",
        "Dealer discount 1,750.00-\nInternet discount 1750.00-",
        "Extra savings 1,750.00-",
        "Required protection 1,750.00-",
    ],
)
def test_an_unbalanced_or_ambiguous_printed_reduction_does_not_support_the_price(
    sticker, bad
):
    source = from_list(bad, sticker=sticker + " $30,070.00")
    for typed in (None, BASE):
        result = checked(source, typed=typed)
        assert result.rank is result.finance_price is result.budget_remaining is None
        assert not result.written_lines


@pytest.mark.parametrize("amount", ["$28,320", "$225", "$1,770", "$185", "$30,500"])
@pytest.mark.parametrize("mark", ["-", "−", " -", "--"])
def test_a_trailing_minus_does_not_authorize_a_positive_amount(amount, mark):
    source = BASE.replace(amount, amount + mark)
    for typed in (None, BASE):
        result = checked(source, typed=typed)
        assert result.rank is result.finance_price is result.budget_remaining is None
        assert amount not in result.evidence.values()
    assert not written_lines(read_local(source).quote)


def test_neither_the_sticker_nor_the_included_deduction_can_be_used_again():
    source = from_list("Dealer discount 1,750.00-", sticker="M.S.R.P. $30,070.00")
    lower = add_row("Additional dealer discount $1,750").replace("30,500", "28,750")
    twice = checked(source.replace("30,500", "28,750"), typed=lower)
    assert twice.rank is None and any(i.code == "credit" for i in twice.issues)
    typed = BASE.replace("28,320", "30,070").replace("30,500", "32,250")
    sticker = checked(
        source.replace("Selling price $28,320", "").replace("30,500", "32,250"),
        typed=typed,
    )
    assert "selling_price" not in sticker.evidence
    assert sticker.rank is None


@pytest.mark.parametrize(
    "sticker",
    [
        "M.S.R.P. ............ 30,070.00",
        "M. S. R. P. $30,070",
        "MSRP .............. $30,070",
        "30,070.00   M.S.R.P.",
        "$30,070   MSRP",
    ],
)
def test_a_known_sticker_row_can_have_leaders_or_an_amount_in_the_left_column(sticker):
    source = from_list("Dealer Discount      1,750.00-", sticker=sticker)
    assert checked(source).rank == 1
    assert checked(source, typed=BASE).rank == 1
    wrong = source.replace("1,750.00-", "1,749.99-")
    assert checked(wrong, typed=BASE).rank is None
    assert not written_lines(read_local(wrong).quote)


@pytest.mark.parametrize(
    "line",
    [
        "$225−     Doc fee",
        "$225-    Doc fee",
        "225.00-\tDoc fee",
        "Doc fee $225-.",
        "Doc fee 225.00- |",
        "Doc fee $225-\t\r",
    ],
)
def test_a_minus_on_a_printed_cell_is_not_a_column_divider(line):
    source = BASE.replace("Doc fee $225", line)
    for typed in (None, BASE):
        result = checked(source, typed=typed)
        assert result.rank is result.finance_price is None
        assert result.evidence.get("charges.0") != "$225"


@pytest.mark.parametrize("sep", [" - ", " – ", " — ", ": ", "    "])
def test_a_dash_separating_an_amount_and_fee_label_still_works(sep):
    for amount in ["225", "225.00", "$225"]:
        source = BASE.replace("Doc fee $225", amount + sep + "Doc fee")
        assert checked(source).rank == checked(source, typed=BASE).rank == 1


def test_the_same_discount_format_still_explains_an_actual_difference():
    source = from_list("Dealer discount 1,750.00-", sticker="M.S.R.P. $30,070.00")
    source = source.replace("30,500", "31,000")
    result = checked(source)
    assert result.rank is None and result.difference == -500
    proof = written_lines(read_local(source).quote)
    assert proof and proof.sum == result.calculated_total == 30500
    assert any(i.code == "math" and "500" in i.detail for i in result.issues)
