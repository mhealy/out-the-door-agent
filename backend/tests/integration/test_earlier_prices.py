"""A present-day email can still contain someone else's offer or an earlier one."""

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_reader import from_extraction
from app.services.quote_text import read_local
from tests.integration.test_inbox_citations import worksheet
from tests.integration.test_included_costs import BASE, DAY, row

SALE = "Selling price $28,320"
TOTAL = "Out the door $30,500"
FEE = "Doc fee $225"
PREVIOUS = [
    "Previous {}",
    "Earlier {}",
    "Our original {}",
    "Old {}",
    "Former {}",
    "Prior {}",
    "Last week's {}",
    "Last month’s {}",
    "Yesterday’s {}",
    "Previous quote: {}",
    "Our first quote.\n{}",
    "Earlier worksheet\n\n{}",
    "Last offer - {}",
    "The old quote included a {}",
    "{} (old quote)",
    "{} last week",
    "{} was yesterday's price",
    "Last week we quoted you a {}",
]
BUYER = [
    "Buyer: {}",
    "Customer: {}",
    "You: {}",
    "Me: {}",
    "You wrote: {}",
    "Your earlier offer: {}",
    "Your target {}",
    "Your requested {}",
    "You asked for a {}",
    "The customer proposed a {}",
    "Buyer requested an {}",
    "Customer counteroffer: {}",
    "Buyer said:\n{}",
    "[11:40 AM] You: {}",
    "10:12 Customer: {}",
    "You: Can we do {}?",
]
ELSEWHERE = [
    "A similar car has a {}",
    "The other vehicle's {}",
    "Other vehicle: {}",
    "Another car: {}",
    "For a different truck, {}",
    "{} for the other car",
    "{} on a similar vehicle",
    "Another dealer quoted {}",
    "Competitor's {}",
]
DECLINED = [
    "Denied {}",
    "Rejected {}",
    "Withdrawn {}",
    "Declined {}",
    "Expired {}",
    "{} (rejected)",
    "{} — withdrawn",
    "{} was declined",
    "{} no longer applies.",
    "We never agreed to the {}",
]


def held(source, cue):
    draft = read_local(source)
    assert draft.quote.source == source
    assert not draft.quote.selling_price and not draft.quote.claimed_otd
    assert not draft.quote.charges and not draft.evidence
    for typed in [False, True]:
        result = row(source, typed=typed)
        assert result.rank is result.budget_remaining is result.finance_price is None
        assert result.calculated_total is result.difference is None
        assert result.written_lines is None
        issue = next(i for i in result.issues if i.code == "history")
        assert issue.request and "current" in issue.request and "$" not in issue.request
        assert issue.topic == "quote_source"
        assert issue.detail in draft.notes
        assert any(cue in excerpt for excerpt in issue.excerpts)
        assert all(
            excerpt in source and excerpt in draft.fine_print and len(excerpt) <= 220
            for excerpt in issue.excerpts
        )


@pytest.mark.parametrize(
    "lead",
    [
        "Buyer asked for",
        "You requested",
        "The customer offered",
        "Another dealer quoted",
        "Another dealership offered",
        "You said you could do",
        "The customer said they'd pay",
        "Yesterday I could do",
        "Last week we offered",
        "We used to do",
        "I can't do",
        "We never agreed to",
    ],
)
@pytest.mark.parametrize(
    "price", ["$30,500 out the door", "30,500 out the door", "30500 OTD"]
)
def test_an_amount_first_total_from_someone_else_cannot_be_used_in_a_correction(
    lead, price
):
    held(BASE.replace(TOTAL, f"{lead} {price} on QT-17."), lead)


@pytest.mark.parametrize("label", [SALE, TOTAL, FEE])
@pytest.mark.parametrize("phrase", PREVIOUS + BUYER + ELSEWHERE + DECLINED)
def test_check_whose_terms_these_are_before_using_the_figures(label, phrase):
    text = phrase.format(label)
    hint = phrase.split("{}")[0].strip() or phrase.split("{}")[1].strip()
    held(BASE.replace(label, text), hint)


