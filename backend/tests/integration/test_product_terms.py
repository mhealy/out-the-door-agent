"""A balanced worksheet must not erase an obligation in the dealer reply."""

from datetime import date
from decimal import Decimal

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

BASE = "Selling price $24,500. Doc fee $225. Tax $2,400. No financing or trade-in required. "
FINISH = "Your cash OTD is $27,125."
PLAIN = BASE + "No required add-ons. " + FINISH


def check(quote):
    quote.reviewed = True
    row = Offer(id="one", quote=quote)
    return compare(
        CompareRequest(offers=[row], budget="28000"), today=date(2026, 12, 15)
    ).results[0]


REQUIRED = [
    ("Window tint $450 mandatory.", 450),
    ("GPS $899 (required).", 899),
    ("Paint protection $450 is required.", 450),
    ("Protection package fee $899 is mandatory.", 899),
    ("Tint • $299 • mandatory.", 299),
    ("Required add-on: Nitro $699.", 699),
    ("Mandatory SecureTrack: $399.", 399),
    ("Required floor mats $199.", 199),
    ("Required tint - $450.", 450),
    ("Dealer package $450 required.", 450),
    ("Required $595 appearance package.", 595),
    ("$599 required LoJack.", 599),
    ("You must buy LoJack for $695.", 695),
    ("Window tint (mandatory): $450.", 450),
    ("VIN etching is required at $399.", 399),
    ("Alarm system $399 - non-negotiable.", 399),
    ("Paint protection $595 cannot be removed.", 595),
    ("Tire and wheel protection: $695 (mandatory).", 695),
    ("Dealer-installed GPS: $1,200.00 — required.", 1200),
    ("Dealer-installed options $765 are mandatory.", 765),
    ("VIN etching cost $500 mandatory.", 500),
    ("Required tint ($500).", 500),
]


@pytest.mark.parametrize(("line", "amount"), REQUIRED)
def test_declared_required_price_survives_a_reconciled_worksheet_and_supports_corrected_total(
    line, amount
):
    ignored = read_local(PLAIN).quote
    ignored.source += " " + line
    wrong = check(ignored)
    assert wrong.rank is None and wrong.difference == 0
    assert wrong.budget_remaining is None
    warning = next(issue for issue in wrong.issues if issue.code == "addons")
    assert f"${amount:,.2f}" in warning.detail
    assert any(
        line in s
        for issue in wrong.issues
        if issue.code == "addons"
        for s in issue.excerpts
    )

    draft = read_local(BASE + line + f" Your cash OTD is ${27125 + amount:,}.")
    item = draft.quote.charges[-1]
    assert (item.kind, item.amount) == ("addon", amount)
    assert draft.quote.addons == "listed"
    excerpt = draft.evidence["charges.2"]
    assert excerpt in line
    assert any(
        word in excerpt.lower()
        for word in [
            "required",
            "mandatory",
            "must buy",
            "non-negotiable",
            "cannot be removed",
        ]
    )
    right = check(draft.quote)
    assert right.status == "ready"
    assert right.subtotals.addon == Decimal(amount)


@pytest.mark.parametrize(
    "line",
    [
        "Window tint $400, not required.",
        "Window tint $400 optional.",
        "GAP coverage: $895 (optional).",
        "Paint protection is optional at $995.",
        "Dealer package $695 is removable.",
        "Optional extended warranty $1,195.",
        "Optional $599 LoJack.",
        "Delivery $595 optional.",
        "Wheel locks (optional) $225.",
        "Ceramic coating $599 — optional.",
        "Tint ($450) is optional.",
        "Delivery is optional ($495).",
    ],
)
def test_explicit_optional_terms_are_excluded_from_the_cash_total(line):
    draft = read_local(PLAIN + " " + line)
    assert len(draft.quote.charges) == 3
    assert draft.quote.charges[-1].kind == "optional"
    row = check(draft.quote)
    assert row.status == "ready"
    assert row.calculated_total == Decimal(27125)
    assert row.subtotals.optional == draft.quote.charges[-1].amount


@pytest.mark.parametrize(
    "line",
    [
        "Sale price requires $799 market adjustment.",
        "Mandatory adjustment $599.",
        "Freight $1,245 paid at signing.",
        "Additional charge: $1,000.",
        "Dealer markup $595.",
        "Dealer market adjustment $1,295.",
        "Reconditioning fee $1,195.",
        "Price subject to a $1,200 reconditioning fee.",
    ],
)
def test_missing_charges_with_a_clear_dealer_label_cannot_be_ignored(line):
    quote = read_local(PLAIN).quote
    quote.source += " " + line
    result = check(quote)
    assert result.difference == 0
    assert "source" in {issue.code for issue in result.issues}
    omitted = next(issue for issue in result.issues if issue.code == "source")
    assert "$" in omitted.detail and any(
        value in line and "$" in value for value in omitted.excerpts
    )
    assert not result.rank


