"""Two ways of replacing one car. Prices include the actual taxes and fees."""

from decimal import Decimal

from app.domain.buyer import BuyerModel, Money, Price


class TradeRequest(BuyerModel):
    # Both order totals are before any allowance, payoff, cash down or interest.
    no_trade_price: Price
    trade_price: Price
    trade_value: Money
    sale_offer: Money
    sale_costs: Money
    payoff: Money


class TradePath(BuyerModel):
    equity: Decimal  # Negative if the proceeds do not cover costs and payoff.
    balance: Decimal  # Negative means money left over after the purchase.
    break_even_offer: Decimal | None  # None if even a zero bid wins.


class TradeReview(BuyerModel):
    trade: TradePath
    sale: TradePath
    trade_price_savings: Decimal
    sale_premium: Decimal
    sale_minus_trade: Decimal
