"""The price of this car and its full purchase price each need evidence."""

from decimal import Decimal

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.evidence_validation import EvidenceValidationError
from app.services.quote_reader import from_extraction
from app.services.quote_text import read_local
from tests.integration.test_inbox_citations import worksheet
from tests.integration.test_included_costs import BASE, DAY, row

OTHER_VALUES = [
    "Your trade is worth {}.",
    "Your trade-in appraisal is {}",
    "Your purchase target was {}.",
    "The amount you are asking for is {}.",
    "Comparable sales {}",
    "You told us your budget was {}.",
    "Customer offered {}",
    "We paid {} for it",
    "Your outstanding balance is {}",
    "We're offering {} for your car.",
    "You owe {} on your current car",
    "This is what it cost new: {}",
    "You are asking {} sale price",
    "West's bid was {}",
    "You: The car is {}.",
    "You: so {} total",
    "Projected value after three years: {}",
    "Last year the price on it was {}",
    "The last one went for {}.",
    "Your old price was {}",
    "Your SUV is worth {}.",
    "Your vehicle costs {}",
    "Your budget:\n{}",
    "Price of the warranty: {}",
    "Re: Trade\n\n{} for the car",
]


@pytest.mark.parametrize("phrase", OTHER_VALUES)
@pytest.mark.parametrize(
    "before,field,digits",
    [
        ("Selling price $28,320", "selling_price", "28,320"),
        ("Out the door $30,500", "claimed_otd", "30,500"),
    ],
)
@pytest.mark.parametrize("currency", [True, False])
def test_other_dollar_figures_cannot_supply_a_price(
    phrase, before, field, digits, currency
):
    amount = "$" + digits if currency else digits + ".00"
    text = BASE.replace(before, phrase.format(amount))
    r = row(text, typed=True)
    assert r.rank is r.finance_price is r.budget_remaining is None
    assert field not in r.evidence
    assert not any(i.code == "math" for i in r.issues)


@pytest.mark.parametrize(
    "phrase",
    [
        "33,850.00 - our price on the car",
        "Vehicle 28320 miles",
        "Unit 28320",
        "Car 28320, 225 parking spaces",
        "The offer for your vehicle is $28,320",
        "My budget is 28,320.00",
        "Out the door target is $28,320",
    ],
)
def test_similar_words_are_not_a_sale_price(phrase):
    r = row(BASE.replace("Selling price $28,320", phrase), typed=True)
    assert r.rank is None and "selling_price" not in r.evidence


@pytest.mark.parametrize(
    "line",
    [
        "28,320 - our price on the car",
        "28,320 - our price on the vehicle",
        "Vehicle 28,320",
        "Unit 28,320",
        "Truck 28,320.00",
        "Price on it is 28320",
        "The car costs $28,320",
        "The car itself: $28,320",
        "We are selling it for $28,320",
        "We are asking $28,320 for the vehicle.",
        "the car is $28,320 and our doc fee is $225",
        "The sedan is 28,320 after discount, doc fee is 225",
        "Sale price:\n28,320",
    ],
)
def test_buyer_corrected_vehicle_prices_keep_their_specific_role(line):
    text = BASE.replace("Selling price $28,320", line)
    if "doc fee" in line:
        text = text.replace("\nDoc fee $225", "")
    r = row(text, typed=True)
    assert r.rank == 1
    location = r.evidence_locations["selling_price"]
    assert (
        Decimal(r.evidence["selling_price"].replace("$", "").replace(",", "")) == 28320
    )
    assert location.start == text.index(r.evidence["selling_price"])


@pytest.mark.parametrize(
    "line",
    [
        "so 30,500 total",
        "So 30,500 total and you drive it home.",
        "So 30,500 total and u ride.",
        "Total drive out for the Alder Cove SE is 30,500.00 (stock QT-17).",
        "Your out the door on the Alder Cove is $30,500.",
        "So out the door you pay $30,500 and nothing more.",
        "Out the door you're at $30,500.",
        "[2:20 PM] Sam: so 30,500 total",
        "Total cash price $30,500",
    ],
)
def test_confirming_a_written_total_is_separate_from_guessing_one(line):
    text = BASE.replace("Out the door $30,500", line)
    r = row(text, typed=True)
    assert r.rank == 1
    location = r.evidence_locations["claimed_otd"]
    assert r.evidence["claimed_otd"] in {"30,500", "$30,500", "30,500.00"}
    assert location.start == text.index(r.evidence["claimed_otd"])


