"""The two messages describe payment options, never competing vehicles."""

from datetime import date
from decimal import Decimal

import pytest
from pydantic import ValidationError

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

TODAY = date(2026, 12, 28)
PINE = (
    "P812 blue Civic Sport $25,920 + film $399 + doc $699 + estimated tax $811 "
    "+ title/tag $137 = $27,966 out the door. No other fees. Outside financing OK. Through Friday at 5."
)
MANAGER = (
    "New manager offer on P812: $27,554 OTD, only if you finance with us at 7.9% for 60 months. "
    "Original $27,966 still stands with your bank."
)
BANK = (
    "Stock P812. Selling price $25,920. Doc fee $699. Tax, title and registration $1,347. "
    "No required add-ons. No trade or financing required. Cash OTD $27,966."
)
DEALER = (
    "Stock P812. Selling price $25,508. Doc fee $699. Tax, title and registration $1,347. "
    "No required add-ons. OTD $27,554. Dealer financing required."
)
VIN = "1HGCM82633A004352"


def pair(outside=PINE, dealer=MANAGER, reviewed=False, reference="P812"):
    quote = read_local(outside).quote
    option = read_local(dealer).quote
    quote.reviewed = option.reviewed = reviewed
    return Offer(id="pine", reference=reference, quote=quote, dealer_option=option)


def check(offer):
    return compare(CompareRequest(offers=[offer], budget="28000"), today=TODAY)


def test_pine_can_illustrate_a_loan_without_either_price_becoming_decision_ready():
    result = check(pair())
    (row,) = result.results
    choices = row.lender_comparison
    assert choices.reason is None
    assert choices.outside_price == Decimal(27966)
    assert choices.dealer_price == Decimal(27554)
    assert {issue.topic for issue in row.issues} >= {"tax", "film"}
    assert "price" in {issue.code for issue in choices.dealer_issues}
    assert "conditional" in {issue.code for issue in choices.dealer_issues}
    for issue in choices.dealer_issues:
        assert all(fragment in MANAGER for fragment in issue.excerpts)
    assert row.rank is row.finance_price is row.budget_remaining is None
    assert not row.finance_review and not result.best_ids and result.savings is None
    assert row.status == "incomplete"
    assert "27554" not in str(row.evidence)


def test_reviewed_cash_and_dealer_credit_keep_their_own_dates_and_only_one_cash_rank():
    car = pair(BANK, DEALER, True)
    car.quote.expires_on = date(2027, 1, 4)
    car.dealer_option.expires_on = date(2026, 12, 30)
    before = check(Offer(id="pine", reference="P812", quote=car.quote))
    after = check(car)
    (row,) = after.results
    assert row.model_copy(update={"lender_comparison": None}) == before.results[0]
    assert row.rank == 1 and row.budget_remaining == Decimal(34)
    assert row.valid_through == date(2027, 1, 4)
    assert row.finance_price is None and not row.finance_review
    assert row.lender_comparison.dealer_valid_through == date(2026, 12, 30)
    assert row.lender_comparison.dealer_price == Decimal(27554)
    assert [issue.code for issue in row.lender_comparison.dealer_issues] == [
        "conditional"
    ]
    assert after.best_ids == ["pine"] and after.savings is None
    later = compare(CompareRequest(offers=[car]), today=date(2026, 12, 31))
    assert later.best_ids == ["pine"]
    assert later.results[0].lender_comparison.reason == "expiry"
    assert later.results[0].lender_comparison.dealer_price is None


@pytest.mark.parametrize("field", ["quote", "dealer_option"])
@pytest.mark.parametrize(
    "addition,reason",
    [
        ("The price is after your $500 deposit.", "costs"),
        ("This is after your trade equity.", "costs"),
        ("Plus tax at delivery.", "costs"),
        ("Registration is extra.", "costs"),
        ("Freight is excluded.", "costs"),
        ("Balance due at delivery $31,000.", "source"),
        ("Theft recovery 795 (required)", "costs"),
        ("The total should read 30,995.", "source"),
        ("Requires proof of loyalty.", "terms"),
        ("This price is only for financed deals.", "terms"),
        ("Valid through 2026-11-01.", "expiry"),
        ("Stock #Q921.", "identity"),
        (
            "The earlier message follows.\nFrom: Store <dealer@example.test>\nYour price was $31,000.",
            "scope",
        ),
        ("The price is in Canadian dollars.", "scope"),
        ("P812 went to another customer.", "scope"),
        ("Another customer bought P812.", "scope"),
        ("The car is on hold for someone else.", "scope"),
    ],
)
def test_one_unsuitable_price_stops_both_loan_estimates(field, addition, reason):
    car = pair()
    part = getattr(car, field)
    part.source += "\n" + addition
    (row,) = check(car).results
    comparison = row.lender_comparison
    assert comparison.reason == reason
    assert comparison.outside_price is comparison.dealer_price is None
    assert row.rank is row.finance_price is row.budget_remaining is None


