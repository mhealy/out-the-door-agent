"""Keep the full price separate from a deposit and the balance still to pay."""

from decimal import Decimal

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local
from tests.integration.test_included_costs import BASE, DAY, note, row


def payments(
    paid="Deposit received $500", due="Balance due at delivery $30,000", sep="\n"
):
    return note(paid + sep + due)


@pytest.mark.parametrize(
    "credit",
    [
        "Deposit received $500",
        "Deposit received             $500.00",
        "Deposit paid: $500.00",
        "Deposit $500",
        "Cash deposit $500",
        "Down payment: $500",
        "Cash down $500",
        "$500 deposit",
        "$500 down payment",
    ],
)
@pytest.mark.parametrize(
    "due",
    [
        "Balance due at delivery $30,000",
        "Amount due               $30,000.00",
        "AMOUNT DUE DEALER 30000.00",
        "Balance due to dealer $30,000",
        "Cash due to the seller: $30,000",
        "Total payable to the dealership $30,000",
        "$30,000 amount due to dealer",
        "Amount due dealer at signing $30,000",
        "Balance due to the dealer $30,000 at delivery",
        "Balance due: $30,000.00",
        "Cash due at signing $30,000",
        "Remaining balance $30,000",
    ],
)
def test_a_reconciled_balance_keeps_the_full_gross_price_and_budget(credit, due):
    source = payments(credit, due)
    draft = read_local(source)
    assert draft.quote.claimed_otd == 30500
    assert [c.amount for c in draft.quote.charges] == [225, 1770, 185]
    for typed in [False, True]:
        r = row(source, typed=typed)
        assert r.rank == 1 and r.budget_remaining == 1000
        assert r.calculated_total == 30500 and r.difference == 0
        assert r.evidence["claimed_otd"] == "$30,500"


@pytest.mark.parametrize(
    "source",
    [
        payments("Deposit received $500.01", "Balance due at delivery $29,999.99"),
        payments("Deposit received $1k", "Amount due dealer $29.5k"),
        payments("Deposit received $500", "Total due today $30k"),
        payments("Deposit received $500.00", "Amount due $30,000.00", ". "),
        payments("Deposit $500", "Amount due $30,000", "; "),
        payments("Deposit paid $500", "Balance due $30,000", "\r\n"),
        payments("Cash down $500", "Balance due $30,000", "\n\n"),
        payments("Deposit received 500.00", "Balance due at delivery 30,000.00"),
        payments("Deposit received: $30,500.00", "Balance due $0.00"),
        payments("Less cash down $0.00", "Amount due $30,500.00"),
        payments(
            "Less cash down                $0.00", "Amount due               $30,500.00"
        ),
        payments("Less deposit $0", "Balance due $30,500"),
        payments("Less down payment 0.00", "Amount due 30,500.00"),
        payments("Deposit received $0.00", "Amount due $30,500"),
        payments("Balance due $30,000", "Deposit received $500"),
    ],
)
def test_reviewable_payment_rows_in_different_formats(source):
    for typed in [False, True]:
        r = row(source, typed=typed)
        assert r.rank == 1 and r.calculated_total == 30500
        assert r.budget_remaining == 1000


@pytest.mark.parametrize(
    "source",
    [
        payments("Deposit $500", "Balance due $30,400"),
        payments("Deposit received $500", "Balance due at delivery $30,000.01"),
        payments("Cash down $500", "Amount due $30,500"),
        payments("Down payment $500", "Remaining balance $30,050"),
        payments("Deposit $500", "Amount due $30,500", ". "),
        payments("Cash deposit $500", "Balance due $30,500", "; "),
        payments("$500 deposit", "Amount due $30,500"),
        payments("Deposit received $500", "Balance due $29,999.99"),
        payments("Deposit paid $500", "Balance due $30,100"),
        payments("Deposit paid $500", "Amount due dealer $30,100"),
        payments("Deposit received $1k", "Balance due to dealer $30k"),
        payments("Deposit received $500", "Total due today $29.5k"),
        payments("Deposit received $500", "$30,499.99 balance due to seller"),
        payments("Deposit received $500", "Balance due at delivery $31,000"),
        payments("Deposit received $31,000", "Balance due $0"),
        payments("Less cash down $0.00", "Amount due $30,400"),
        payments("Deposit $0", "Amount due $30,500.01"),
        payments("Balance due at delivery $30,100", "Deposit received $500"),
        payments("Deposit $500", "Cash due at signing $30,400"),
        payments("Deposit received     500.00", "Balance due      30,400.00"),
    ],
)
def test_a_balance_that_does_not_match_the_payment_is_not_an_itemization_error(source):
    for typed in [True, False]:
        result = row(source, typed=typed)
        assert result.rank is result.budget_remaining is result.finance_price is None
        assert (
            result.calculated_total is result.difference is result.written_lines is None
        )
        issue = next(i for i in result.issues if i.topic == "deposit_basis")
        assert "balance" in issue.detail.lower() and "before" in issue.request
        assert all(phrase in source for phrase in issue.excerpts)
        assert len(issue.excerpts) >= 2
        assert not any(i.code == "math" for i in result.issues)


