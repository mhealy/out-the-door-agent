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
    expected_payment: Price | None = None
    expected_final_payment: Price | None = None

    @property
    def written_payments(self) -> Decimal | None:
        if self.expected_payment is None:
            return None
        last = self.expected_final_payment or self.expected_payment
        return self.expected_payment * (self.expected_months - 1) + last


class ContractRequest(BuyerModel):
    # Starting price already includes the taxes, fees and products on the
    # agreed order. Additions and credits only cover changes outside that price.
    price: Price
    down: Money
    actual_down: Money | None = None
    trade_value: Money
    trade_payoff: Money
    additions: Money
    credits: Money
    amount_financed: Price
    finance_charge: Money
    total_of_payments: Price
    payments: list[PaymentGroup] = Field(min_length=1, max_length=12)
    terms: QuotedTerms | DisclosedRate | None = None

    @property
    def planned_borrowing(self) -> Decimal:
        return (
            self.price
            + self.additions
            - self.credits
            - self.trade_value
            + self.trade_payoff
            - self.down
        )

    @model_validator(mode="after")
    def check_inputs(self) -> "ContractRequest":
        if sum(group.count for group in self.payments) > 120:
            raise ValueError("Use a monthly schedule of at most 120 payments.")
        if self.planned_borrowing < 0:
            raise ValueError(
                "The contributions exceed the price and outstanding balance."
            )
        if isinstance(self.terms, QuotedTerms):
            terms = self.terms
            if terms.expected_final_payment is not None and (
                terms.expected_payment is None or terms.expected_months == 1
            ):
                raise ValueError(
                    "A different final payment needs a regular payment and at least two months."
                )
            if terms.written_payments is not None and (
                self.planned_borrowing == 0
                or terms.written_payments < self.planned_borrowing
            ):
                raise ValueError(
                    "Check the quoted principal, number of payments and earlier payment amounts."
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


class ContributionCheck(BuyerModel):
    cash: AmountCheck
    before_interest: AmountCheck


class ScheduleComparison(BuyerModel):
    source: Literal["written", "estimate"]
    first_payment: AmountCheck
    payments: AmountCheck
    outlay: AmountCheck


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
    contributions: ContributionCheck | None
    baseline: ScheduleComparison | None
