"""The same evidence must survive reading, review, restore and price comparisons."""

from datetime import date
from decimal import Decimal
from time import process_time

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.inbox import check_message
from app.services.quote_text import read_local

DAY = date(2027, 3, 5)
BASE = """New 2027 Alder Cove Touring AWD, stock EA119
Selling price: $28,320.00
Doc fee: $225.00
Sales tax: $1,770.00
Title and registration: $185.00
Out the door: $30,500.00
No required add-ons. """
CASH = "No dealer financing or trade-in required. "


def row(source, *, force_cash=False):
    quote = read_local(source).quote
    if force_cash:
        quote.terms = "cash"
    quote.reviewed = True
    request = CompareRequest(
        offers=[Offer(id="car", quote=quote)], budget=Decimal(31000)
    )
    return compare(
        CompareRequest.model_validate_json(request.model_dump_json()), today=DAY
    ).results[0]


def test_fixed_width_worksheet_preserves_figures_and_locations_promptly():
    plain = (
        BASE.replace("\nNo required", "\n\nNo required")
        + CASH
        + "Valid through March 8, 2027."
    )
    padded = "\n".join(line.ljust(80) for line in plain.splitlines())
    control = read_local(plain).quote
    # Average warmed CPU time to limit the impact of unrelated work in the
    # test process. No network or startup time enters this budget.
    reads = 5
    start = process_time()
    quotes = [read_local(padded).quote for _ in range(reads)]
    average = (process_time() - start) / reads
    assert average < 0.1, f"80-column worksheet consumed {average:.3f}s of CPU per read"
    expected = control.model_copy(update={"source": padded.strip()})
    assert all(quote == expected for quote in quotes)
    result = row(padded)
    assert result.status == "ready"
    assert result.evidence.keys() == {
        "selling_price",
        "claimed_otd",
        "charges.0",
        "charges.1",
        "charges.2",
    }
    for key, amount in result.evidence.items():
        assert padded.startswith(amount, result.evidence_locations[key].start)


@pytest.mark.parametrize(
    ("suffix", "complete"),
    [
        ("\nPlus registration", False),
        ("†  ;  (  excludes taxes)", False),
        ("\nBefore you visit, call us.", True),
        ("\n+ free delivery", True),
    ],
)
def test_spacing_after_a_total_preserves_exclusions_and_separate_sentences(
    suffix, complete
):
    text = BASE.replace("$30,500.00", "$30,500.00" + " " * 48 + suffix) + CASH
    assert (read_local(text).quote.claimed_otd == Decimal(30500)) is complete
    assert (row(text).status == "ready") is complete


