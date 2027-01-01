"""Check the gross price before counting any trade equity or debt."""

from decimal import Decimal

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.inbox import check_message
from app.services.quote_text import read_local
from tests.integration.test_included_costs import BASE, DAY, note, row


def compete(extra, *, typed, loan=False):
    source = note(extra)
    template = BASE
    if loan:
        denial = "No dealer financing or trade-in required."
        requirement = "Dealer financing required. No trade-in required."
        source = source.replace(denial, requirement)
        template = template.replace(denial, requirement)
    other = read_local(
        BASE.replace("QT-17", "QT-22")
        .replace("28,320", "28,820")
        .replace("30,500", "31,000")
    ).quote
    quote = read_local(template if typed else source).quote
    quote.source = source
    other.reviewed = quote.reviewed = True
    request = CompareRequest(
        offers=[
            Offer(id="other", reference="QT-22", quote=other),
            Offer(id="lower", reference="QT-17", quote=quote),
        ],
        budget="31500",
        require_source=True,
    )
    return compare(
        CompareRequest.model_validate_json(request.model_dump_json()), today=DAY
    )


@pytest.mark.parametrize(
    "line",
    [
        "Trade payoff $500",
        "Your trade payoff is $500.",
        "Here is the trade allowance $900 and payoff $500.",
        "Trade allowance $0  Trade payoff $500",
        "Your trade allowance is $0 and your loan payoff is $500.",
        "Trade allowance $0.00. Your trade payoff is $500.",
        "Trade allowance $500 and payoff $0.",
        "Your trade allowance $500 and your loan payoff $0.",
        "Trade allowance 0\nPayoff 0.01\nThe price is before trade, but the payoff was rolled into it.",
        "Trade-in payoff: 500",
        "Trade allowance 0.00\nTrade payoff 500.00",
        "Trade allowance 0\nTrade payoff $0.01",
        "Trade allowance: $0.00\nTrade payoff: $0.01",
        "Trade-in allowance $0.00\nTrade-in payoff $500",
        "Trade value $0.00\nPayoff $500",
        "Trade credit $0\nPayoff $500",
        "Trade allowance $0 / Payoff $500",
        "Trade $0 / Payoff $500",
        "Trade allowance $0, payoff $500",
        "Trade allowance 000.00\nTrade payoff -500.00",
        "Trade allowance 0\nPayoff (500.00)",
        "Trade allowance: $0\nTrade payoff (500)",
        "Trade-in allowance $0\nTrade payoff\n500",
        "Trade-in payoff -$500.00\nTrade allowance 0",
        "Trade allowance 0\nTrade payoff $0.00\nTrade payoff $500",
        "Payoff $500\nTrade allowance $0",
        "$500 trade payoff",
        "$0 trade allowance\n$500 trade payoff",
        "500 Trade payoff",
        "500 Trade-in allowance\n0 Trade-in payoff",
        "Trade allowance $500\nPayoff $0",
        "Payoff $0\nTrade allowance $500",
        "Trade allowance $500\nTrade payoff $500",
        "Trade allowance $500",
        "Trade-in allowance 500",
        "Trade equity $500",
        "Trade payoff: pending",
        "Trade payoff\nTrade allowance 0",
        "Trade allowance 0\nTrade payoff:",
        "Trade payoff: TBD",
        "Trade-in allowance:\nTrade payoff 0",
        "Loan payoff 500\nTrade allowance $0",
        "Payoff due $500\nTrade allowance $0",
        "Trade allowance $0, payoff of $500.",
        "Trade credit $500\nPayoff $0",
        "Trade balance 0.00\nPayoff $500",
        "Trade payoff 0.00\nNegative equity $500",
    ],
)
def test_a_zero_field_does_not_clear_another_trade_amount(line):
    for typed in [False, True]:
        for loan in [False, True]:
            result = compete(line, typed=typed, loan=loan)
            assert result.best_ids == ["other"] and result.savings is None
            candidate = result.results[1]
            assert (
                candidate.rank
                is candidate.finance_price
                is candidate.budget_remaining
                is None
            )
            assert not candidate.finance_review
            alert = next(
                i
                for i in candidate.issues
                if i.topic == "trade_basis" and i.code == "partial_total"
            )
            assert alert.excerpts and all(e in line for e in alert.excerpts)
            assert "before my trade" in alert.request
            assert not any(i.code == "math" for i in candidate.issues)
    preview = check_message(note(line), today=DAY)
    assert preview.outcome == "ask_dealer"
    assert "before my trade" in " ".join(preview.questions)
    assert not any("$" in q or "reconcile" in q for q in preview.questions)


