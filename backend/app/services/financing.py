"""Fixed-rate monthly auto loan estimates, rounded to cents at each payment."""

from decimal import ROUND_HALF_UP, Decimal
from fractions import Fraction

from app.domain.financing import (
    Loan,
    LoanComparison,
    LoanPlan,
    LoanSummary,
    Payment,
    TermOption,
)

CENT = Decimal("0.01")
ZERO = Decimal("0.00")


def _cents(value: Decimal) -> Decimal:
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def _monthly_interest(balance: Decimal, apr: Decimal) -> Decimal:
    # Multiply before dividing. At 7%, rounding the recurring monthly rate
    # first can turn an exact $0.945 on $162 into a fraction below the tie.
    return _cents(balance * apr / 1200)


def _minimum(balance: Decimal, apr: Decimal, months: int) -> Decimal:
    if not balance:
        return ZERO
    rate = Fraction(apr) / 1200
    principal = Fraction(balance)
    payment = (
        principal * rate / (1 - (1 + rate) ** -months) if rate else principal / months
    )
    # Round the exact non-negative annuity once, including half-cent ties.
    rounded = int(payment * 100 + Fraction(1, 2)) * CENT
    # Even a tiny payment must reduce the outstanding principal.
    return max(rounded, _monthly_interest(balance, apr) + CENT)


def _schedule(
    balance: Decimal,
    apr: Decimal,
    months: int,
    payment: Decimal,
) -> list[Payment]:
    rows = []
    for number in range(1, months + 1):
        if not balance:
            break
        interest = _monthly_interest(balance, apr)
        principal = balance if number == months else min(balance, payment - interest)
        balance -= principal
        rows.append(
            Payment(
                number=number,
                interest=interest,
                principal=principal,
                payment=principal + interest,
                balance=balance,
            )
        )
    return rows


def _interest(rows: list[Payment]) -> Decimal:
    return sum((row.interest for row in rows), ZERO)


def plan_payments(loan: Loan) -> LoanPlan:
    apr = Decimal(loan.apr)
    equity = loan.trade_value - loan.trade_payoff
    financed = _cents(loan.price - loan.down - equity)
    minimum = _minimum(financed, apr, loan.months)
    default = _schedule(financed, apr, loan.months, minimum)
    schedule = (
        _schedule(financed, apr, loan.months, minimum + loan.extra)
        if loan.extra
        else default
    )
    interest = _interest(schedule)
    options = []
    for term in (36, 48, 60, 72, 84):
        payment = _minimum(financed, apr, term)
        rows = (
            default if term == loan.months else _schedule(financed, apr, term, payment)
        )
        options.append(
            TermOption(months=term, minimum=payment, interest=_interest(rows))
        )
    return LoanPlan(
        financed=financed,
        trade_equity=equity,
        minimum=minimum,
        interest=interest,
        total_cost=loan.price + interest,
        interest_saved=_interest(default) - interest,
        months_saved=len(default) - len(schedule),
        schedule=schedule,
        alternatives=options,
    )


def compare_loans(options: LoanComparison) -> list[LoanSummary]:
    """Preserve input order and distinguish cash paid from vehicle cost."""
    plans = [plan_payments(loan) for loan in options.loans]
    lowest = min(plan.total_cost for plan in plans)
    return [
        LoanSummary(
            first_payment=plan.schedule[0].payment if plan.schedule else ZERO,
            payoff_months=len(plan.schedule),
            trade_equity=_cents(plan.trade_equity),
            interest=plan.interest,
            # Trade equity replaces cash. Negative equity adds prior debt to it.
            total_cash=plan.total_cost - plan.trade_equity,
            total_cost=plan.total_cost,
            premium=plan.total_cost - lowest,
        )
        for plan in plans
    ]