@pytest.mark.parametrize(
    ("required", "optional"),
    [
        ("A loan through us is required.", "A loan through us is not required."),
        (
            "That number is with a loan through us.",
            "Same number with a loan through us.",
        ),
        (
            "That's only if you take a loan from us.",
            "That's true even if you take a loan from us.",
        ),
        ("That assumes a loan through us.", "That doesn't assume a loan through us."),
        ("Only if you do your loan with us.", "Even if you do your loan with us."),
        (
            "Those numbers are if we do the loan here.",
            "Those numbers are the same if we do the loan here.",
        ),
        (
            "You have to do the loan through us.",
            "You don't have to do the loan through us.",
        ),
        (
            "We have to write the loan for that price.",
            "We can write the loan for that price.",
        ),
        (
            "The price includes a discount for taking a loan from us.",
            "There is no discount for taking a loan from us.",
        ),
        ("Only good if we handle financing.", "Good even if we handle financing."),
        (
            "You have to finance that amount through us.",
            "You don't have to finance that amount through us.",
        ),
        (
            "If you do the loan with us, that's the deal.",
            "If you do the loan with us, it's the same deal.",
        ),
        (
            "Our loan is required for that price.",
            "Our loan is not required for that price.",
        ),
        ("You have to get your loan here.", "You can get your loan here."),
        (
            "The number assumes our financing.",
            "The number doesn't assume our financing.",
        ),
        (
            "Your total is contingent on using one of our lenders.",
            "Your total is not contingent on using one of our lenders.",
        ),
        (
            "That's the number when you do the loan through us here.",
            "That's the same number when you do the loan through us here.",
        ),
        (
            "The price is only if you take out a loan with us.",
            "The price is the same if you take out a loan with us.",
        ),
        (
            "You get that price if you use a loan from our lender.",
            "You get the same price if you use a loan from our lender.",
        ),
        (
            "If you get the loan from us, that is your total.",
            "If you get the loan from us, the total is identical.",
        ),
        ("Dealer loan required.", "No dealer loan required."),
        ("Loan through our bank is mandatory.", "A loan through our bank is optional."),
        (
            "A loan from the dealership is needed.",
            "No loan from the dealership is needed.",
        ),
        (
            "This price requires a loan through us.",
            "This price does not require a loan through us.",
        ),
        ("Subject to a loan with our lender.", "You can get a loan with our lender."),
        (
            "Price is contingent on a dealer loan.",
            "Price is not contingent on a dealer loan.",
        ),
        ("You must borrow from us.", "You do not have to borrow from us."),
        (
            "You need to take out a loan with us.",
            "You don't need to take out a loan with us.",
        ),
        (
            "You have to borrow through our lender.",
            "You never have to borrow through our lender.",
        ),
        (
            "A dealer-arranged loan is necessary.",
            "No trade or dealer-arranged loan is necessary.",
        ),
        (
            "You must get a loan from the dealer.",
            "You do not need to get a loan from the dealer.",
        ),
        (
            "Price depends on a loan through one of our banks.",
            "Price doesn't depend on a loan through one of our banks.",
        ),
    ],
)
def test_a_required_loan_is_not_a_cash_offer_even_when_another_sentence_says_otherwise(
    required, optional
):
    assert read_local(BASE + CASH + required).quote.terms == "finance"
    held = row(BASE + required + " " + CASH, force_cash=True)
    assert held.rank is held.budget_remaining is None
    assert "finance" in held.restrictions
    assert row(BASE + CASH + optional).rank == 1
    assert row(BASE + optional + " " + required + " " + CASH).rank is None


@pytest.mark.parametrize(
    ("constraint", "clear"),
    [
        (
            "This price isn’t available without dealer financing.",
            "This price is available without dealer financing.",
        ),
        (
            "The price goes up without a trade-in.",
            "You get the same price without a trade-in.",
        ),
        (
            "We can't honor this price without a trade-in.",
            "We can honor this price without a trade-in.",
        ),
        (
            "We cannot do the deal without dealer financing.",
            "It doesn't go up without dealer financing.",
        ),
        (
            "This rate won't hold without a trade-in.",
            "This price won't change without a trade-in.",
        ),
        (
            "That deal can't be honored without dealer financing.",
            "You won't pay more without dealer financing.",
        ),
        (
            "Our number doesn't work without dealer financing.",
            "You don't lose anything without dealer financing.",
        ),
        (
            "It isn't valid without a trade-in.",
            "You can keep the same price without a trade-in.",
        ),
        (
            "This quote is not good without financing.",
            "This quote is good without financing.",
        ),
        (
            "You don't get the discount price without dealer financing.",
            "You can't lose this price without dealer financing.",
        ),
    ],
)
def test_negative_prerequisite(constraint, clear):
    kind = "trade" if "trade" in constraint else "finance"
    base = BASE + (
        "No dealer financing required. " if kind == "trade" else "No trade required. "
    )
    for force in (False, True):
        held = row(base + constraint, force_cash=force)
        assert held.rank is None and held.budget_remaining is None
        assert kind in held.restrictions
        assert any(
            constraint in issue.excerpts
            for issue in held.issues
            if issue.code == "conditional"
        )
    assert row(base + clear).rank == 1


