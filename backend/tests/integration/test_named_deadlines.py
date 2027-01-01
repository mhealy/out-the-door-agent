"""Full written dates constrain a current price, including a filled form."""

from datetime import date

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local
from tests.integration.test_worksheet_totals import BASE

BEFORE = date(2027, 1, 3)
LAST = date(2027, 1, 4)  # Monday
AFTER = date(2027, 1, 5)
LATER = date(2027, 12, 30)
PROMPT = "Price good until:"


def on(footer, today, finance=False, entered=LATER):
    text = (
        BASE.replace(
            "No dealer financing or trade-in required.", "Dealer financing required."
        )
        if finance
        else BASE
    )
    quote = read_local(text).quote
    quote.source = text + "\n" + footer
    quote.expires_on = entered
    quote.reviewed = True
    request = CompareRequest(
        offers=[Offer(id="west", quote=quote)], require_source=True, budget="31000"
    )
    return compare(request, today=today).results[0]


@pytest.mark.parametrize("finance", [True, False])
@pytest.mark.parametrize(
    "footer,timed",
    [
        ("Price good until:\n4 January 2027", False),
        ("Valid through 4th Jan. 2027.", False),
        ("*PRICE VALID THROUGH*\nJanuary 4, 2027", False),
        ("*PRICE VALID THROUGH*\nJanuary 4,\r\n  2027.", False),
        ("Offer expires 4 Jan\n2027 at 5pm", True),
        # A leading bullet alone never interrupted the date.
        ("*PRICE VALID THROUGH\nJanuary 4, 2027", False),
        ("**Cash price good until**\r\n  4 January 2027", False),
        ("**Offer ends:**\nMonday January 4, 2027 at 5pm", True),
        (" *Expires*  \n5pm, Monday January 4, 2027", True),
        ("*Price valid thru*\nJanuary 4, 2027\nGood until January 10, 2027", False),
        ("Price good until? 4 JAN 2027", False),
        ("Offer good until Monday, 4 January, 2027", False),
        ("Quote valid to: 04 Jan 2027", False),
        ("Good through the 4th of January 2027", False),
        ("Quote expires 4th of January 2027", False),
        ("Price good through: 4 Jan 2027 @ 5pm", True),
        ("Price good through: 4 Jan 2027 (5pm)", True),
        ("Good until end of business on 4 January 2027", True),
        ("Price good until:\r\nPrice good until? January 4, 2027", False),
        ("Expires: Monday, Jan 4 2027", False),
        ("PRICING ENDS: 4 January 2027 at 5pm.", True),
        (
            "Price good until:\nend of day Monday, January 4 2027 [December pricing]",
            True,
        ),
        ("Valid through: 5pm Jan 4, 2027", True),
        ("Valid through: 5pm, Jan 4, 2027.", True),
        ("Valid through 5pm on 4 Jan 2027", True),
        ("Price good until? 17:00 MST on Monday, 4 January 2027.", True),
        ("Through: close of business on 4 Jan. 2027.", True),
        ("Price good until: end of day on January 4th, 2027.", True),
        (
            "Price valid through 4 Jan 2027. The car is available until Friday January 8, 2027.",
            False,
        ),
    ],
)
def test_the_earliest_explicit_deadline_limits_a_later_review(footer, timed, finance):
    draft = read_local(BASE + "\n" + footer)
    assert draft.quote.expires_on == LAST
    assert any("2027" in excerpt and excerpt in footer for excerpt in draft.fine_print)
    for day in [BEFORE, LAST, AFTER]:
        row = on(footer, day, finance)
        assert row.valid_through == LAST
        if day == AFTER or timed and day == LAST:
            assert row.rank is row.finance_price is row.budget_remaining is None
            assert not row.finance_review
            issue = next(
                i
                for i in row.issues
                if i.code == ("expired" if day == AFTER else "deadline")
            )
            assert "2027-01-04" in issue.detail
            assert any(
                "2027" in excerpt and excerpt in footer for excerpt in issue.excerpts
            )
        elif finance:
            assert row.finance_price == 30500, row.issues
        else:
            assert row.rank == 1 and row.budget_remaining == 500, row.issues