@pytest.mark.parametrize(
    "line",
    [
        "Trade allowance $0\nTrade payoff $0",
        "Trade allowance 0.00\nTrade payoff 0.00",
        "Trade allowance: $0.00\nTrade payoff: 0.00",
        "0 Trade allowance\n0 Trade payoff",
        "Trade-in payoff $0",
        "Trade allowance 0\nTrade payoff $500\nThe OTD is before any trade-in.",
        "The total is before trade. Trade allowance $0.00. Trade payoff $12,000.",
        "The cash price does not include your trade. Trade payoff $500.",
        "Trade allowance $500. Trade payoff $0. Trade and loan are both separate from your cash price.",
        "Trade allowance $2,000, for information only.",
        "You can ask for a separate trade appraisal.",
        "Your payment assumes $500 trade equity.",
        "The loan amount includes trade equity. OTD is before trade.",
        "Your equity is applied to the loan. Cash price stays the same.",
        "We did not deduct your trade allowance.",
        "No trade allowance is included.",
        "Loan payoff instructions are available.",
        "Trade equity, if any, is separate from the total above.",
        "Your trade payoff is $500, for information only.",
    ],
)
def test_reviewed_price_is_independent_of_the_trade_or_debt(line):
    for typed in [False, True]:
        result = compete(line, typed=typed)
        assert result.best_ids == ["lower"] and result.savings == Decimal(500)
        assert result.results[1].budget_remaining == 1000
        assert result.results[1].calculated_total == 30500


@pytest.mark.parametrize(
    "line",
    [
        "Trade allowance 0\nTrade payoff 500\nThe OTD is before trade. We already rolled your trade payoff into this price.",
        "The total is before trade. The allowance has already been deducted from the price.",
        "The price is before trade-in. We already netted your equity out of this price.",
        "Trade allowance 0\nTrade payoff 500\nYou must trade in your car for this price.",
    ],
)
def test_a_real_offset_or_requirement_still_overrides_a_generic_pretrade_statement(
    line,
):
    assert row(note(line), typed=True).rank is None


@pytest.mark.parametrize(
    "rebate",
    [
        "Rebate 0",
        "Rebate                    0.00",
        "Rebate:    $0.00",
        "Rebates = 0.00",
        "Incentive 0.00",
        "Rebates: $ 0",
        "Manufacturer rebate $0",
        "Factory rebate: 0",
        "Dealer rebate: $0.00",
        "Rebate\n0.00",
    ],
)
def test_zero_rebate_and_trade_rows_do_not_create_eligibility_or_a_credit(rebate):
    line = rebate + "\nTrade allowance 0.00\nTrade payoff 0.00"
    for source in [note(line), note(line).replace("$", "")]:
        draft = read_local(source)
        assert draft.quote.terms == "cash" and not draft.restrictions
        assert not any(c.kind == "credit" for c in draft.quote.charges)
        assert all("discount" not in n.lower() for n in draft.notes)
        for typed in [False, True]:
            checked = row(source, typed=typed)
            assert checked.rank == 1 and checked.difference == 0
        assert check_message(source, today=DAY).outcome == "review_needed"
        ambiguous = source.replace(
            "No dealer financing or trade-in required.", "Cash sale."
        )
        unknown = row(ambiguous)
        assert unknown.rank is None
        assert [i.code for i in unknown.issues] == ["terms"]
        assert row(ambiguous, typed=True).rank == 1


