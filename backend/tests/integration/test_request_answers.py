"""Answering the buyer's questions should clarify the price without erasing fine print."""

from datetime import date

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

SHEET = """Stock QT-17. VIN JM3KFBCM9V0123456. Registration ZIP 85004.
Selling price $28,320
Doc fee $225
Sales tax $1,770
Title and registration $185
Out the door $30,500
No required add-ons. """
CASH = "No dealer financing or trade-in required."
DENIAL = "It does not require dealer financing, a trade-in or special eligibility."
FIELD = "Dealer financing, trade-in or special eligibility required (yes or no): "
NEITHER = "Neither dealer financing nor a trade-in is required."
DAY = date(2026, 12, 31)


def comparison(source: str, *, typed: bool):
    # A buyer or model can miss the qualification while copying the numbers.
    # Both must be checked against the complete original on every comparison.
    first = read_local(SHEET + CASH if typed else source).quote
    first.source = source
    other = read_local(
        (SHEET + CASH)
        .replace("QT-17. VIN JM3KFBCM9V0123456.", "QT-22.")
        .replace("28,320", "28,820")
        .replace("30,500", "31,000")
    ).quote
    first.reviewed = other.reviewed = True
    request = CompareRequest(
        offers=[
            Offer(id="west", quote=first, reference="QT-17"),
            Offer(id="east", quote=other, reference="QT-22"),
        ],
        budget="31200",
        require_source=True,
    )
    return compare(
        CompareRequest.model_validate_json(request.model_dump_json()), today=DAY
    )


def accepted(text: str):
    for typed in (False, True):
        summary = comparison(text, typed=typed)
        first, second = summary.results
        assert summary.best_ids == ["west"], first.issues
        assert first.rank == 1 and second.rank == 2
        assert first.effective_terms == "cash"
        assert first.budget_remaining == 700


def held(text: str, code: str, evidence: str = ""):
    for typed in (False, True):
        summary = comparison(text, typed=typed)
        first, second = summary.results
        assert first.rank is first.budget_remaining is None
        assert summary.best_ids == ["east"] and second.rank == 1
        assert summary.savings is None
        issues = [issue for issue in first.issues if issue.code == code]
        assert issues, first.issues
        if evidence:
            assert any(
                evidence in excerpt and excerpt in text
                for issue in issues
                for excerpt in issue.excerpts
            ), issues


@pytest.mark.parametrize(
    "answer",
    [
        DENIAL,
        DENIAL.replace("does not", "doesn’t"),
        DENIAL.replace("trade-in or", "trade-in, or"),
        DENIAL.replace("dealer financing,", "dealer financing,\n"),
        "This price does not require a trade-in, dealer financing or special eligibility.",
        "No dealer financing, trade-in or special eligibility required.",
        "No financing, a trade, or special eligibility is necessary.",
        "Dealer financing, a trade and special eligibility aren't required.",
        "Dealer financing, trade-in and special eligibility are not required.",
        "Neither a trade nor dealer financing is needed.",
        NEITHER,
        CASH + " No special eligibility.",
        "No special eligibility required. " + CASH,
        CASH + " No special eligibility is needed.",
        CASH + " Special eligibility is not required.",
        FIELD + "No",
        FIELD + "no.\nValid through January 8, 2027.",
        FIELD.replace(" or ", " or\n", 1) + "NO!",
        "Financing/trade required: no",
        "Dealer financing required? No. Trade-in required? No. Special eligibility required? No.",
        "Dealer financing required: No\nTrade-in required: No\nSpecial eligibility: No",
        "You don't need to finance with us or have a trade to get that price.",
        "This price is not tied to financing with us, a trade-in or any special program.",
        "Doesn’t matter if you finance or have a trade, same price.",
        "Financing with us is not needed, trade-in also not.",
    ],
)
def test_clear_answers_can_supply_cash_terms(answer):
    text = SHEET + answer
    quote = read_local(text).quote
    assert quote.terms == "cash"
    assert not quote.reviewed
    accepted(text)


