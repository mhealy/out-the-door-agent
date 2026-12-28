"""Fixed-rate monthly auto loan estimates, rounded to cents at each payment."""

from decimal import ROUND_HALF_UP, Decimal
from fractions import Fraction

from app.domain.financing import (
    MAX_PRICE,
    DiscountMonth,
    DiscountRequest,
    DiscountResult,
    Loan,
    LoanComparison,
    LoanPlan,
    LoanSummary,
    MonthlyLimit,
    Payment,
    Payoff,
    PriceLimits,
    TermLimit,
    TermOption,
)

STANDARD_TERMS = (36, 48, 60, 72, 84)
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


def regular_payments(
    balance: Decimal, apr: Decimal, months: int
) -> tuple[Decimal, Decimal]:
    """First payment and full schedule cost on a positive financed balance.

    The balance already accounts for the trade, adjustments and cash down.
    Its value can exceed the price of the car.
    """
    rows = _schedule(balance, apr, months, _minimum(balance, apr, months))
    return rows[0].payment, balance + _interest(rows)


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
    for term in STANDARD_TERMS:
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


def _fits(balance: Decimal, cap: Decimal, apr: Decimal, months: int) -> bool:
    """Pay up to the cap each month, including the last payoff."""
    if _minimum(balance, apr, months) > cap:
        return False
    for _ in range(months):
        balance += _monthly_interest(balance, apr) - cap
        if balance <= 0:
            return True
    return False


def _limit_for_term(limit: MonthlyLimit, months: int) -> TermLimit:
    apr = Decimal(limit.apr)
    cap = limit.monthly
    contribution = limit.down + limit.trade_value - limit.trade_payoff

    # At a fixed cap the remaining balance is monotone in the principal.
    # Searching the rounded minimum alone could leave a larger last payment.
    low = 0
    high = int(min(MAX_PRICE - contribution, cap * months) * 100)
    while low < high:
        guess = (low + high + 1) // 2
        if _fits(guess * CENT, cap, apr, months):
            low = guess
        else:
            high = guess - 1

    financed = low * CENT
    price = financed + contribution
    minimum = _minimum(financed, apr, months)
    rows = _schedule(financed, apr, months, minimum)
    extra = ZERO
    if rows and rows[-1].payment > cap:
        # Carry any tiny rounding adjustment into the ordinary calculator.
        extra = cap - minimum
        rows = _schedule(financed, apr, months, cap)
    return TermLimit(
        months=months,
        price=price if price > 0 else None,
        financed=financed,
        debt_shortfall=max(ZERO, -price),
        interest=_interest(rows) if price > 0 else None,
        first_payment=(rows[0].payment if rows else ZERO) if price > 0 else None,
        last_payment=(rows[-1].payment if rows else ZERO) if price > 0 else None,
        extra=extra,
        at_price_limit=price == MAX_PRICE,
    )


def price_limits(limit: MonthlyLimit) -> PriceLimits:
    by_term = {
        months: _limit_for_term(limit, months)
        for months in dict.fromkeys((*STANDARD_TERMS, limit.months))
    }
    return PriceLimits(
        trade_equity=_cents(limit.trade_value - limit.trade_payoff),
        selected=by_term[limit.months],
        alternatives=[by_term[months] for months in STANDARD_TERMS],
    )


def check_discount(request: DiscountRequest) -> DiscountResult:
    """Compare one car's two all-in prices. Positive differences favor cash.

    Count each scheduled payment first, then settle any outstanding balance.
    No early outcome is promised unless the buyer knows both payoff terms.
    """
    loan = Loan(
        price=request.finance_price,
        down=request.down,
        apr=request.apr,
        months=request.months,
    )
    plan = plan_payments(loan)
    discount = _cents(request.cash_price - request.finance_price)
    interest = payments = ZERO
    offset_month = last_lower_month = None
    rows = []
    for row in plan.schedule:
        interest += row.interest
        payments += row.payment
        if offset_month is None and discount > ZERO and interest >= discount:
            offset_month = row.number

        payoff = None
        if not row.balance or (request.early and row.number >= request.early.after):
            fee = _cents(request.early.fee) if row.balance and request.early else ZERO
            total = request.down + payments + row.balance + fee
            payoff = Payoff(
                fee=fee,
                total_cost=total,
                difference=total - request.cash_price,
            )
            if row.balance and payoff.difference < 0:
                last_lower_month = row.number
        rows.append(
            DiscountMonth(
                month=row.number,
                interest_paid=interest,
                payments=payments,
                balance=row.balance,
                payoff=payoff,
            )
        )
    return DiscountResult(
        discount=discount,
        financed=plan.financed,
        first_payment=plan.schedule[0].payment,
        last_payment=plan.schedule[-1].payment,
        interest=plan.interest,
        total_cost=plan.total_cost,
        difference=plan.total_cost - request.cash_price,
        offset_month=offset_month,
        last_lower_month=last_lower_month,
        schedule=rows,
    )


def compare_loans(options: LoanComparison) -> list[LoanSummary]:
    """Preserve input order and distinguish cash paid from vehicle cost."""
    plans = [plan_payments(loan) for loan in options.loans]
    lowest = min(plan.total_cost for plan in plans)
    lowest_cash = min(plan.total_cost - plan.trade_equity for plan in plans)
    # Compare both inputs. A different allowance can be hidden by a matching
    # change in debt. The buyer may also be trading two different cars.
    different_trade = (
        len({(loan.trade_value, loan.trade_payoff) for loan in options.loans}) > 1
    )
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
            cash_premium=plan.total_cost - plan.trade_equity - lowest_cash,
            trade_basis_differs=different_trade,
        )
        for plan in plans
    ]
