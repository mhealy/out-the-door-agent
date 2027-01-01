"""A state-specific tax statement only supports that registration area."""

import json
from datetime import date
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient

from app.domain.buyer import CompareRequest, Offer
from app.main import app
from app.portable import dispatch
from app.services.buyer import compare
from app.services.quote_text import read_local

DAY = date(2026, 12, 31)
CASH = "No dealer financing or trade-in required."
LOAN = "Dealer financing required."
WEST = """Stock QT-17.
Selling price $28,320
Doc fee $225
Title and registration $185
Out the door $28,730
No required add-ons. """
EAST = """Stock QT-22.
Selling price $28,820
Doc fee $225
Sales tax $1,770
Title and registration $185
Out the door $31,000
No required add-ons. """
OREGON = "No sales tax is due in Oregon."


def checked(source: str, reviewed=True):
    quote = read_local(source).quote
    quote.reviewed = reviewed
    return quote


def purchase(note, state, *, reviewed=True, finance=False, zero_row=False):
    body = WEST.replace("Title and", "Sales tax $0\nTitle and") if zero_row else WEST
    quote = checked(body + (LOAN if finance else CASH) + "\n" + note, reviewed)
    # A buyer can change a label or approve all the figures. Neither can
    # establish where an exemption applies.
    if reviewed and not zero_row:
        quote.charges[-1].name = "Sales tax and registration"
    return CompareRequest(
        offers=[
            Offer(id="west", quote=quote),
            Offer(id="east", quote=checked(EAST + CASH)),
        ],
        budget="30000",
        **({"registration_state": state} if state else {}),
    )


@pytest.mark.parametrize(
    ("note", "state"),
    [
        (OREGON, "OR"),
        ("There is no sales tax in Oregon.", "OR"),
        ("Montana has no sales tax.", "MT"),
        ("In Oregon, no sales tax is due.", "OR"),
        ("Oregon sales tax is zero.", "OR"),
        ("There is no Oregon sales tax.", "OR"),
        ("There is no sales tax in New Hampshire.", "NH"),
        ("No sales tax applies in Alaska.", "AK"),
        ("There is no state sales tax in Delaware.", "DE"),
        ("There is no sales tax in OR.", "OR"),
        ("No sales tax is due\nin OREGON.", "OR"),
        ("No sales tax is due for Oregon registration.", "OR"),
        ("Yes, everything is included. There is no sales tax in Oregon.", "OR"),
    ],
)
def test_require_a_matching_registration_for_the_dealers_statement(note, state):
    for area in (None, "AZ", state):
        for approved in (False, True):
            request = purchase(note, area, reviewed=approved)
            comparison = compare(request, today=DAY)
            west, east = comparison.results
            if area == state:
                assert {i.code for i in west.issues} == (
                    set() if approved else {"review"}
                )
                if approved:
                    assert comparison.best_ids == ["west"]
                    assert comparison.savings == 2270
                    assert west.budget_remaining == 1270
                    assert east.rank == 2
                continue
            assert west.rank is west.budget_remaining is west.finance_price is None
            assert not west.finance_review
            assert comparison.best_ids == ["east"]
            assert comparison.savings is None and east.rank == 1
            issue = next(i for i in west.issues if i.code == "tax_registration")
            assert issue.topic == "tax"
            assert "registration" in issue.detail.lower()
            assert "tax" in issue.request.lower()
            assert any(
                "tax" in line and line in west_source(request)
                for line in issue.excerpts
            )


def west_source(request):
    return request.offers[0].quote.source


@pytest.mark.parametrize(
    "note",
    [
        OREGON,
        "Oregon has no sales tax.",
        "OR sales tax is zero.",
        "Oregon sales tax $0.",
        "Sales tax in Oregon: $0.00.",
        "Oregon sales tax is included.",
        "No sales tax is due in Oregon for this purchase.",
        "No sales tax is due in Oregon or Washington.",
        "No sales tax is due in Oregon.\nSales tax is not applicable.",
    ],
)
def test_a_zero_row_or_a_second_assurance_cannot_erase_a_different_state(note):
    request = purchase(note, "AZ", zero_row=True)
    west = compare(request, today=DAY).results[0]
    assert "tax_registration" in {i.code for i in west.issues}
    assert west.rank is None