@pytest.mark.parametrize(
    "footer",
    [
        "Good through Tuesday 4 January 2027",
        "**Price valid through**\nTuesday January 4, 2027",
        "*Price good until*\nFebruary 31, 2027",
        "**Price expires**\nJanuary 4",
        "*Price valid through*\nMonday",
        "Price expires:\n31 February 2027",
        "Good until 10:00 PST on 29 Feb 2027",
        "Good through 4th Foo 2027",
        "Price good until? 4 Jan",
        "Price good until: January 4",
    ],
)
def test_a_partial_or_conflicting_written_day_cannot_move_to_december(footer):
    result = on(footer, BEFORE)
    assert result.rank is None
    assert any(i.code == "deadline" for i in result.issues)


@pytest.mark.parametrize(
    "footer",
    [
        "Service plan expires 1 January 2027.",
        "Warranty good until 4th Jan 2027.",
        "Registration expires: 5pm on 4 Jan 2027.",
        "Inspection valid through 4 January 2027.",
        "*Warranty good until*\nJanuary 4, 2027",
    ],
)
def test_a_product_deadline_is_not_a_price_cutoff(footer):
    result = on(footer, AFTER, entered=None)
    assert result.rank == 1 and result.valid_through is None, result.issues


@pytest.mark.parametrize(
    "footer",
    [
        "PRICE VALID THROUGH*\nJanuary 4, 2027",
        "**PRICE VALID THROUGH*\nJanuary 4, 2027",
        "*PRICE VALID THROUGH*\nPickup dates\nJanuary 4, 2027",
        "*PRICE VALID THROUGH* (see note)\nJanuary 4, 2027",
    ],
)
def test_unpaired_marks_or_intervening_words_cannot_supply_a_date(footer):
    assert read_local(BASE + "\n" + footer).quote.expires_on is None
    assert on(footer, BEFORE, entered=None).rank is None
    # A possible written cutoff behind a footnote isn't a blank date.
    for financed in (True, False):
        result = on(footer, AFTER, financed, entered=LATER)
        assert result.rank is result.finance_price is None
        assert any(i.code == "deadline" for i in result.issues)


def test_expiry_evidence_keeps_the_whole_marked_heading_and_value():
    cutoff = "**Price valid through**\r\nJanuary 4, 2027"
    issue = next(i for i in on(cutoff, AFTER).issues if i.code == "expired")
    assert issue.excerpts == [cutoff]
    assert cutoff in read_local(BASE + "\n" + cutoff).fine_print


def test_an_earlier_typed_day_still_limits_the_written_date():
    row = on(PROMPT + " 4 January 2027", LAST, entered=BEFORE)
    assert row.valid_through == BEFORE and row.status == "expired"


@pytest.mark.parametrize(
    "cutoff",
    [
        "Valid through January 4\n2028 Mazda CX-5",
        "*Price valid through*\nJan 4,\r\n2028 Alder Ridge",
        "Price expires January 4\n2028 due at signing",
        "Offer ends 4 Jan.\n2028 for delivery",
        "Good through Jan 4\n2028 - title and registration",
        "Good through Jan 4\n\n2028",
        "Cash offer through 4 Jan,\n2028 Mazda CX-5",
    ],
)
@pytest.mark.parametrize("finance", [True, False])
def test_a_different_row_cannot_extend_the_year(cutoff, finance):
    draft = read_local(BASE + "\n" + cutoff)
    assert draft.quote.expires_on is None
    for entered in (None, date(2029, 1, 4)):
        result = on(cutoff, AFTER, finance, entered=entered)
        assert result.rank is result.finance_price is None
        problem = next(issue for issue in result.issues if issue.code == "deadline")
        assert any("2028" in line and line in cutoff for line in problem.excerpts)


@pytest.mark.parametrize("finance", [True, False])
def test_both_emphasized_price_dates_bound_the_offer(finance):
    footer = "**Valid from**\nJanuary 4, 2027\n\n*Price valid through*\nJanuary 5, 2027"
    for day in (BEFORE, date(2027, 1, 6)):
        invalid = on(footer, day, finance)
        assert invalid.rank is invalid.finance_price is None
    valid = on(footer, LAST, finance, entered=None)
    assert valid.valid_through == AFTER
    assert valid.finance_price == 30500 if finance else valid.rank == 1