@pytest.mark.parametrize(
    "answer",
    [
        "No special eligibility required.",
        "No trade-in required.",
        "No dealer financing required.",
    ],
)
def test_one_denial_does_not_supply_every_cash_condition(answer):
    quote = read_local(SHEET + answer).quote
    assert quote.terms == "unknown"
    assert comparison(quote.source, typed=False).results[0].rank is None


@pytest.mark.parametrize(
    "answer", [CASH, DENIAL, NEITHER, FIELD + "No.", CASH + " No special eligibility."]
)
@pytest.mark.parametrize(
    "restriction",
    [
        "Yes, dealer financing is required.",
        "A trade-in is required.",
        "Only available to members.",
        "Price includes a military rebate.",
        "Dealer financing: Yes.",
        "Trade-in: Yes.",
        "Special eligibility: Yes.",
        "This price requires a special program.",
        "Your order must include window tint. Required add-ons: window tint.",
        "Cash customers pay $250 more.",
        "You must finance through us.",
    ],
)
def test_an_answer_never_masks_an_independent_restriction(answer, restriction):
    code = "addons" if "window tint" in restriction else "conditional"
    held(SHEET + answer + "\n\n" + restriction, code, restriction.split(". ")[-1])


@pytest.mark.parametrize(
    "restriction",
    [
        FIELD + "Yes.",
        FIELD + "Kind of. See below.",
        FIELD + "No, unless you pay cash.",
        FIELD + "No, except with outside financing.",
        FIELD + "No?",
        FIELD + "No\nexcept for members.",
        "No special eligibility is required unless you pay cash.",
        "No special eligibility?\nWe can't promise that.",
        "No special eligibility is required for the advertised price only.",
        "We cannot say it does not require dealer financing, a trade-in or special eligibility.",
        "Not true: " + DENIAL,
        "This offer isn't available without dealer financing, a trade-in or special eligibility.",
        "Neither a trade nor financing is required unless you pay cash. Military only.",
        "Trade-in or dealer financing is required.",
        "Either dealer financing or a trade-in is required.",
        "Dealer financing required? Yes. Trade-in required? No.",
    ],
)
def test_partial_or_ambiguous_answers_do_not_erase_restrictions(restriction):
    held(SHEET + CASH + "\n" + restriction, "conditional")


@pytest.mark.parametrize(
    "field",
    [
        "Dealer financing: Yes.",
        "Financing: yes",
        "Dealer financing: Yes or no?",
        "Dealer financing: Yes if you want it.",
        "Dealer financing: Yes, call to discuss.",
    ],
)
def test_a_yes_without_a_clear_loan_requirement_is_not_a_loan_price(field):
    for typed in (True, False):
        row = comparison(SHEET + CASH + "\n" + field, typed=typed).results[0]
        assert row.rank is row.finance_price is row.budget_remaining is None
        assert not row.finance_review


@pytest.mark.parametrize(
    "extra",
    ["(plus tax)", "unless you pay cash", "except for some buyers", "if you qualify"],
)
def test_denial_does_not_end_before_a_wrapped_qualifier(extra):
    held(SHEET + CASH + "\n" + FIELD + "No\n" + extra, "conditional")


NO_PRODUCTS = SHEET.removesuffix("No required add-ons. ")


@pytest.mark.parametrize(
    "answer",
    [
        "Required add-ons: none",
        "Required add ons: None.",
        "Required addons: none required.",
        "- Required add-ons: no",
        "Required add-ons: NONE!",
        "Mandatory dealer add-ons: none required",
        "Required dealer-installed accessories: None.",
        "Required add-ons = none",
        "Required add-ons - none",
        "Required products: none",
        "Required packages: none",
    ],
)
def test_explicit_empty_required_product_row(answer):
    text = NO_PRODUCTS + answer + "\n" + CASH
    assert read_local(text).quote.addons == "none"
    accepted(text)


