"""Printed equipment amounts are evidence to review, even without a dollar sign."""

import pytest

from app.services.inbox import check_message
from app.services.quote_text import read_local
from tests.integration.test_included_costs import BASE, DAY, checked_pair, note, row


@pytest.mark.parametrize(
    "line",
    [
        "Dealer port option 500",
        "Dealer-installed option 500",
        "Dealer installed option $500",
        "Port installed options 500",
        "Port-installed option 500",
        "Factory installed option 500",
        "Dealer option 500",
        "Dealer options: 500",
        "Dealer installed equipment 500",
        "Additional equipment 500",
        "Added equipment 500",
        "Port equipment 500",
        "Dealer installed 500",
        "Dealer installed package 500",
        "Dealer-installed package 500",
        "Paint film 500",
        "Window film 500",
        "PPF 500",
        "Dealer port option\t500",
        "3. Port option .... 500",
        "5) Port installed option:\n500",
        "Port-installed equipment\n\n500",
        "Port option=500",
        "Dealer: Port option 500",
        "Dealer: Dealer option 500",
        "Dealer option-500",
        "Port option — 500",
        "500 Dealer port option",
        "500 Port-installed option",
        "500 Added equipment",
        "Port option 500 (required)",
        "Required port option 500",
        "Dealer option 500 mandatory",
        "Paint film\n500",
        "Port installed equipment 500.00",
    ],
)
@pytest.mark.parametrize("total", ["30,500", "31,000"])
def test_hold_a_possible_charge_without_calling_any_difference_a_seller_error(
    line, total
):
    s = note(line).replace("30,500", total)
    for typed in [False, True]:
        r = row(s, typed=typed, total=total.replace(",", ""))
        assert r.rank is r.budget_remaining is r.finance_price is None
        assert any("500" in e for i in r.issues for e in i.excerpts)
        assert all(i.code != "math" for i in r.issues)
        assert all(e in s for i in r.issues for e in i.excerpts)
        assert not r.written_lines or not r.written_lines.difference
    check = check_message(s, today=DAY)
    assert check.outcome == "ask_dealer" and check.questions
    assert "reconcile" not in " ".join(check.questions).lower()


@pytest.mark.parametrize(
    "line",
    [
        "Option code 500",
        "Order option code 500",
        "Dealer options count 2",
        "Number of options 2",
        "Option #500",
        "Model year 2027",
        "Odometer 500",
        "Paint code 500",
        "Port arrival 12/14/26",
        "Dealer ID 500",
        "Factory code 500",
        "Dealer equipment code 500",
        "Dealer port option 0",
        "Dealer port option 0.00",
        "Port option 500 waived.",
        "Port equipment 500 removed.",
        "Port option value 500 included in the selling price.",
        "Optional port installed option 500 excluded.",
        "Optional wheel locks 500 sold separately.",
        "Factory equipment count 2",
        "No required dealer options.",
    ],
)
def test_do_not_add_metadata_no_cost_or_optional_items_to_the_price(line):
    checked_pair(note(line))


@pytest.mark.parametrize(
    "line",
    [
        "Dealer port option",
        "Port installed option:",
        "Mandatory port option",
        "Port installed equipment",
        "Required dealer installed package",
        "Mandatory paint film",
    ],
)
def test_a_missing_equipment_cell_still_needs_an_answer(line):
    for typed in [False, True]:
        r = row(note(line), typed=typed)
        assert r.rank is None and any(
            i.code in {"unpriced_line", "addons"} for i in r.issues
        )


@pytest.mark.parametrize(
    "line",
    [
        "Dealer port option 28,320",
        "Port installed equipment 28,320",
        "28,320 Dealer installed option",
        "Paint film 28,320",
        "Port option\n28,320",
        "Additional equipment 28,320",
    ],
)
def test_an_equipment_amount_cannot_replace_the_missing_vehicle_price(line):
    s = BASE.replace("Selling price $28,320", line)
    assert read_local(s).quote.selling_price is None
    r = row(s, typed=True)
    assert r.rank is None and "selling_price" not in r.evidence
