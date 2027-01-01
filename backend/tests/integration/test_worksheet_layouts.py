"""Keep a worksheet row usable without losing its qualifiers or source."""

from datetime import date
from decimal import Decimal

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_arithmetic import written_lines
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


@pytest.mark.parametrize(
    "printed",
    [
        "$185.00 title and plates",
        "$185 title and plate",
        "$185 title / plates",
        "$185 - title & license plates",
        "$185: title and registration",
        "$185 title and tags",
    ],
)
def test_a_combined_title_and_plate_charge_cannot_take_the_total_below_it(printed):
    text = BASE.replace("Title and registration $185", printed).replace(
        TOTAL, "$30,500.00 out the door"
    )
    draft = read_local(text)
    assert draft.evidence["charges.2"] == printed
    assert draft.evidence["claimed_otd"] == "$30,500.00 out the door"
    assert [(c.kind, c.amount) for c in draft.quote.charges] == [
        ("dealer", 225),
        ("government", 1770),
        ("government", 185),
    ]
    result = checked(text)
    assert result.rank == 1 and result.calculated_total == 30500
    hit = result.evidence_locations["claimed_otd"]
    assert hit.labeled and hit.start == text.index("$30,500.00")
    assert checked(text, typed=True).rank == 1
    assert checked(text.replace("30,500", "31,000")).difference == -500


@pytest.mark.parametrize(
    "note",
    [
        "2 keys included.",
        "1 key included.",
        "2 remote keys included.",
        "2 key fobs are included.",
        "3 keys come with it.",
    ],
)
def test_key_count_begins_another_sentence_after_the_total(note):
    text = BASE.replace(TOTAL, TOTAL + ". " + note)
    result = checked(text)
    assert result.rank == 1 and result.calculated_total == 30500
    assert checked(text, typed=True).rank == 1
    assert checked(text.replace("30,500", "31,000")).difference == -500


@pytest.mark.parametrize(
    "tail",
    [
        ". 25",
        ". 2",
        ".\n02",
        ". 02 keys included.",
        " . 2 keys included.",
        ".\n2 keys included.",
        ". 2 keys each cost extra.",
        ". 2 key fob fee",
        ". 2 keys: $400 mandatory.",
    ],
)
def test_do_not_let_a_damaged_price_or_a_second_fee_look_like_a_key_count(tail):
    text = BASE.replace(TOTAL, TOTAL + tail)
    for typed in (True, False):
        result = checked(text, typed=typed)
        assert result.rank is result.budget_remaining is result.written_lines is None
        assert any(i.code == "split_amount" for i in result.issues)


@pytest.mark.parametrize(
    "fee",
    [
        "Doc fee $225",
        "$225 Doc fee",
        "Documentation fee: $225.00",
        "Dealer processing fee $225",
        "Admin fee $225",
    ],
)
def test_a_plural_dealer_heading_with_a_priced_dealer_row_has_no_missing_charge(fee):
    text = BASE.replace("Doc fee $225", "Dealer fees:\n" + fee)
    result = checked(text)
    assert result.rank == 1 and result.calculated_total == 30500
    assert checked(text, typed=True).rank == 1
    assert checked(text.replace("30,500", "31,000")).difference == -500


@pytest.mark.parametrize(
    "lines",
    [
        "Dealer fees:",
        "Dealer fees:\n$55 Shop supplies",
        "Dealer fee:\nDoc fee $225",
        "Dealer fees:\nRequired package",
        "Dealer fees:\nNo info\nDoc fee $225",
        "Dealer fees\nDoc fee $225",
        "Dealer fees:\nSales tax $1,770",
        "Dealer fees:\n\nDoc fee $225",
        "Dealer fees:\nDoc fee -$225",
        "Dealer fees:\nDoc fee $225\nDMV filing fee:",
        "Dealer fees:\nDoc fee",
        "Dealer fees:\nDoc fee may be $225",
    ],
)
def test_a_genuinely_missing_fee_cannot_be_silenced_by_a_colon(lines):
    text = BASE.replace("Doc fee $225", lines)
    for typed in (False, True):
        result = checked(text, typed=typed)
        assert result.rank is result.budget_remaining is None
        assert any(i.code == "unpriced_line" for i in result.issues)


@pytest.mark.parametrize(
    "label,repeat",
    [
        ("Title and plates", "Plate fee"),
        ("Title and plates", "Plates"),
        ("Title & license plates", "Plates"),
        ("Title/plate", "License plates"),
        ("Title and tag", "Tags"),
        ("Title and plates", "Title"),
    ],
)
def test_a_summary_and_a_possible_second_charge_still_need_review(label, repeat):
    text = BASE.replace(
        "Title and registration $185", f"{label} $185\n{repeat} $85"
    ).replace("30,500", "30,585")
    result = checked(text)
    assert result.rank is None and result.calculated_total is None
    assert any("overlap" in i.code for i in result.issues)