@pytest.mark.parametrize(
    "source,cue",
    [
        ("Previous quote:\n" + BASE, "Previous quote"),
        ("Original offer (for reference only)\r\n" + BASE, "Original offer"),
        ("Earlier quote. " + BASE, "Earlier quote"),
        ("Customer request:\n" + BASE, "Customer request"),
        ("Buyer:\n" + BASE, "Buyer"),
        ("Declined offer\n" + BASE, "Declined offer"),
        ("Other dealer's quote:\n" + BASE, "Other dealer"),
        ("These were last week's numbers.\n" + BASE, "last week"),
        (BASE + "\nThose were our old prices.", "old prices"),
        (BASE + "\nThat was the previous quote.", "previous quote"),
        (BASE + "\nThat quote is no longer valid.", "no longer valid"),
        (BASE.replace(SALE, "Original selling price:\r\n$28,320"), "Original"),
        (BASE.replace(TOTAL, "You: $30,500 out the door?"), "You:"),
        (BASE.replace(SALE, "The other vehicle price $28,320"), "other"),
        (BASE.replace(SALE, "On the old one. The car is 28,320."), "old one"),
    ],
)
def test_watch_the_heading_and_the_answer_after_the_worksheet(source, cue):
    held(source, cue)


@pytest.mark.parametrize(
    "sentence",
    [
        "This is the current quote. It replaces the previous quote.",
        "We've updated last week's offer.",
        "These prices replace your original quote.",
        "We are honoring today's offer for another week.",
        "Don't use yesterday's prices. Here's the updated quote.",
        "I saw the earlier email.",
        "It's a previously owned vehicle.",
        "The previous owner kept all records.",
        "The original window sticker is in the car.",
        "The old car has different seats.",
        "I sold another car yesterday.",
        "A similar car has a trunk liner.",
        "I checked your credit last week.",
        "Customer: Are you open Saturday?\nDealer: Yes.",
        "Buyer: Can I have a selling price?\nPat: Sure.",
        "You: What about the other vehicle?\nSales: It has leather.",
        "You asked for a full breakdown. Here it is.",
        "You asked for a price. Here is the offer.",
        "The customer asked for the out the door price. Here it is.",
        "Another buyer offered to come at 3 tomorrow.",
        "We cannot do 30500 miles of free servicing.",
        "I said I could do it yesterday, and here is my price.",
        "Yesterday we offered to help sell your old motorcycle.",
        "A different dealer offered a free wash.",
        "Another dealer's phone number is in the booklet.",
        "My manager declined your request for a free warranty.",
        "Your previous loan application was declined.",
        "Do you still have that old vehicle?",
        "Last week was busy.",
        "The buyer may ask for a different color.",
        "Buyer’s order",
    ],
)
def test_only_link_a_warning_to_an_actual_offer_or_charge(sentence):
    for text in [sentence + "\n" + BASE, BASE + "\n" + sentence]:
        assert row(text, typed=True).rank == 1
        assert read_local(text).quote.claimed_otd == 30500


@pytest.mark.parametrize(
    "price",
    [
        "Current selling price $28,320",
        "As requested, selling price $28,320.",
        "Dealer: Selling price $28,320",
        "Buyer: Please quote this car.\nDealer: Selling price $28,320",
        "You asked for a price. Selling price $28,320",
        "Based on our call yesterday, selling price $28,320",
        "Selling price $28,320 (was $29,100)",
        "Yesterday this car was $29,100.\nSelling price $28,320",
        "Current selling price $28,320. This replaces the old price.",
    ],
)
def test_a_current_answer_has_its_own_price_and_location(price):
    source = BASE.replace(SALE, price)
    result = row(source, typed=True)
    assert result.rank == 1 and result.budget_remaining == 1000
    assert result.evidence_locations["selling_price"].start == source.index("$28,320")


@pytest.mark.parametrize(
    "price,total",
    [
        ("Previous selling price {}", "Out the door {}"),
        ("Selling price {}", "You: Out the door {}"),
        ("Selling price {}", "Out the door {} on another vehicle"),
    ],
)
def test_cropping_the_excerpt_cannot_make_old_terms_current(price, total):
    message, output = worksheet(price, total, cropped=True)
    draft = from_extraction(message, output)
    assert not draft.evidence and not draft.reference and not draft.references
    assert not draft.quote.selling_price and not draft.quote.claimed_otd
    assert not draft.quote.charges
    assert draft.fine_print and draft.notes