def test_only_a_labeled_current_total_or_explicit_manual_review_can_be_transferred():
    car = pair(BANK, DEALER)
    car.dealer_option.source = "The $27,554 was the asking price. Other charges apply."
    assert check(car).results[0].lender_comparison.reason in {"source", "costs"}
    car.dealer_option.source = ""
    assert check(car).results[0].lender_comparison.reason == "source"
    car.dealer_option.reviewed = True
    assert check(car).results[0].lender_comparison.dealer_price == Decimal(27554)
    car.quote.claimed_otd = Decimal(28400)
    assert check(car).results[0].lender_comparison.reason in {"math", "source"}
    car.quote.source = ""
    car.quote.reviewed = True
    assert check(car).results[0].lender_comparison.reason == "math"


def test_dont_apply_the_financing_price_to_the_buyers_bank_even_if_the_fields_were_reversed():
    car = pair(DEALER, BANK, True)
    row = check(car).results[0]
    assert row.lender_comparison.reason == "terms"
    assert row.rank is None
    car = pair(BANK, DEALER + " You must keep the loan for six months.", True)
    assert check(car).results[0].lender_comparison.reason == "terms"


def test_identity_checks_apply_across_both_sources_even_without_a_listing_number():
    car = pair(BANK, DEALER.replace("P812", "Q912"), True, reference="")
    assert check(car).results[0].lender_comparison.reason == "identity"
    car = pair(BANK + " VIN: " + VIN, DEALER + " VIN: 1G1JC5244R7252367", True)
    assert check(car).results[0].lender_comparison.reason == "identity"


def test_an_alternate_vin_cannot_hide_a_duplicate_and_a_pair_has_no_rank_of_its_own():
    first = pair(BANK, DEALER + " VIN: " + VIN, True)
    second = Offer(id="other", quote=first.quote.model_copy(deep=True))
    second.quote.source += " VIN: " + VIN
    result = compare(CompareRequest(offers=[first, second]), today=TODAY)
    assert not result.best_ids
    assert result.results[0].lender_comparison.reason == "duplicate"
    assert all(row.issues[0].code == "duplicate" for row in result.results)
    assert result.results[1].lender_comparison is None
    result = compare(
        CompareRequest(
            offers=[pair(BANK, DEALER, True), second],
            possible_revisions=["pine", "other"],
        ),
        today=TODAY,
    )
    assert not result.best_ids
    assert result.results[0].lender_comparison.reason == "duplicate"
    assert result.results[0].lender_comparison.outside_price is None


@pytest.mark.parametrize("field", ["quote", "dealer_option"])
def test_price_options_require_two_actual_totals(field):
    data = pair().model_dump(mode="json")
    data[field]["claimed_otd"] = None
    with pytest.raises(ValidationError):
        Offer.model_validate(data)
    if field == "quote":
        data[field] = None
        with pytest.raises(ValidationError):
            Offer.model_validate(data)


@pytest.mark.parametrize(
    "text,fragment,rate,months",
    [
        (MANAGER, "7.9% for 60 months", "7.9", 60),
        (MANAGER.replace("7.9%", "7.90% APR"), "7.90% APR for 60 months", "7.90", 60),
        (MANAGER.replace("7.9%", "0% APR"), "0% APR for 60 months", "0", 60),
    ],
)
def test_one_explicit_rate_and_term_can_be_offered_as_an_assumption(
    text, fragment, rate, months
):
    car = pair(dealer=text)
    response = check(car).results[0].lender_comparison
    assert response.reason is None
    assert response.rate.evidence == fragment
    assert response.rate.percent == rate and response.rate.months == months
    assert fragment in text


@pytest.mark.parametrize(
    "text",
    [
        MANAGER + " Another rate is 5.9% for 48 months.",
        MANAGER + " Origination fee $450.",
        MANAGER + " Minimum financed amount is $25,000.",
        MANAGER.replace("at 7.9", "from 7.9"),
        MANAGER.replace("7.9", "107.9"),
        MANAGER.replace("60 months", "121 months"),
        MANAGER.replace("60 months", "60 days"),
        MANAGER.replace("7.9%", "an unknown rate"),
    ],
)
def test_multiple_incomplete_or_unsupported_rate_choices_do_not_prefill(text):
    assert check(pair(dealer=text)).results[0].lender_comparison.rate is None


