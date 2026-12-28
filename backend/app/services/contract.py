"""Reconcile disclosures and show a separate, illustrative fixed-rate estimate."""

from decimal import Decimal

from app.domain.contract import (
    AmountCheck,
    ContractRequest,
    ContractReview,
    ContributionCheck,
    PaymentPeriod,
    QuotedTerms,
    RateEstimate,
    ScheduleComparison,
    TermCheck,
)
from app.services.financing import regular_payments


def _compare(expected: Decimal, actual: Decimal) -> AmountCheck:
    return AmountCheck(expected=expected, actual=actual, difference=actual - expected)


def _rate_estimate(
    contract: ContractRequest, months: int, total: Decimal
) -> RateEstimate | None:
    # Never fit an APR from a schedule. Only illustrate the rate supplied on
    # a reconciled, nearly level schedule. A small last installment adjustment
    # shouldn't suppress a large discrepancy. This is a screening heuristic,
    # not a threshold for determining whether the disclosure complies with law.
    if (
        not contract.terms
        or Decimal(contract.terms.actual_apr) <= 0
        or months < 2
        or contract.finance_charge <= 0
        or total != contract.total_of_payments
        or total != contract.amount_financed + contract.finance_charge
    ):
        return None
    groups = contract.payments
    last_adjustment = max(Decimal(1), groups[0].amount / 100)
    for index, group in enumerate(groups[1:], 1):
        if group.amount == groups[0].amount:
            continue
        if (
            index != len(groups) - 1
            or group.count != 1
            or abs(group.amount - groups[0].amount) > last_adjustment
        ):
            return None
    # This principal already incorporates down payments, products and trades.
    first, estimated = regular_payments(
        contract.amount_financed, Decimal(contract.terms.actual_apr), months
    )
    difference = total - estimated
    return RateEstimate(
        expected=estimated,
        actual=total,
        difference=difference,
        regular_payment=first,
        # A prominence threshold, never an APR tolerance or legal test.
        flagged=abs(difference) >= first,
    )


def _baseline(
    contract: ContractRequest, payments: Decimal, cash: Decimal
) -> ScheduleComparison | None:
    """Compare with the prior deal, independently of the disclosed APR check.

    The dealer may have rounded every earlier payment to the same amount.
    Prefer the written schedule and never extrapolate a new payment group.
    """
    terms = contract.terms
    if (
        not isinstance(terms, QuotedTerms)
        or not contract.planned_borrowing
        or payments != contract.total_of_payments
        or payments != contract.amount_financed + contract.finance_charge
    ):
        return None
    first, prior = terms.expected_payment, terms.written_payments
    if first is None or prior is None:
        first, prior = regular_payments(
            contract.planned_borrowing,
            Decimal(terms.expected_apr),
            terms.expected_months,
        )
    return ScheduleComparison(
        source="written" if terms.expected_payment is not None else "estimate",
        first_payment=_compare(first, contract.payments[0].amount),
        payments=_compare(prior, payments),
        outlay=_compare(prior + contract.down, payments + cash),
    )


def check_contract(contract: ContractRequest) -> ContractReview:
    """Keep every difference independent, even when the overall costs match."""
    equity = contract.trade_value - contract.trade_payoff
    planned = contract.planned_borrowing
    cash = contract.down if contract.actual_down is None else contract.actual_down
    months = 0
    total = Decimal(0)
    periods: list[PaymentPeriod] = []
    for group in contract.payments:
        subtotal = group.count * group.amount
        periods.append(
            PaymentPeriod(
                start=months + 1,
                end=months + group.count,
                amount=group.amount,
                subtotal=subtotal,
                change=group.amount - periods[-1].amount if periods else None,
            )
        )
        total += subtotal
        months += group.count

    terms = contract.terms
    # Flag an apparent contradiction for the buyer to ask about. We don't
    # know payment dates or fees and cannot reconstruct the disclosed APR.
    rate_issue = None
    if terms:
        if Decimal(terms.actual_apr) == 0 and contract.finance_charge > 0:
            rate_issue = "zero_apr"
        elif Decimal(terms.actual_apr) > 0 and contract.finance_charge == 0:
            rate_issue = "zero_charge"
    return ContractReview(
        rate_issue=rate_issue,
        rate_estimate=_rate_estimate(contract, months, total),
        trade_equity=equity,
        borrowing=_compare(planned, contract.amount_financed),
        disclosure=_compare(
            contract.amount_financed + contract.finance_charge,
            contract.total_of_payments,
        ),
        schedule=_compare(contract.total_of_payments, total),
        periods=periods,
        months=months,
        highest_payment=max(period.amount for period in periods),
        cash_outlay=total + cash,
        contributions=ContributionCheck(
            cash=_compare(contract.down, cash),
            before_interest=_compare(
                planned + contract.down, contract.amount_financed + cash
            ),
        )
        if contract.actual_down is not None
        else None,
        baseline=_baseline(contract, total, cash),
        terms=TermCheck(
            apr_change=Decimal(terms.actual_apr) - Decimal(terms.expected_apr),
            month_change=months - terms.expected_months,
        )
        if isinstance(terms, QuotedTerms)
        else None,
    )
