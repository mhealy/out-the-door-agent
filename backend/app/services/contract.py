"""Reconcile disclosures and show a separate, illustrative fixed-rate estimate."""

from decimal import Decimal

from app.domain.contract import (
    AmountCheck,
    ContractRequest,
    ContractReview,
    PaymentPeriod,
    QuotedTerms,
    RateEstimate,
    TermCheck,
)
from app.domain.financing import Loan
from app.services.financing import plan_payments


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
    loan = plan_payments(
        Loan(
            price=contract.amount_financed,
            apr=contract.terms.actual_apr,
            months=months,
        )
    )
    difference = total - loan.total_cost
    return RateEstimate(
        expected=loan.total_cost,
        actual=total,
        difference=difference,
        regular_payment=loan.minimum,
        # A prominence threshold, never an APR tolerance or legal test.
        flagged=abs(difference) >= loan.minimum,
    )


def check_contract(contract: ContractRequest) -> ContractReview:
    """Keep every difference independent, even when the overall costs match."""
    equity = contract.trade_value - contract.trade_payoff
    planned = (
        contract.price + contract.additions - contract.credits - equity - contract.down
    )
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
        cash_outlay=total + contract.down,
        terms=TermCheck(
            apr_change=Decimal(terms.actual_apr) - Decimal(terms.expected_apr),
            month_change=months - terms.expected_months,
        )
        if isinstance(terms, QuotedTerms)
        else None,
    )