@pytest.mark.parametrize("crop", [True, False])
@pytest.mark.parametrize(
    "other",
    [
        "Your trade is worth $ {}",
        "You are asking $ {} for the car",
        "My budget is $ {}",
    ],
)
def test_finding_the_digits_in_an_excerpt_is_not_proof_of_the_price(other, crop):
    message, output = worksheet(other, "Out the door {}", cropped=crop)
    with pytest.raises(EvidenceValidationError):
        from_extraction(message, output)
    kept = from_extraction(message, output, keep_supported_fields=True)
    assert kept.omitted_fields == ["selling_price"]
    assert kept.quote.selling_price is None
    assert kept.quote.claimed_otd == 29400
    assert not kept.quote.reviewed


@pytest.mark.parametrize(
    "line", ["$28,320 for the vehicle", "Our price on the car: 28320"]
)
def test_a_buyer_mapping_is_not_a_new_automatic_suggestion(line):
    q = read_local(line).quote
    assert q.selling_price is None and not q.reviewed


@pytest.mark.parametrize(
    "line",
    [
        "Here is the breakdown. So out the\ndoor you pay $30,500 and nothing more.",
        "Here is the breakdown. So out\nthe door you pay $30,500 and nothing more.",
        "Altogether you would be at $30,500 out\nthe door.",
        "Altogether you would be at $30,500 out the\ndoor.",
        "Which puts you at $30,500 out the\ndoor cash.",
        "Best out-the-door on the Cove Hybrid in Ocean Blue is $30,500 registered in Maricopa County.",
    ],
)
def test_the_same_total_keeps_its_evidence_when_a_mail_app_wraps_it(line):
    text = BASE.replace("Out the door $30,500", line)
    assert row(text, typed=True).rank == 1


@pytest.mark.parametrize(
    "line",
    [
        "Altogether you would be at $30,500 out\n\nthe door.",
        "You: So out the\ndoor you pay $30,500 and nothing more.",
        "Your target is $30,500 out\nthe door.",
        "Total drive out after using your trade is $30,500.",
        "Total drive out for the Trade is 30,500.00.",
        "The payment on the Cove Hybrid is $30,500 and nothing more.",
        "Your out the door budget on the car is $30,500.",
    ],
)
def test_a_heading_or_unrelated_phrase_cannot_supply_wrapped_terms(line):
    text = BASE.replace("Out the door $30,500", line)
    assert row(text, typed=True).rank is None


@pytest.mark.parametrize(
    "line",
    [
        "Selling price (destination is in there) 28,320.00",
        "Selling price (destination included) 28,320",
        "28,320.00 car",
    ],
)
def test_keep_a_current_printed_car_price_beside_its_costs(line):
    text = BASE.replace("Selling price $28,320", line)
    assert row(text, typed=True).rank == 1


@pytest.mark.parametrize(
    "context",
    [
        "Your trade is worth {}.",
        "Your trade-in appraisal is {}",
        "You told us your budget was {}.",
        "Customer offered {}",
        "You are asking {} sale price",
        "Your purchase target was {}.",
    ],
)
def test_do_not_count_a_target_or_a_trade_as_a_missing_fee(context):
    text = BASE.replace("Doc fee $225", context.format("$225"))
    result = row(text, typed=True)
    assert result.rank is None and "charges.0" not in result.evidence
    assert not any(i.code in {"unassigned", "math"} for i in result.issues)
    # The same number next to a real fee is independent evidence.
    actual = row(BASE + "\n" + context.format("$225"), typed=True)
    assert actual.evidence_locations["charges.0"].start == BASE.index("$225")


@pytest.mark.parametrize(
    "index,label,group",
    [
        (0, "Auction lane: 26700", "selling_price"),
        (0, "26700", "selling_price"),
        (1, "Office extension 225", "dealer_fees"),
        (2, "Closing sequence 2325", "government_fees"),
        (4, "Parking spot: 29400", "claimed_otd"),
        (4, "29400", "claimed_otd"),
    ],
)
def test_the_cited_occurrence_must_be_the_one_that_supports_the_amount(
    index, label, group
):
    message, output = worksheet("Selling price {}", "Out the door {}")
    # Same value, different printing. The citation cannot have come from the genuine row.
    message.body = f"🚗\n{label}\n" + message.body
    output.evidence[index].excerpt = label
    with pytest.raises(EvidenceValidationError):
        from_extraction(message, output)
    reduced = from_extraction(message, output, keep_supported_fields=True)
    assert reduced.omitted_fields == [group]
    assert label not in reduced.evidence.values()
    assert len(reduced.quote.charges) == (2 if index in (1, 2) else 3)
    if group == "selling_price":
        assert reduced.quote.selling_price is None
    if group == "claimed_otd":
        assert reduced.quote.claimed_otd is None


@pytest.mark.parametrize(
    "excerpt", ["26,700.00", "$26,700.00", "Selling price $26,700.00"]
)
def test_a_citation_can_omit_the_currency_mark_but_must_point_to_the_price(excerpt):
    message, output = worksheet("Selling price ${}", "Out the door {}")
    message.body = "📧 Office extension: 26700\n" + message.body
    output.evidence[0].excerpt = excerpt
    kept = from_extraction(message, output)
    assert kept.quote.selling_price == 26700
    assert kept.evidence["selling_price"] == excerpt


