"""An expired or not-yet-valid price is never money in a buyer's pocket."""

from datetime import date

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

BODY = (
    "Selling price $28,000. Doc fee $250. Tax $1,850. "
    "No add-ons, financing or trade required. OTD $30,100."
)
TODAY = date(2026, 12, 27)


def checked(footer, today=TODAY, expiry=None):
    body = BODY + "\n* " + footer
    quote = read_local(BODY).quote
    quote.source = body
    quote.expires_on = expiry
    quote.reviewed = True
    result = compare(
        CompareRequest(offers=[Offer(id="written", quote=quote)], budget="31000"),
        today=today,
    )
    return result, result.results[0]


@pytest.mark.parametrize(
    "footer",
    [
        "Must take delivery no later than 12/20/2026.",
        "Must be delivered by 12/20/2026.",
        "Take delivery by 12/20/2026.",
        "Sign before 12/21/2026.",
        "This offer is void if not signed by 12/20/2026.",
        "Quote becomes invalid unless signed before 12/21/2026.",
        "Price is void if the contract isn't signed on or before December 20, 2026.",
        "Delivery required on or before 12/20/2026.",
        "Offer expires at 6:00pm on 12/20/2026.",
        "Delivery must be completed by 12/20/2026.",
        "Vehicle must be picked up by 12/20/2026.",
        "Purchase must be completed by 12/20/2026.",
        "Contract must be signed on or before December 20th, 2026.",
        "Customer must take delivery on or before 12/20/26.",
        "All offers end 12/20/2026.",
        "Pricing ends 12/20/2026.",
        "Expiration: 12/20/2026.",
        "Expiration Date: 12/20/2026.",
        "Valid thru 12/20/26.",
        "Through 12/20/2026 only.",
        "Through 12/20/2026.",
        "THRU 12/20/26",
        "Only through Dec. 20, 2026.",
        "Until 2026-12-20 at 5pm.",
        "Price good till 12/20/2026.",
        "We can hold this price through December 20th, 2026.",
        "Offer through 12/20/2026.",
        "Quote honored until 12/20/2026.",
        "Special price $30,100 through 12/20/2026.",
        "12/20/2026 only.",
        "Quote valid 12/19/2026–12/20/2026.",
        "Offer valid from 12/19/2026 to 12/20/2026.",
        "Offer valid from 2026-12-19 through 2026-12-20.",
        "Offer runs December 19, 2026 - December 20, 2026.",
        "Price available until December 20, 2026.",
        "Price guaranteed through Dec. 20, 2026.",
        "Pricing valid\n12/01/26\n — \n12/20/26.",
    ],
)
def test_deadline_in_footer_survives_a_later_manual_date(footer):
    result, row = checked(footer, expiry=date(2027, 1, 1))
    assert row.valid_through == date(2026, 12, 20)
    assert row.status == "expired" and row.rank is None
    assert result.best_ids == [] and row.budget_remaining is row.finance_price is None
    issue = next(i for i in row.issues if i.code == "expired")
    assert issue.excerpts == [footer] and issue.request
    read = read_local(BODY + "\n* " + footer)
    assert read.quote.expires_on == date(2026, 12, 20)
    assert footer in read.fine_print


@pytest.mark.parametrize(
    "footer",
    [
        "Quote valid 12/28/2026–12/30/2026.",
        "Offer valid from 12/28/2026 to 12/30/2026.",
        "Valid from December 28, 2026 through Dec. 30, 2026.",
        "Prices effective 2026-12-28 thru 2026-12-30.",
    ],
)
def test_both_ends_of_a_price_window_count_and_recheck_each_day(footer):
    result, row = checked(footer)
    assert row.rank is None and row.budget_remaining is None and result.best_ids == []
    issue = next(i for i in row.issues if i.code == "not_started")
    assert issue.excerpts == [footer] and issue.request
    assert "2026-12-28" in issue.detail
    for day in (28, 29, 30):
        _, current = checked(footer, day_of_month(day))
        assert current.status == "ready" and current.budget_remaining == 900
    assert checked(footer, day_of_month(31))[1].status == "expired"


def day_of_month(day):
    return date(2026, 12, day)


def test_written_signature_cutoff_still_applies_after_editing_the_expiry():
    footer = "This offer is void if not signed by 12/19/2026."
    for day in (18, 19, 20):
        report, row = checked(footer, day_of_month(day), expiry=date(2027, 1, 8))
        assert row.valid_through == day_of_month(19)
        assert report.best_ids == (["written"] if day <= 19 else [])
    _, earlier = checked(footer, day_of_month(19), expiry=day_of_month(18))
    assert earlier.status == "expired"