@pytest.mark.parametrize("finance", [True, False])
def test_a_restored_earlier_price_cannot_win_or_enter_a_loan_comparison(finance):
    old = read_local(BASE).quote
    old.reviewed = True
    old.source = BASE.replace(FEE, "Original " + FEE)
    if finance:
        old.terms = "finance"
        old.source = old.source.replace(
            "No dealer financing or trade-in required.", "Dealer financing required."
        )
    new = read_local(
        BASE.replace("QT-17", "QT-22")
        .replace("$28,320", "$28,820")
        .replace("$30,500", "$31,000")
    ).quote
    new.reviewed = True
    req = CompareRequest(
        offers=[
            Offer(id="old", reference="QT-17", quote=old, advertised_price="32000"),
            Offer(id="current", reference="QT-22", quote=new),
        ],
        budget="31500",
        require_source=True,
    )
    report = compare(
        CompareRequest.model_validate_json(req.model_dump_json()), today=DAY
    )
    assert report.best_ids == ["current"] and report.savings is None
    stopped, live = report.results
    assert live.rank == 1 and live.budget_remaining == 500
    assert stopped.rank is stopped.budget_remaining is stopped.finance_price is None
    assert stopped.delta_from_listing is None
    assert not stopped.evidence and not stopped.evidence_locations
    assert any(issue.code == "history" for issue in stopped.issues)


@pytest.mark.parametrize(
    "phrase",
    [
        "Yesterday {}",
        "Last week, {}",
        "As of yesterday, {}",
        "My previously quoted {}",
        "Last time I quoted {}",
        "I used to offer a {}",
        "{} (previous)",
        "We could not do a {}",
        "We declined a {}",
        "You: My offer is a {}",
        "You: Please let me know if you can do a {}",
        "First car {}",
        "Another dealer can do a {}",
        "We declined the request for a {}",
    ],
)
def test_an_introduction_does_not_change_the_owner_of_a_price(phrase):
    text = phrase.format(SALE)
    held(BASE.replace(SALE, text), text)


@pytest.mark.parametrize(
    "heading",
    [
        "Here’s the old quote for QT-17",
        "Here is your previous price on QT-17.",
        "Your offer was:",
        "Quote from yesterday:",
        "These are the numbers you sent us.",
        "Here are my targets:",
        "My target numbers:",
        "Your proposed amounts:",
        "These are your requested prices.",
        "You proposed:",
        "The buyer proposed:",
        "I would like to pay the following:",
        "I’d like to pay:",
        "Would you accept these numbers?",
        "Can you match this?",
        "Could you match the following offer?",
        "From: Buyer",
        "As you wrote:",
    ],
)
def test_a_heading_can_be_separated_from_the_first_price(heading):
    held(heading + "\n" + BASE, heading)


def test_an_itemized_bid_can_start_directly_after_the_question():
    question = "Could you accept these numbers?"
    held(question + " " + BASE, question)


@pytest.mark.parametrize(
    "lead",
    [
        "I saw #17 last week.",
        "I drove 40 yesterday.",
        "Call extension 225 for the other car.",
        "I checked AB1234 on the other car.",
        "We spoke about stock QT-17 yesterday.",
        "I saw the other dealer yesterday.",
        "You: Are you free? Dealer: Here you go.",
        "We declined your request for a test drive.",
        "We declined your request for a service appointment.",
        "You asked for a price last week. Here is today's offer.",
        "We delivered 40 last year.",
        "Here are my answers:",
        "We can match this.",
        "I can accept these numbers.",
        "Would you accept this delivery date?",
        "Can you match this color?",
        "You proposed meeting on Friday.",
        "Here are my answers to your requested prices.",
        "We agreed on your proposed amounts.",
        "She requested a test drive last week.",
    ],
)
def test_a_number_and_a_time_are_not_enough_to_make_a_price_historical(lead):
    source = lead + "\n" + BASE
    assert row(source, typed=True).rank == 1
    assert read_local(source).quote.claimed_otd == 30500


@pytest.mark.parametrize(
    "line",
    [
        "We declined your request.",
        "We declined your request for a price match.",
        "We declined your request for a test drive at this price.",
        "We declined your request for a service appointment and this price.",
        "We declined your request for a free warranty. We declined your offer.",
    ],
)
def test_a_refusal_about_the_terms_still_needs_an_answer(line):
    r = row(BASE + "\n" + line, typed=True)
    assert r.rank is None and any(i.code == "unconfirmed" for i in r.issues)