@pytest.mark.parametrize(
    "source",
    [
        payments() + "\nBalance due at delivery $30,100",
        payments() + "\nDeposit $500",
        payments() + "\nWe also need a $500 fee.",
        payments() + "\nDeposit is extra.",
        note("Amount due dealer $30,000 after the deposit."),
        payments(
            "Deposit $500", "Amount due dealer $30,000 after the deposit plus tax."
        ),
        payments("Deposit $500", "Amount due dealer $30,000 after your deposit.")
        + "\nThe price reflects the deposit.",
        payments(
            "Deposit $500", "Amount due dealer $30,000 after the deposit."
        ).replace("Out the door $30,500", "Out the door $30,500 after the deposit."),
        payments() + "\nWe deducted your down payment.",
        payments() + "\nThis price includes a $500 deposit.",
        payments() + "\nThis price requires dealer financing.",
        payments() + "\nDestination is extra.",
        payments().replace("Out the door", "After your deposit, out the door"),
        payments("Less cash down $0.01", "Amount due $30,499.99"),
        payments("Deposit received $500 if you finance", "Balance due $30,000"),
        payments("Deposit received $500", "Balance due at delivery $30,000 plus tax."),
        payments("Deposit received $500", "Balance due pending $30,000"),
        payments("Deposit $500", "Balance due $30,000") + "\nDeposit $100",
    ],
)
def test_a_second_charge_or_net_price_is_not_cured_by_one_matching_balance(source):
    for typed in [True, False]:
        r = row(source, typed=typed)
        assert r.rank is r.budget_remaining is None


@pytest.mark.parametrize(
    "line",
    [
        "Deposit $500.",
        "Optional deposit $500. It is refundable.",
        "Cash down $0.",
        "Example balance due after $5,000 down is $25,500.",
        "Our price is unchanged. Your estimated payment is $500 a month.",
        "Balance due at delivery $30,500.",
        "Loan balance due $32,000.",
        "An optional deposit of $500 is refundable.",
        "You can put $500 down if you want.",
    ],
)
def test_do_not_invent_a_cash_obligation_from_one_unrelated_figure(line):
    for typed in [True, False]:
        assert row(note(line), typed=typed).rank == 1


def test_an_apparent_bargain_cannot_beat_an_offer_that_accounts_for_the_balance():
    def checked(name, source):
        q = read_local(source).quote
        q.reviewed = True
        return Offer(id=name, reference="QT-17", quote=q)

    risky = checked("west", payments("Deposit $500", "Balance due $30,400"))
    safe = checked(
        "east",
        payments("Deposit $500", "Balance due $30,300")
        .replace("28,320", "28,620")
        .replace("30,500", "30,800"),
    )
    request = CompareRequest(offers=[risky, safe], require_source=True, budget="31000")
    west, east = compare(request, today=DAY).results
    assert west.rank is west.budget_remaining is None
    assert (
        east.rank == 1
        and east.calculated_total == 30800
        and east.budget_remaining == 200
    )