@pytest.mark.parametrize(
    "answer",
    [
        "Required add-ons: window tint.",
        "Required products: window tint.",
        "Required packages: appearance.",
        "Mandatory dealer-installed products: vinyl guard.",
        "Required add-ons: none.\nRequired products: rust guard.",
        "Required add-ons: none, except for tint.",
        "Required add-ons: none\nexcept paint protection.",
        "Required add-ons: none\nplus the appearance package.",
        "Required add-ons: none unless financing outside.",
        "Required add-ons: none if you buy a warranty.",
        "Required add-ons: none with dealer financing.",
        "Required add-ons: none?",
        "Required add-ons: no? Call me first.",
        "Required add-ons: none available separately.",
        "Required add-ons: none\nRequired add-ons: window tint.",
        "Required add-ons: none.\n\nTo get this price you must buy the protection package.",
        "Required add-ons: no more than $700.",
        "Not true: Required add-ons: none.",
    ],
)
def test_a_qualified_or_disputed_answer_is_not_an_empty_product_list(answer):
    held(NO_PRODUCTS + answer + "\n" + CASH, "addons")


def test_terse_answers_name_the_open_question_instead_of_asserting_eligibility():
    for field, clue in [("Dealer financing", "financing"), ("Trade-in", "trade-in")]:
        text = SHEET + DENIAL + "\n" + field + ": Yes."
        first = comparison(text, typed=True).results[0]
        issue = next(i for i in first.issues if i.code == "conditional")
        assert clue in issue.detail and "whether" in issue.detail
        assert clue in issue.request and "cash" in issue.request
        assert any(field + ": Yes" in line for line in issue.excerpts)


@pytest.mark.parametrize(
    "answer",
    [
        "You don't need to finance with us, have a trade-in or be part of any special program to get it.",
        "It is a cash price, so you do not need to finance through us, bring a trade or belong to any special program.",
        "You do not need to finance with us or trade in a car for it, and there is no special program you would have to qualify for.",
        "You don't have to finance through us, trade in your car, or qualify for a special program to get this price.",
        "You don't need to finance through us or bring a trade.",
        CASH + " It is not a special program. Everyone can get the same price.",
        CASH + " There is no special program to qualify for.",
        CASH + " No special program required.",
        CASH + " No special program discounts included.",
    ],
)
def test_ordinary_cash_replies_denying_program_participation(answer):
    accepted(SHEET + answer)


@pytest.mark.parametrize(
    "restriction",
    [
        "You don't need to finance with us, but do need to belong to a special program.",
        "There is no special program to qualify for except our member bonus.",
        "It is not a special program unless you pay cash.",
        "You must qualify for a special program to get this price.",
        "You do not need to finance through us or bring a trade. You must qualify for a special program.",
        "You don't need to finance with us, have a trade-in or be part of any special program if you buy the service contract.",
        "No special program discounts included except for the loyalty rebate.",
        "All customers are eligible for these special programs subject to approval.",
    ],
)
def test_qualifications_alongside_a_program_denial(restriction):
    held(SHEET + CASH + "\n" + restriction, "conditional")


@pytest.mark.parametrize(
    ("first_line", "code"),
    [
        (DENIAL, "conditional"),
        (NEITHER, "conditional"),
        (FIELD + "No.", "conditional"),
        ("No special eligibility required.", "conditional"),
        ("Financing/trade required: No.", "conditional"),
        (
            "You don't need to finance with us or have a trade to get that price.",
            "conditional",
        ),
        ("Required add-ons: none.", "addons"),
    ],
)
@pytest.mark.parametrize(
    "caveat",
    [
        "\n**unless you pay cash.",
        "\r\n• Except for members.",
        "\n- subject to a third-party inspection.",
        "\n*If you buy the warranty.",
        " if you buy the warranty.",
        "\n  (only on approved terms)",
    ],
)
def test_wrapped_exceptions_survive_the_answer(first_line, code, caveat):
    text = SHEET + CASH + "\n" + first_line.removesuffix(".") + caveat
    held(text, code)
    assert comparison(text, typed=True).results[0].finance_price is None