def test_timed_signature_cutoff_needs_confirmation_on_its_last_day():
    footer = "Offer void if not signed by 12/29/2026 at 4pm."
    assert checked(footer, day_of_month(28))[1].rank == 1
    _, row = checked(footer, day_of_month(29), expiry=date(2027, 1, 8))
    assert row.rank is None and row.valid_through == day_of_month(29)
    assert any(i.code == "deadline" and footer in i.excerpts for i in row.issues)
    assert checked(footer, day_of_month(30))[1].status == "expired"


@pytest.mark.parametrize(
    "footer",
    [
        "Price guaranteed for 24 hours.",
        "Offer is void unless signed by Friday.",
        "Offer ends tomorrow at 7pm.",
        "This price is valid for 48 hours from the date of this email.",
        "Available until close of business.",
        "Valid 12/20 to 12/24.",
        "Offer expires 12/32/2026.",
        "Quote valid from 12/32/2026 through 12/31/2026.",
        "Only good until 5pm today.",
        "Through Friday at 5.",
        "Thru Fri.",
        "Offer through next Tuesday.",
        "Price good till Monday.",
        "Good until the end of the month.",
        "Only through the weekend.",
        "Until midnight tonight.",
        "Thru 12/20.",
        "Through July 15.",
        "Through this Sunday only.",
        "I can hold this quote until 8pm.",
        "Price only until close of business.",
        "Quote good only today.",
        "Quote good by tonight.",
        "Quote good by EOD.",
        "Pricing valid today only.",
        "Deal ends at close of business.",
        "Only valid for the next 24 hours.",
        "Offer good for one day.",
        "Today only.",
        "Offer starts next Thursday.",
        "Offer starts next week and expires December 31, 2026.",
    ],
)
def test_ambiguous_deadlines_need_a_calendar_date(footer):
    _, row = checked(footer)
    assert row.rank is None and row.budget_remaining is None
    issue = next(i for i in row.issues if i.code == "deadline")
    assert issue.excerpts and all(line in footer for line in issue.excerpts)
    assert read_local(BODY + " " + footer).quote.expires_on is None


@pytest.mark.parametrize(
    "footer",
    [
        "Warranty expires 12/20/2026.",
        "Warranty is void if not signed by 12/20/2026.",
        "Please confirm the service appointment by 12/20/2026.",
        "Your registration expiration date is 12/20/2026.",
        "No expiration date.",
        "Quote has no expiration.",
        "Financing is available.",
        "No expiry on the price.",
        "Pricing is valid without a trade.",
        "Stock updated 12/20/2026.",
        "Serviced 12/20/2026.",
        "Call us at 555-0199 to arrange delivery.",
        "Our test drive was on 12/20/2026.",
        "Pictures taken on 12/20/2026.",
        "Warranty valid from 2026-12-01 to 2026-12-20.",
        "Warranty ends 12/20/2026. Price guaranteed through 12/30/2026.",
        "Warranty starts 12/28/2026.",
        "Free scheduled service starts 12/28/2026.",
        "Rates start at 2.99% APR.",
        "Service department hours valid from 8am to 5pm.",
        "Take delivery when you are ready.",
        "Through our bank you may get another rate.",
        "Warranty through 12/20/2026.",
        "Registration valid till 12/20/2026.",
        "Service plan good till Monday.",
        "Free scheduled maintenance through next Friday.",
        "We are open through Friday at 5.",
        "Open Thursday through Saturday.",
        "Parts department hours 9 to 5 Monday through Friday.",
        "Appointments available through Friday at 5.",
        "Test-drive appointments available until 12/20/2026.",
        "Service available until Friday.",
        "Dealer open until midnight.",
        "Please ask for me when you come through Friday.",
        "Registration through your county clerk.",
    ],
)
def test_vehicle_dates_and_general_availability_are_not_offer_deadlines(footer):
    _, row = checked(footer)
    assert row.status == "ready" and row.rank == 1


@pytest.mark.parametrize(
    "footer",
    [
        "Valid from 12/28/2026.",
        "Offer starts 12/28/2026.",
        "Price effective on 2026-12-28.",
        "Pricing begins on Dec. 28, 2026.",
        "Effective 12/28/26.",
    ],
)
def test_future_price_without_an_end_date(footer):
    _, row = checked(footer)
    assert row.rank is None and row.budget_remaining is row.finance_price is None
    assert row.issues[0].code == "not_started" and row.issues[0].excerpts == [footer]
    assert checked(footer, day_of_month(28))[1].rank == 1
    assert checked(footer, day_of_month(31))[1].rank == 1


def test_confirming_expiration_cannot_silently_resolve_an_ambiguous_start():
    _, row = checked("Offer starts next Thursday.", expiry=date(2027, 1, 1))
    assert row.rank is None and row.issues[0].code == "deadline"
    assert "start" in row.issues[0].detail.lower()