@pytest.mark.parametrize(
    "note",
    [
        "No sales tax is due in Oregon if you qualify.",
        "No sales tax is due unless you are financing.",
        "No sales tax is due if you register in Oregon.",
        "No sales tax is due. Other taxes are not included.",
        "No sales tax is due in Oregon. Use tax is payable when you register.",
        "No sales tax applies unless the buyer lives out of state.",
        "The buyer is tax exempt if approved.",
        "No sales tax is due for out-of-state customers.",
        "No sales tax is due in Oregon. County tax is still owed.",
        "No sales tax is due here. You pay your local use tax later.",
        "No sales tax is due in Oregon?",
        "No sales tax is due in Oregon or Arizona.",
        "No sales tax is due in Oregon.\nBuyer must pay sales tax at registration.",
        "No sales tax is due in Oregon. Local sales tax is extra.",
        "No sales tax is due in Oregon. Use tax is not included.",
        "No sales tax is due in Oregon. The buyer must pay use tax separately.",
        "No sales tax is due in Oregon. This is only an estimate.",
        "No sales tax is due in Oregon. Sales tax varies by registration address.",
        "No sales tax is due in Oregon. Tax is payable later.",
    ],
)
def test_matching_state_alone_cannot_remove_a_qualification_or_extra_cost(note):
    west = compare(purchase(note, "OR"), today=DAY).results[0]
    assert west.rank is west.finance_price is west.budget_remaining is None
    assert any(i.excerpts for i in west.issues)


@pytest.mark.parametrize(
    "note",
    [
        "No sales tax is due.",
        "The buyer is tax exempt.",
        "No sales tax is due at registration.",
        "No sales tax applies to this purchase.",
        "No sales tax is due. Call the Oregon location.",
        "NO SALES TAX IS DUE. TITLE IS INCLUDED.",
        "The total includes all sales tax.",
        "Sales tax does not apply.",
        "Sales tax is included.",
        "Contact Oregon Motors for details.\nNo sales tax is due.",
        "No sales tax is due.\nMade in Oregon.",
        "Tax is included in the total.",
        "No sales tax is due. Call me in the morning.",
    ],
)
def test_do_not_invent_state_restrictions_on_a_complete_ordinary_purchase(note):
    west = compare(purchase(note, None), today=DAY).results[0]
    assert west.rank == 1, west.issues


def test_preserve_a_genuine_printed_zero_without_needing_any_location():
    west = compare(purchase("", None, zero_row=True), today=DAY).results[0]
    assert west.rank == 1
    assert west.subtotals.government == 185


@pytest.mark.parametrize("side", ["outside", "dealer"])
def test_state_mismatch_on_either_lender_worksheet_blocks_payment_comparison(side):
    for state in [None, "AZ", "OR"]:
        request = purchase(
            OREGON if side == "outside" else "Sales tax is included.", state
        )
        primary = request.offers[0]
        primary.dealer_option = checked(
            WEST.replace("28,320", "27,820").replace("28,730", "28,230")
            + LOAN
            + "\n"
            + (OREGON if side == "dealer" else "Sales tax is included.")
        )
        row = compare(request, today=DAY).results[0]
        pair = row.lender_comparison
        if state == "OR":
            assert pair.reason is None
            assert (pair.outside_price, pair.dealer_price) == (
                Decimal(28730),
                Decimal(28230),
            )
        else:
            assert pair.reason == "costs"
            assert pair.outside_price is pair.dealer_price is pair.rate is None
            assert bool(row.rank) == (side == "dealer")


@pytest.mark.parametrize("reviewed", [False, True])
def test_an_explicit_dealer_loan_still_needs_a_matching_registration(reviewed):
    for state in [None, "AZ", "OR"]:
        request = purchase(OREGON, state, finance=True, reviewed=reviewed)
        west = compare(request, today=DAY).results[0]
        assert west.rank is None
        assert west.finance_review == (state == "OR" and not reviewed)
        assert west.finance_price == (
            Decimal(28730) if state == "OR" and reviewed else None
        )


def test_registration_in_the_quote_cannot_substitute_for_the_buyers_area():
    request = purchase("Registration ZIP 97205.\n" + OREGON, None)
    client = TestClient(app)
    for state in [None, "AZ", "OR"]:
        payload = request.model_dump(mode="json", exclude_none=True)
        if state:
            payload["registration_state"] = state
        response = client.post("/buyer/compare", json=payload)
        assert response.status_code == 200
        local = json.loads(dispatch("/buyer/compare", json.dumps(payload)))
        assert response.json() == local["data"]
        assert local["data"]["best_ids"] == (["west"] if state == "OR" else ["east"])
    for invalid in ["XX", "Oregon", "85004", True]:
        bad = {**payload, "registration_state": invalid}
        response = client.post("/buyer/compare", json=bad)
        assert response.status_code == 422
        assert "QT-17" not in response.text
        assert "error" in json.loads(dispatch("/buyer/compare", json.dumps(bad)))