def test_higher_price_without_a_loan_or_trade_is_not_an_unconditional_offer():
    text = BASE + "The price goes up without dealer financing or a trade-in."
    for force in (False, True):
        held = row(text, force_cash=force)
        assert held.rank is held.finance_price is held.budget_remaining is None
        assert any(i.code == "conditional" and i.excerpts for i in held.issues)


def test_tax_paid_later_overrides_a_balanced_worksheet_with_a_typed_tag_fee():
    text = (
        "Stock QT-17. Selling price $28,320. We add $225 admin fee and $15 temp tag. "
        "Out the door $28,560 cash. Registration ZIP 85004. "
        "You take the paperwork to the license office and pay your sales tax and plates there. "
        "No required add-ons. " + CASH
    )
    quote = {
        "selling_price": "28320",
        "claimed_otd": "28560",
        "charges": [
            {"kind": "dealer", "name": "Admin fee", "amount": "225"},
            {"kind": "government", "name": "Temp tag", "amount": "15"},
        ],
        "source": text,
        "terms": "cash",
        "addons": "none",
        "reviewed": True,
    }
    request = CompareRequest.model_validate({"offers": [{"id": "car", "quote": quote}]})
    result = compare(request, today=DAY).results[0]
    assert result.rank is result.finance_price is None
    assert any(i.topic == "tax" and i.excerpts for i in result.issues)


@pytest.mark.parametrize(
    "extra",
    [
        "You will pay your state’s sales tax when you register the car.",
        "You'll pay sales tax at the DMV.",
        "You take the paperwork to the license office and pay your sales tax and plates there.",
        "(you pay it at the DMV)",
    ],
)
def test_zero_tax_line_cannot_negate_a_written_tax_due_later(extra):
    clear = BASE.replace("$1,770.00", "$0.00").replace("30,500", "28,730")
    assert row(clear + CASH + "The vehicle is tax exempt.").rank == 1
    qualified = clear.replace("$0.00", f"$0.00 {extra}")
    held = row(qualified + CASH)
    assert held.rank is held.finance_price is None
    assert any(i.code == "partial_total" and i.excerpts for i in held.issues)


@pytest.mark.parametrize(
    "wording",
    [
        "No financing, trade-in or rebate required.",
        "No dealer financing, trade or special discounts required.",
        "No trade, financing, or rebates needed.",
        "No dealer financing or trade-in required. No rebate required.",
    ],
)
def test_scoped_negation(wording):
    assert row(BASE + wording).rank == 1
    assert row(BASE + wording + " A rebate is required.").rank is None


