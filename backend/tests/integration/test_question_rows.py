"""Amounts on their own rows in a dealer's written answers (#75, #74)."""

import pytest

from app.services.quote_text import read_local
from tests.integration.test_repeated_questions import COSTS, withheld
from tests.integration.test_request_answers import CASH, SHEET, accepted, comparison

FORM = """Here are our answers for stock QT-17.
VIN JM3KFBCM9V0123456.

What is the selling price?
$28,320.00

What are the dealer fees?
$225.00

No required add-ons.

How much is the sales tax?
$1,770.00

Title and registration?
$185.00

What is the cash out-the-door price for registration in 85004?
$30,500.00

Does it require dealer financing, a trade-in or special eligibility?
No to all three."""
TOTAL = "What is the cash out-the-door price for registration in 85004?"
ROWS = {
    "Selling price": "What is the selling price?",
    "Dealer fees": "What are the dealer fees?",
    "Sales tax": "How much is the sales tax?",
    "Title and registration": "Title and registration?",
    "Cash out-the-door total": TOTAL,
}


@pytest.mark.parametrize(
    "text",
    [
        FORM,
        FORM.replace("85004", "06103"),
        FORM.replace("price for registration in 85004", "total"),
        FORM.replace("$225.00", "$225.00, this is our documentation fee."),
        FORM.replace(
            "$225.00", "$225.00, our processing fee (also called a conveyance fee)."
        ),
        FORM.replace(
            "$225.00",
            "$225.00, this is our documentation fee (you may know it as the conveyance fee).",
        ),
        FORM.replace("\n", "\r\n").replace("?\r\n$", "?  \r\n  $"),
        FORM.replace("How much is the sales tax?", "What is the sales tax?"),
        FORM.replace("Title and registration?", "How much are title and registration?"),
        FORM.replace("What is the selling price?", "HOW MUCH IS THE SELLING PRICE?"),
        FORM.replace("What are the dealer fees?\n$225.00", "Doc fee $225"),
        FORM.replace("$30,500.00", "$30500."),
    ],
)
def test_each_figure_comes_from_the_answer_below_its_question(text):
    draft = read_local(text)
    assert draft.quote.claimed_otd == 30500
    assert draft.quote.selling_price == 28320
    assert [c.amount for c in draft.quote.charges] == [225, 1770, 185]
    accepted(text)
    result = comparison(text, typed=False).results[0]
    positions = result.evidence_locations
    assert set(positions) == set(result.evidence)
    fields = ("selling_price", "charges.0", "charges.1", "charges.2", "claimed_otd")
    for field, amount in zip(fields, COSTS.values(), strict=True):
        location = positions[field]
        assert location.labeled
        printed = (
            amount if amount in text else amount.replace(",", "").removesuffix(".00")
        )
        assert location.start == text.index(printed)
        assert result.evidence[field] == printed


@pytest.mark.parametrize("key", list(COSTS))
@pytest.mark.parametrize(
    "change",
    ["empty", "counter", "spaced", "quoted", "unknown", "question", "amount", "old"],
)
def test_do_not_invent_a_pair_or_relabel_a_number_when_the_buyer_retypes_it(
    key, change
):
    heading = ROWS[key]
    value = COSTS[key]
    old = heading + "\n" + value
    changed = {
        "empty": heading,
        "counter": "Can you do " + value + "?",
        "spaced": heading + "\n\n" + value,
        "quoted": "> " + heading + "\n> " + value,
        "unknown": heading + "\n" + value + " maybe.",
        "question": old + "?",
        "amount": heading + "\n" + value[1:],
        "old": heading + "\nPrevious offer:\n" + value,
    }[change]
    withheld(FORM.replace(old, changed))


@pytest.mark.parametrize(
    "extra",
    [
        "Only with dealer financing.",
        "Price requires a trade-in.",
        "This price excludes all taxes.",
        "The selling price changed to $28,900.",
        "The vehicle is no longer available.",
        "What is the selling price?\n$28,000.00",
        "What are the dealer fees?\n$500.00",
        "Price reduced to $30,000 out the door.",
        "Required GPS $500.",
    ],
)
def test_a_filled_form_cannot_cancel_a_change_or_condition(extra):
    withheld(FORM + "\n\n" + extra)


@pytest.mark.parametrize(
    "heading",
    [
        "Buyer:",
        "Previous offer:",
        "Example only:",
        "Your counteroffer:",
        "Would you accept these numbers?",
        "Here are my targets:",
    ],
)
def test_buyer_or_example_answers_cannot_establish_dealer_terms(heading):
    withheld(heading + "\n" + FORM)


@pytest.mark.parametrize(
    "lead",
    [
        "",
        "Could you confirm these prices for stock QT-17?",
        "I have a few questions about stock QT-17.",
        "Price breakdown requested for stock QT-17.",
    ],
)
def test_unanswered_lists_of_questions_are_not_forms(lead):
    source = FORM.replace("Here are our answers for stock QT-17.", lead).lstrip()
    withheld(source)


def test_no_question_can_relabel_some_other_charge():
    for note in [
        "my trade allowance",
        "monthly payment",
        "refundable deposit",
        "price reduction",
    ]:
        withheld(FORM.replace("$225.00", "$225.00, this is our " + note + "."))


def test_a_lone_question_still_is_not_a_price():
    withheld((SHEET + CASH).replace("Selling price $", "What is the selling price?\n$"))
    withheld((SHEET + CASH).replace("Out the door $", TOTAL + "\n$"))


PRODUCT_QUESTION = "Are there required add-ons?"
ANSWERED = FORM.replace("No required add-ons.", PRODUCT_QUESTION + "\nNo, none.")


@pytest.mark.parametrize(
    "answer",
    ["No, none.", "None.", "None required.", "No.", "NO, NONE.", "No, none.\r\n"],
)
def test_the_explicit_product_answer_closes_only_the_product_question(answer):
    source = ANSWERED.replace("No, none.", answer)
    accepted(source)
    assert read_local(source).quote.addons == "none"
    withheld(source.replace("No to all three.", "Yes, all three."))


@pytest.mark.parametrize(
    "answer",
    [
        "",
        "No?",
        "No, none?",
        "Yes.",
        "> No, none.",
        "No, none for repeat customers.",
        "No, none.\nExcept for window tint.",
        "No, none.\n\nUnless you pay cash.",
        "No, none.\nBut GPS is mandatory.",
        "No, none.\nCorrection. Yes, tint is required.",
        "No, none.\n+ $200 at delivery.",
        "No, none.\nWindow tint $495 is required.",
    ],
)
def test_questions_uncertainty_exceptions_and_later_required_costs_win(answer):
    withheld(ANSWERED.replace("No, none.", answer))


def test_one_missed_prose_fee_is_never_a_false_amount_due():
    source = ANSWERED.replace("$225.00", "$175.00").replace(
        "Title and registration?\n$185.00",
        "Title is $40. Registration and plates are $145. "
        "There is also a tire and battery fee of $50.00, already in the total.",
    )
    result = comparison(source, typed=False).results[0]
    assert result.rank is result.difference is None
    assert result.written_lines is None
    assert any("$50.00" in line for issue in result.issues for line in issue.excerpts)
    assert not any(issue.code == "addons" for issue in result.issues)