@pytest.mark.parametrize(
    "after", ["if you pay cash", "unless you have a trade", "if you buy the warranty"]
)
def test_conditions_overrule_a_longer_denial_in_the_same_sentence(after):
    text = (
        SHEET
        + CASH
        + "\nYou don't need to finance with us or have a trade to get that price "
        + after
        + "."
    )
    held(text, "conditional")


@pytest.mark.parametrize(
    ("denial", "suffix", "code"),
    [
        (FIELD + "No", "**unless you pay cash.", "conditional"),
        (DENIAL[:-1], "*If you buy a warranty.", "conditional"),
        ("Required add-ons: none", "except window tint.", "addons"),
        ("Required products: None", "• Except for the security package.", "addons"),
        (
            "No special eligibility required",
            "only when you finance through us.",
            "conditional",
        ),
    ],
)
def test_an_exception_is_part_of_the_citation(denial, suffix, code):
    text = SHEET + CASH + "\n" + denial + "\n" + suffix
    row = comparison(text, typed=True).results[0]
    issue = next(i for i in row.issues if i.code == code)
    assert any(denial + "\n" + suffix in excerpt for excerpt in issue.excerpts)
    assert issue.detail != "This price depends on special eligibility."


def test_a_field_plus_loan_explanation_does_not_claim_two_lenders():
    text = (
        SHEET
        + "Dealer financing: yes, this price is for customers who finance with us."
    )
    first = comparison(text, typed=True).results[0]
    assert first.rank is first.budget_remaining is None
    issue = next(i for i in first.issues if i.code == "conditional")
    assert "financing" in issue.detail
    assert "unspecified lender" not in issue.detail


@pytest.mark.parametrize(
    "separator", ["\n" + " " * 125, "\r\n" + "\t" * 150, " " * 350]
)
@pytest.mark.parametrize("answer", [DENIAL[:-1], "Required add-ons: none"])
def test_a_wide_column_or_long_indentation_cannot_hide_an_exception(separator, answer):
    text = SHEET + CASH + "\n" + answer + separator + "**unless you pay cash."
    row = comparison(text, typed=True).results[0]
    assert row.rank is row.finance_price is None
    assert any(
        "unless you pay cash" in e for issue in row.issues for e in issue.excerpts
    )
    assert all(e in text for issue in row.issues for e in issue.excerpts)


@pytest.mark.parametrize(
    "invitation",
    [
        "If you'd like to see it, let me know.",
        "If you would like to see it in person, let me know what day is good for you and I will have it warmed up and waiting by the door.",
        "If you'd like a test drive, let me know what time works for you!",
        "If you would like to go ahead, simply answer this e-mail and I will set the car aside and have the papers ready when you arrive.",
        "If you have any questions, please let me know.",
    ],
)
def test_an_independent_invitation_does_not_qualify_the_answer(invitation):
    for answer in (DENIAL, FIELD + "No."):
        accepted(SHEET + answer + "\n\n" + invitation)


@pytest.mark.parametrize(
    "caveat",
    [
        "If you pay cash, please let me know.",
        "If you would like to see it in person, you need to trade in a car.",
        "If you'd like a test drive, let me know if you qualify.",
        "If you have any questions, please let me know. Dealer financing: Yes.",
        "If you have questions, let me know. Unless you pay cash.",
        "If you have questions, let me know. **If you qualify.",
        "If you would like to see it, let me know and buy the warranty.",
        "If you have any questions, please let me know unless you need a loan.",
    ],
)
def test_an_invitation_cannot_mask_a_condition(caveat):
    held(SHEET + CASH + "\n" + DENIAL + "\n\n" + caveat, "conditional")


ASK_THREE = "Does it require dealer financing, a trade-in or special eligibility?"
CHECK_BACK = (
    "If I left something out please let me know and I will answer by email, "
    "no need to call."
)