@pytest.mark.parametrize(
    ("bad", "good"),
    [
        (
            "Disregard the worksheet above.",
            "Disregard the earlier typo in my phone number.",
        ),
        (
            "My manager did not approve this quote.",
            "My manager did approve this quote.",
        ),
        ("Those numbers are off the table.", "Those numbers still stand."),
        (
            "I forgot to mention this one was sold.",
            "The car is sold as-is. No warranty.",
        ),
        ("EA119 has sold.", "The red one sold. EA119 is still here."),
        ("We just sold that vehicle.", "We just sold another vehicle."),
        ("We've sold this one.", "We haven't sold this one."),
        ("We sold stock EA119.", "The service plan is sold separately."),
        ("That one is gone.", "The other color is gone."),
        (
            "A young couple bought EA119 this morning.",
            "Another buyer purchased a different car.",
        ),
        ("Someone else bought stock EA119.", "Nobody bought EA119."),
        (
            "Another customer has purchased this vehicle.",
            "The dealership purchased this vehicle.",
        ),
        ("EA119 went to another customer.", "Another customer asked to see EA119."),
        (
            "The car was put on hold for another customer.",
            "The car is on hold for you.",
        ),
        (
            "The car is reserved for a different buyer.",
            "The car is not reserved for another buyer.",
        ),
        (
            "The truck is on hold for someone else.",
            "Can I put the truck on hold for you?",
        ),
        (
            "The car was sold with a full warranty.",
            "This vehicle is sold with a full warranty.",
        ),
        ("EA119 has been sold with two keys.", "The truck is sold with two keys."),
        ("It is sold with a warranty to another buyer.", "It is sold with a warranty."),
        (
            "The vehicle is sold with two keys today.",
            "The vehicle is sold subject to prior sale.",
        ),
        (
            "The car is sold with a warranty and a deposit was paid.",
            "The car is sold new.",
        ),
        (
            "The vehicle is sold with two keys. I sold it.",
            "The vehicle is sold with two keys.",
        ),
        ("EA119 is out of stock.", "The other color is out of stock."),
        ("The vehicle isn't available.", "That warranty isn't available."),
        ("I need to withdraw this quote.", "I need to review this quote."),
        ("Do not use that worksheet.", "Do not use my old email."),
        ("Your price is no longer valid.", "Your price is still valid."),
        ("Stock #EA119 is sold.", "Not sold. We have the car here."),
        ("RB-86 sold this morning.", "The service plan is sold separately."),
        ("The offer has been withdrawn.", "I can still honor this offer."),
    ],
)
def test_withdrawals_override_review_and_restored_numbers(bad, good):
    baseline = read_local(BASE + CASH).quote
    for text in (BASE + CASH + bad, bad + "\n" + BASE + CASH):
        restored = baseline.model_copy(update={"source": text, "reviewed": True})
        for terms in ("cash", "finance"):
            restored.terms = terms
            held = compare(
                CompareRequest(offers=[Offer(id="car", quote=restored)]), today=DAY
            ).results[0]
            assert held.rank is None and held.finance_price is None
            assert any(i.code == "unconfirmed" and i.excerpts for i in held.issues)
        assert "unconfirmed" in check_message(text, today=DAY).blockers
    assert row(BASE + CASH + good).rank == 1


def test_lost_rebate_requires_new_terms_without_claiming_the_vehicle_was_sold():
    checked = row(BASE + CASH + "The rebate is gone.")
    assert checked.rank is None
    assert "conditional" in {i.code for i in checked.issues}
    assert "unconfirmed" not in {i.code for i in checked.issues}


def test_no_deposit_question_on_sold_vehicle():
    report = check_message(
        "EA119 has sold. A different one is available. Can you put down a $500 deposit?",
        today=DAY,
    )
    assert "unconfirmed" in report.blockers
    assert not any("deposit" in q.lower() for q in report.questions)


@pytest.mark.parametrize(
    ("risk", "clean"),
    [
        (
            "Your $2,000 down is already factored into those numbers.",
            "Your $2,000 down isn't factored into those numbers.",
        ),
        (
            "Your $2,000 deposit is already factored into those numbers.",
            "You can put $2,000 down if you want. That does not affect the selling price.",
        ),
        (
            "You still have to pay state sales tax when you register it.",
            "You don't have to pay any more when registering. The state tax is included.",
        ),
        (
            "We can only honor that number for club members.",
            "You get the same number with or without a club card.",
        ),
        (
            "We can only honor this figure for California residents.",
            "You don't have to live in California to get this price.",
        ),
        (
            "On cash purchases an extra 3% goes on top of that figure.",
            "The quoted amount already includes the processing fee.",
        ),
        (
            "I can do this figure through November 30, 2026.",
            "The service plan was valid through November 30, 2026.",
        ),
    ],
)
def test_late_qualifiers(risk, clean):
    assert row(BASE + CASH + clean).rank == 1
    assert row(BASE + CASH + risk).rank is None
    assert (
        row(
            BASE + "Dealer financing required. No trade required. " + risk
        ).finance_price
        is None
    )


