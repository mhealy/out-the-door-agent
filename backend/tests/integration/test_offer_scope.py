"""A balanced number in a reply need not be a USD price the dealer will honor."""

from datetime import date

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

BASE = (
    "Selling price $28,000. Doc fee $250. Sales tax $1,850. "
    "No required add-ons. No trade or financing required. "
)
TOTAL = "OTD $30,100."


def comparison(body):
    # Trust checks must hold on re-opening a backup, even with every field set.
    checked = read_local(BASE + TOTAL).quote
    checked.reviewed = True
    checked.source = body
    other = read_local(
        (BASE + TOTAL).replace("28,000", "28,500").replace("30,100", "30,600")
    ).quote
    other.reviewed = True
    return compare(
        CompareRequest(
            offers=[
                Offer(id="candidate", quote=checked),
                Offer(id="clean", quote=other),
            ],
            budget="31000",
        ),
        today=date(2026, 12, 27),
    )


def assert_blocked(body, code, cue):
    report = comparison(body)
    rejected, clean = report.results
    assert rejected.rank is rejected.budget_remaining is rejected.finance_price is None
    assert clean.rank == 1 and clean.budget_remaining == 400
    assert report.best_ids == ["clean"] and report.savings is None
    issue = next(item for item in rejected.issues if item.code == code)
    assert issue.request and "$" not in issue.request and issue.excerpts
    assert all(phrase in body and len(phrase) <= 220 for phrase in issue.excerpts)
    assert any(cue.lower() in phrase.lower() for phrase in issue.excerpts)
    draft = read_local(body)
    assert draft.quote.claimed_otd is None and "claimed_otd" not in draft.evidence
    assert issue.detail in draft.notes and all(
        e in draft.fine_print for e in issue.excerpts
    )
    return draft


@pytest.mark.parametrize(
    "line,cue",
    [
        (
            "I talked to my manager about $30,100 out the door on BB210 and we can’t get there.",
            "can’t get there",
        ),
        ("We can't get there. OTD $30,100.", "can't get there"),
        ("OTD $30,100. We can't go that low.", "can't go that low"),
        ("We cannot get to $30,100 out the door on that unit.", "cannot get to"),
        ("OTD $30,100. We couldn't make that work.", "couldn't make that work"),
        ("OTD $30,100. Our manager said no.", "manager said no"),
        ("The sales desk said no to $30,100 OTD.", "said no"),
        ("At $30,100 OTD? My GM turned it down.", "turned it down"),
        ("$30,100 OTD is too low.", "too low"),
        ("OTD $30,100. That’s below our cost.", "below our cost"),
        ("OTD $30,100. That's not a price we can do.", "not a price"),
        ("OTD $30,100. That is outside our range.", "outside our range"),
        ("We can't do $30,100 out the door.", "can't do"),
        ("Sorry, we can’t offer $30,100 out-the-door.", "can’t offer"),
        ("Cannot honor OTD $30,100.", "cannot honor"),
        ("We're unable to sell it for $30,100 out the door.", "unable"),
        ("Your requested OTD $30,100 falls below our cost.", "requested"),
        ("We cannot offer an OTD of $30,100.", "cannot offer"),
        ("OTD $30,100? I need manager approval.", "manager"),
        ("OTD $30,100 subject to manager approval.", "approval"),
        ("If approved, I can do $30,100 out the door.", "if approved"),
        ("If our manager approves we can offer 30100 OTD.", "manager"),
        ("If approved by my manager, we can do $30,100.", "my manager"),
        ("We can do $30,100 OTD if approved.", "if approved"),
        ("I can do 30,100 out the door if our GM signs off.", "signs off"),
        ("OTD $30,100 pending final management approval.", "approval"),
        ("OTD $30,100 needs owner approval.", "approval"),
        ("OTD $30,100 is no longer available.", "no longer"),
        ("OTD $30,100 was rejected by my manager.", "rejected"),
        ("Would you take $30,100 out the door?", "would you"),
        ("Could you do $30,100.00 out the door on this vehicle?", "could you"),
        ("You asked for $30,100 out the door.", "asked"),
        ("OTD $30,100 is not approved.", "not approved"),
        (
            "OTD $30,100. The sales desk hasn't approved these numbers yet.",
            "hasn't approved",
        ),
        ("My manager has not approved the quoted price. OTD $30,100.", "not approved"),
        ("OTD $30,100. They haven’t approved our final figures.", "haven’t approved"),
        ("Those figures haven't been approved. OTD $30,100.", "haven't been approved"),
        ("OTD $30,100. Our owner still has to approve that amount.", "approve"),
        ("Can you do OTD $30,100?", "can you"),
        ("That offer was withdrawn. OTD $30,100.", "withdrawn"),
        ("Please disregard our previous quote. OTD $30,100.", "disregard"),
        ("OTD $30,100. This is not a firm offer.", "not a firm"),
        ("OTD $30,100. That vehicle is sold.", "sold"),
        ("OTD $30,100. Sorry, already sold.", "sold"),
        ("Sold. OTD $30,100.", "Sold"),
        ("Sorry, it’s been sold. OTD $30,100.", "sold"),
        ("OTD $30,100. Approval pending.", "pending"),
        ("OTD $30,100. Manager approval is still pending.", "approval"),
        ("OTD $30,100. Awaiting our general manager’s approval.", "waiting"),
        ("OTD $30,100. This vehicle is no longer available.", "available"),
    ],
)
def test_a_request_withdrawal_or_pending_bid_is_not_a_written_price(line, cue):
    assert_blocked(BASE + line, "unconfirmed", cue)