def test_the_amount_received_and_the_balance_can_never_prove_a_different_field():
    q = read_local(BASE).quote
    q.reviewed = True
    q.source = payments().replace("Out the door $30,500\n", "")
    q.claimed_otd = Decimal(30000)
    request = CompareRequest(
        offers=[Offer(id="qt", reference="QT-17", quote=q)], require_source=True
    )
    r = compare(request, today=DAY).results[0]
    assert r.rank is None and "claimed_otd" not in r.evidence
    q.source = payments().replace("Doc fee $225\n", "")
    q.charges[0].amount = Decimal(500)
    q.claimed_otd = Decimal(30500)
    r = compare(request, today=DAY).results[0]
    assert r.rank is None and "charges.0" not in r.evidence


@pytest.mark.parametrize(
    "line",
    [
        "A refundable hold would be a $500 deposit.",
        "Use our online form for an optional $500 deposit.",
        "We do not require a $500 deposit.",
        "The optional payment at signing is a $500 deposit.",
        "Payment illustration only. You could choose a $500 down payment.",
        "Would you prefer a $500 down payment?",
    ],
)
def test_a_mention_of_a_deposit_is_not_a_second_calculation(line):
    r = row(note(line + "\nAmount due $30,500"))
    assert r.rank == 1


@pytest.mark.parametrize(
    "line",
    [
        "Out the door $30,500 down payment.",
        "Out the door $30,500\nDown payment required.",
        "Out the door $30,500\nDown payment of $500 already deducted.",
        "Out the door $30,500.00 down.",
        "Out the door $30,500 down payment: $500.",
        "Out the door $30,500\nLess cash down $0.50",
        "Out the door $30,500\nLess cash down $0.00 if we finance it.",
        "Out the door $30,500\nLess cash down $0.00 plus your trade.",
    ],
)
def test_a_zero_or_a_label_does_not_erase_the_rest_of_a_qualification(line):
    source = BASE.replace("Out the door $30,500", line)
    for typed in [True, False]:
        assert row(source, typed=typed).rank is None


@pytest.mark.parametrize(
    "prefix", ["Deposit received", "Deposit paid", "Down payment received"]
)
def test_a_received_amount_requires_a_written_explanation_of_the_balance(prefix):
    source = note(prefix + " $500")
    r = row(source, typed=True)
    assert r.rank is None
    assert any(
        issue.topic == "deposit_basis" and prefix in issue.excerpts[0]
        for issue in r.issues
    )


@pytest.mark.parametrize(
    "credit,due,separator",
    [
        ("Deposit $500", "Balance due $30,000 at delivery.", "\n"),
        ("Deposit $500 received", "Balance due at delivery $30,000", "\n"),
        ("Down payment $500", "Amount due $30,000 at signing.", "\n"),
        ("Deposit $500", "Balance due $30,000", "  "),
        ("Deposit $500", "Balance due $30,000", " | "),
        ("Deposit $500", "balance due $30,000.", ", "),
        ("Deposit $500", "Amount due dealer $30,000", " | "),
        ("Deposit $500 received", "Amount due to the dealership $30,000.", ", "),
        ("Deposit $500 paid", "Balance due to seller $30,000", "  "),
        ("Deposit $500", "Total due today $30,000", " | "),
        ("Deposit $500", "Due at signing $30,000", ", "),
        ("Deposit $500", "$30,000 balance due at delivery.", "\n"),
        ("Deposit $500", "$30,000 remaining balance", "\n"),
        ("Deposit $500 paid", "Remaining balance $30,000", "\n"),
        ("Deposit $500", "Balance due on pickup $30,000", "\n"),
        ("Deposit $500", "Balance due $30,000 on pickup", "\n"),
        ("Deposit paid $500", "Balance due at delivery: $30,000.", "\n"),
    ],
)
def test_one_physical_row_or_a_label_after_the_balance_still_checks_the_pair(
    credit, due, separator
):
    correct = payments(credit, due, separator)
    changed = correct.replace("30,000", "30,400")
    for typed in (True, False):
        assert row(correct, typed=typed).rank == 1
        r = row(changed, typed=typed)
        assert r.rank is r.difference is None
        issue = next(i for i in r.issues if i.topic == "deposit_basis")
        assert (
            credit in issue.excerpts[0]
            and due.replace("30,000", "30,400") in issue.excerpts[1]
        )


