"""A ZIP, model year or day of the month cannot support a dollar amount."""

from datetime import date
from decimal import Decimal

import pytest

from app.domain.buyer import Charge, CompareRequest, Offer
from app.services.buyer import compare
from app.services.inbox import check_message
from app.services.quote_arithmetic import written_lines
from app.services.quote_text import read_local, scan_source

DAY = date(2026, 12, 31)
ROWS = """Selling price $28,320
Doc fee $225
Sales tax $1,770
Title and registration $185"""
TERMS = "No required add-ons. No dealer financing or trade-in required."
SHEET = f"Stock QT-17.\n{ROWS}\nOut the door $30,500\n{TERMS}"


def checked(source, *, corrected=False):
    quote = read_local(SHEET if corrected else source).quote
    quote.source = source
    quote.reviewed = True
    request = CompareRequest(offers=[Offer(id="car", quote=quote)])
    return compare(
        CompareRequest.model_validate_json(request.model_dump_json()), today=DAY
    ).results[0]


@pytest.mark.parametrize(
    "address",
    [
        "Registration ZIP 85004",
        "Registration ZIP: 85004",
        "Registration ZIP code 02108",
        "Registration postal code 37203",
        "Registration in 85004",
        "Registered in 85004",
        "Registering in 85004",
        "Registration ZIP 85004-1234",
        "Taxes are calculated for Phoenix, AZ 85004",
        "Taxes are calculated for Phoenix, AZ 85004.",
        "Tax calculated for AZ 85004",
        "Taxes based on ZIP 85004",
        "Tax for ZIP code 85004",
        "Taxes for registration in 85004",
    ],
)
def test_no_registration_location_in_the_printed_sum(address):
    source = f"Stock QT-17.\n{address}\n{ROWS}\nTotal $30,500\n{TERMS}"
    result = checked(source)
    printed = written_lines(read_local(source).quote)
    assert printed is not None and printed.sum == printed.printed == 30500
    assert [line.number for line in printed.lines] == [3, 4, 5, 6, 7]
    assert all(
        line.text == source.splitlines()[line.number - 1] for line in printed.lines
    )
    assert result.difference in (None, 0)
    assert not any(issue.code == "math" for issue in result.issues)
    assert checked(source, corrected=True).rank == 1
    assert not (result.written_lines and result.written_lines.difference)


@pytest.mark.parametrize(
    "line,location",
    [
        ("Taxes are calculated for Phoenix, AZ 85004.", "85004"),
        ("Taxes based on ZIP 85004.", "85004"),
        ("Tax calculated for AZ 85004.", "85004"),
        ("Taxes are calculated for Nashville, TN 37203.", "37203"),
        ("For registration in 02108.", "02108"),
        ("Registration ZIP 85004", "85004"),
        ("Taxes shown for ZIP code 85004-1234.", "85004"),
    ],
)
def test_no_made_up_tax_even_after_typing_the_figures(line, location):
    text = SHEET + "\n" + line
    assert all(
        location not in str(hit.text)
        for hits in scan_source(text).amounts.values()
        for hit in hits
    )
    for corrected in (False, True):
        result = checked(text, corrected=corrected)
        assert result.rank == 1 and result.calculated_total == 30500
        assert result.difference == 0
        assert result.evidence["claimed_otd"] == "$30,500"