@pytest.mark.parametrize(
    "reply",
    [
        "Sorry, we can't do that price.",
        "We can't get there on stock P812.",
        "We can’t get there for stock P812. Sorry about that.",
        "I can no longer honor the quote below.",
        "Your request was declined.",
        "Sorry, this vehicle has sold.",
        "Our manager declined this offer.",
        "The car has already been sold.",
        "That deal is off the table.",
        "I’m afraid that price is no longer valid.",
    ],
)
def test_an_old_quote_forwarded_below_a_rejection_does_not_get_revived(reply):
    assert_blocked(
        reply + "\n\n-----Original message-----\n" + BASE + TOTAL,
        "unconfirmed",
        reply[:10],
    )


@pytest.mark.parametrize(
    "refusal,control",
    [
        ("My manager won't go for this price.", "My manager went for this price."),
        ("We can't get there on price.", "We can't get there until 10 tomorrow."),
        ("Can't get there on QT-17.", "We can't get there on Saturday."),
        (
            "We can’t get there for stock P812.",
            "We can't get there for the 10 am pickup.",
        ),
        ("My boss just said no.", "My boss just said no deposits."),
        ("The desk said no to that number.", "The desk said no surprise fees."),
        ("There’s no way I can make that work.", "It works for us."),
        ("We're too far apart on the total.", "No reduction is possible."),
        ("We are unable to meet your price.", "We can meet your price."),
        ("Sorry, we won’t match it.", "We won't raise that price."),
        ("The desk turned down that number.", "We turned down a different offer."),
        ("No way we can sell it for that.", "Yes, we can do this."),
        ("This is under our cost.", "We're charging less than MSRP."),
        ("I can't do it at that price.", "I can't go any lower on this price."),
        ("Your total is too low for us.", "Rates are too low for us."),
        ("They wouldn't approve these numbers.", "They did approve these numbers."),
        ("We aren't able to make this deal work.", "We can't deliver this week."),
        (
            "The sales manager passed on that price.",
            "The desk passed on your price to me.",
        ),
        ("We won't be able to match that.", "We won't be able to drop it off."),
        ("We had to decline your offer.", "They declined some optional extras."),
        ("We can't sell QT-17 that low.", "We can't discount the price any further."),
    ],
)
def test_a_refusal_can_follow_a_complete_price_without_repeating_it(refusal, control):
    # Compare the very same typed numbers. A manager can turn down a
    # request for a further discount and still honor this worksheet.
    assert_blocked(BASE + TOTAL + " " + refusal, "unconfirmed", refusal)
    clean = BASE + TOTAL + " " + control
    assert comparison(clean).best_ids == ["candidate"]
    assert read_local(clean).quote.claimed_otd == 30100


@pytest.mark.parametrize(
    "separator",
    [
        "--- Original Message ---",
        "----- Forwarded message -----",
        "On Tuesday, Alex wrote:",
        "On Dec 20, Dealer X wrote:",
        "Your message:",
        "Your offer:",
        "From: Sales Team <no-reply@example.test>",
    ],
)
def test_select_current_text_before_relying_on_pasted_history(separator):
    text = "Thanks for reaching out.\n\n" + separator + "\n> " + BASE + TOTAL
    assert_blocked(text, "history", separator.strip("- "))


