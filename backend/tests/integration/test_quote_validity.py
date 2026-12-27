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


@pytest.mark.parametrize(
    "footer",
    [
        "Price guaranteed for 24 hours.",
        "Offer ends tomorrow at 7pm.",
        "This price is valid for 48 hours from the date of this email.",
        "Available until close of business.",
        "Valid 12/20 to 12/24.",
        "Offer expires 12/32/2026.",
        "Quote valid from 12/32/2026 through 12/31/2026.",
        "Only good until 5pm today.",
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
