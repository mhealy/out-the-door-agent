"""The dollar answer under a form heading stays tied to the original line."""

from datetime import date

import pytest

from app.services.quote_text import read_local, scan_source
from tests.integration.test_repeated_questions import withheld
from tests.integration.test_request_answers import CASH, SHEET, accepted, comparison

HEADING = "*CASH OUT THE DOOR PRICE (85004)*"
VALUE = "$30,500.00"
SAMPLE = (
    SHEET.replace("Out the door $30,500", HEADING + "\n" + VALUE)
    + CASH
    + "\n*PRICE VALID THROUGH*\nJanuary 15, 2027"
)


@pytest.mark.parametrize(
    "text",
    [
        SAMPLE,
        SAMPLE.replace("*", "**"),
        SAMPLE.replace("85004", "06103"),
        SAMPLE.replace("85004", "30500"),
        SAMPLE.replace(" (85004)", ""),
        SAMPLE.replace("(85004)", "(Registration ZIP 85004)"),
        SAMPLE.replace("(85004)", "(ZIP: 85004-1423)"),
        SAMPLE.replace(HEADING, "**Cash OTD (ZIP 85004)**"),
        SAMPLE.replace(HEADING, "*OUT-THE-DOOR TOTAL:*"),
        SAMPLE.replace(HEADING, "OTD for ZIP 85004:"),
        SAMPLE.replace(HEADING, "Out the door (postal code 85004)"),
        SAMPLE.replace(" Registration ZIP 85004.", "").replace(
            HEADING, "*Cash OTD (ZIP 85004)*"
        ),
        SAMPLE.replace("\n", "\r\n").replace("*\r\n$", "* \r\n  $"),
    ],
)
def test_the_location_does_not_supply_or_hide_the_dollar_amount(text):
    draft = read_local(text)
    assert draft.quote.claimed_otd == 30500
    assert draft.quote.expires_on == date(2027, 1, 15)
    facts = scan_source(text)
    for area in facts.heading_areas:
        assert text[area.start : area.start + len(area.code)] == area.code
        assert all(
            not area.start <= entry.start < area.start + len(area.code)
            for group in facts.amounts.values()
            for entry in group
        )
    accepted(text)
    review = comparison(text, typed=False).results[0]
    assert review.evidence["claimed_otd"] == VALUE
    assert review.evidence_locations["claimed_otd"].start == text.index(VALUE)
    assert review.difference == 0


@pytest.mark.parametrize("area", ["12207", "30500", "06103", "85004"])
def test_a_bare_number_in_parentheses_never_confirms_the_area_or_supplies_money(area):
    text = SAMPLE.replace(" Registration ZIP 85004.", "").replace("85004", area)
    assert read_local(text).quote.claimed_otd == 30500
    withheld(text)
    for typed in (False, True):
        row = comparison(text, typed=typed).results[0]
        issue = next(i for i in row.issues if i.code == "tax_registration")
        assert any("(" + area + ")" in e and e in text for e in issue.excerpts)
        assert all(i.code not in ("total", "unassigned", "math") for i in row.issues)


@pytest.mark.parametrize(
    "area", ["85281", "ZIP 85281", "Registration ZIP: 85281", "postal code 85281"]
)
def test_an_area_contradicting_the_registration_keeps_the_quote_out(area):
    text = SAMPLE.replace("(85004)", f"({area})")
    assert read_local(text).quote.claimed_otd == 30500
    withheld(text)
    for typed in (False, True):
        row = comparison(text, typed=typed).results[0]
        issue = next(i for i in row.issues if i.code == "tax_registration")
        assert any("85281" in e and e in text for e in issue.excerpts)


@pytest.mark.parametrize(
    "text",
    [
        SAMPLE.replace(" (85004)", " (2027 Mazda)"),
        SAMPLE.replace(" (85004)", " ($29,500)"),
        SAMPLE.replace(" (85004)", " (30500.00)"),
        SAMPLE.replace(HEADING, "*CASH OUT THE DOOR PRICE (85004)**"),
        SAMPLE.replace(HEADING, "*Proposed cash OTD*"),
        SAMPLE.replace(HEADING, "*O.T.D. before tax*"),
        SAMPLE.replace(HEADING, HEADING + "\nDown payment"),
        SAMPLE.replace(VALUE, VALUE + " maybe"),
        SAMPLE.replace(VALUE, VALUE + "?"),
        SAMPLE.replace(VALUE, "$25,500 or " + VALUE),
        SAMPLE.replace(VALUE, VALUE + " excluding title"),
        SAMPLE.replace(VALUE, VALUE + "\nPlus tax."),
        SAMPLE.replace(VALUE, VALUE + "\nPlus a $300 reconditioning fee."),
        SAMPLE.replace(VALUE, VALUE + "\nAfter your down payment."),
        SAMPLE.replace(VALUE, VALUE + "\n*Cash OTD*\n$32,500.00"),
        "Your counteroffer:\n" + SAMPLE,
        "Previous offer:\n" + SAMPLE,
        "Would you accept these numbers?\n" + SAMPLE,
        SAMPLE + "\nPrice now requires dealer financing.",
        SAMPLE + "\nDealer has not approved these numbers.",
    ],
)
def test_a_heading_cannot_cancel_uncertainty_or_support_a_typed_guess(text):
    withheld(text)


@pytest.mark.parametrize(
    "warning",
    [
        "Estimated",
        "Projected:",
        "Proposed",
        "Sample",
        "Illustration only",
        "Previous",
        "Old",
        "Target",
        "Would you take",
        "If you qualify",
        "Not available.",
        "Only if you buy the package",
        "Not a firm",
        "Your requested",
        "**Estimate**",
    ],
)
@pytest.mark.parametrize("label", [HEADING, "**Cash OTD**"])
def test_markup_cannot_detach_a_warning_from_the_answer(warning, label):
    text = SAMPLE.replace(HEADING, warning + "\n" + label)
    withheld(text)


@pytest.mark.parametrize(
    "extra",
    [
        "*CASH OTD (ZIP 06000)*",
        "*Cash OTD*\nChecking",
        "*CASH OTD (85004)*\nTBD",
        "OTD (ZIP 85004)",
        "**OTD**\n$30,500?",
        "*CASH OTD (85004)*\n$30,500 maybe",
    ],
)
def test_an_unanswered_new_heading_cannot_leave_the_first_price_current(extra):
    text = SAMPLE + "\n" + extra
    withheld(text)


@pytest.mark.parametrize("area", ["ZIP 85281", "postal 85281", "85281"])
def test_two_different_heading_areas_conflict_without_a_separate_registration(area):
    text = (
        SAMPLE.replace(" Registration ZIP 85004.", "").replace("(85004)", "(ZIP 85004)")
        + f"\n*OTD ({area})*\n{VALUE}"
    )
    withheld(text)
    row = comparison(text, typed=False).results[0]
    issue = next(item for item in row.issues if item.code == "tax_registration")
    assert all(
        any(code in e and e in text for e in issue.excerpts)
        for code in ("85004", "85281")
    )


def test_price_bound_location_does_not_establish_a_registration_zip():
    text = SAMPLE.replace("Registration ZIP 85004.", "Tax rate for ZIP 85004.")
    withheld(text)