def test_do_not_mix_charges_in_a_quoted_email_thread():
    text = (
        "2025 Honda Civic LX. Latest price $25,200. Doc fee $225. Tax $2,400. "
        "No required add-ons. No financing or trade-in required. OTD $27,825.\n\n"
        "> Monday: Selling price $24,500. Doc fee $225. Tax $2,400. "
        "No required add-ons. No financing or trade-in required. Cash OTD $27,125."
    )
    draft = read_local(text)
    assert not draft.quote.charges and draft.quote.claimed_otd is None
    assert not draft.evidence
    result = compare(
        CompareRequest(offers=[Offer(id="pasted", quote=draft.quote)]),
        today=date(2026, 12, 27),
    ).results[0]
    assert result.calculated_total is None
    assert [issue.code for issue in result.issues] == ["history"]


def test_repeated_totals_do_not_lead_to_a_hybrid_calculation():
    text = BASE + TOTAL + "\n" + BASE + "OTD $29,800."
    draft = read_local(text)
    result = compare(
        CompareRequest(offers=[Offer(id="pasted", quote=draft.quote)]),
        today=date(2026, 12, 27),
    ).results[0]
    assert result.calculated_total is None
    assert any("more than one" in issue.detail.lower() for issue in result.issues)
    assert not any("No written" in issue.detail for issue in result.issues)


@pytest.mark.parametrize(
    "line",
    [
        "Currency: CAD",
        "All figures are in CAD.",
        "All prices in Canadian dollars.",
        "All figures are in Mexican pesos (MXN).",
        "Prices in EUR.",
        "Amounts in GBP.",
        "Total in CAD$.",
        "Total C$30,100.",
        "A$30,100 incl GST.",
        "Total €30,100.",
    ],
)
def test_local_us_dollar_policy_cannot_rank_a_foreign_currency_as_usd(line):
    draft = assert_blocked(BASE + TOTAL + "\n" + line, "currency", line)
    assert draft.quote.selling_price is None and not draft.quote.charges


@pytest.mark.parametrize(
    "text",
    [
        "We can do $30,100 out the door.",
        "I can't do any better than $30,100 out the door.",
        "We can't go any lower. OTD $30,100.",
        "We couldn't beat it. OTD $30,100.",
        "Manager approved OTD $30,100.",
        "The sales desk has approved these numbers. OTD $30,100.",
        "OTD $30,100. We haven't approved your service appointment.",
        "OTD $30,100. The bank has not approved a loan.",
        "We can honor your requested price. OTD $30,100.",
        "OTD $30,100. No manager approval needed.",
        "OTD $30,100. No approval required.",
        "OTD $30,100. No longer pending approval.",
        "OTD $30,100. This comes directly from the manager.",
        "OTD $30,100. This replaces the previous quote for this vehicle.",
        "OTD $30,100. Financing available subject to credit approval.",
        "OTD $30,100. I cannot offer free delivery.",
        "OTD $30,100. We can't do a test drive on Sunday.",
        "OTD $30,100. No trade-in, no dealer financing required.",
        "OTD $30,100. Dealer cannot guarantee an appointment.",
        "OTD $30,100. Accessories sold separately.",
        "OTD $30,100. Vehicle sold as is.",
        "OTD $30,100. Sold as-is.",
        "OTD $30,100. We have already sold 100 cars this year.",
        "OTD $30,100. No approval pending.",
        "OTD $30,100. We can't get there until noon.",
        "OTD $30,100. Our driver can't get there by 5 p.m.",
        "OTD $30,100. We can't get to the store until Tuesday.",
        "OTD $30,100. That's below MSRP.",
        "OTD $30,100. My manager said no extra fees.",
        "OTD $30,100. My manager said no to a deposit.",
        "OTD $30,100. Can't go any lower.",
        "OTD $30,100. The manager said yes.",
        "The desk accepted $30,100 out the door.",
        "We can make that work. OTD $30,100.",
        "OTD $30,100. Financing available with credit approval pending.",
        "OTD $30,100. Currency: USD. Prices shown in U.S. dollars.",
        "OTD $30,100. Stock #CAD. CAD software included.",
    ],
)
def test_actual_affirmative_dealer_price_can_still_win(text):
    report = comparison(BASE + text)
    assert report.best_ids == ["candidate"] and report.savings == 500
    assert read_local(BASE + text).quote.claimed_otd == 30100