@pytest.mark.parametrize(
    "line",
    [
        "Sales tax at 6.25%: $1,770",
        "Sales tax at 6.25% = $1,770",
        "Tax at 6.25%   $1,770",
        "State sales tax at 6.25%: 1,770.00",
        "Sales tax @ 6.25%: $1,770",
        "Sales tax (6.25%): $1,770",
        "Sales tax at 6.25% on $28,320 = $1,770",
    ],
)
def test_use_the_dealers_explicit_tax_charge_and_keep_the_rate_on_the_source_row(line):
    text = BASE.replace("Sales tax $1,770", line)
    draft = read_local(text)
    assert draft.evidence["charges.1"] == line
    for typed in [True, False]:
        result = checked(text, typed=typed)
        assert result.rank == 1 and result.calculated_total == 30500
        hit = result.evidence_locations["charges.1"]
        assert hit.labeled and hit.start == text.index("1,770") - int("$1,770" in line)
        assert result.difference == 0
    column = written_lines(draft.quote)
    assert column.difference == 0 and column.lines[2].text == line
    assert checked(text.replace("30,500", "31,000")).difference == -500


@pytest.mark.parametrize(
    "line",
    [
        "Sales tax at 6.25%",
        "Sales tax at 6.25% on $1,770",
        "Sales tax at 6.25% on $28,321 = $1,770",
        "Sales tax on $27,000 at 6.25%: $1,770",
        "Sales tax at 6.25% on $28,320 = $1,770.01",
        "Sales tax at 6.25%: $1,770 on $20,000",
        "Sales tax at 6.25% of $1,770",
    ],
)
def test_rate_or_taxable_base_cannot_stand_in_for_a_charge(line):
    text = BASE.replace("Sales tax $1,770", line)
    for typed in [True, False]:
        result = checked(text, typed=typed)
        assert result.rank is result.budget_remaining is None
        assert any(
            i.code in {"unassigned", "tax_calculation", "source"} for i in result.issues
        )


@pytest.mark.parametrize(
    "line",
    [
        "Sales tax at 6.25%: $1,770",
        "Sales tax @ 6.25%: $1,770",
        "Tax $1,770",
    ],
)
@pytest.mark.parametrize(
    "note",
    [
        "subject to change.",
        "not final.",
        "is provisional.",
        "(approximate)",
        "not guaranteed.",
        "may increase.",
        "pay at DMV.",
        "paid at registration.",
        "payable separately.",
        "in addition.",
        "or 8% instead.",
        "excluded.",
        "only if approved.",
        "not in this quote.",
        "plus excise tax.",
        "still owed.",
        "not included.",
        "due later.",
        "estimate only.",
    ],
)
def test_local_tax_qualification_still_blocks_a_balanced_sheet_after_typing(line, note):
    text = BASE.replace("Sales tax $1,770", line + " " + note)
    result = checked(text, typed=True)
    assert result.rank is result.budget_remaining is None
    assert any(
        note in e
        for i in result.issues
        if i.code in {"partial_total", "tax_calculation", "conditional", "unconfirmed"}
        for e in i.excerpts
    )


@pytest.mark.parametrize(
    "note",
    [
        "already included.",
        "based on your ZIP.",
        "based on where you register.",
        "not included in the selling price.",
        "included in the final price.",
        "based on this sale. Estimated pickup January 15.",
        "included. We pay it at registration.",
    ],
)
def test_a_basis_or_a_clear_inclusion_does_not_suggest_an_unpaid_tax(note):
    text = BASE.replace("Sales tax $1,770", "Sales tax at 6.25%: $1,770 " + note)
    assert checked(text).rank == 1
    assert checked(text, typed=True).rank == 1


@pytest.mark.parametrize(
    "tax",
    [
        "Sales tax at 6.25%: $1,770",
        "State sales tax at 6.25%: $1,770",
        "County use tax at 6.25%: $1,770",
        "State tax $1,416\nCity sales tax $354",
        "State sales tax at 5%: $1,416\nLocal sales tax at 1.25%: $354",
    ],
)
def test_a_pretax_summary_excludes_itemized_state_and_local_taxes(tax):
    text = BASE.replace("Sales tax $1,770", tax).replace(
        TOTAL, "Total before tax $28,730\n" + TOTAL
    )
    assert checked(text).rank == 1
    held = checked(text.replace("28,730", "28,731"))
    assert held.rank is held.calculated_total is None
    assert any(i.code == "subtotal" for i in held.issues)
    assert (
        checked(text.replace("1,416", "1,415").replace("1,770", "1,769")).rank is None
    )


@pytest.mark.parametrize(
    "combined",
    ["Sales tax and title", "Tax & license", "State sales tax and registration"],
)
def test_tax_and_a_fee_in_one_charge_cannot_explain_the_amount_before_tax(combined):
    text = BASE.replace("Sales tax", combined).replace(
        TOTAL, "Total before tax $28,730\n" + TOTAL
    )
    assert checked(text).rank is None
    assert checked(text, typed=True).rank is None
