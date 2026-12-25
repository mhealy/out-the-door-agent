from decimal import Decimal

from pydantic import Field, model_validator

from app.domain.buyer import BuyerModel, Money, Price


class Loan(BuyerModel):
    price: Price
    down: Money = Decimal(0)
    trade_value: Money = Decimal(0)
    trade_payoff: Money = Decimal(0)
    apr: str = Field(pattern=r"^[0-9]{1,2}(\.[0-9]{1,3})?$")
    months: int = Field(strict=True, ge=1, le=120)
    extra: Money = Decimal(0)

    @model_validator(mode="after")
    def check_balance(self) -> "Loan":
        if self.down + self.trade_value > self.price + self.trade_payoff:
            raise ValueError(
                "Cash down and trade equity exceed the out-the-door price."
            )
        return self


class Payment(BuyerModel):
    number: int
    interest: Decimal
    principal: Decimal
    payment: Decimal
    balance: Decimal


class TermOption(BuyerModel):
    months: int
    minimum: Decimal
    interest: Decimal


class LoanPlan(BuyerModel):
    financed: Decimal
    trade_equity: Decimal
    minimum: Decimal
    interest: Decimal
    total_cost: Decimal
    interest_saved: Decimal
    months_saved: int
    schedule: list[Payment]
    alternatives: list[TermOption]


class LoanComparison(BuyerModel):
    loans: list[Loan] = Field(min_length=1, max_length=4)


class LoanSummary(BuyerModel):
    first_payment: Decimal
    payoff_months: int
    trade_equity: Decimal
    interest: Decimal
    total_cash: Decimal
    total_cost: Decimal
    premium: Decimal