def test_start_and_end_of_a_day_first_range():
    footer = "Price valid from 3 January 2027 through 4 Jan 2027."
    assert on(footer, date(2027, 1, 2)).rank is None
    assert on(footer, BEFORE).rank == 1
    assert on(footer, LAST).rank == 1
    assert on(footer, AFTER).status == "expired"


@pytest.mark.parametrize("finance", [True, False])
def test_another_unclear_deadline_keeps_the_first_timed_limit(finance):
    note = "Price good until:\nend of day Monday, January 4 2027 [offer ends then]"
    assert read_local(BASE + "\n" + note).quote.expires_on is None
    assert on(note, BEFORE, finance, entered=None).rank is None
    for day in (LAST, AFTER):
        row = on(note, day, finance)
        assert row.valid_through == LAST
        assert row.rank is row.finance_price is None
        assert any(
            i.code == ("expired" if day == AFTER else "deadline") for i in row.issues
        )


@pytest.mark.parametrize(
    "footer",
    [
        "Valid through 4 Jan 27.",
        "Expires January 04, 27.",
        "Good until: Jan. 4, ’27",
        "Price good until? 4th of January, 27",
        "Price good until: Jan 4, 27 at 12:00",
        "Valid through 4 Jan 27 and only for this vehicle.",
        "Expires: 4 Jan 27 (5pm)",
    ],
)
def test_a_short_year_after_a_written_month_cannot_be_replaced_with_next_year(footer):
    row = on(footer, AFTER, entered=date(2028, 1, 4))
    assert row.rank is None
    assert row.status == "expired" and row.valid_through == LAST


@pytest.mark.parametrize(
    "footer", ["Good until 4 Jan 17:00", "Good until Jan 4, 12 pm"]
)
def test_the_start_of_a_clock_is_not_a_short_year(footer):
    row = on(footer, LAST, entered=LAST)
    assert row.status != "expired"
    assert row.rank is None and any(i.code == "deadline" for i in row.issues)


@pytest.mark.parametrize("written", ["Sep", "Sept.", "September"])
def test_a_written_september_is_not_a_missing_day(written):
    assert on("Valid until 10 " + written + " 2027.", BEFORE).valid_through == date(
        2027, 9, 10
    )


@pytest.mark.parametrize(
    "after_day",
    [
        "36 months",
        "60-month loan",
        "40 days",
        "27%",
        "27.5%",
        "30,500.00",
        "36\nTitle $40",
        "2500.00 fee",
        "2000 miles",
        "20 units",
        "12:00",
        "2500 rebate",
        "25 %",
        "2500 miles",
        "1500 off",
        "30 days",
        "60 month term",
    ],
)
def test_do_not_borrow_a_year_from_an_amount_or_term(after_day):
    note = "Valid through 4 Jan " + after_day
    assert read_local(BASE + "\n" + note).quote.expires_on is None
    row = on(note, BEFORE, entered=None)
    assert row.rank is None and any(i.code == "deadline" for i in row.issues)


@pytest.mark.parametrize(
    "suffix",
    [
        "27 unless sold earlier",
        "27\nTitle and tags $57",
        "27 EST",
        "2027\nFee: $57",
        "27 with approved credit",
        "2027\nRebate subject to approval",
    ],
)
def test_an_unclear_end_to_a_written_date_cannot_authorize_a_later_year(suffix):
    note = "Valid through 4 Jan " + suffix
    result = on(note, AFTER, entered=date(2028, 1, 4))
    assert result.rank is result.finance_price is None
    assert any(i.code in ("deadline", "expired") for i in result.issues)


@pytest.mark.parametrize("suffix", ["12:00", "5pm", "12 PM", "at noon"])
def test_a_time_after_a_partial_day_is_still_a_partial_day(suffix):
    note = "Price good until: Jan 4 " + suffix
    row = on(note, BEFORE, entered=LAST)
    assert row.rank == 1 and row.valid_through == LAST, row.issues
    assert on(note, LAST, entered=LAST).rank is None