@pytest.mark.parametrize(
    "fee",
    [
        "Dealer processing",
        "Electronic filing",
        "Freight",
        "Delivery",
        "Dealer prep",
        "Admin",
        "Dealer inventory tax",
        "Required add-on: Rear camera",
        "Wheel locks",
        "Documentary charge",
        "Conveyance",
        "Reconditioning",
        "Transportation fee",
    ],
)
@pytest.mark.parametrize("mark", ["Previous", "You:", "Other car:"])
def test_the_lookup_uses_the_same_labels_as_the_worksheet(fee, mark):
    text = f"{mark} {fee} 225"
    held(BASE.replace(FEE, text), text)


@pytest.mark.parametrize(
    "terms",
    [
        "Buyer: No required add-ons. No dealer financing or trade-in required.",
        "You: No required add-ons. No dealer financing or trade-in required.",
        "Me: No financing required. No trade required. No extras required.",
        "Customer: You don't require a trade, right?",
        "You: Is there a fee?",
        "You: Does this include sales tax?",
        "Customer: Can you confirm no further charges?",
        "You: No financing, no trade, please.",
        "You: Dealer financing not required?",
        "You: No dealer fees",
    ],
)
def test_a_buyers_terms_are_not_a_commitment_from_the_dealer(terms):
    source = BASE.rsplit("\n", 1)[0] + "\n" + terms
    held(source, terms.split(":")[0] + ":")


@pytest.mark.parametrize(
    "line",
    [
        "Yesterday I checked the tires.",
        "Last week I sent the invoice.",
        "Last month we hired two salespeople.",
        "The old quote no longer applies.",
        "The previous price was wrong.",
        "You: When can I take a test drive?",
        "You: How old is the vehicle?",
        "You: Can I see a copy of the sales contract?",
        "You: Can I have the selling price?\nDealer: See below.",
        "You: Is a test drive free on Saturday?",
        "As discussed on our call last week, here is the breakdown.",
    ],
)
def test_a_new_sentence_does_not_describe_the_preceding_price(line):
    text = BASE.replace(TOTAL, TOTAL + "\n" + line)
    assert row(text).rank == 1


@pytest.mark.parametrize("phrase", ["Previous", "Customer:", "Other car:"])
def test_a_zero_in_the_other_quote_does_not_verify_there_are_no_fees(phrase):
    text = BASE.replace(FEE, f"{phrase} No dealer fees").replace("$30,500", "$30,275")
    held(text, phrase)


@pytest.mark.parametrize(
    "tax_line",
    [
        "Additional county surtax (1% of first $5,000)",
        "Sales tax 6% plus 1% county on the first $5,000: $1,770",
        "Sales tax is applied to the first $20,000 only.",
        "The first $1,000 of the discount is unconditional.",
        "The last $1,000 is not subject to county tax.",
    ],
)
def test_a_portion_of_a_tax_base_is_not_an_earlier_offer(tax_line):
    result = row(BASE + "\n" + tax_line, typed=True)
    assert not any(issue.code == "history" for issue in result.issues)
    assert any(
        issue.code
        in {"tax_calculation", "unassigned", "source", "credit", "conditional"}
        for issue in result.issues
    )


@pytest.mark.parametrize(
    "question,answer",
    [
        ("Any add ons on it?", "Nope that's it!"),
        ("Any add-ons?", "No add-ons to buy."),
        (
            "Is that with any rebates I'd have to qualify for?",
            "Nope, everybody gets that price.",
        ),
        ("Are there rebates I need to qualify for?", "No, everyone gets that price."),
    ],
)
def test_a_question_with_a_separate_dealer_answer_is_not_a_buyer_claim(
    question, answer
):
    text = f"{BASE}\n[1:27 PM] You: {question}\n[1:28 PM] Sam: {answer}"
    result = row(text, typed=True)
    assert not any(issue.code == "history" for issue in result.issues)
    assert result.evidence_locations["selling_price"].start == text.index("$28,320")


