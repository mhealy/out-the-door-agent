"""A buyer or a model cannot use a dealer identifier as a dollar amount."""

import pytest

from app.services.evidence_validation import EvidenceValidationError
from app.services.quote_reader import from_extraction
from app.services.quote_text import read_local
from tests.integration.test_inbox_citations import worksheet
from tests.integration.test_included_costs import BASE, row

CODES = [
    "Dealer ID: {}",
    "Dealer number {}",
    "Dealer #{}",
    "Option code {}",
    "Option #{}",
    "Option package ID {}",
    "Port option code\n{}",
    "Customer ID\n{}",
    "Order option code {}",
    "Equipment ID: {}",
    "Part number: {}",
    "Serial no. {}",
    "Salesperson #{}",
    "Sales rep code {}",
    "Dealer rep\nID: {}",
    "Dealer code = {}",
    "Vehicle code {}",
    "Factory code {}",
    "Paint code {}",
    "Color code {}",
    "Stock no. {}",
    "Unit no. {}",
    "Unit #{}",
    "SKU {}",
    "VIN: {}",
    "Lot #{}",
    "Access code {}",
    "Confirmation number {}",
    "Order ref: {}",
    "Quote nO. {}",
    "Invoice #{}",
    "Reference number {}",
    "Membership number {}",
    "Customer number {}",
    "Mobile: {}",
    "Work phone {}",
    "Year {}",
    "Year of manufacture {}",
    "{} Dealer ID",
    "{} option code",
    "{} - Part number",
]


@pytest.mark.parametrize("label", CODES)
@pytest.mark.parametrize(
    ("field", "line", "amount"),
    [
        ("selling_price", "Selling price $28,320", "28320"),
        ("claimed_otd", "Out the door $30,500", "30500"),
        ("charges.0", "Doc fee $225", "225"),
    ],
)
def test_a_missing_amount_cannot_borrow_the_identifier(label, field, line, amount):
    text = BASE.replace(line, label.format(amount))
    suggested = read_local(text)
    assert (
        field not in suggested.evidence
        or field == "charges.0"
        and "225" not in suggested.evidence[field]
    )
    r = row(text, typed=True)
    assert r.rank is r.budget_remaining is r.finance_price is None
    assert field not in r.evidence
    assert all(i.code != "math" for i in r.issues)


@pytest.mark.parametrize("label", CODES)
def test_keep_a_separate_genuine_amount_and_point_to_the_correct_occurrence(label):
    prefix = "🚘 " + label.format("28320") + "\n"
    text = prefix + BASE.replace("28,320", "28320")
    for typed in [False, True]:
        r = row(text, typed=typed)
        if label.startswith("Stock"):
            # A different stock number also challenges the vehicle's identity.
            assert r.rank is None and any(i.code == "identity" for i in r.issues)
        else:
            assert r.rank == 1 and r.difference == 0
            assert r.evidence_locations["selling_price"].start == text.index("$28320")


@pytest.mark.parametrize(
    "label",
    [
        "Dealer ID: {}",
        "Option code {}",
        "Part number {}",
        "Customer ID: {}",
        "VIN {}",
        "Stock no. {}",
        "Unit no. {}",
        "Dealer code: {}",
        "Sales rep ID {}",
    ],
)
@pytest.mark.parametrize("cropped", [True, False])
def test_an_identifier_is_not_ai_price_evidence_even_if_the_excerpt_drops_the_label(
    label, cropped
):
    message, output = worksheet(label, "OTD {}", cropped=cropped)
    message.body = message.body.replace("26,700.00", "26700")
    output.evidence[0].excerpt = output.evidence[0].excerpt.replace(
        "26,700.00", "26700"
    )
    with pytest.raises(EvidenceValidationError):
        from_extraction(message, output)
    kept = from_extraction(message, output, keep_supported_fields=True)
    assert kept.omitted_fields == ["selling_price"]
    assert kept.quote.selling_price is None
    assert kept.quote.terms == "unknown" and not kept.quote.reviewed
    assert kept.quote.claimed_otd == 29400
    assert len(kept.quote.charges) == 3


@pytest.mark.parametrize(
    "line",
    [
        "Dealer ID: 120. Selling price 28,320",
        "Dealer ID: 120; Selling price $28,320",
        "SKU 120. 28320 selling price",
        "Option code 120. 28,320 selling price",
        "Port option code 120. Vehicle price: 28320",
        "Dealer number 120\nSelling price\n28320",
        "Stock no. QT-17\nSelling price 28320",
        "Unit selling price: $28,320",
    ],
)
def test_an_identifier_must_not_hide_the_actual_price(line):
    text = BASE.replace("Selling price $28,320", line)
    for typed in [False, True]:
        r = row(text, typed=typed)
        assert r.rank == 1 and r.calculated_total == 30500
        assert "120" not in r.evidence["selling_price"]
