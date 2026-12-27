"""Written monthly installment disclosures. No dealer or borrower identity."""

from decimal import Decimal
from typing import Literal

from pydantic import Field, model_validator

from app.domain.buyer import BuyerModel, Money, Price
from app.domain.financing import APR, Months


class PaymentGroup(BuyerModel):
    count: Months
    amount: Price


class DisclosedRate(BuyerModel):
    actual_apr: APR


class QuotedTerms(DisclosedRate):
    expected_months: Months
    expected_apr: APR


class ContractRequest(BuyerModel):
    # Starting price already includes the taxes, fees and products on the
    # agreed order. Additions and credits only cover changes outside that price.
    price: Price
    down: Money
    trade_value: Money
    trade_payoff: Money
    additions: Money
    credits: Money
    amount_financed: Price
    finance_charge: Money
    total_of_payments: Price
    payments: list[PaymentGroup] = Field(min_length=1, max_length=12)
    terms: QuotedTerms | DisclosedRate | None = None

    @model_validator(mode="after")
    def check_inputs(self) -> "ContractRequest":
        if sum(group.count for group in self.payments) > 120:
            raise ValueError("Use a monthly schedule of at most 120 payments.")
        if (
            self.down + self.trade_value + self.credits
            > self.price + self.trade_payoff + self.additions
        ):
            raise ValueError(
                "The contributions exceed the price and outstanding balance."
            )
        return self


class AmountCheck(BuyerModel):
    expected: Decimal
    actual: Decimal
    difference: Decimal


class RateEstimate(AmountCheck):
    regular_payment: Decimal
    flagged: bool


class PaymentPeriod(BuyerModel):
    start: int
    end: int
    amount: Decimal
    subtotal: Decimal
    change: Decimal | None


class TermCheck(BuyerModel):
    apr_change: Decimal
    month_change: int


class ContractReview(BuyerModel):
    rate_issue: Literal["zero_apr", "zero_charge"] | None
    rate_estimate: RateEstimate | None
    trade_equity: Decimal
    borrowing: AmountCheck
    disclosure: AmountCheck
    schedule: AmountCheck
    periods: list[PaymentPeriod]
    months: int
    highest_payment: Decimal
    cash_outlay: Decimal
    terms: TermCheck | None