@pytest.mark.parametrize(
    "clause,token,number,zip_code",
    [
        ("30,500 out the door for 85004.", "30,500", "30500", "85004"),
        ("$30,500 cash OTD for ZIP 85004", "$30,500", "30500", "85004"),
        ("29772.92 out the door for 85004", "29772.92", "29772.92", "85004"),
        (
            "Yep we have it. 29772.92 out the door for 85004",
            "29772.92",
            "29772.92",
            "85004",
        ),
        ("Yes, still here! 30,500 OTD for 85004.", "30,500", "30500", "85004"),
        ("Cash OTD  for  85004  is  $30,500", "$30,500", "30500", "85004"),
        ("Cash out-the-door for 85004 will be $30,500", "$30,500", "30500", "85004"),
        (
            "Cash out the door for 37203 would be $32,923.99, including fees.",
            "$32,923.99",
            "32923.99",
            "37203",
        ),
        ("Cash out the door for 28202 is 33587.57", "33587.57", "33587.57", "28202"),
        ("OTD for ZIP 85004: $30,500", "$30,500", "30500", "85004"),
        ("OTD for 02108-2045 is $30,500", "$30,500", "30500", "02108"),
        ("Cash out the door for 85004 is $85,004.", "$85,004", "85004", "85004"),
    ],
)
def test_the_amount_belongs_to_the_total_not_the_location(
    clause, token, number, zip_code
):
    source = "Stock QT-17.\n" + clause + "\n" + ROWS + "\n" + TERMS
    preview = read_local(source)
    assert preview.quote.claimed_otd == Decimal(number)
    assert token in preview.evidence["claimed_otd"]
    result = checked(source)
    assert result.evidence["claimed_otd"] == token
    assert result.evidence_locations["claimed_otd"].start == source.index(token)
    assert all(
        hit.start != source.index(zip_code)
        for hits in scan_source(source).amounts.values()
        for hit in hits
    )
    if number == "30500":
        assert result.rank == 1
        assert checked(source, corrected=True).rank == 1
    else:
        assert result.rank is None


@pytest.mark.parametrize(
    "text",
    [
        "Good news. The OTD price for 2027 CX-5 QT-17 is attached.",
        "Your cash price\n\n2027 Mazda CX-5, stock QT-17.",
        "Out the door price for 2025 Ford Escape is attached.",
        "Selling price for 2026 Honda Pilot below.",
    ],
)
def test_model_year_cannot_be_a_price_or_savings(text):
    draft = read_local(text)
    assert draft.quote.claimed_otd is draft.quote.selling_price is None
    outcome = check_message(text, today=DAY)
    assert outcome.written_total_usd is outcome.itemized_total_usd is None
    assert not checked(text).evidence
    result = checked(text + "\n" + SHEET)
    assert result.rank == 1
    assert result.evidence["selling_price"] == "$28,320"


@pytest.mark.parametrize(
    "deadline",
    [
        "Price is good through January 8",
        "Good thru Friday Jan 8",
        "Offer expires Jan. 8th",
        "Valid through JAN 08.",
        "Good til end of day jan 4.",
    ],
)
def test_a_calendar_day_cannot_be_typed_as_a_charge(deadline):
    text = SHEET + "\nNo hidden fees. " + deadline
    source = scan_source(text)
    assert len(source.amounts) == 5
    for corrected in (True, False):
        result = checked(text, corrected=corrected)
        assert "unassigned" not in {issue.code for issue in result.issues}
        assert result.rank is None  # No year was supplied
    quote = read_local(SHEET).quote
    quote.reviewed = True
    quote.source = text
    quote.charges.append(Charge(kind="dealer", name="Admin", amount=Decimal(8)))
    result = compare(
        CompareRequest(offers=[Offer(id="one", quote=quote)]), today=DAY
    ).results[0]
    assert f"charges.{len(quote.charges) - 1}" not in result.evidence


@pytest.mark.parametrize(
    "line,value",
    [
        ("Registration 85004", 85004),
        ("County permit fee 175", 175),
        ("Registration fee 85004", 85004),
        ("Sales tax 2027", 2027),
        ("Tax $2,027.00", 2027),
        ("Theft recovery 795 (required)", 795),
        ("Good through Jan 8. Extra permit $8.", 8),
        ("Delivery fee for ZIP 85004: $195", 195),
        ("Taxes for Phoenix, AZ 85004. Dealer fee $2027", 2027),
        ("Registration ZIP 85004. Service fee 350", 350),
        ("Registration ZIP 85004, Service fee 350", 350),
        ("Registration ZIP 85004. Fee 350 for this area.", 350),
        ("ZIP 85004 service fee 350.", 350),
        ("Service fee 350.00 for a holder in AZ 85004.", 350),
        ("County permit fee 175 in AZ 85004.", 175),
        ("Thanks for your message. " * 15 + "County permit fee 175.", 175),
        ("Dealer fee $8 due on January 8", 8),
        ("Permit 2027 (required)", 2027),
        ("Tax due in AZ 85004. Required road kit 795", 795),
    ],
)
def test_preserve_real_charges_even_on_a_line_with_a_zip_or_date(line, value):
    text = SHEET + "\n" + line
    positions = scan_source(text).amounts
    assert any(number == value for _, number in positions)
    result = checked(text, corrected=True)
    assert result.rank is result.finance_price is None
    assert any(
        issue.code
        in {
            "unassigned",
            "source",
            "math",
            "terms",
            "costs",
            "blank",
            "product",
            "price_conflict",
        }
        for issue in result.issues
    )