def test_date_only_restricts_one_day_and_never_extends_another_deadline():
    footer = "Price for 12/29/2026 only. Offer ends 12/31/2026."
    assert checked(footer)[1].rank is None
    assert checked(footer, day_of_month(29))[1].rank == 1
    assert checked(footer, day_of_month(30))[1].status == "expired"
    _, row = checked("Quote expires 12/17/2026. Expiration: 12/20/2026.")
    assert row.valid_through == day_of_month(17)
    assert row.issues[0].excerpts == ["Quote expires 12/17/2026."]


@pytest.mark.parametrize("lender", ["First National Bank", "1st Capital Credit Union"])
def test_finance_through_a_named_bank_is_a_restriction_not_a_deadline(lender):
    _, row = checked(f"Finance through {lender}.")
    assert row.status == "conditional" and row.restrictions == ["finance"]
    assert row.rank is None and row.valid_through is None
    assert [issue.code for issue in row.issues] == ["conditional"]


def test_a_date_cannot_be_used_to_resolve_an_uncertain_start():
    _, row = checked("Offer starts next Monday and ends in a week.")
    issue = next(issue for issue in row.issues if issue.code == "deadline")
    assert issue.input is None
    _, row = checked("Offer starts next Monday.", expiry=date(2027, 1, 1))
    assert row.rank is None


def test_undated_weekday_never_moves_with_the_day_it_is_read():
    footer = "Through Friday at 5."
    for day in (TODAY, date(2027, 1, 9)):
        result, row = checked(footer, today=day)
        assert row.valid_through is None
        assert row.rank is None and result.best_ids == []
        assert row.issues[0].excerpts == [footer]
        assert row.issues[0].input == "expires_on"
    _, current = checked(footer, expiry=date(2027, 1, 1))
    assert current.rank == 1 and current.valid_through == date(2027, 1, 1)
    _, earlier = checked(footer, expiry=date(2026, 12, 25))
    assert earlier.status == "expired" and earlier.rank is None


def test_later_bare_calendar_dates_do_not_extend_an_earlier_end():
    _, row = checked("Through 12/20/2026. Offer ends December 28, 2026.")
    assert row.valid_through == date(2026, 12, 20)
    assert row.issues[0].excerpts == ["Through 12/20/2026."]


def test_price_end_after_an_amount_belongs_to_the_same_statement():
    source = BODY[:-1] + " through Friday at 5."
    quote = read_local(source).quote
    quote.reviewed = True
    row = compare(
        CompareRequest(offers=[Offer(id="ad", quote=quote)]), today=TODAY
    ).results[0]
    issue = next(issue for issue in row.issues if issue.code == "deadline")
    assert row.rank is None and issue.excerpts == ["OTD $30,100 through Friday at 5."]


@pytest.mark.parametrize(
    "footer",
    [
        "The price expired on 12/20/2026.",
        "These figures have expired as of 12/20/2026.",
        "Your quote already expired December 20th, 2026.",
        "This deal ended 12/20/2026.",
        "This price had to be signed by 12/20/2026.",
        "Contract signing required by December 20, 2026.",
        "The contract had to be signed on or before 12/20/2026.",
        "Do not sign after December 20, 2026.",
        "Offer ends Sunday, December 20th, 2026.",
        "Price expires by December 20, 2026.",
        "Offer expires at 5 pm HAST on 12/20/26.",
        "Price good through 12/20/2026 at 8 pm.",
        "Expires on or before December 20, 2026.",
        "Price good through Sun. 12/20/26.",
        "I can do this figure through December 20th, 2026.",
        "I can do this price through December 20th, 2026.",
    ],
)
def test_an_entered_day_never_revives_a_lapsed_price_or_missed_signing_date(footer):
    report, row = checked(footer, expiry=date(2027, 1, 8))
    assert row.valid_through == date(2026, 12, 20) and row.status == "expired"
    assert not report.best_ids and row.rank is row.budget_remaining is None
    assert row.issues[0].excerpts == [footer]
    draft = read_local(BODY + "\n" + footer)
    assert draft.quote.expires_on == date(2026, 12, 20) and footer in draft.fine_print


@pytest.mark.parametrize(
    "footer",
    [
        "This price has expired.",
        "The offer expired yesterday.",
        "The deal already ended.",
        "Those figures have lapsed.",
        "The price expired last night. Valid through January 8, 2027.",
        "The price expired on January 8, 2027.",
    ],
)
def test_explicit_expiration_needs_new_evidence_even_with_a_future_date(footer):
    for expiry in (None, date(2027, 1, 8)):
        _, row = checked(footer, expiry=expiry)
        assert row.rank is row.budget_remaining is row.finance_price is None
        issue = next(i for i in row.issues if i.code in {"deadline", "expired"})
        assert issue.excerpts and issue.excerpts[0] in footer
        assert not issue.input and issue.request