@pytest.mark.parametrize(
    "note",
    [
        "Balance due $30,400 thanks.",
        "Balance due $30,400 per agreement.",
        "Cash due at delivery $30,400 to the store.",
        "The balance due will be $30,400.",
        "The amount due at delivery is $30,400.",
        "The amount due to the dealer will be $30,400.",
        "Your balance payable to seller is $30,400.",
        "The total amount due dealer is $30,400 after the deposit.",
        "Full payment due at signing $30,400.",
    ],
)
def test_a_demand_cannot_avoid_the_cross_check_because_it_sits_in_prose(note):
    for typed in [False, True]:
        r = row(payments("Deposit $500", note), typed=typed)
        assert r.rank is r.budget_remaining is None
        assert any(i.topic == "deposit_basis" for i in r.issues)


@pytest.mark.parametrize(
    "demand",
    [
        "Balance due at delivery $30,000 plus tax.",
        "Balance due at signing $30,000 excluding title.",
        "Balance due $30,000 at delivery before registration.",
        "$30,000 balance due at delivery plus tax.",
        "Amount due $30,000 plus our dealer fee.",
        "Cash due $30,000 + delivery.",
        "The balance due will be $30,000 plus our fee.",
        "Full payment due at pickup $30,000 does not include tax.",
        "Total due on pickup $30,000 plus inspection.",
        "Amount due dealer 30,000 plus tax.",
        "Total due today $30,000 plus tax.",
        "Due at delivery $30,000 plus our fee.",
        "$30,000 due at delivery excluding registration.",
        "$30,000 balance due to dealer before registration.",
        "Amount payable to dealership $30,000 excluding title.",
        "The amount due at delivery is $30,000, plus tax.",
    ],
)
def test_a_matching_balance_that_excludes_a_charge_is_not_a_cash_total(demand):
    for src in [
        payments("Deposit received $500", demand),
        note(demand.replace("30,000", "30,500")),
    ]:
        for typed in [False, True]:
            r = row(src, typed=typed)
            assert r.rank is r.budget_remaining is None
            assert any(
                i.code == "partial_total" and any("30," in e for e in i.excerpts)
                for i in r.issues
            )


@pytest.mark.parametrize(
    "demand",
    [
        "Balance due at delivery $30,000 includes tax.",
        "Balance due at signing $30,000 including title.",
        "The balance due will be $30,000 including our fee.",
        "Amount due $30,000. Taxes included above.",
        "Amount due $30,000. No extra fees.",
        "Your amount due to dealer $30,000\nNo additional fees.",
        "Amount due to seller $30,000. This includes registration.",
        "Amount due dealer $30,000 including tax.",
        "The total amount due dealer is $30,000 after the deposit.",
        "Amount due $30,000. Selling price excludes registration.",
        "Amount due $30,000. This price includes freight.",
        "Cash due $30,000 at delivery. No extra delivery charge.",
    ],
)
def test_a_clear_inclusion_does_not_create_an_extra_charge(demand):
    for typed in [False, True]:
        assert row(payments("Deposit received $500", demand), typed=typed).rank == 1


@pytest.mark.parametrize(
    "paid,due,expected",
    [
        ("500", "30,400", "30,000.00"),
        ("500.01", "29,999.98", "29,999.99"),
        ("500", "29,950", "30,000.00"),
        ("0", "30,490", "30,500.00"),
    ],
)
def test_the_buyer_sees_the_balance_if_the_recorded_payment_is_credited(
    paid, due, expected
):
    r = row(payments("Deposit received $" + paid, "Balance due $" + due))
    issue = next(i for i in r.issues if i.topic == "deposit_basis")
    assert "if " in issue.detail.lower() and "credit" in issue.detail.lower()
    assert all("$" + n in issue.detail for n in [paid, "30,500", due, expected])
    assert "$" not in issue.request and "difference" not in issue.request
    assert r.rank is r.calculated_total is r.written_lines is r.budget_remaining is None


def test_no_invented_balance_without_an_unambiguous_full_price():
    source = payments("Deposit $500", "Balance due $30,400")
    for text in [
        source.replace("Out the door $30,500\n", ""),
        source.replace("$30,500", "$31,000"),
        source + "\nOut the door $31,500",
        source.replace("$500", "$31,500"),
        source + "\nDeposit $100",
    ]:
        r = row(text, typed=True)
        issue = next(i for i in r.issues if i.topic == "deposit_basis")
        assert "$" not in issue.detail
        assert r.difference is r.rank is None