@pytest.mark.parametrize(
    "line",
    [
        "No required accessories or products.",
        "No mandatory tint.",
        "Window tint $400 is not required.",
        "You do not have to buy LoJack.",
        "No market adjustment or markup.",
        "No mandatory dealer products.",
        "Optional paint protection is available.",
        "Delivery is optional.",
        "This price doesn't require buying any extras.",
        "No required add-on: this excludes optional tint.",
        "Optional warranty $895. Required documents include ID and insurance.",
        "Paint protection $599 waived.",
        "Your credit of $550 reduces the market adjustment.",
        "No down payment required.",
    ],
)
def test_optional_charges_and_denials_do_not_create_new_requirements(line):
    quote = read_local(PLAIN).quote
    quote.source += " " + line
    assert check(quote).status == "ready"


@pytest.mark.parametrize(
    "line",
    [
        "Optional window tint $450 is required.",
        "Mandatory protection package $300 (optional).",
        "Required tire and wheel protection $200, not required.",
    ],
)
def test_contradictory_language_needs_clarification_even_if_a_buyer_overrides_it(line):
    draft = read_local(PLAIN + " " + line)
    assert draft.quote.charges[-1].kind == "unknown"
    draft.quote.charges[-1].kind = "optional"
    assert not check(draft.quote).rank


def test_a_second_required_product_cannot_hide_behind_one_that_is_itemized():
    draft = read_local(BASE + "Required tint $450. Your cash OTD is $27,575.")
    assert check(draft.quote).status == "ready"
    draft.quote.source += " A tracking device is mandatory."
    assert check(draft.quote).rank is None


def test_a_requirement_in_a_later_sentence_does_not_relabel_an_earlier_product():
    draft = read_local(PLAIN + " Window tint $450. Mandatory floor mats $175.")
    assert [(c.kind, c.amount) for c in draft.quote.charges[-2:]] == [
        ("unknown", 450),
        ("addon", 175),
    ]


@pytest.mark.parametrize(
    "term",
    [
        "No dealer financing required\n$699 warranty.",
        "Dealer financing required\n$699 warranty.",
        "No trade-in required $699 warranty.",
        "The $899 protection package is optional\n$699 warranty.",
    ],
)
def test_a_modifier_stays_with_its_original_item(term):
    draft = read_local(term)
    matches = [c for c in draft.quote.charges if c.amount == 699]
    assert all(c.kind == "unknown" for c in matches)


@pytest.mark.parametrize(
    "line",
    [
        "No required products apart from a $995 protection package.",
        "No required accessories except $495 GPS.",
        "No required add-ons other than window tint $395.",
        "NO REQUIRED PRODUCTS except dealer-installed GPS ($1,200).",
        "Only available with a warranty purchase.",
        "The price requires purchase of a protection package.",
    ],
)
def test_exception_to_a_blanket_denial_and_purchase_conditions_get_cited(line):
    quote = read_local(PLAIN).quote
    quote.source += " " + line
    row = check(quote)
    assert not row.rank
    assert any(line in excerpt for issue in row.issues for excerpt in issue.excerpts)


@pytest.mark.parametrize(
    "line",
    [
        "Required tint $450 waived.",
        "Previously required Nitrogen $200 has been removed.",
        "Paint protection $595, waived.",
        "Required wheel locks $350 — removed.",
    ],
)
def test_a_clear_waiver_on_the_same_charge_is_respected(line):
    draft = read_local(PLAIN + " " + line)
    assert len(draft.quote.charges) == 2
    assert check(draft.quote).status == "ready"


def test_a_negative_amount_cannot_become_a_positive_required_charge():
    draft = read_local("Required tint -$500.")
    assert not draft.quote.charges


def test_optional_price_within_an_exception_is_not_a_new_obligation():
    draft = read_local(PLAIN + " No accessories except optional GPS $599.")
    assert draft.quote.charges[-1].kind == "optional"
    assert check(draft.quote).rank == 1


def test_the_omitted_product_citation_has_priority_over_other_itemized_products():
    initial = (
        BASE
        + "Required window tint $100. Required wheel locks $200. Required floor mats $300. OTD $27,725."
    )
    quote = read_local(initial).quote
    assert check(quote).rank == 1
    quote.source += " GPS $899 (required)."
    report = check(quote)
    problem = next(issue for issue in report.issues if issue.code == "addons")
    assert "$899.00" in problem.detail
    assert "GPS $899 (required)." in problem.excerpts
    assert report.difference == 0 and report.rank is None


def test_the_app_does_not_sum_disputed_prices_as_money_due():
    quote = read_local(PLAIN).quote
    quote.source += " GPS $899 (required). Wheel locks $399 (mandatory)."
    problem = next(issue for issue in check(quote).issues if issue.code == "addons")
    assert "$899.00" in problem.detail and "$399.00" in problem.detail
    assert "$1,298" not in problem.detail


@pytest.mark.parametrize(
    "line",
    [
        "No mandatory tint $400.",
        "No required GPS $899.",
        "We waived the required GPS $599.",
        "We removed the mandatory wheel locks $299.",
    ],
)
def test_an_explicit_denial_does_not_turn_into_a_positive_charge(line):
    draft = read_local(PLAIN + " " + line)
    assert len(draft.quote.charges) == 2
    assert check(draft.quote).rank == 1


def test_an_excessively_long_product_code_is_left_for_review():
    line = "Required add-on: " + ("X" * 138) + " $695."
    draft = read_local(PLAIN + " " + line)
    assert len(draft.quote.charges) == 2
    assert check(draft.quote).rank is None
    assert any("$695" in note for note in draft.notes)