@pytest.mark.parametrize(
    "footer",
    [
        "The service plan was valid through December 20, 2026.",
        "The service contract expired on 12/20/2026.",
        "Service contract signing required by 12/20/2026.",
        "Our warranty has expired.",
        "Roadside assistance ended December 20, 2026.",
        "The service appointment had to be signed by 12/20/26.",
        "The test drive ended yesterday.",
        "The figures have not expired.",
        "This offer hasn't expired.",
        "This price has never expired.",
        "The price is unchanged. The promotional rate has expired.",
    ],
)
def test_a_service_or_an_appointment_can_end_before_the_offer(footer):
    _, row = checked(footer)
    assert row.rank == 1 and row.valid_through is None and not row.issues


@pytest.mark.parametrize(
    ("footer", "last"),
    [
        ("Offer ends January 3rd.", date(2027, 1, 3)),
        ("Valid from December 1, 2026 to 1/03.", date(2027, 1, 3)),
        ("Valid from December 1, 2026 through January 3rd.", date(2027, 1, 3)),
        ("Offer runs 2026-12-01 - 01/03.", date(2027, 1, 3)),
        ("I can do this figure through January 3.", date(2027, 1, 3)),
        ("Good thru 1/03.", date(2027, 1, 3)),
        ("Sign before January 4th.", date(2027, 1, 3)),
        ("Quote is void unless signed on or before 01/03.", date(2027, 1, 3)),
        ("Through Sunday.", date(2027, 1, 3)),
        ("Offer ends on Sun, January 3rd.", date(2027, 1, 3)),
    ],
)
def test_a_confirmed_date_must_agree_with_the_printed_partial_deadline(footer, last):
    _, missing = checked(footer)
    _, conflict = checked(footer, expiry=date(2027, 1, 8))
    _, confirmed = checked(footer, expiry=last)
    for row in (missing, conflict):
        assert row.rank is row.budget_remaining is row.finance_price is None
        issue = next(i for i in row.issues if i.code == "deadline")
        assert issue.input == "expires_on" and issue.excerpts == [footer]
    assert confirmed.rank == 1 and confirmed.valid_through == last


@pytest.mark.parametrize(
    "footer",
    [
        "Offer ends on Friday, January 3rd, 2027.",  # Sunday
        "Through Sunday January 3, 2028.",  # Monday
        "Sign by February 30, 2027.",
        "Price valid through 13/32/2027.",
    ],
)
def test_impossible_or_contradictory_written_dates_need_a_replacement(footer):
    _, row = checked(footer, expiry=date(2027, 1, 8))
    assert row.rank is row.budget_remaining is row.finance_price is None
    issue = next(i for i in row.issues if i.code == "deadline")
    assert issue.input is None and issue.excerpts == [footer]


@pytest.mark.parametrize(
    "footer",
    [
        "Through Friday at 5.",
        "I can hold this quote until 8pm.",
        "Price only until close of business.",
        "Offer good by EOD.",
        "Only good until 5pm today.",
        "Offer ends at 6:30 p.m. on Friday.",
        "Thru January 1 by noon.",
        "Offer ends tomorrow at 7pm.",
        "Valid from 2026-12-01 to 1/1 at noon.",
        "Until midnight tonight.",
        "Valid today until 5 pm.",
    ],
)
def test_confirming_a_date_does_not_erase_the_time_on_the_last_day(footer):
    _, earlier = checked(footer, expiry=date(2027, 1, 1))
    assert earlier.rank == 1
    day = date(2027, 1, 1)
    _, row = checked(footer, today=day, expiry=day)
    assert row.rank is None
    issue = next(i for i in row.issues if i.code == "deadline")
    assert "UTC" in issue.detail and issue.input is None and issue.excerpts == [footer]


def test_if_two_cutoffs_are_given_a_confirmed_partial_date_can_only_shorten_the_offer():
    add = "Valid through January 8, 2027. Must take delivery by January 3rd."
    _, no_date = checked(add)
    _, too_late = checked(add, expiry=date(2027, 1, 8))
    _, ok = checked(add, expiry=date(2027, 1, 3))
    assert no_date.rank is too_late.rank is None
    assert ok.rank == 1 and ok.valid_through == date(2027, 1, 3)
    other = "Valid through January 2, 2027. Must take delivery by January 3rd."
    _, earlier = checked(other, expiry=date(2027, 1, 3))
    assert earlier.rank == 1 and earlier.valid_through == date(2027, 1, 2)


@pytest.mark.parametrize("text", ["FRİDAY", "FRıday, January 1, 2027", "ſep 1"])
def test_unrecognized_calendar_spelling_preserves_the_price_hold(text):
    _, row = checked("Offer ends " + text + ".")
    assert row.rank is None and any(i.code == "deadline" for i in row.issues)