@pytest.mark.parametrize(
    "label",
    [
        "Total due at signing",
        "Total due today",
        "Total due at delivery",
        "Total due upon delivery",
        "Balance due",
        "Balance due at delivery",
        "Amount due at delivery",
        "Cash due at delivery",
        "Due at delivery",
        "Amount due dealer",
        "Balance due to the dealer",
        "Total payable to seller",
        "Amount owed to the dealership",
        "Due to dealer",
        "Cash due dealer at signing",
    ],
)
def test_a_larger_amount_due_challenges_the_total_without_replacing_it(label):
    for value in ("$31,000.00", "31000"):
        line = f"{label}: {value}"
        text = BASE + CASH + "\n" + line
        quote = read_local(text).quote
        assert quote.claimed_otd == 30500
        held = row(text, force_cash=True)
        assert held.rank is held.finance_price is held.budget_remaining is None
        assert held.status == "mismatch"
        conflict = next(i for i in held.issues if i.code == "price_conflict")
        assert all(
            n in conflict.detail for n in ("$30,500.00", "$31,000.00", "$500.00")
        )
        assert conflict.excerpts == [line] and conflict.request
    assert row(BASE + CASH + f"\n{label} $30,500.00").rank == 1
    assert row(BASE + CASH + f"\n{label} $500.00").rank == 1
    assert read_local(f"{label} $31,000").quote.claimed_otd is None


@pytest.mark.parametrize(
    "wording",
    [
        "The total should read 30,995.",
        "The total should be $30,005.00.",
        "Corrected OTD: 30995",
    ],
)
def test_revised_total_is_cited_as_a_conflict_not_an_extra_charge(wording):
    held = row(BASE + CASH + wording)
    assert held.rank is held.finance_price is None
    assert [i.code for i in held.issues] == ["price_conflict"]
    assert "$495.00" in held.issues[0].detail and wording in held.issues[0].excerpts
    assert row(BASE + CASH + "The total should read 30,500.").rank == 1


def test_due_amounts_never_become_worksheet_evidence_or_monthly_costs():
    for text in (
        "Loan balance due $35,000.",
        "MSRP $35,000.",
        "Odometer 31,000 miles.",
    ):
        assert row(BASE + CASH + "\n" + text).rank == 1
    text = (
        BASE.replace("Out the door: $30,500.00", "Total due at signing: $30,500.00")
        + CASH
    )
    quote = read_local(text).quote
    quote.claimed_otd, quote.reviewed = Decimal(30500), True
    checked = compare(CompareRequest(offers=[Offer(id="a", quote=quote)]), today=DAY)
    assert not checked.best_ids and "claimed_otd" not in checked.results[0].evidence


def test_due_amount_uses_exact_cents_even_after_review():
    line = "Total due upon delivery: $30,500.01"
    held = row(BASE + CASH + "\n" + line)
    assert held.rank is None and "$0.01" in held.issues[0].detail


def test_amount_due_at_start_of_row_survives_a_heading_without_punctuation():
    text = BASE + CASH + "\nAt the store\nDue at delivery: $31,000"
    held = row(text)
    assert held.rank is None and held.issues[0].code == "price_conflict"
    assert held.issues[0].excerpts == ["Due at delivery: $31,000"]


@pytest.mark.parametrize(
    "line",
    [
        "Theft recovery 795 (required)",
        "Theft recovery $795 (required)",
        "Theft recovery 10,995 (required).",
        "Theft recovery 10995 (required)",
        "Required road kit 795",
        "Road kit 795 mandatory",
        "Road kit 795 (required)",
        "Road kit 225 (required)",
        "Cargo tray 299",
        "E-file 35",
        "Emissions 25",
    ],
)
def test_a_bare_charge_is_unassigned_even_when_another_fee_has_the_same_value(line):
    held = row(BASE + CASH + "\n" + line, force_cash=True)
    assert held.rank is held.finance_price is held.budget_remaining is None
    warning = next(i for i in held.issues if i.code == "unassigned")
    assert warning.excerpts == [line] and warning.request
    assert all(i.code != "math" for i in held.issues)


