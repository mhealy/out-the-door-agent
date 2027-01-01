"""A discount in the advertised selling price is not another line to subtract."""

from datetime import date
from decimal import Decimal

import pytest

from app.domain.buyer import Charge, CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

TERMS = "No required add-ons. No financing or trade-in required."
ITEMS = "Selling price $24,500. Doc fee $225. Tax $2,400."


def written(clause: str, total: str = "26,625", items: str = ITEMS) -> str:
    return f"{items}\n{clause}\n{TERMS}\nOTD ${total}."


def check(quote):
    quote.reviewed = True
    return compare(
        CompareRequest(offers=[Offer(id="checked", quote=quote)], budget="27500"),
        today=date(2026, 12, 26),
    ).results[0]


def manual(body, count=1, *, total=26625):
    quote = read_local(written("", f"{total:,}")).quote
    quote.source = body
    for i in range(count):
        quote.charges.append(
            Charge(kind="credit", name=f"Credit {i}", amount=Decimal(500))
        )
    return quote


@pytest.mark.parametrize(
    "extra",
    [
        "Additional dealer discount: -$500.",
        "Additional discount − $500.00",
        "Additional dealer discount\n($500.00)",
        "Less: dealer discount $500.",
        "Subtract a $500 dealer credit from the selling price.",
        "Take another $500 off the selling price.",
        "Dealer discount of $500 is separate from the selling price.",
        "$500 additional dealer discount.",
        "Additional dealer credit $500.",
    ],
)
def test_a_separate_discount_gets_one_line_an_exact_citation_and_no_automatic_review(
    extra,
):
    body = written(extra)
    draft = read_local(body)
    assert not draft.quote.reviewed
    discounts = [c for c in draft.quote.charges if c.kind == "credit"]
    assert len(discounts) == 1 and discounts[0].amount == 500
    key = f"charges.{draft.quote.charges.index(discounts[0])}"
    assert "$500" in draft.evidence[key] and draft.evidence[key] in extra
    assert not any("haven't been subtracted" in line for line in draft.notes)
    row = check(draft.quote)
    assert row.subtotals.credit == 500 and row.calculated_total == 26625
    assert row.rank == 1 and row.budget_remaining == 875
    start = row.evidence_locations[key].start
    assert body[start:].startswith(row.evidence[key])
    assert row.evidence_locations[key].labeled


@pytest.mark.parametrize(
    "part",
    [
        "$500 dealer discount already included in the selling price.",
        "Dealer discount $500 is included in the price.",
        "Selling price already includes a $500 dealer discount.",
        "Selling price reflects the $500 discount.",
        "The $500 discount is already applied to the selling price.",
        "Dealer credit of $500 is reflected in the selling price.",
        "This price includes an additional $500 dealer discount.",
        "Discount off MSRP: $500. Already included in selling price.",
        "Selling price $24,500 after a $500 dealer discount.",
    ],
)
def test_included_discounts_cannot_be_subtracted_twice_even_if_the_written_total_balance_would_match(
    part,
):
    with_credit = written(part)
    repeated = check(manual(with_credit))
    assert repeated.rank is None and repeated.calculated_total is None
    assert repeated.budget_remaining is None
    issue = next(i for i in repeated.issues if i.code == "credit")
    assert "already" in issue.detail and "$500.00" in issue.detail
    assert issue.excerpts and all(s in with_credit for s in issue.excerpts)
    assert issue.request and part not in issue.request
    if "Already included" in part:
        assert part in issue.excerpts
    clean = read_local(written(part, "27,125")).quote
    assert not any(c.kind == "credit" for c in clean.charges)
    assert check(clean).rank == 1


@pytest.mark.parametrize(
    "unclear",
    [
        "MSRP $25,000. Dealer discount -$500.",
        "MSRP $25,000. Dealer discount ($500).",
        "Dealer discount $500.",
        "$500 dealer credit.",
        "Dealer savings of $500.",
        "Potential additional dealer discount $500.",
        "Optional:\nAdditional dealer credit $500.",
        "If applicable:\nAdditional dealer credit $500.",
        "You may qualify for\nAdditional dealer discount $500.",
        "Options, if approved\nAdditional dealer discount $500.",
        "Additional dealer discount $500 if bought today.",
        "Additional dealer discount $500\nonly if you join the club.",
        "Additional dealer discount $500. Subject to credit approval.",
        "Additional dealer discount $500, contingent on approval.",
        "You may qualify for an additional $500 dealer discount.",
        "If approved we can offer an additional dealer credit of $500.",
        "Ask about an additional $500 dealer credit.",
        "We cannot offer an additional dealer discount of $500.",
        "No additional dealer discount $500.",
        "Additional dealer discount $500 not available.",
        "Additional dealer discount $500 waived.",
        "Additional dealer discount $500 if you finance with us.",
        "Additional rebate $500.",
        "Additional $500 trade-in credit.",
        "Additional deposit $500.",
        "Additional $500 sales tax credit.",
        "Dealer discount $500/mo.",
        "Additional service credit $500.",
        "Additional dealer discount $500 off MSRP.",
    ],
)
def test_an_exact_gap_does_not_make_an_ambiguous_or_conditional_discount_a_new_charge(
    unclear,
):
    draft = read_local(written(unclear))
    assert not any(c.kind == "credit" for c in draft.quote.charges)
    row = check(draft.quote)
    assert row.rank is None
    assert row.difference == 500


