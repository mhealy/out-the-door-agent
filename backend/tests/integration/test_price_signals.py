"""A matching integer is not enough support for a missing dollar amount."""

from decimal import Decimal

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.evidence_validation import EvidenceValidationError
from app.services.quote_reader import from_extraction
from app.services.quote_text import read_local
from tests.integration.test_inbox_citations import worksheet
from tests.integration.test_included_costs import BASE, DAY, row

OTHER_NUMBERS = [
    "Parking spot {}",
    "Auction lane: {}",
    "Office extension\n{}",
    "EV range: {}",
    "Delivery queue {}.",
    "Ask for {} at the front desk.",
    "Front desk: {}",
    "{} photographs",
    "{}",
]
FIELDS = [
    ("charges.0", "Doc fee $225", "225"),
    ("selling_price", "Selling price $28,320", "28320"),
    ("claimed_otd", "Out the door $30,500", "30500"),
]


@pytest.mark.parametrize("other", OTHER_NUMBERS)
@pytest.mark.parametrize("field,original,amount", FIELDS)
def test_a_matching_number_needs_some_evidence_it_is_money(
    other, field, original, amount
):
    text = BASE.replace(original, other.format(amount))
    r = row(text, typed=True)
    assert r.rank is r.finance_price is r.budget_remaining is None
    assert field not in r.evidence
    assert not any(i.code == "math" for i in r.issues)


@pytest.mark.parametrize("other", OTHER_NUMBERS)
@pytest.mark.parametrize("field,original,amount", FIELDS)
def test_the_real_amount_after_an_unrelated_number_still_counts(
    other, field, original, amount
):
    original_text = original.replace("$", "").replace(",", "")
    text = BASE.replace(original, other.format(amount) + "\n" + original_text)
    r = row(text, typed=True)
    assert r.rank == 1
    assert r.evidence_locations[field].start == text.index(
        original_text
    ) + original_text.index(amount)


@pytest.mark.parametrize(
    "line",
    [
        "Doc fee 225",
        "225 Doc fee",
        "County permit fee 225",
        "Processing $225",
        "Handling 225.00",
        "225.00 Handling",
        "Currency conversion USD 225",
        "Processing 225 dollars",
        "Processing 225 USD",
        "Guest service 225 USD",
        "Guest service 225 dollars",
    ],
)
def test_a_buyer_can_identify_real_amounts_even_when_the_reader_cannot(line):
    source = BASE.replace("Doc fee $225", line)
    r = row(source, typed=True)
    assert r.rank == 1
    assert r.evidence_locations["charges.0"].start == source.index(
        "$225" if "$" in line else "225"
    )


@pytest.mark.parametrize(
    "wording,code",
    [
        ("Processing 225 USD", "source"),
        ("Processing 225 dollars", "source"),
        ("Guest service 225 USD", "unassigned"),
        ("Guest service USD 225", "unassigned"),
        ("Guest service 225 dollars", "unassigned"),
    ],
)
def test_an_explicit_omitted_cost_still_needs_an_answer(wording, code):
    r = row(BASE + "\n" + wording, typed=True)
    assert r.rank is None and r.budget_remaining is None
    assert any(i.code == code for i in r.issues)


@pytest.mark.parametrize("crop", [True, False])
@pytest.mark.parametrize(
    "other", ["Auction lane: {}", "EV range {}", "Product series {}"]
)
def test_a_cropped_model_citation_does_not_make_a_price(other, crop):
    message, output = worksheet(other, "Out the door {}", cropped=crop)
    message.body = message.body.replace("26,700.00", "26700")
    output.evidence[0].excerpt = output.evidence[0].excerpt.replace(
        "26,700.00", "26700"
    )
    with pytest.raises(EvidenceValidationError):
        from_extraction(message, output)
    kept = from_extraction(message, output, keep_supported_fields=True)
    assert kept.omitted_fields == ["selling_price"]
    assert kept.quote.selling_price is None
    assert kept.quote.claimed_otd == 29400
    assert len(kept.quote.charges) == 3


@pytest.mark.parametrize("crop", [True, False])
def test_cropped_digits_can_still_back_a_genuine_labeled_price(crop):
    message, output = worksheet("Selling price {}", "Out the door {}", cropped=crop)
    message.body = message.body.replace("26,700.00", "26700")
    output.evidence[0].excerpt = output.evidence[0].excerpt.replace(
        "26,700.00", "26700"
    )
    result = from_extraction(message, output)
    assert result.quote.selling_price == 26700
    assert not result.omitted_fields