@pytest.mark.parametrize(
    "negative", ["No to all three.", "No to all 3!", "NO TO ALL THREE"]
)
@pytest.mark.parametrize(
    "prompt", [ASK_THREE, FIELD, ASK_THREE.replace("it", "this price", 1)]
)
def test_one_negative_answer_refers_to_all_three_named_conditions(prompt, negative):
    accepted(SHEET + prompt + "\n" + negative)


@pytest.mark.parametrize(
    "last",
    [
        CHECK_BACK,
        "If I missed anything, please let me know.",
        "If you have questions, let me know.",
    ],
)
def test_complete_offer_to_answer_questions_after_no_to_all_three(last):
    accepted(SHEET + ASK_THREE + "\r\nNo to all three.\r\n\r\n" + last)


@pytest.mark.parametrize(
    "answer",
    [
        "Yes to all three.",
        "No to the first two.",
        "No to all three?",
        "No to all three except financing.",
        "No to all 3, if you qualify.",
        "No to all three.\nExcept for our credit union.",
        "No to all three.\nIf I left something out, please let me know if you qualify.",
        "No to all three.\n" + CHECK_BACK + "\nUnless you pay cash.",
        "No to all three. You have to finance with us.",
        "No to all 3. Requires a trade-in.",
        "No to all three. Requires loyalty eligibility.",
    ],
)
def test_partial_and_qualified_denials_are_not_cash_clearance(answer):
    held(SHEET + ASK_THREE + "\n" + answer, "conditional")


def test_the_same_three_conditions_in_a_later_buyer_request_are_not_dealer_terms():
    text = SHEET + CASH + "\nBuyer: " + ASK_THREE + "\nNo to all three."
    for typed in (False, True):
        result = comparison(text, typed=typed)
        assert result.best_ids == ["east"]
        assert result.results[0].rank is result.results[0].finance_price is None


@pytest.mark.parametrize("reverse", [True, False])
@pytest.mark.parametrize(
    "requirement",
    [
        "To get this price you have to use our bank.",
        "You’ll have to use our lender.",
        "You need to use our preferred credit union.",
        "You must use one of our banks.",
        "You will need to use one of our lenders.",
        "You have to go through our finance department.",
        "This price is only for graduates.",
        "Recent graduates only.",
    ],
)
def test_a_list_denial_cannot_cancel_a_purchase_requirement(requirement, reverse):
    terms = [ASK_THREE + "\nNo to all three.", requirement]
    if reverse:
        terms.reverse()
    text = SHEET + "\n".join(terms)
    held(text, "conditional", requirement)
    for typed in (False, True):
        assert comparison(text, typed=typed).results[0].finance_price is None


@pytest.mark.parametrize(
    "note",
    [
        "You don’t have to use our bank.",
        "You do not need to use one of our lenders.",
        "No need to use our preferred lender.",
        "You won't have to use our bank.",
        "You can use our credit union.",
        "You don't have to go through our finance department.",
        "We have a brochure for graduates.",
        "Actually, yes, we’re open on Sunday.",
    ],
)
def test_a_denied_or_optional_loan_does_not_invalidate_a_complete_answer(note):
    accepted(SHEET + ASK_THREE + "\nNo to all three. " + note)


@pytest.mark.parametrize(
    "correction",
    [
        "Correction, yes to the first one.",
        "Actually, yes.",
        "Sorry, yes to financing.",
        "Correction: you do.",
        "I meant yes.",
        "But you need a loan for that price.",
    ],
)
def test_a_correction_invalidates_a_denial_even_without_a_second_question(correction):
    held(SHEET + ASK_THREE + "\nNo to all three.\n" + correction, "conditional")


@pytest.mark.parametrize(
    "label",
    [
        "Our price last week:",
        "Our offer yesterday",
        "The quote last month:",
        "Our offer from last week:",
    ],
)
@pytest.mark.parametrize("heading", [True, False])
def test_a_past_heading_cannot_supply_an_answer_about_todays_eligibility(
    label, heading
):
    answer = ASK_THREE + "\nNo to all three."
    if heading:
        text = label + "\n" + SHEET + answer
    else:
        text = SHEET + "\n" + label + "\n" + answer
    held(text, "history", label)
