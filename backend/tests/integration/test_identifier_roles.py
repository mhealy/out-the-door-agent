"""A buyer or a model cannot use a dealer identifier as a dollar amount."""

import pytest

from app.services.evidence_validation import EvidenceValidationError
from app.services.quote_reader import from_extraction
from app.services.quote_text import read_local, scan_source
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
    "File number:\n{}",
    "Cust no. {}",
    "Receipt number:\n{}",
    "Phone number: {}",
    "Model number:\r\n {}",
    "Contact number {}",
    "Inventory no. {}",
    "Serial: {}",
    "SKU number {}",
    "Option package no. {}",
    "Odometer:\n{}",
    "Odometer reading\n{}",
    "Dealer ref. {}",
    "Item #{}",
    "Form no. {}",
    "Transaction #{}",
    "Mobile #: {}",
    "Work tel. {}",
    "Contract #{}",
    "Cell number {}",
    "Policy #{}",
]

# A partial VIN or a second stock number can also trigger an identity
# check. That is independent of whether it supports a dollar amount.
VEHICLE_CODES = [
    "VIN number:\n{}",
    "VIN no. {}",
    "VIN digits:\n{}",
    "VIN ending in {}",
    "VIN suffix: {}",
    "VIN #:\n{}",
    "VIN: #{}",
    "VIN ends with {}",
    "VIN last 4: {}",
    "VIN (last 6)\n{}",
    "VIN ending:\n{}",
    "VIN end: {}",
    "STK no. {}",
    "Plate no. {}",
    "Registration no. {}",
]


@pytest.mark.parametrize("label", CODES + VEHICLE_CODES)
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
        "VIN suffix:\n{}",
        "Odometer reading:\n{}",
        "SKU number {}",
        "Contact number: {}",
        "Receipt number: {}",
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
        "Model price. Selling price: $28,320",
        "Receipt number 120. Selling price: 28320",
        "Model number 120. 28,320 selling price",
        "Odometer reading:\n120\nSelling price:\n28,320",
    ],
)
def test_an_identifier_must_not_hide_the_actual_price(line):
    text = BASE.replace("Selling price $28,320", line)
    for typed in [False, True]:
        r = row(text, typed=typed)
        assert r.rank == 1 and r.calculated_total == 30500
        assert "120" not in r.evidence["selling_price"]


@pytest.mark.parametrize("label", VEHICLE_CODES)
def test_a_second_identity_can_hold_the_car_but_cannot_replace_a_real_amount(label):
    text = label.format("225") + "\n" + BASE
    for typed in [False, True]:
        result = row(text, typed=typed)
        if label.startswith("STK") and not typed:
            # Conflicting stock numbers can suppress the entire suggestion.
            assert any(issue.code == "identity" for issue in result.issues)
            continue
        assert result.evidence_locations["charges.0"].start == text.index("$225")


@pytest.mark.parametrize(
    "name", ["VIN etching", "Registration", "License plate", "Dealer doc fee"]
)
def test_an_actual_charge_is_still_required_next_to_a_record_number(name):
    source = BASE + f"\nReceipt number: 225\n{name} $225"
    result = row(source, typed=True)
    assert result.rank is result.finance_price is result.budget_remaining is None
    assert result.evidence_locations["charges.0"].start == source.index("$225")


@pytest.mark.parametrize(
    "line",
    [
        "VIN (last 6): 225",
        "VIN last 4 digits\n225",
        "Last 4 of your VIN: 225",
        "VIN ending in: 225",
        "VIN suffix: #225",
        "Vehicle identification number: 225",
        "VIN no. is 225",
    ],
)
def test_neither_the_vin_fragment_nor_its_length_is_a_price(line):
    assert not scan_source(line).amounts