@pytest.mark.parametrize(
    "question,answer",
    [
        ("Any add ons on it?", ""),
        ("Any add-ons?", "You: No."),
        ("Any add-ons?", "Dealer: It depends."),
        ("No required add-ons.", "Dealer: No."),
        ("Your selling price is $28,320, correct?", "Dealer: No."),
        ("Any add-ons? No financing needed.", "Dealer: No."),
        ("Any add-ons?", "Dealer: No, except wheel locks."),
        ("Any add-ons for $225?", "Dealer: No."),
    ],
)
def test_a_buyer_turn_cannot_erase_a_term_or_supply_a_price(question, answer):
    text = f"{BASE}\nYou: {question}\n{answer}".rstrip()
    held(text, "You:")


@pytest.mark.parametrize(
    "line",
    [
        "Previously required tint $250 has been removed.",
        "Previously mandatory wheel locks $350 waived.",
        "Previous warranty $500 removed.",
        "Optional wheel locks $500 declined.",
        "Protection package $495 was declined.",
    ],
)
def test_a_conclusively_removed_product_is_not_a_second_offer(line):
    text = BASE + "\n" + line
    live = read_local(text).quote
    assert live.selling_price == 28320 and len(live.charges) == 3
    assert row(text).rank == 1


@pytest.mark.parametrize(
    "line",
    [
        "Previously required tint $250 has been removed if you finance.",
        "Previously required tint $250 removed.\nOnly if you trade.",
        "Previously required tint $250 waived.\nOnly for first responders.",
        "Previously required tint $250 removed\nif approved.",
        "Previously mandatory wheel locks $350 haven't been waived.",
        "Previous warranty $500 removed only with our loan.",
        "Original selling price $28,320 removed.",
        "Previous out-the-door price $30,500 declined.",
        "You: Previous warranty $500 removed.",
        "Optional wheel locks $500 declined. Yesterday’s selling price $28,320",
    ],
)
def test_a_price_or_a_conditional_waiver_is_still_unresolved(line):
    text = BASE + "\n" + line
    assert row(text, typed=True).rank is None
    assert not read_local(text).quote.claimed_otd


@pytest.mark.parametrize(
    "line",
    [
        "Original $27,966 still stands with your bank.",
        "Original $27,966.00 still stands with your own lender.",
        "Previous $27966 still applies with your bank.",
        "Original $27,966 still stands with\noutside financing.",
    ],
)
def test_a_reaffirmed_outside_price_is_a_reference_only(line):
    from tests.integration.test_simultaneous_prices import MANAGER, check, pair

    text = MANAGER[: MANAGER.index("Original")] + line
    option = read_local(text)
    assert option.quote.claimed_otd == 27554
    assert not option.quote.selling_price
    result = check(pair(dealer=text)).results[0]
    assert result.rank is result.budget_remaining is None
    assert result.lender_comparison.outside_price == 27966
    assert result.lender_comparison.dealer_price == 27554


@pytest.mark.parametrize(
    "line",
    [
        "Original $27,966 used to apply with your bank.",
        "Original $27,966 still stands with your bank if you trade.",
        "Original $27,966 still stands with your bank, subject to approval.",
        "You: Original $27,966 still stands with your bank.",
        "Original $27,966 still stands.",
        "Original selling price $27,966 still stands with your bank.",
        "Original $27,966 still stands with your bank?",
        "A different dealer said Original $27,966 still stands with your bank.",
    ],
)
def test_an_old_number_cannot_become_a_current_loan_price_by_mentioning_a_bank(line):
    from tests.integration.test_simultaneous_prices import MANAGER

    text = MANAGER[: MANAGER.index("Original")] + line
    draft = read_local(text)
    assert draft.quote.claimed_otd is None
    assert not draft.evidence


def test_a_reaffirmed_outside_price_cannot_be_used_as_a_charge():
    line = "Original $225 still stands with your bank."
    result = row(BASE.replace(FEE, line), typed=True)
    assert result.rank is None
    assert "charges.0" not in result.evidence
    assert any(issue.code == "source" for issue in result.issues)


@pytest.mark.parametrize(
    "lead",
    [
        "Previous",
        "Buyer offered",
        "You requested a",
        "Another dealership offered",
    ],
)
@pytest.mark.parametrize(
    "line",
    [
        "TOTAL OUT THE DOOR (cash) ........ $30,500.00",
        "Out the door ···· 30500",
        "OTD (cash): 30500",
        "$30,500 total OTD",
    ],
)
def test_decorated_total_still_belongs_to_the_person_or_time_on_the_line_above(
    lead, line
):
    held(BASE.replace(TOTAL, lead + "\n" + line), lead)