def test_a_rate_never_removes_a_separate_minimum_or_fee():
    for extra in [
        " Minimum amount financed $26,000.",
        " Origination fee $450.",
        " No payoff within six months.",
    ]:
        car = pair(dealer=MANAGER.replace("7.9%", "7.9% APR") + extra)
        result = check(car).results[0].lender_comparison
        assert result.reason == "terms" and result.rate is None


def test_unknown_price_day_is_provisional_and_an_expired_alternative_never_transfers():
    current = pair(BANK + " Through Friday at 5.", DEALER, True)
    row = check(current).results[0]
    assert row.rank is None and row.valid_through is None
    assert any(issue.code == "deadline" for issue in row.issues)
    assert row.lender_comparison.reason is None
    assert row.lender_comparison.outside_price == Decimal(27966)
    expired = pair(BANK, DEALER + " Thru 12/20/26.", True)
    row = check(expired).results[0]
    assert row.rank == 1
    assert row.lender_comparison.reason == "expiry"
    assert row.lender_comparison.dealer_price is None
    assert row.lender_comparison.dealer_valid_through == date(2026, 12, 20)


# Withdrawing one loan need not change the other price. A sale or a
# deposit from someone else concerns the car that both prices rely on.
_ONE_PRICE = [
    (
        "The manager is still reviewing these numbers.",
        "The manager has approved these numbers.",
    ),
    (
        "The sales desk is reviewing our price.",
        "The service desk is reviewing your appointment.",
    ),
    (
        "These figures await manager approval.",
        "These figures have manager approval.",
    ),
    (
        "The desk has not signed off on this price.",
        "The desk signed off on this price.",
    ),
    (
        "We haven't signed off on these numbers yet.",
        "We haven't signed off on your service appointment.",
    ),
    (
        "The figures above are no longer valid.",
        "The figures above are still valid.",
    ),
    ("This worksheet is no longer good.", "This worksheet is still good."),
    ("We rescinded the offer.", "We have not rescinded this offer."),
    (
        "The quote below has been retracted.",
        "The quote below hasn't been retracted.",
    ),
    ("We withdrew that price.", "We never withdrew that price."),
]
_SHARED_CAR = [
    (
        "The vehicle is now reserved for someone else.",
        "The vehicle is now reserved for you.",
    ),
    (
        "Stock P812 is currently on hold for another buyer.",
        "Stock P812 isn't on hold for another buyer.",
    ),
    (
        "Sold P812 this morning. We have another in blue.",
        "We haven't sold P812. It is available.",
    ),
    ("Just sold stock P812.", "The last demo sold. P812 is still here."),
    (
        "We put this car under contract with another customer.",
        "We put this car on display for another customer.",
    ),
    (
        "The vehicle is under contract to another buyer.",
        "The vehicle is not under contract to another buyer.",
    ),
    (
        "Someone else placed a deposit on P812.",
        "We won't ask for a deposit on P812.",
    ),
    (
        "Another buyer put a deposit on this vehicle.",
        "Another buyer asked about a deposit on this vehicle.",
    ),
    (
        "Another customer left a deposit for the car.",
        "Another customer left a deposit for a different car.",
    ),
    (
        "P812 just got picked up by another buyer.",
        "P812 just got picked up by our detailer.",
    ),
    (
        "The car was picked up by someone else.",
        "The car was picked up by our service department.",
    ),
    ("This car is already spoken for.", "This car is sold with a spare."),
    ("The vehicle has been spoken for.", "The vehicle is not spoken for."),
    ("The car was sold with a spare.", "The car is sold with a spare tire."),
    (
        "The car is sold with a spare to someone else.",
        "This vehicle is sold with a spare key.",
    ),
]