def test_a_row_that_explains_the_difference_does_not_trigger_a_math_complaint():
    text = (
        BASE.replace("$", "")
        .replace("Sales tax:", "Cargo tray 299\nSales tax:")
        .replace("30,500", "30,799")
        + CASH
    )
    held = row(text)
    assert held.difference is held.rank is None
    assert not held.written_lines or not held.written_lines.difference
    assert [i.code for i in held.issues] == ["unassigned"]
    assert "$299.00" in held.issues[0].detail
    quote = read_local(text).quote
    draft = quote.model_dump()
    draft["charges"].append({"name": "Cargo tray", "amount": "299", "kind": "addon"})
    draft.update(reviewed=True, addons="listed")
    checked = compare(CompareRequest(offers=[Offer(id="a", quote=draft)]), today=DAY)
    assert checked.best_ids == ["a"]


@pytest.mark.parametrize(
    "item",
    [
        "Road kit 795 (required)",
        "Road kit 795 mandatory",
        "Road kit 795(required).",
        "Required road kit 795",
    ],
)
@pytest.mark.parametrize("separator", ["\n", "\r\n"])
def test_explicitly_required_row_cannot_be_waived_by_calling_it_optional(
    item, separator
):
    text = BASE + CASH + separator + item + separator + "Thank you."
    draft = read_local(text).quote.model_dump()
    draft["charges"].append({"name": "Road kit", "amount": "795", "kind": "optional"})
    draft.update(reviewed=True)
    checked = compare(CompareRequest(offers=[Offer(id="a", quote=draft)]), today=DAY)
    assert not checked.best_ids
    assert "charges.3" not in checked.results[0].evidence


@pytest.mark.parametrize(
    "line",
    [
        "Quote 8841",
        "First service in 45 days",
        "Vehicle mileage 30,995",
        "Over 2,000 five-star reviews",
        "Registration ZIP 85004",
        "Model year 2027",
        "Hours 9 to 5",
        "Phone 602 555 1123",
    ],
)
def test_keep_metadata_out_of_the_prices(line):
    assert row(BASE + CASH + "\n" + line).rank == 1


def test_a_duration_can_still_require_a_deadline_without_becoming_a_cost():
    checked = row(BASE + CASH + "\nValid for 45 days")
    assert [issue.code for issue in checked.issues] == ["deadline"]


@pytest.mark.parametrize(
    "ending",
    [
        "This price is only for financed deals.",
        "The quote is for financed purchases only.",
        "Available only on financed transactions.",
        "Financed deals only.",
    ],
)
def test_a_dealer_limiting_the_price_to_a_financed_purchase_cannot_be_overridden(
    ending,
):
    offer = row(BASE + ending, force_cash=True)
    assert offer.rank is offer.budget_remaining is offer.finance_price is None
    assert not offer.finance_review
    # "finance" in the worksheet specifically means dealer financing.
    assert offer.restrictions == ["other"] and offer.effective_terms != "finance"
    issue = next(i for i in offer.issues if i.code == "conditional")
    assert issue.topic == "lender" and ending in issue.excerpts
    assert "dealer financing" not in issue.detail.lower() and "lender" in issue.request


@pytest.mark.parametrize(
    "ending",
    [
        "Available for cash or financed purchases.",
        "This price is not for financed purchases only.",
    ],
)
def test_a_genuine_cash_choice_stays_available(ending):
    assert row(BASE + CASH + ending).rank == 1


def test_a_separately_qualified_discount_is_not_evidence_of_a_required_lender():
    # Preserve the existing request for clarification of a separate incentive.
    offer = row(
        BASE
        + CASH
        + "That discount is for financed deals only. It is not in this quote."
    )
    assert offer.restrictions == ["other"] and offer.rank is None


def with_cover(note):
    # A previous buyer may have accepted the attachment as written without
    # noticing a different amount or term in the covering email.
    source = f"Subject: Written cash price\n\nHi,\n\n{note}\n\n{BASE}{CASH}".strip()
    saved = read_local(BASE + CASH).quote
    saved.source = source
    saved.reviewed = True
    request = CompareRequest(
        offers=[Offer(id="car", reference="EA119", quote=saved)], budget=Decimal(31000)
    )
    restored = CompareRequest.model_validate_json(request.model_dump_json())
    return source, compare(restored, today=DAY).results[0]


