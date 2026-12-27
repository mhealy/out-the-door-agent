"""Reconcile actual disclosures without assuming interest accrual or inferring APR."""

from decimal import Decimal

from app.domain.contract import (
    AmountCheck,
    ContractRequest,
    ContractReview,
    PaymentPeriod,
    TermCheck,
)


def _compare(expected: Decimal, actual: Decimal) -> AmountCheck:
    return AmountCheck(expected=expected, actual=actual, difference=actual - expected)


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
        if terms
        else None,
    )
