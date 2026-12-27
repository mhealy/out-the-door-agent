"""The pressure to pay before receiving a complete out-the-door quote."""

from datetime import date
from decimal import Decimal

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

TODAY = date(2026, 10, 1)
MONTHLY = "We can get you in the blue Civic for $399 a month with $2,000 down for 72 months at 7.49% through our finance arm. Call us today for details."
DEPOSIT = "We still have PS415. Need a $500 deposit on a card to hold it until Saturday. I can send a full breakdown after you put down the deposit. Want the payment link?"


def read(text: str):
    draft = read_local(text)
    return compare(
        CompareRequest(offers=[Offer(id="preview", quote=draft.quote)]), today=TODAY
    ).results[0]


def test_deposit_request_cites_the_hold_without_inventing_refund_rights():
    row = read(DEPOSIT)
    assert (
        row.deposit_request
        == "Need a $500 deposit on a card to hold it until Saturday."
    )
    assert row.rank is row.calculated_total is None
    assert row.payment_pitch is None


@pytest.mark.parametrize(
    "text",
    [
        "Please place a deposit to reserve this one.",
        "Can we take a $300 refundable deposit to hold the car?",
        "Non-refundable deposit required.",
        "We'll need a $500 hold on your card.",
        "To reserve it, pay the deposit here.",
        "Deposit of $500 required to lock the price.",
        "A $1,000 deposit must be paid today to hold the car.",
        "We need a $1,500 nonrefundable deposit in addition to this total, no refunds.",
        "Send a $1,000 deposit now — no refunds, no exceptions.",
        "Please make your $1,000 deposit now.",
        "Can you put $500 down now to lock in this price?",
        "I can place this on hold with a $500 reservation fee.",
        "Send $500 on your card to take this car off the market.",
        "A non-refundable reservation fee - $1,000.00 due today.",
        "A $500 deposit is due now, no later than 4 pm.",
        "No credit card required, but please send a $500 deposit to reserve.",
    ],
)
def test_asks_about_deposits_even_when_dealer_calls_them_refundable(text):
    assert read(text).deposit_request == text


@pytest.mark.parametrize(
    "text",
    [
        "No deposit needed to hold the car.",
        "We don't require a deposit.",
        "Deposit is not required to reserve.",
        "We already received your deposit.",
        "Return of security deposit after 36 months.",
        "Please hold while we confirm your credit.",
        "We have your card on file.",
        "OTD $20,000 before any deposit.",
        "You already paid the deposit to hold it.",
        "Your deposit has been paid.",
        "We don't need any deposit to hold the car.",
        "The reservation fee has been waived.",
        "Please do not send a deposit.",
        "We require no deposit to reserve.",
        "Put $500 down now on your monthly financing example.",
        "No obligation to pay a deposit.",
        "Send your ID to hold the car.",
    ],
)
def test_does_not_infer_a_request_from_mentioning_a_deposit(text):
    assert read(text).deposit_request is None


def test_monthly_pitch_has_exact_local_math_and_verbatim_evidence_separate_from_otd():
    row = read(MONTHLY)
    pitch = row.payment_pitch
    assert pitch.evidence in MONTHLY
    assert (
        "$399" in pitch.evidence
        and "$2,000" in pitch.evidence
        and "72 months" in pitch.evidence
    )
    assert pitch.monthly == Decimal(399) and pitch.months == 72
    assert pitch.scheduled == Decimal(28728)
    assert pitch.down == Decimal(2000)
    assert pitch.with_down == Decimal(30728)
    assert row.rank is row.calculated_total is row.finance_price is None


@pytest.mark.parametrize(
    ("text", "scheduled", "with_down"),
    [
        ("Payment $405.25 per month for 48 months.", "19452.00", None),
        ("$399.99/mo for 72 months with $1,500.20 down.", "28799.28", "30299.48"),
        ("$399 a month with $0 down for 60 months.", "23940", "23940"),
        ("$600 monthly over 36 months.", "21600", None),
        ("🚗 Payment of $480.15 / mo\nfor 60 months.", "28809.00", None),
    ],
)
def test_only_concrete_payment_schedules_get_an_illustration(
    text, scheduled, with_down
):
    pitch = read(text).payment_pitch
    assert pitch.evidence in text
    assert pitch.scheduled == Decimal(scheduled)
    assert pitch.with_down == (None if with_down is None else Decimal(with_down))


@pytest.mark.parametrize(
    "text",
    [
        "$399 for 72 months, $2k down plus first payment at signing, with your trade.",
        "Lease for $399 a month for 72 months.",
        "Club membership adds $45 a month for 36 months.",
        "$399 biweekly for 72 months.",
        "Try $399.123 a month for 60 months.",
        "A loan at $400 monthly for 1200 months.",
        "We can do $399 a month for 72 months except the final payment.",
        "We can do $399 a month for 72 months. Balloon $8,000.",
        "From $399 a month for 72 months.",
        "We cannot do $399 a month for 72 months.",
        "$399 a month for 72 months or $449 a month for 60 months.",
        "CAD $399 a month for 72 months.",
        "OTD $26,000. Payment $399 a month for 72 months.",
        "$399 a month for 72 months.\n> Old terms",
        "$399 a month for 72 months with $0 down. Actually $1,000 down.",
    ],
)
def test_skip_ambiguous_or_non_purchase_payment_math(text):
    assert read(text).payment_pitch is None