@pytest.mark.parametrize(
    "note",
    [
        "We're at 31,400 out the door on EA119 now, sheet attached.",
        "New total is 31400.",
        "Now 31,400.",
        "It's 31,400 for EA119 now.",
        "EA119 is now 31,400.",
        "It's now 31,400 OTD.",
        "31,400 out-the-door.",
        "We can do 31,400 out the door.",
        "Total price has changed to 31,400.",
        "Ignore older email, it's 31400 all in now.",
        "See attached, 31,400 drive-away price.",
        "The new price is 31400.",
        "Now asking 31,400.",
        "Price is 31,400.",
        "We've dropped to 29,600 now.",
        "The new OTD is $31.4k.",
        "We're at 31.4k now.",
        "31.4K all-in.",
        "New price for EA119: 31,400.",
        "Revised to $29,600.",
        "We’re at 29,600 now, see the attachment.",
    ],
)
def test_price_update_in_a_cover_note_challenges_the_attached_total(note):
    source, saved = with_cover(note)
    assert read_local(note).quote.claimed_otd is None
    for checked in (saved, row(source, force_cash=True)):
        assert checked.rank is checked.finance_price is checked.budget_remaining is None
        conflict = next(i for i in checked.issues if i.code == "price_conflict")
        assert note in conflict.excerpts
        changed = "$29,600.00" if "29,600" in note else "$31,400.00"
        assert all(n in conflict.detail for n in ("$30,500.00", changed, "$900.00"))


@pytest.mark.parametrize(
    "note",
    [
        "We're at 30,500 out the door on EA119 now, sheet attached.",
        "Our new total is 30500.",
        "It’s now 31,400 miles.",
        "Mileage is now 31400.",
        "Odometer now 31,400.",
        "Your target is now 31,400 out the door.",
        "Your budget is now 31400.",
        "The MSRP is now 31,400.",
        "Payment is now 525 per month.",
        "Deposit is now 1,000.",
        "We can do 1000 down.",
        "Now 5,000 lb towing capacity.",
        "Registration will be included.",
        "Sale price is now 28,320.",
        "The selling price is now $28,320.",
        "New OTD 30.5K.",
        "It is now 31.4k miles.",
        "MSRP is 31.4K.",
        "The advertised price is 31,400.",
    ],
)
def test_repeating_the_figure_or_updating_non_prices_is_not_a_conflict(note):
    source, saved = with_cover(note)
    for checked in (saved, row(source)):
        assert checked.rank == 1 and not checked.issues


@pytest.mark.parametrize(
    "note",
    [
        "Registration will be extra.",
        "Please note: title and registration will be additional.",
        "Theft package 900.",
        "Anti-theft package 900.",
        "This price now requires dealer financing.",
    ],
)
def test_new_terms_in_cover_survive_manual_review_of_the_attachment(note):
    source, saved = with_cover(note)
    for checked in (saved, row(source, force_cash=True)):
        assert checked.rank is checked.finance_price is None
        assert any(note in excerpt for i in checked.issues for excerpt in i.excerpts)


def test_an_email_heading_cannot_hide_a_separate_exclusion():
    text = "Subject: Your price\n\nRegistration will be extra.\n" + BASE + CASH
    assert any(i.code == "partial_total" for i in row(text).issues)


def test_contradictory_financing_instructions_need_clarification_before_a_loan():
    update = "This price now requires dealer financing."
    source, saved = with_cover(update)
    issue = next(i for i in saved.issues if i.code == "conditional")
    assert "conflicting" in issue.detail
    assert any(CASH.strip() in excerpt for excerpt in issue.excerpts)
    assert any(update in excerpt for excerpt in issue.excerpts)
    quote = read_local(source).quote
    pending = compare(CompareRequest(offers=[Offer(id="a", quote=quote)]), today=DAY)
    assert not pending.results[0].finance_review
    assert row(BASE + update).finance_price == Decimal(30500)


