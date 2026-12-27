"""Only compare the vehicle the dealer actually priced."""

from datetime import date

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local, scan_source

VIN = "1HGCM82633A004352"
QUOTE = (
    "Selling price $24,500. Doc fee $225. Tax $2,400. "
    "No required add-ons. No financing or trade-in required. Your cash OTD is $27,125."
)


def check(listing: str, identity: str):
    # Deliberately model a buyer overlooking a conflict in the pasted original.
    quote = read_local(QUOTE).quote
    quote.source = f"{identity}. {QUOTE}"
    quote.reviewed = True
    offer = Offer(id="one", reference=listing, quote=quote)
    return compare(
        CompareRequest(offers=[offer], budget="28000"), today=date(2026, 9, 1)
    ).results[0]


@pytest.mark.parametrize(
    ("dealer", "key"),
    [
        ("Stock #123/99", "123/99"),
        ("Stock No. A-045/B", "A-045/B"),
        ("Stock: #HV-345", "HV-345"),
        ("Stk. No. C-0035", "C-0035"),
        ("STK: 00001", "00001"),
        ("STOCK #U_224.01", "U_224.01"),
        ("Stock #Q‑937", "Q-937"),
        ("Stock STK-301", "STK-301"),
        ("Stock no: 21993", "21993"),
        ("VIN # 1HG CM8263 3A004352", VIN),
        ("Vin: 1hgc-m8263-3a004352", VIN),
        ("VIN\n1HGCM8263\n3A004352", VIN),
        ("VIN No. 1HGCM82633A004352", VIN),
        (VIN.lower(), VIN),
    ],
)
def test_reads_complete_identifiers_and_matches_labels(dealer, key):
    draft = read_local(f"{dealer}. {QUOTE}")
    assert draft.reference == key
    assert check(key, dealer).status == "ready"
    assert check(dealer, dealer).status == "ready"


@pytest.mark.parametrize(
    "text",
    [
        "In stock 2026 Honda Civic",
        "In stock 36 days",
        "Out of stock 12/20",
        "Stock photos only.",
        "Stocking 500 cars",
        "VIN available on request.",
        "VIN ending in 004352",
        "Stocked 12 days ago.",
        "Optional VIN etching $225.",
    ],
)
def test_ordinary_prose_is_not_a_vehicle_number(text):
    assert read_local(text).reference == ""
    assert check("NY-123", text).status == "ready"


def test_vin_etching_is_a_charge_question_and_never_a_vehicle_number():
    # The worksheet already has a $225 doc fee. It cannot silently account
    # for a different product with that same amount and no written status.
    text = "VIN etching $225."
    assert read_local(text).reference == ""
    row = check("NY-123", text)
    assert row.status == "incomplete" and row.rank is None
    assert [issue.code for issue in row.issues] == ["unassigned"]


@pytest.mark.parametrize(
    ("listing", "dealer"),
    [
        ("123", "Stock #123/99"),
        ("123", "Stock #00123"),
        ("STK301", "Stock STK-301"),
        ("#HV-346", "Stock: #HV-345"),
        ("#ABC-012", "Stk. No. ABC-013"),
        (VIN, "VIN # 1HG CM8263 3A004353"),
        ("VIN #1HG CM8263 3A004353", VIN),
        ("", "VIN: 1HGCM82633A004352. Also VIN 1HG CM8263 3A004353"),
        ("", "Stock #123/99. Stock #123/00"),
    ],
)
def test_conflicts_show_exact_source_and_block_the_price(listing, dealer):
    result = check(listing, dealer)
    assert result.status == "mismatch"
    assert result.rank is result.budget_remaining is result.finance_price is None
    (issue,) = [issue for issue in result.issues if issue.code == "identity"]
    assert issue.excerpts and all(excerpt in dealer for excerpt in issue.excerpts)
    if not listing:
        assert len(issue.excerpts) == 2
        assert not read_local(f"{dealer}. {QUOTE}").quote.claimed_otd


@pytest.mark.parametrize(
    "suspect",
    [
        "1HGCM82633AOO4352",
        "1HG CM8263 3A0Q4352",
        "1HGCM82633A00435",
        "1HGCM82633A0043528",
    ],
)
def test_a_damaged_vin_is_never_repaired_or_silently_discarded(suspect):
    text = f"VIN: {suspect}"
    draft = read_local(f"{text}. {QUOTE}")
    assert not draft.reference
    assert draft.quote.claimed_otd == 27125
    assert any("17" in note for note in draft.notes)
    result = check(VIN, text)
    assert result.status == "mismatch"
    assert any(suspect in line for i in result.issues for line in i.excerpts)


def test_matching_either_identifier_in_the_same_quote_is_sufficient():
    text = f"VIN {VIN}. Stock #AZ-011. Stock: AZ‑011"
    reading = read_local(f"{text}. {QUOTE}")
    assert reading.reference == VIN
    assert reading.references == [VIN, "AZ-011"]
    for label in ("stock #az-011", "#AZ-011", "AZ-011", VIN.lower(), "VIN: " + VIN):
        assert check(label, text).status == "ready"
    assert check("AZ-012", text).status == "mismatch"


def test_numeric_fragments_of_identifiers_never_substantiate_money():
    for identity in [
        "Stock #NY-225",
        "Stock #AAA/225",
        "VIN 1HGCM8263 3A 004352",
        "Stk. No. 225",
    ]:
        assert not scan_source(identity).amounts
    result = check("NY-225", "Stock #NY-225")
    assert result.status == "ready"
    assert result.evidence["charges.0"] == "$225"


@pytest.mark.parametrize(
    "listing",
    [
        "1HGCM82633AOO4352",
        "VIN: 1HGCM82633A00435",
        "Vin: 1HG CM8263 3AOO4352",
    ],
)
def test_typo_in_the_listing_does_not_make_a_conflicting_vin_disappear(listing):
    assert check(listing, f"VIN {VIN}").status == "mismatch"


@pytest.mark.parametrize(
    "text",
    [
        "In stock   2026 Honda Civic",
        "In stock\n2026 Honda Civic",
        "VIN only on 2026 models",
        "VIN number printed soon 2026 Cost",
        "VIN only for 2026 models",
        "VIN model year 2026 here",
        "VIN available by 2026 in the fall.",
    ],
)
def test_ordinary_prose_after_a_label_does_not_become_a_grouped_id(text):
    assert not read_local(text).reference
    assert check("NY-345", text).status == "ready"


def test_an_explicit_stock_number_can_contain_seventeen_characters():
    assert (
        check("Stock 1HGCM82633A004352", "Stock 1HGCM82633A004353").status == "mismatch"
    )
    assert check("1HGCM82633A004352", "Stock 1HGCM82633A004353").status == "mismatch"
    assert check("1HGCM82633A004352", "Stock 1HGCM82633A004352").status == "ready"


def test_pasted_label_in_the_listing_cannot_hide_a_vin_conflict():
    for reference in [
        "Blue sedan 1HGCM82633A004353",
        "Civic VIN 1HG CM8263 3A004353",
        "VIN #1HGCM82633A004353 / Stock #11",
    ]:
        assert check(reference, f"VIN {VIN}").status == "mismatch"
