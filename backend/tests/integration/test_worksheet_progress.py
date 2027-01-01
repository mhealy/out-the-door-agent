"""Show the buyer's own entries without calling an incomplete sum a seller error."""

from decimal import Decimal

import pytest

from app.domain.buyer import Charge, CompareRequest, Offer
from app.services.buyer import compare
from app.services.inbox import check_message
from app.services.quote_text import read_local
from tests.integration.test_included_costs import BASE, DAY, note, row, sale


def total(source, amount):
    return source.replace("30,500", amount)


@pytest.mark.parametrize(
    "source",
    [
        note("Cargo tray $500"),
        note("Cargo tray 500"),
        note("Cargo tray $125"),
        note("Paint film $500"),
        note("Additional admin service $195"),
        sale("\n(after $750 customer cash)"),
        BASE.replace(
            "Selling price $28,320", "Cash / Finance\nSelling price $28,320 / $27,820"
        ),
    ],
)
@pytest.mark.parametrize(
    "printed,side,delta",
    [
        ("31,000", "below", "500.00"),
        ("30,000", "above", "500.00"),
        ("30,550.05", "below", "50.05"),
    ],
)
def test_show_only_a_provisional_sum_when_another_row_might_explain_it(
    source, printed, side, delta
):
    s = total(source, printed)
    for typed in [False, True]:
        result = row(s, typed=typed, total=printed.replace(",", ""))
        assert result.rank is result.budget_remaining is result.finance_price is None
        assert (
            result.calculated_total is result.difference is result.written_lines is None
        )
        assert not any(i.code == "math" for i in result.issues)
        alert = next(i for i in result.issues if i.code == "unassigned")
        assert "entered so far" in alert.detail
        assert "$30,500.00" in alert.detail
        assert "$" + delta + " " + side + " the written total" in alert.detail
        assert alert.excerpts and all(e in s for e in alert.excerpts)
        assert not any(
            word in alert.request.lower()
            for word in ["$", "wrong", "reconcile", "difference", "entered"]
        )
    inbox = check_message(s, today=DAY)
    assert inbox.itemized_total_usd is None and inbox.outcome == "ask_dealer"
    assert inbox.questions
    assert not any(
        word in " ".join(inbox.questions).lower()
        for word in ["$", "reconcile", "difference", "entered"]
    )


@pytest.mark.parametrize(
    "source",
    [
        note("Cargo tray 299"),
        sale("\n(after $750 customer cash)"),
        BASE.replace(
            "Selling price $28,320", "Cash / Finance\nSelling price $28,320 / $27,820"
        ),
    ],
)
def test_an_unassigned_amount_still_blocks_a_balanced_worksheet(source):
    for typed in [True, False]:
        r = row(source, typed=typed)
        assert r.rank is None
        assert any(i.code == "unassigned" for i in r.issues)
        assert not any(
            "entered so far" in i.detail or "below the written" in i.detail
            for i in r.issues
        )


@pytest.mark.parametrize(
    "source",
    [
        BASE.replace("Doc fee $225\n", ""),
        BASE.replace("$28,320", "$28,321"),
        BASE.replace("Selling price $28,320\n", ""),
        BASE.replace("Out the door $30,500\n", ""),
        BASE.replace("Sales tax $1,770", "Sales tax 6.2% of $28,545 $1,770"),
        BASE.replace("Stock QT-17", "Stock RE-51"),
        BASE.replace("No required", "Tax TBD.\nNo required"),
        BASE.replace("No required", "DestINATION is extra.\nNo required"),
        note("The printed quote expired."),
        note("Use the original price."),
        note("Also see stock JL-242."),
        note("Out the door $30,999"),
        note("Doc fee $225"),
        note("Selling price $28,000"),
        note("Amount due $32,000."),
        note("Corrected total $30,200."),
        note("Deposit received $500.\nBalance due $30,600."),
        note("Title $100\nRegistration $85"),
        note("Required window tint."),
        note("Subtotal $1,000."),
        note("Tax billed separately."),
        note("Registration is estimated."),
        note("Our price depends on manager approval."),
    ],
)
def test_no_provisional_gap_for_a_missing_field_or_a_disputed_basis(source):
    quote = read_local(BASE).quote
    quote.reviewed = True
    quote.source = total(source, "31,000") + "\nCargo tray $125"
    quote.claimed_otd = Decimal(31000)
    r = compare(
        CompareRequest(
            offers=[Offer(id="wt", reference="QT-17", quote=quote)], require_source=True
        ),
        today=DAY,
    ).results[0]
    assert r.rank is None
    assert not any("entered so far" in i.detail for i in r.issues)


def test_finish_mapping_the_extra_row_then_check_the_real_total():
    source = total(note("Cargo tray $500"), "31,000")
    quote = read_local(source).quote
    quote.reviewed = True

    def compare_it():
        req = CompareRequest(
            offers=[Offer(id="wt", reference="QT-17", quote=quote)], require_source=True
        )
        return compare(
            CompareRequest.model_validate_json(req.model_dump_json()), today=DAY
        ).results[0]

    partial = compare_it()
    assert "entered so far" in partial.issues[0].detail
    quote.charges.append(Charge(name="Cargo tray", kind="dealer", amount="500"))
    balanced = compare_it()
    assert balanced.rank == 1 and balanced.calculated_total == 31000
    assert not balanced.issues
    quote.claimed_otd = Decimal(31500)
    quote.source = quote.source.replace("$31,000", "$31,500")
    wrong = compare_it()
    assert wrong.rank is None and wrong.difference == -500
    assert any(
        i.code == "math" and "$500.00 difference" in i.detail for i in wrong.issues
    )
