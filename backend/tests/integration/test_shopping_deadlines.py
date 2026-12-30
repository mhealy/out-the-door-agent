"""Keep dealer cutoffs visible, separately from the UTC date-level comparison."""

from datetime import date

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

DAY = date(2027, 5, 17)
NEXT = date(2027, 5, 18)


def check(footer, as_of=DAY, *, financed=False, override=None):
    terms = (
        "Requires dealer financing."
        if financed
        else "No financing or trade-in required."
    )
    source = (
        "Stock SA192. Selling price $30,000. Doc fee $200. Sales tax $1,800. "
        f"Registration $200. No required extras. OTD $32,200. No required add-ons. {terms}\n"
        + footer
    )
    quote = read_local(source).quote
    if override:
        quote.expires_on = override
    quote.reviewed = True
    return compare(
        CompareRequest(offers=[Offer(id="one", quote=quote)], budget="33000"),
        today=as_of,
    ).results[0]


@pytest.mark.parametrize("financed", [False, True])
@pytest.mark.parametrize(
    "clause",
    [
        "Good through May 17, 2027 at 1 PM ET.",
        "Good through May 17, 2027, 1:30pm.",
        "Offer expires at 1:00pm EDT on 5/17/27.",
        "Quote expires at noon on May 17, 2027.",
        "Price valid from May 14, 2027 to May 17, 2027 at 18:00.",
        "Through 2027-05-17 at close of business.",
        "I can do this figure until 05/17/27 at 5.",
        "Valid thru 05/17/27 at 11:59 p.m. PT.",
        "Quote expires at 7 PM Eastern Time on May 17, 2027.",
        "Good through 5/17/27. Quote expires at 5pm on 05/17/27.",
    ],
)
def test_an_explicit_hour_requires_a_current_offer_on_that_day(clause, financed):
    previous = check(clause, date(2027, 5, 16), financed=financed)
    if financed:
        assert previous.finance_price == 32_200
    else:
        assert previous.rank == 1
    current = check(clause, financed=financed, override=NEXT)
    assert current.valid_through == DAY
    assert current.rank is current.finance_price is current.budget_remaining is None
    issue = next(i for i in current.issues if i.code == "deadline")
    assert issue.input is None
    assert "time" in issue.detail and "UTC" in issue.detail
    assert issue.excerpts and all(text in clause for text in issue.excerpts)
    assert "time zone" in issue.request
    assert check(clause, NEXT, financed=financed).status == "expired"


@pytest.mark.parametrize("financed", [False, True])
@pytest.mark.parametrize(
    "clause",
    [
        "Good through May 17, 2027.",
        "I can do this figure through May 17, 2027.",
        "Valid through May 17, 2027. We close at 3 PM.",
        "Price held through May 17, 2027. The service plan was valid through May 1, 2027 at noon.",
        "Price ends May 17, 2027. Registration expires at 2pm on May 4, 2027.",
        "Quote expires May 17, 2027. Sale ends May 19, 2027 at noon.",
    ],
)
def test_a_simple_date_is_inclusive_and_the_next_day_explains_the_hold(
    clause, financed
):
    current = check(clause, financed=financed)
    assert current.valid_through == DAY
    if financed:
        assert current.finance_price == 32_200
    else:
        assert current.rank == 1
    past = check(clause, NEXT, financed=financed)
    assert past.rank is past.finance_price is None
    issue = next(i for i in past.issues if i.code == "expired")
    assert DAY.isoformat() in issue.detail and NEXT.isoformat() in issue.detail
    assert "UTC" in issue.detail
    assert "time zone" in issue.request and issue.excerpts
    assert all(fragment in clause for fragment in issue.excerpts)


@pytest.mark.parametrize("financed", [False, True])
@pytest.mark.parametrize(
    "start",
    [
        "Offer starts May 17, 2027 at 5 PM.",
        "Price begins at noon on May 17, 2027.",
        "Effective from May 17, 2027 at 9:00 am Central Time.",
    ],
)
def test_the_day_a_timed_offer_starts_is_not_an_all_day_price(start, financed):
    text = start + " Good through May 20, 2027."
    before = check(text, date(2027, 5, 16), financed=financed)
    assert any(item.code == "not_started" for item in before.issues)
    boundary = check(text, financed=financed)
    assert boundary.rank is boundary.finance_price is None
    issue = next(item for item in boundary.issues if item.code == "deadline")
    assert issue.input is None and issue.excerpts == [start]
    assert "start" in issue.detail
    after = check(text, NEXT, financed=financed)
    if financed:
        assert after.finance_price == 32_200
    else:
        assert after.rank == 1


def test_a_shorter_buyer_date_is_identified_without_quoting_a_later_written_one():
    result = check("Quote expires May 21, 2027.", NEXT, override=DAY)
    notice = next(i for i in result.issues if i.code == "expired")
    assert "entered" in notice.detail.lower()
    assert DAY.isoformat() in notice.detail
    assert not notice.excerpts


@pytest.mark.parametrize("financed", [False, True])
def test_separate_rebate_terms_are_not_resolved_by_verifying_the_price_date(financed):
    row = check(
        "Quote expires May 17, 2027. Rebates end May 19, 2027 at noon.",
        financed=financed,
    )
    assert row.valid_through == DAY
    assert "other" in row.restrictions
    assert row.rank is row.finance_price is None
    assert not any(issue.code == "deadline" for issue in row.issues)
