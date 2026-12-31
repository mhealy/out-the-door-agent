"""A partial VIN can contradict the car but can't serve as its identifier."""

import pytest

from app.services.quote_text import read_local, scan_source
from tests.integration.test_vehicle_reference import QUOTE, VIN, check


@pytest.mark.parametrize(
    "reference",
    [
        "VIN ending in 004352",
        "VIN: 004352",
        "VIN #: 3A004352",
        "VIN No. 004352",
        "VIN ending A004352",
        "VIN ends with 4352",
        "VIN ending in 004352 for a customer",
        "Last 6 of VIN: 004352",
        "Last six digits of the VIN are 004352",
        "VIN last 8: 3A004352",
        "VIN ...004352",
        "VIN: ***004352",
        "VIN: XXXXXXXXXXX004352",
    ],
)
def test_match_a_suffix_only_against_an_explicit_vin(reference):
    assert read_local(reference + ". " + QUOTE).reference == ""
    assert check(VIN, reference).rank == 1
    assert check("Stock #ABC004777", reference).rank == 1
    assert check("", reference).rank == 1
    different = reference.replace("4352", "4777")
    wrong = check(VIN, different)
    assert wrong.status == "mismatch" and wrong.rank is wrong.finance_price is None
    assert wrong.issues[0].code == "identity"
    assert any(
        "4777" in line and line in different for line in wrong.issues[0].excerpts
    )
    assert check(different, "VIN " + VIN).status == "mismatch"


def test_conflicting_suffixes_in_one_email_remain_blocked_with_no_listing_id():
    for other in ["VIN ending 555555", "VIN " + VIN[:-1] + "3"]:
        identity = "VIN ending 004352. " + other
        assert check("", identity).status == "mismatch"
        assert read_local(identity + ". " + QUOTE).quote.claimed_otd is None
    assert check(VIN, "VIN ending 4352 or last six of VIN 004352").rank == 1


def test_partial_vin_cannot_supply_an_unrelated_price():
    source = scan_source("VIN ending in 004352")
    assert not source.amounts


@pytest.mark.parametrize("label", ["Stock #:", "Stock# :", "Stk #:", "STOCK No. # :"])
def test_punctuation_cannot_hide_a_different_stock(label):
    assert check("A2217", f"{label} A2218").status == "mismatch"
    assert check("A2217", f"{label} A2217").rank == 1
    assert read_local(f"{label} A2217. {QUOTE}").reference == "A2217"


def test_a_grouped_vin_is_not_also_a_suffix():
    grouped = "VIN: 1HGCM826 33A004352"
    assert check(VIN, grouped).rank == 1
    assert read_local(grouped + ". " + QUOTE).reference == VIN