@pytest.mark.parametrize(
    "note",
    [
        "No sales tax is due in or.",
        "No sales tax is due in Portland, Oregon.",
        "No sales tax due in Portland, OR.",
        "No sales tax is due for Oregon residents.",
        "No sales tax due for customers registered in Oregon.",
        "For Oregon residents, no sales tax is due.",
        "Based on Oregon registration, no sales tax applies.",
        "Oregon purchase: No sales tax due.",
        "No sales tax is due (Oregon).",
        "No sales tax is due—Oregon.",
        "No tax due, OR ONLY.",
        "Sales tax does not apply to Oregon residents.",
        "No tax due in Oregon.\nThe seller will not collect any taxes.",
    ],
)
def test_a_partial_statement_or_location_qualification_cannot_supply_a_blank_tax_row(
    note,
):
    west = compare(purchase(note, "AZ"), today=DAY).results[0]
    assert west.rank is west.finance_price is west.budget_remaining is None
    assert any(i.topic == "tax" and i.excerpts for i in west.issues)


@pytest.mark.parametrize("state", [None, "TX", "AZ"])
def test_a_real_itemized_charge_and_a_zero_are_distinct(state):
    source = (
        WEST.replace("Title and", "Texas sales tax: $1,770.\nTitle and").replace(
            "28,730", "30,500"
        )
        + CASH
    )
    for amount in [True, False]:
        text = (
            source
            if amount
            else source.replace("$1,770", "$0").replace("30,500", "28,730")
        )
        quote = checked(text)
        result = compare(
            CompareRequest(
                offers=[Offer(id="west", quote=quote)], registration_state=state
            ),
            today=DAY,
        ).results[0]
        expected = state == "TX" or (amount and state is None)
        assert bool(result.rank) == expected, result.issues
        if not expected:
            assert any(i.code == "tax_registration" for i in result.issues)


@pytest.mark.parametrize(
    "suffix",
    [
        "$0.00",
        "0",
        "$0.00 per estimate",
        "0%",
        "7% of $24,500",
        "(7%)",
        "$0.01 later",
    ],
)
def test_a_rate_or_zero_tax_cannot_become_proof_of_an_itemized_charge(suffix):
    source = WEST + CASH + "\nTexas sales tax: " + suffix
    result = compare(
        CompareRequest(offers=[Offer(id="west", quote=checked(source))]), today=DAY
    ).results[0]
    assert any(i.code == "tax_registration" for i in result.issues)


@pytest.mark.parametrize(
    "note",
    [
        "Sales tax is not applicable if your application is approved.",
        "Sales tax is waived for qualified residents only.",
        "The total includes tax if you live in Oregon.",
        "The price includes tax only in this state.",
        "Sales tax is included for in-state buyers only.",
        "Sales tax does not apply if you are exempt.",
        "Sales tax is not due until registration.",
        "No sales tax is due at this dealership. Tax is due in your own state.",
        "No sales tax is due in Oregon. Actual taxes are due later.",
        "No sales tax is due in Oregon. Your home state will collect tax.",
        "No sales tax is due in Oregon. Tax is collected when you title the car.",
        "No sales tax is due in Oregon. Local taxes vary by ZIP.",
    ],
)
def test_partial_assurances_still_require_tax_evidence(note):
    query = purchase(note, "OR")
    west = compare(query, today=DAY).results[0]
    assert west.rank is None
    assert any(
        issue.topic == "tax"
        and any(fragment in west_source(query) for fragment in issue.excerpts)
        for issue in west.issues
    )


