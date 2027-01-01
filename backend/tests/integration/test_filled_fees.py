"""Explanations under a fee heading do not add a missing charge."""

import pytest

from app.services.quote_text import read_local
from tests.integration.test_inbox_citations import check
from tests.integration.test_worksheet_totals import BASE, checked

DOC = "Doc fee $225"
TITLE = "Title and registration $185"
TAX = "Sales tax $1,770"
ITEMIZED = BASE.replace(DOC, "Doc fee $175\nDealer fee $50").replace(
    TITLE, "Title $40\nRegistration and plates $145"
)
FILLED = (
    BASE.replace(
        DOC,
        "Dealer fees:\n$175.00 (doc fee, covers the contract and DMV paperwork)\n"
        "$50 (tire and battery fee, recycling)",
    )
    .replace(TAX, "Sales tax:\n$1,770.00 (your rate in 85004)")
    .replace(
        TITLE, "Title and registration:\nTitle is $40. Registration and plates is $145."
    )
)


@pytest.mark.parametrize("eol", ["\n", "\r\n"])
@pytest.mark.parametrize("verb", ["is", "are"])
def test_keep_each_amount_and_its_exact_location_without_charging_for_a_heading(
    eol, verb
):
    text = FILLED.replace("\n", eol).replace("plates is", "plates " + verb)
    draft = read_local(text)
    assert draft.quote.source == text
    assert [(c.kind, c.amount) for c in draft.quote.charges] == [
        ("dealer", 175),
        ("dealer", 50),
        ("government", 1770),
        ("government", 40),
        ("government", 145),
    ]
    assert "tire" in draft.quote.charges[1].name.casefold()
    for typed in (None, ITEMIZED):
        result = checked(text, typed=typed)
        assert result.rank == 1 and result.budget_remaining == 500, result.issues
        for index, token in enumerate(["$175.00", "$50", "$1,770.00", "$40", "$145"]):
            key = f"charges.{index}"
            location = result.evidence_locations[key]
            assert location.labeled and location.start == text.index(token)
            assert result.evidence[key] == token
            assert draft.evidence[key] in text and token in draft.evidence[key]


@pytest.mark.parametrize(
    "row,answer",
    [
        (DOC, "Dealer fees:\nOnly $225, documentation fee"),
        (DOC, "Dealer fees:\n $225.00 for the documents"),
        (DOC, "DEALER FEES: \n225.00 [Doc fee, same for every customer]"),
        (DOC, "Dealer fees:\n$225 (processing fee)"),
        (TAX, "Sales tax:\n$1,770 (goes to the state not us)"),
        (TAX, "Sales tax:\n$1,770.00 (state rate)"),
        (TITLE, "Title and registration:\n$185 (that's DMV, not us)"),
        (
            TITLE,
            "Title and registration:\n185.00 [DMV charges this, we just collect it]",
        ),
    ],
)
def test_note_on_the_amount_stays_attached_to_the_same_item(row, answer):
    text = BASE.replace(row, answer)
    for typed in (None, BASE):
        result = checked(text, typed=typed)
        assert result.rank == 1 and result.calculated_total == 30500, result.issues
        gap = checked(
            text.replace("30,500", "30,575"),
            typed=typed and typed.replace("30,500", "30,575"),
        )
        assert gap.rank is None and gap.difference == -75


@pytest.mark.parametrize(
    "heading,answer",
    [
        ("Dealer fees", "Only $225, doc fee if financed"),
        ("Dealer fees", "Only $225,, doc fee"),
        ("Dealer fees", "Only $22,5 (doc fee)"),
        ("Dealer fees", "$2,25.00 [doc fee]"),
        ("Dealer fees", "$225 (credit for trade)"),
        ("Dealer fees", "225 (doc fee)"),
        ("Dealer fees", "$225 (sales tax)"),
        ("Dealer fees", "$225 [doc fee and wheel locks]"),
        ("Dealer fees", "$225 (optional shop supplies)"),
        ("Dealer fees", "$225 (processing fee) + delivery"),
        ("Dealer fees", "-$225 (processing fee)"),
        ("Dealer fees", "$225 (doc fee) $45 (registration)"),
        ("Dealer fees", "Subtotal $225.00"),
        ("Dealer fees", "\nOnly $225.00, doc fee"),
        ("Dealer fees", "VIN 1A2BCD34EFG567890"),
        ("Sales tax", "85004 (your rate in 85004)"),
        ("Sales tax", "2027 (state rate)"),
        ("Sales tax", "6.25% (state rate)"),
        ("Sales tax", "$1770 (doc fee)"),
        ("Title and registration", "$185 (tax)"),
        ("Title and registration", "Title is $185."),
        ("Title and registration", "Title is $50. Doc fee is $135."),
    ],
)
def test_a_different_or_uncertain_number_cannot_fill_the_field(heading, answer):
    original = {"Dealer fees": DOC, "Sales tax": TAX, "Title and registration": TITLE}
    source = BASE.replace(original[heading], f"{heading}:\n{answer}")
    for typed in (None, BASE):
        result = checked(source, typed=typed)
        assert result.rank is result.budget_remaining is result.difference is None
        assert any(i.code == "unpriced_line" for i in result.issues), result.issues


@pytest.mark.parametrize(
    "source,typed",
    [
        (FILLED, ITEMIZED.replace("Dealer fee $50\n", "")),
        (FILLED, ITEMIZED.replace("Registration and plates $145", "Doc fee $145")),
        (FILLED.replace("$145", "$40"), ITEMIZED),
        (FILLED + "\nTitle and registration:", ITEMIZED),
        (FILLED + "\nDealer fees:", ITEMIZED),
        (FILLED + "\nDealer fees:\n$175 (doc fee)", ITEMIZED),
        (FILLED + "\nDealer fees:\n$185 (doc fee)", ITEMIZED),
    ],
)
def test_the_review_needs_the_exact_charges_for_this_heading(source, typed):
    result = checked(source, typed=typed)
    assert result.rank is result.budget_remaining is result.difference is None
    assert any(i.code == "unpriced_line" for i in result.issues), result.issues


@pytest.mark.parametrize(
    "change",
    [
        "Includes your $2,000 down payment.",
        "Delivery is extra.",
        "Only if you finance with us.",
        "Title fee not included.",
        "Another $50 tire surcharge applies.",
        "Required wheel locks $125.",
    ],
)
def test_a_filled_heading_does_not_override_the_rest_of_the_letter(change):
    for typed in (None, ITEMIZED):
        result = checked(FILLED + "\n" + change, typed=typed)
        assert result.rank is result.budget_remaining is None


@pytest.mark.parametrize(
    "swap",
    [
        ("Sales tax", "Title"),
        ("Title", "Registration"),
        ("Documentation fee", "Tire fee"),
    ],
)
def test_correct_category_with_the_wrong_label_still_needs_correction(swap):
    quote = read_local(FILLED).quote
    assert [c.amount for c in quote.charges] == [175, 50, 1770, 40, 145]
    names = ["Documentation fee", "Tire fee", "Sales tax", "Title", "Registration"]
    left, right = [names.index(key) for key in swap]
    names[left], names[right] = names[right], names[left]
    for line, name in zip(quote.charges, names, strict=True):
        line.name = name
    result = check(quote)
    assert result.rank is None and result.difference is None
    assert any(i.code == "charge_label" for i in result.issues)