@pytest.mark.parametrize("label", ["MSRP", "Sticker price", "List price"])
def test_discount_from_sticker_to_selling_price_never_becomes_a_second_automatic_reduction(
    label,
):
    part = f"{label} $25,000\nLess: dealer discount $500\nSelling price $24,500."
    body = written("", "27,125", items=part + "\nDoc fee $225. Tax $2,400.")
    draft = read_local(body)
    assert draft.quote.selling_price == 24500
    assert not any(c.kind == "credit" for c in draft.quote.charges)
    assert check(draft.quote).rank == 1
    doubled = check(manual(body.replace("27,125", "26,625")))
    assert doubled.rank is None
    assert any(i.code == "credit" for i in doubled.issues)


def test_a_discount_specifically_described_as_separate_can_precede_the_sale_price():
    part = "Sticker price $25,000.\nDealer discount of $500 is separate from the selling price."
    body = written("", items=part + "\n" + ITEMS)
    assert check(read_local(body).quote).rank == 1


def test_different_figures_with_the_same_amount_need_different_support():
    body = written(
        "Dealer discount $500 already included in selling price.\nAdditional dealer credit: -$500."
    )
    draft = read_local(body)
    assert sum(c.kind == "credit" for c in draft.quote.charges) == 1
    row = check(draft.quote)
    assert row.rank == 1
    key = next(k for k, value in row.evidence.items() if value == "$500")
    assert row.evidence_locations[key].start == body.rindex("$500")

    # The earlier identical amount is not a second available reduction.
    doubled = body.replace("$26,625", "$26,125")
    row = check(manual(doubled, count=2, total=26125))
    assert row.rank is None
    assert any(i.code == "credit" for i in row.issues)


def test_omitting_a_separate_discount_needs_explanation_even_if_the_remaining_numbers_balance():
    body = written("Additional dealer discount: $500.", "27,125")
    row = check(manual(body, count=0, total=27125))
    assert row.rank is None and row.calculated_total is None
    issue = next(i for i in row.issues if i.code == "credit")
    assert "$500.00" in issue.detail and issue.excerpts == [
        "Additional dealer discount: $500."
    ]


def test_repeated_mentions_do_not_insert_the_same_discount_twice():
    phrase = "Additional dealer discount: -$500."
    body = written(phrase + "\n" + phrase)
    draft = read_local(body)
    assert sum(c.kind == "credit" for c in draft.quote.charges) <= 1
    assert any("repeat" in line.lower() for line in draft.notes)
    assert check(manual(body)).rank == 1


def test_an_ambiguous_discount_can_be_itemized_by_the_buyer_but_is_not_inferred_from_price_math():
    body = written("Dealer discount -$500.")
    draft = read_local(body)
    row = check(draft.quote)
    assert row.difference == 500 and not row.subtotals.credit
    issue = next(i for i in row.issues if i.code == "math")
    assert "discount" in issue.detail.lower() and issue.excerpts == [
        "Dealer discount -$500."
    ]
    assert issue.request and "selling price" in issue.request
    assert check(manual(body)).rank == 1


def test_an_optional_product_matching_the_gap_is_a_question_not_a_required_product():
    body = written("Optional wheel locks $500.", "27,625")
    draft = read_local(body)
    row = check(draft.quote)
    assert row.subtotals.optional == 500
    assert row.calculated_total == 27125 and row.difference == -500 and row.rank is None
    issue = next(i for i in row.issues if i.code == "math")
    assert "optional" in issue.detail.lower() and issue.excerpts == [
        "Optional wheel locks $500."
    ]
    assert (
        issue.request
        and "optional" in issue.request
        and "wheel locks" not in issue.request.lower()
    )


def test_line_amounts_one_cent_away_are_not_explanations():
    body = written("Dealer discount -$500.01.")
    row = check(read_local(body).quote)
    assert row.difference == 500
    issue = next(i for i in row.issues if i.code == "math")
    assert "discount" not in issue.detail.lower() and not issue.excerpts


@pytest.mark.parametrize("duplicate", [True, False])
def test_restored_net_discount_cannot_win_twice_against_the_cash_alternative(duplicate):
    source = written(
        "",
        "26,625" if duplicate else "27,125",
        items="MSRP $25,000\nLess: dealer discount $500\n" + ITEMS,
    )
    west = manual(source) if duplicate else read_local(source).quote
    east = read_local(
        written("", "27,625", items=ITEMS.replace("24,500", "25,000"))
    ).quote
    west.reviewed = east.reviewed = True
    request = CompareRequest(
        offers=[Offer(id="west", quote=west), Offer(id="east", quote=east)],
        budget="27500",
        require_source=True,
    )
    report = compare(
        CompareRequest.model_validate_json(request.model_dump_json()),
        today=date(2027, 1, 1),
    )
    lower = report.results[0]
    if duplicate:
        assert report.best_ids == ["east"] and report.savings is None
        assert (
            lower.calculated_total
            is lower.rank
            is lower.finance_price
            is lower.budget_remaining
            is None
        )
        issue = next(i for i in lower.issues if i.code == "credit")
        assert issue.excerpts and "already" in issue.detail and issue.request
    else:
        assert report.best_ids == ["west"] and report.savings == 500
        assert lower.rank == 1 and lower.budget_remaining == 375 and not lower.issues