def test_a_repeated_selling_price_can_be_supported_by_its_second_label():
    message, output = worksheet("Selling price {}", "Out the door {}")
    message.body = "Our sale price is $26,700.00.\n" + message.body
    kept = from_extraction(message, output)
    assert kept.evidence["selling_price"] == "Selling price 26,700.00"


@pytest.mark.parametrize(
    "line,valid",
    [
        ("The car is 2027.", False),
        ("The vehicle: 2027", False),
        ("The vehicle: 28320", False),
        ("The sedan is 2027. It just arrived.", False),
        ("The car is $2027.", True),
        ("The car is 2,027.00.", True),
        ("The car costs 2027.", True),
        ("Selling price 2027", True),
        ("We are asking 2027 for the car.", True),
    ],
)
def test_a_vehicle_year_or_unit_number_needs_real_price_language(line, valid):
    q = read_local(BASE).quote
    q.reviewed = True
    q.selling_price = Decimal(28320 if "28320" in line else 2027)
    q.claimed_otd = q.selling_price + Decimal(2180)
    q.source = BASE.replace("Selling price $28,320", line).replace(
        "$30,500", f"${q.claimed_otd:,}"
    )
    req = CompareRequest(
        offers=[Offer(id="qt", reference="QT-17", quote=q)], require_source=True
    )
    result = compare(req, today=DAY).results[0]
    assert ("selling_price" in result.evidence) == valid
    assert result.rank == (1 if valid else None)


PARAGRAPH_ITEMS = (
    " That's 28,320 for the car, 225 doc, 1,770 tax and 185 title and registration. "
    "No add-ons, no trade or financing required."
)
PARAGRAPH = "Hi, I can do 30,500 out the door on QT-17." + PARAGRAPH_ITEMS


@pytest.mark.parametrize(
    "statement",
    [
        "Hi, I can do 30,500 out the door on QT-17.",
        "We can do 30500 OTD on stock QT-17.",
        "I can offer 30,500.00 out-the-door for QT-17.",
    ],
)
def test_an_explicit_offer_can_verify_a_correction_but_not_fill_in_a_worksheet(
    statement,
):
    text = statement + PARAGRAPH_ITEMS
    assert read_local(text).quote.claimed_otd is None
    assert row(text).rank is None
    checked = row(text, typed=True)
    assert checked.rank == 1 and checked.budget_remaining == 1000
    assert len(checked.evidence_locations) == 5
    for field, digits in [
        ("claimed_otd", "30"),
        ("selling_price", "28,320"),
        ("charges.0", "225"),
        ("charges.1", "1,770"),
        ("charges.2", "185"),
    ]:
        assert checked.evidence_locations[field].start == text.index(digits)


def test_an_approval_still_pending_at_the_end_of_a_paragraph_prevents_comparison():
    result = row(PARAGRAPH + " My manager has not approved it.", typed=True)
    assert result.rank is result.finance_price is result.budget_remaining is None
    assert any(i.code == "unconfirmed" for i in result.issues)


def test_a_confirmed_paragraph_keeps_a_real_shortfall_and_any_competing_price():
    different = PARAGRAPH.replace("30,500", "31,000")
    r = row(different, typed=True, total="31000")
    assert r.rank is r.budget_remaining is None
    assert r.difference == -500 and any(i.code == "math" for i in r.issues)
    for text in [
        PARAGRAPH + "\nWe can do 31,000 out the door.",
        different + "\nOut the door $30,500",
    ]:
        conflict = row(text, typed=True)
        assert conflict.rank is conflict.budget_remaining is None
        assert any(i.code == "price_conflict" for i in conflict.issues)


@pytest.mark.parametrize(
    "start",
    [
        "You asked for",
        "I can't do",
        "Yesterday we could do",
        "Customer: I can do",
        "You said, I can do",
        "If approved, I can do",
        "If you trade, we can do",
        "For example, I can offer",
    ],
)
def test_a_correction_cannot_turn_a_bid_or_a_condition_into_a_current_offer(start):
    result = row(PARAGRAPH.replace("Hi, I can do", start), typed=True)
    assert result.rank is result.finance_price is result.budget_remaining is None


@pytest.mark.parametrize(
    "tail",
    [
        "out the door?",
        "out the door after your trade.",
        "out the door on QT-17 if approved.",
        "out the door estimate.",
        "out the door excluding title.",
        "miles.",
        "out of pocket.",
    ],
)
def test_an_offer_needs_an_explicit_total_and_applicable_terms(tail):
    result = row(PARAGRAPH.replace("out the door on QT-17.", tail), typed=True)
    assert result.rank is result.finance_price is result.budget_remaining is None