@pytest.mark.parametrize("terms", [CASH, LOAN])
@pytest.mark.parametrize("reviewed", [True, False])
@pytest.mark.parametrize(
    "note",
    [
        "Sales tax $1,770 (your rate in 85040)",
        "Sales tax $1,770 [state rate in 85040]",
        "Sales tax $1,770\nTax rate for 85040",
        "Sales tax $1,770\nRegistration in 85040-9999",
        "Sales tax $1,770\nRegistration ZIP:85040",
        "Sales tax $1,770\nTax rate for ZIP 85040",
    ],
)
def test_an_explicit_conflicting_area_in_one_source_holds_cash_and_loan(
    terms, reviewed, note
):
    text = EAST.replace("Sales tax $1,770", note) + terms + "\nRegistration ZIP 85004."
    quote = checked(text, reviewed)
    offer = Offer(id="east", quote=quote)
    result = compare(CompareRequest(offers=[offer], budget="31000"), today=DAY).results[
        0
    ]
    assert result.rank is result.finance_price is result.budget_remaining is None
    assert not result.finance_review
    issue = next(i for i in result.issues if i.code == "tax_registration")
    assert "ZIP" in issue.detail and "registration" in issue.request
    assert all(part in text for part in issue.excerpts)
    assert all(
        any(zip_code in part for part in issue.excerpts)
        for zip_code in ("85004", "85040")
    )


@pytest.mark.parametrize("area", ["85004", "85004-4321"])
def test_a_matching_area_and_the_dealers_footer_do_not_create_an_extra_charge(area):
    text = (
        EAST.replace("Sales tax $1,770", "Sales tax $1,770 (your rate in 85004)") + CASH
    )
    text += (
        "\nRegistration ZIP "
        + area
        + ".\nWest Mazda | 1200 W Example Ave | Tempe AZ | ZIP: 85281"
    )
    offer = Offer(id="east", quote=checked(text))
    result = compare(CompareRequest(offers=[offer]), today=DAY).results[0]
    assert result.rank == 1 and result.calculated_total == 31000


def taxed(label: str, finance=False):
    text = WEST.replace("Title and", label + ": $1,770.\nTitle and")
    if finance:
        return checked(
            text.replace("28,320", "27,820").replace("28,730", "30,000") + LOAN
        )
    return checked(text.replace("28,730", "30,500") + CASH)


@pytest.mark.parametrize(
    "label",
    [
        "Texas sales tax",
        "TX sales tax",
        "TEXAS TAX",
        "Sales tax",
        "New\nMexico use tax",
    ],
)
@pytest.mark.parametrize("reviewed", [False, True])
def test_a_sourced_price_needs_a_match_even_for_a_positive_tax_row(label, reviewed):
    west = taxed(label)
    west.reviewed = reviewed
    for state in [None, "AZ", "TX", "NM"]:
        request = CompareRequest(
            offers=[
                Offer(id="west", quote=west),
                Offer(id="east", quote=checked(EAST + CASH)),
            ],
            require_source=True,
            registration_state=state,
            budget="32000",
        )
        result = compare(request, today=DAY)
        row = result.results[0]
        matches = label == "Sales tax" or state == ("NM" if "Mexico" in label else "TX")
        if matches:
            assert {i.code for i in row.issues} == (
                set() if reviewed else {"review"}
            ), row.issues
            assert result.best_ids == (["west"] if reviewed else ["east"])
        else:
            assert result.best_ids == ["east"] and result.savings is None
            assert row.rank is row.finance_price is row.budget_remaining is None
            issue = next(i for i in row.issues if i.code == "tax_registration")
            assert issue.topic == "tax" and "registration address" in issue.detail
            assert any(label in line and line in west.source for line in issue.excerpts)


@pytest.mark.parametrize("side", ["outside", "dealer", "single"])
def test_an_itemized_state_tax_on_either_side_needs_registration_for_loan_math(side):
    for state in [None, "TX", "AZ"]:
        outside = taxed("Texas sales tax" if side == "outside" else "Sales tax")
        inside = taxed(
            "Texas sales tax" if side != "outside" else "Sales tax", finance=True
        )
        offer = Offer(
            id="west",
            quote=inside if side == "single" else outside,
            dealer_option=inside if side != "single" else None,
        )
        request = CompareRequest(
            offers=[offer], require_source=True, registration_state=state
        )
        row = compare(request, today=DAY).results[0]
        if side == "single":
            assert row.finance_price == (30000 if state == "TX" else None)
            assert row.rank is None
        else:
            pair = row.lender_comparison
            if state == "TX":
                assert (pair.outside_price, pair.dealer_price) == (30500, 30000)
            else:
                assert pair.reason == "costs"
                assert pair.outside_price is pair.dealer_price is pair.rate is None
            assert bool(row.rank) == (side == "dealer" or state == "TX")