@pytest.mark.parametrize(
    "line",
    [
        "Rebate 0.01",
        "Rebate 0.10",
        "Rebates: $0.99",
        "Rebate $100",
        "Rebate $0, if you qualify.",
        "Rebate: 0.00 or 500 with financing.",
        "Rebate: $0.00 until approved.",
        "Loyalty rebate 0.00",
        "Military rebate $0",
        "Rebate 0.00\nMembership required for this price.",
        "Rebate 0.00\nYou must finance with us.",
        "Rebate 0.00\nAdditional rebate $500 pending.",
        "Rebate 0.00\nTrade allowance $0\nTrade payoff $500",
        "Rebate: $0 (pending)",
        "Rebate: 0% APR",
        "Rebate 0.0001",
        "Rebate 0.0K",
        "This price assumes you qualify for the rebate 0.00",
    ],
)
def test_only_empty_unconditional_rebate_rows_can_be_set_aside(line):
    for typed in [False, True]:
        check = row(note(line), typed=typed)
        assert check.rank is check.budget_remaining is None
        assert any(i.code in {"conditional", "partial_total"} for i in check.issues)


@pytest.mark.parametrize(
    "line",
    [
        "Rebates 0",
        "Incentive 0",
        "Port option 0",
        "Trade $0",
        "Trade payoff (0.00)",
        "Trade allowance 0",
        "Rebate 0.00",
        "Trade payoff 0",
        "Dealer ID 0",
        "0.00",
        "Discount 0.00",
        "Title 0",
        "Deposit $0",
        "Manufacturer incentives: $0",
        "Benefits 0.00",
        "Option package $0",
    ],
)
def test_a_zero_in_another_field_is_not_a_denial_of_all_dealer_fees(line):
    missing = BASE.replace("Doc fee $225", line).replace("$30,500", "$30,275")
    quote = read_local(BASE).quote
    quote.claimed_otd = Decimal(30275)
    quote.charges[0].amount = Decimal(0)
    quote.reviewed = True

    def result(source):
        quote.source = source
        request = CompareRequest(
            offers=[Offer(id="c", reference="QT-17", quote=quote)], require_source=True
        )
        return compare(request, today=DAY).results[0]

    unknown = result(missing)
    assert unknown.rank is None and "charges.0" not in unknown.evidence
    for priced in ["No dealer fees.", "Doc fee $0.00", "Doc fee 0"]:
        checked = result(
            missing.replace(line + "\nSales tax", line + "\n" + priced + "\nSales tax")
        )
        assert checked.rank == 1
        assert checked.evidence_locations["charges.0"].labeled
        assert checked.evidence_locations["charges.0"].start > missing.index(line)


@pytest.mark.parametrize("total", ["30,500", "31,000", "30,000"])
def test_ask_about_the_trade_before_comparing_a_subtotal_or_claiming_a_discrepancy(
    total,
):
    text = note("Trade allowance $0\nTrade payoff $500").replace("30,500", total)
    for typed in [False, True]:
        checked = row(text, typed=typed, total=total.replace(",", ""))
        assert (
            checked.rank
            is checked.written_lines
            is checked.calculated_total
            is checked.difference
            is None
        )
        assert [i.code for i in checked.issues] == ["partial_total"]
    reply = check_message(text, today=DAY)
    assert reply.itemized_total_usd is None and reply.questions
    assert "reconcile" not in " ".join(reply.questions).lower()
    # Once the basis is supported, check the full price on its merits.
    resolved = row(text + "\nThe price is before trade.")
    if total == "30,500":
        assert resolved.rank == 1
    else:
        assert abs(resolved.difference) == 500 and [
            i.code for i in resolved.issues
        ] == ["math"]