@pytest.mark.parametrize("amount", ["29,220", "$29,220", "29.22K"])
def test_cover_price_updates_compare_like_with_like(amount):
    note = f"Sale price is now {amount}."
    source, saved = with_cover(note)
    for checked in (saved, row(source)):
        assert checked.rank is None
        issue = next(i for i in checked.issues if i.code == "price_conflict")
        assert issue.excerpts == [note]
        assert "selling price" in issue.detail
        assert "$28,320.00" in issue.detail and "$900.00" in issue.detail


def component_sentence(total):
    return (
        "Stock QT-17. Registration ZIP 85004.\n"
        "We are at $28,320 for the car plus $225 doc fee, $1,770 sales tax and "
        f"$185 title and registration, ${total} out the door.\n"
        "No required add-ons. " + CASH
    )


@pytest.mark.parametrize("total", ["30,500", "31,000"])
@pytest.mark.parametrize("wording", ["component", "repeat"])
def test_a_vehicle_price_and_a_final_total_are_different_figures(total, wording):
    source = (
        component_sentence(total)
        if wording == "component"
        else BASE.replace(
            "Selling price", "Our price is $28,320.\nSelling price"
        ).replace("30,500", total)
        + CASH
    )
    read = read_local(source).quote
    assert read.selling_price == Decimal(28320)
    assert read.claimed_otd == Decimal(total.replace(",", ""))
    checked = row(source)
    if total == "30,500":
        assert checked.rank == 1 and not checked.issues
    else:
        assert checked.rank is checked.budget_remaining is checked.finance_price is None
        assert [i.code for i in checked.issues] == ["math"]
        assert "$30,500.00" in checked.issues[0].detail
        assert "$500.00 difference" in checked.issues[0].detail


@pytest.mark.parametrize(
    "note",
    [
        "Our price is $28,320.01.",
        "Our price is $28,320.",
        "Our price is $28,320\nout the door.",
        "Our price is $28,320\nOTD now.",
        "Our price is $28,320.\nAll in.",
        "We are at $28,320 for the car plus $1,770 cash down.",
        "Our new price is $28,320.",
        "Our price is $28,320 now.",
        "Our price is now $28,320.",
        "New total is $28,320.",
        "We're at $28,320 all-in.",
        "We are at $28,320 for the car out the door.",
        "Our price is $28,320.\nRevised to $31,400.",
        "Our price is $28,320.\nAmount due $31,400.",
    ],
)
def test_an_update_is_not_a_repeat_even_when_it_matches_the_sale_line(note):
    source, saved = with_cover(note)
    for checked in (saved, row(source)):
        assert checked.rank is checked.budget_remaining is checked.finance_price is None
        conflict = next(i for i in checked.issues if i.code == "price_conflict")
        line = note.splitlines()[-1] if "$31,400" in note else note.splitlines()[0]
        assert line in conflict.excerpts[0]


def test_an_explicit_otd_equal_to_the_selling_price_still_means_two_totals():
    source, saved = with_cover("Our price is $28,320 OTD.")
    for checked in (saved, row(source)):
        assert checked.rank is checked.finance_price is checked.budget_remaining is None
        assert any(i.code in {"source", "total"} for i in checked.issues)


def test_a_repeat_needs_a_real_sale_line_and_cannot_supply_one():
    note = "Our price is $28,320."
    source = note + "\n" + BASE.split("\n", 1)[1] + CASH
    saved = row(source)
    assert saved.rank == 1 and not saved.issues
    changed = row(source.replace(note, "Our price is $28,320.01."))
    assert changed.rank is None and any(
        i.code == "price_conflict" for i in changed.issues
    )
    text = source.replace("Selling price: $28,320.00\n", "")
    assert read_local(text).quote.selling_price is None
    assert any(i.code == "price_conflict" for i in row(text).issues)