def test_sourced_price_with_no_area_is_not_a_standalone_worksheet():
    client = TestClient(app)
    payload = CompareRequest(
        offers=[
            Offer(id="west", quote=taxed("Texas sales tax")),
            Offer(id="east", quote=checked(EAST + CASH)),
        ]
    ).model_dump(mode="json", exclude_none=True)
    for require_source, winner in [(True, "east"), (False, "west")]:
        payload["require_source"] = require_source
        response = client.post("/buyer/compare", json=payload)
        assert response.status_code == 200
        local = json.loads(dispatch("/buyer/compare", json.dumps(payload)))
        assert local["data"] == response.json()
        assert local["data"]["best_ids"] == [winner]


@pytest.mark.parametrize(
    "prefix,location",
    [
        ("Dealer address: Austin, TX\n", "TX"),
        ("Our location: New Braunfels, Texas\r\n", "Texas"),
        ("Seller address: St. Paul, MN  \n", "MN"),
        ("Dealer location: Oklahoma City, OK\n", "OK"),
        ("Dealer address: New York, NY\n\n", "NY"),
        ("Buyer address: Austin, TX\n", None),
        ("Dealer address: Austin, TX ", None),
        ("Title in TX\n", None),
        ("Dealer address: tax rate for Austin, TX\n", None),
        ("Dealer location: Austin, TX\nTexas ", None),
        ("For registration in Texas\n", None),
        ("TX\n", None),
        ("Texas\n", None),
    ],
)
def test_preserve_a_separate_dealer_address_before_an_itemized_row(prefix, location):
    quote = taxed(prefix + "Sales tax")
    for state in (None, "AZ"):
        result = compare(
            CompareRequest(
                offers=[Offer(id="west", quote=quote)],
                require_source=True,
                registration_state=state,
            ),
            today=DAY,
        ).results[0]
        if location:
            assert result.rank == 1, result.issues
        else:
            assert result.rank is None
            assert any(i.code == "tax_registration" for i in result.issues)


@pytest.mark.parametrize(
    "first", ["Local sales tax", "Tax", "Sales tax", "City sales tax"]
)
@pytest.mark.parametrize("separator", [", ", " and "])
def test_a_neighboring_positive_charge_cannot_verify_the_zero(first, separator):
    original = taxed("Sales tax")
    both = first + " $1,770" + separator + "Texas sales tax $0."
    quote = checked(original.source.replace("Sales tax: $1,770.", both))
    for state in [None, "TX", "AZ"]:
        result = compare(
            CompareRequest(
                offers=[Offer(id="west", quote=quote)], registration_state=state
            ),
            today=DAY,
        ).results[0]
        if state == "TX":
            assert result.rank == 1, result.issues
        else:
            assert result.rank is None
            assert any(i.code == "tax_registration" for i in result.issues)


@pytest.mark.parametrize(
    "row",
    [
        "Cash OTD for 12207 is $30,500.00",
        "Out-the-door price for 12207-1234: $30,500",
        "OTD for ZIP 12207: $30,500",
        "Cash OTD for ZIP code 12207 will be $30,500",
        "OTD for postal 12207 is $30,500",
        "Cash O.T.D. for 12207 is $30,500",
        "$30,500 cash OTD for ZIP 12207",
        "30,500 out the door for 12207.",
        "30500 out the door for 12207",
        "30,500 O.T.D. for 12207.",
        "Cash OTD for\n12207 would be $30,500",
    ],
)
@pytest.mark.parametrize("terms", [CASH, LOAN])
@pytest.mark.parametrize("typed", [True, False])
def test_the_zip_on_a_total_cannot_disagree_with_registration(row, terms, typed):
    base = WEST.replace("Title and", "Sales tax $1,770\nTitle and") + terms
    source = "Registration ZIP 85004.\n" + base.replace("Out the door $28,730", row)
    quote = checked(base.replace("28,730", "30,500") if typed else source)
    quote.source = source
    query = CompareRequest(
        offers=[
            Offer(id="west", quote=quote),
            Offer(id="east", quote=checked(EAST + CASH)),
        ],
        budget="31000",
        require_source=True,
    )
    result = compare(query, today=DAY)
    west = result.results[0]
    assert result.best_ids == ["east"]
    assert west.rank is west.finance_price is west.budget_remaining is None
    issue = next(i for i in west.issues if i.code == "tax_registration")
    assert all(part in source for part in issue.excerpts)
    assert all(
        any(code in part for part in issue.excerpts) for code in ("85004", "12207")
    )
    quote.source = source.replace("12207", "85004")
    same = compare(query, today=DAY).results[0]
    assert not any(i.code == "tax_registration" for i in same.issues)
    if terms == CASH:
        assert same.rank == 1, same.issues