@pytest.mark.parametrize(("conflict", "control"), _ONE_PRICE + _SHARED_CAR)
@pytest.mark.parametrize("field", ["quote", "dealer_option"])
def test_unapproved_figures_and_transfers_hold_either_price_after_review(
    conflict, control, field
):
    for addition, held in ((conflict, True), (control, False)):
        car = pair(BANK, DEALER, True)
        getattr(car, field).source += "\n" + addition
        request = CompareRequest(offers=[car], budget="28000", require_source=True)
        recovered = CompareRequest.model_validate_json(request.model_dump_json())
        report = compare(recovered, today=TODAY)
        row = report.results[0]
        choices = row.lender_comparison
        if held and (field == "quote" or (conflict, control) in _SHARED_CAR):
            if field == "dealer_option":
                assert any(
                    i.code == "unconfirmed" and i.topic == "linked_price"
                    for i in row.issues
                )
            assert not report.best_ids and report.savings is None
            assert row.rank is row.budget_remaining is row.finance_price is None
            assert not row.finance_review
        else:
            assert row.rank == 1 and row.budget_remaining == 34
        if held:
            assert choices.reason == "scope"
            assert choices.outside_price is choices.dealer_price is None
            issues = row.issues if field == "quote" else choices.dealer_issues
            issue = next(i for i in issues if i.code == "unconfirmed")
            assert issue.request and "availability" in issue.request
            assert issue.excerpts and issue.excerpts[0] in addition
            assert read_local(getattr(car, field).source).quote.claimed_otd is None
        else:
            assert choices.reason is None
            assert (choices.outside_price, choices.dealer_price) == (27966, 27554)


@pytest.mark.parametrize("field", ["quote", "dealer_option"])
@pytest.mark.parametrize(
    "text",
    [
        "These figures expired December 20, 2026.",
        "This price has expired.",
        "I can do this figure through 12/20/2026.",
        "Contract signing required by December 20, 2026.",
        "Offer ends December 20th.",
        "The quote ends on Sunday, December 30, 2026.",  # Wednesday
        "Price valid through 12/28/2026 at 5pm.",
        "The offer starts next week.",
    ],
)
def test_lapsed_conflicting_or_timed_deadlines_refuse_both_price_transfers(field, text):
    car = pair(BANK, DEALER, True)
    part = getattr(car, field)
    part.source += "\n" + text
    part.expires_on = date(2027, 1, 8)
    restored = Offer.model_validate_json(car.model_dump_json())
    row = check(restored).results[0]
    assert row.rank == (None if field == "quote" else 1)
    options = row.lender_comparison
    assert options.reason == "expiry"
    assert options.outside_price is options.dealer_price is None
    details = row.issues if field == "quote" else options.dealer_issues
    assert any(text in item.excerpts for item in details)

    part.source = part.source.replace(
        text, "The service plan was valid through 12/20/2026."
    )
    control = check(car).results[0]
    assert control.rank == 1 and control.lender_comparison.reason is None


@pytest.mark.parametrize("field", ["quote", "dealer_option"])
@pytest.mark.parametrize(
    ("restriction", "control"),
    [
        ("This is a finance-only offer.", "No financing-only discount included."),
        (
            "This price is for a financed purchase only.",
            "This price applies to a cash or a financed purchase.",
        ),
        (
            "The total goes up if you bring your own financing.",
            "The total stays the same if you bring your own financing.",
        ),
        ("The cash price would be higher.", "The cash price would be the same."),
        (
            "Your trade-in credit is included in this total.",
            "The price is before any trade-in credit.",
        ),
    ],
)
def test_conditional_payment_language_blocks_paired_loan_transfers(
    field, restriction, control
):
    for note, held in [(restriction, True), (control, False)]:
        car = pair(BANK, DEALER, True)
        getattr(car, field).source += "\n" + note
        restored = Offer.model_validate_json(car.model_dump_json())
        report = check(restored)
        row = report.results[0]
        options = row.lender_comparison
        if field == "quote" and held:
            assert row.rank is row.budget_remaining is row.finance_price is None
            assert not report.best_ids
        else:
            assert row.rank == 1 and row.budget_remaining == 34
        if held:
            assert options.reason in ("costs", "terms")
            assert options.dealer_price is options.outside_price is None
            issues = row.issues if field == "quote" else options.dealer_issues
            assert any(note in i.excerpts and i.request for i in issues)
        else:
            assert options.reason is None
            assert (options.outside_price, options.dealer_price) == (27966, 27554)


def test_repeated_dealer_requirement_is_different_from_a_cover_conflict():
    loan = DEALER.replace("Dealer financing required.", "Dealer financing is needed.")
    for cover, allowed in (
        ("Dealer financing required for the attached price.", True),
        ("No financing required for the attached price.", False),
    ):
        car = pair(BANK, cover + "\n\n" + loan, True)
        row = check(car).results[0]
        assert row.rank == 1 and row.budget_remaining == 34
        options = row.lender_comparison
        if allowed:
            assert options.reason is None and options.dealer_price == 27554
        else:
            assert options.reason == "terms"
            assert options.outside_price is options.dealer_price is None
            issue = next(i for i in options.dealer_issues if i.code == "conditional")
            assert "conflicting" in issue.detail and cover in issue.excerpts