@pytest.mark.parametrize(
    "line,number",
    [
        ("Out the door $85,004", 85004),
        ("Out the door 85004", 85004),
        ("Cash OTD for $85,004", 85004),
        ("Cash OTD for 85,004", 85004),
        ("OTD for 85004.00", 85004),
        ("OTD 85004.00", 85004),
        ("OTD for $2027", 2027),
        ("Out the door 2027", 2027),
        ("OTD 2027.00", 2027),
        ("Out the door $2,027", 2027),
    ],
)
def test_five_digits_and_model_years_alone_are_not_reasons_to_skip_a_price(
    line, number
):
    draft = read_local(line)
    assert draft.quote.claimed_otd == number
    assert draft.evidence["claimed_otd"] in line


def test_omitted_charge_is_still_cited_in_a_sheet_with_a_standalone_registration_line():
    source = f"Registration ZIP 85004\n{ROWS}\nPermit fee $175\nTotal $30,500"
    result = written_lines(read_local(source).quote)
    assert result and result.sum == 30675 and abs(result.difference) == 175
    assert [row.token for row in result.lines][-2:] == ["$175", "$30,500"]


@pytest.mark.parametrize(
    "suffix",
    [
        " plus tax",
        " plus fees",
        " before registration",
        " excluding title",
        " after a $500 deposit",
        " plus $300",
    ],
)
def test_an_intervening_zip_never_strips_the_condition_from_a_written_total(suffix):
    for clause in (
        "30,500 out the door for 85004",
        "$30,500 O.T.D. for 85004",
        "$30,500 OTD. for ZIP 85004",
        "Cash O.T.D. for 85004 is $30,500",
        "Out the door for 85004 is $30,500",
    ):
        source = SHEET.replace("Out the door $30,500", clause + suffix)
        for corrected in (False, True):
            result = checked(source, corrected=corrected)
            assert result.rank is result.finance_price is None


@pytest.mark.parametrize(
    "line",
    [
        "Total 31500",
        "Total: 31,500.00",
        "Total $31,500",
        "Grand total 31500",
        "31500 Grand total",
        "31500 total.",
        "31,500 Total!",
        "Registration ZIP 85004, 31500 grand total.",
        "Registration ZIP 85004, Total 31500.",
        "We checked your offer. " * 15 + "Total 31500.",
        "Total 31500. " + "Please check your inbox for any announcements. " * 8,
        "Price 31500",
        "Registration ZIP 85004. Total 31500",
        "Registration ZIP 85004; Total: 31500",
    ],
)
def test_a_later_total_cannot_leave_an_old_cash_price_in_first_place(line):
    source = SHEET + "\n" + line
    east = read_local(
        SHEET.replace("28,320", "28,820").replace("30,500", "31,000")
    ).quote
    east.reviewed = True
    for text in (source, SHEET):
        west = read_local(text).quote
        west.source = source
        west.reviewed = True
        request = CompareRequest(
            offers=[Offer(id="west", quote=west), Offer(id="east", quote=east)]
        )
        result = compare(
            CompareRequest.model_validate_json(request.model_dump_json()), today=DAY
        )
        assert result.best_ids == ["east"]
        wrong = next(item for item in result.results if item.id == "west")
        assert wrong.rank is wrong.finance_price is None
        assert not any(issue.code == "math" for issue in wrong.issues)
        issue = next(item for item in wrong.issues if item.code == "price_conflict")
        assert "$31,500" in issue.detail and issue.request and issue.excerpts
        assert all(text in source for text in issue.excerpts)
        assert "85,004" not in issue.detail