SERIES = [
    "Thats 28,320 sale price, 225 doc, 1,770.00 tax and 185 tags/title.",
    "That’s 28320.00 for the car, 225 doc fee and 1770.00 for tax, 185 for title and plates.",
    "How I get there: 28,320.00 for the car, 225.00 doc fee, 1770.00 tax, 185.00 registration and plates.",
    "28320.00 + 225 doc fee + 1770.00 tax + 185.00 title/registration",
    "28,320 selling price + 225 doc fee + 1,770 tax + 185 title and registration",
    "Car 28,320.00, doc fee 225.00, tax 1,770.00, title and registration 185.00.",
    "Selling price 28320. Then we have a 225.00 doc fee and 1,770.00 tax, and 185.00 for title, registration and plates.",
]


def breakdown(line):
    header, *_, total, terms = BASE.splitlines()
    return f"{header}\n{line}\n{total}\n{terms}"


@pytest.mark.parametrize("line", SERIES)
def test_read_a_price_list_written_as_a_sentence_or_sum(line):
    text = breakdown(line)
    r = row(text, typed=True)
    assert r.rank == 1 and r.calculated_total == 30500
    for i, amount in enumerate(["225", "1,770" if "1,770" in text else "1770", "185"]):
        assert r.evidence_locations[f"charges.{i}"].start == text.index(amount)
    higher = row(text.replace("$30,500", "$31,000"), typed=True, total="31000")
    assert higher.rank is None and higher.difference == -500
    assert any(i.code == "math" and "$500.00" in i.detail for i in higher.issues)


@pytest.mark.parametrize(
    "line",
    [
        "Thats 28,320 sale price, 225 tax, 1,770.00 doc and 185 tags/title.",
        "28,320.00 + 225 tax + 1770.00 doc fee + 185.00 registration",
        "28,320.00 selling price, 225 tax, 1770.00 for the doc fee and 185 title.",
    ],
)
def test_a_typed_breakdown_may_not_swap_the_government_and_dealer(line):
    r = row(breakdown(line), typed=True)
    assert r.rank is r.budget_remaining is None
    assert "charges.0" not in r.evidence and "charges.1" not in r.evidence


@pytest.mark.parametrize(
    "words",
    [
        "Your trade is worth 28,320 for the car",
        "Value of your car 28,320",
        "Parking spot 28320",
        "We owe 28320 for the car",
        "You are asking 28320 sale price",
        "Estimated 28320 sale price",
        "This is the old price. VIN number: 28320",
        "28320",
    ],
)
@pytest.mark.parametrize("prefix", ["", "Reminder.\n\n", "Hi there.\r\n \r\n"])
def test_an_unrelated_number_in_front_of_real_fees_is_still_not_a_price(words, prefix):
    r = row(
        breakdown(prefix + words + ", 225 doc, 1770.00 tax and 185 title."), typed=True
    )
    assert r.rank is None and "selling_price" not in r.evidence


@pytest.mark.parametrize(
    "label", ["for tax title and plates", "for tax, title and registration"]
)
def test_one_printed_government_amount_is_evidence_only_once(label):
    text = breakdown(f"That's 28,320 for the car, 225 doc fee and 1955.00 {label}.")
    quote = read_local(BASE).quote
    quote.reviewed = True
    quote.source = text
    quote.charges = quote.charges[:2]
    quote.charges[1].name = "Tax, title and registration"
    quote.charges[1].amount = Decimal(1955)
    request = CompareRequest(
        offers=[Offer(id="test", reference="QT-17", quote=quote)], require_source=True
    )
    assert compare(request, today=DAY).results[0].rank == 1
    assert row(text, typed=True).rank is None


@pytest.mark.parametrize(
    "words",
    [
        "Car 28320, 212 miles",
        "28320 for the car, 12 keys",
        "Car 28320, 8000 mile warranty",
        "Car 28320, 2 photos",
    ],
)
def test_a_count_after_a_vehicle_number_cannot_act_like_a_price_list(words):
    r = row(BASE.replace("Selling price $28,320", words), typed=True)
    assert r.rank is None and "selling_price" not in r.evidence