@pytest.mark.parametrize(
    "line",
    [
        "Total 30500",
        "Total: $30,500",
        "Grand total 30500",
        "Price 28320",
        "Taxable subtotal 28320",
        "Price of the car 28320",
    ],
)
def test_a_repeated_price_or_explanatory_row_does_not_conflict(line):
    source = SHEET + "\n" + line
    assert checked(source).rank == 1
    assert checked(source, corrected=True).rank == 1


@pytest.mark.parametrize(
    "canceled",
    [
        "No mandatory tint $400.",
        "We removed the mandatory wheel locks $400.",
    ],
)
def test_a_canceled_charge_does_not_mask_a_different_charge_or_revision(canceled):
    text = f"{SHEET} {canceled}"
    assert checked(text).rank == 1
    revised = checked(text + " Total .... 31500.")
    assert revised.rank is None
    assert {issue.code for issue in revised.issues} == {"price_conflict"}
    added = checked(text + " New permit fee 299.")
    assert added.rank is None
    issue = next(issue for issue in added.issues if issue.code == "unassigned")
    assert "$299" in issue.detail and "$400" not in issue.detail


@pytest.mark.parametrize(
    "line",
    [
        "We have not removed the mandatory tint $400.",
        "We haven't removed the mandatory tint $400.",
        "We haven’t waived the required GPS $899.",
        "We have not waived the required GPS $899.",
        "We have not yet removed the mandatory wheel locks $400.",
        "We never removed the mandatory wheel locks $400.",
        "No other fees. Mandatory tint $400.",
        "No mandatory tint $400. Cargo tray 400 (required).",
    ],
)
def test_do_not_dismiss_an_outstanding_cost(line):
    for corrected in (False, True):
        result = checked(SHEET + " " + line, corrected=corrected)
        assert result.rank is result.finance_price is None


@pytest.mark.parametrize(
    "line",
    [
        "OTD for 85004",
        "Cash out the door for 02108.",
        "Final OTD for 31000.",
        "Selling price for 85004",
        "Tax 1770 OTD for 31500",
        "We can do it. OTD for 02108.",
    ],
)
def test_a_lone_possible_zip_after_for_neither_quotes_nor_confirms_a_price(line):
    draft = read_local(line)
    assert draft.quote.claimed_otd is draft.quote.selling_price is None
    for corrected in (False, True):
        result = checked(SHEET + "\n" + line, corrected=corrected)
        assert result.rank is result.finance_price is None
        question = next(i for i in result.issues if i.code == "price_conflict")
        assert "ZIP" in question.detail and "$" not in question.detail
        assert question.request and question.excerpts
        assert all(excerpt in line for excerpt in question.excerpts)


@pytest.mark.parametrize("word", range(1, 9))
@pytest.mark.parametrize("wrap", ["\n", "\r\n  "])
def test_an_email_wrap_anywhere_in_a_zip_price_does_not_separate_its_roles(word, wrap):
    parts = ["Cash", "out", "the", "door", "for", "37203", "would", "be", "$30,500"]
    clause = " ".join(parts[:word]) + wrap + " ".join(parts[word:])
    text = SHEET.replace("Out the door $30,500", clause)
    draft = read_local(text)
    assert draft.quote.claimed_otd == 30500
    for corrected in (False, True):
        result = checked(text, corrected=corrected)
        assert result.rank == 1
        assert result.evidence_locations["claimed_otd"].start == text.index("$30,500")
        assert all(
            hit.text != "37203"
            for hits in scan_source(text).amounts.values()
            for hit in hits
        )


@pytest.mark.parametrize("break_at", ["for", "85004", "would", "be"])
def test_a_wrapped_quote_still_keeps_a_separate_cost_out_of_the_total(break_at):
    text = "Cash out the door for 85004 would be $225 doc fee".replace(
        break_at, break_at + "\n"
    )
    result = checked(SHEET + "\n" + text, corrected=True)
    assert result.rank is result.finance_price is None
    assert result.evidence.get("claimed_otd") != "$225"
