from decimal import Decimal

from app.domain.trade import TradePath, TradeRequest, TradeReview


def _possible(amount: Decimal) -> Decimal | None:
    return amount if amount >= 0 else None


def compare_trade(request: TradeRequest) -> TradeReview:
    """Use the same payoff date and the two written totals. Infer no tax rate."""
    trade_equity = request.trade_value - request.payoff
    sale_equity = request.sale_offer - request.sale_costs - request.payoff
    trade_balance = request.trade_price - trade_equity
    sale_balance = request.no_trade_price - sale_equity
    # A dollar more for the old car lowers that path's balance by one dollar
    # if both prices and all costs remain fixed. The common payoff cancels.
    difference = sale_balance - trade_balance
    return TradeReview(
        trade=TradePath(
            equity=trade_equity,
            balance=trade_balance,
            break_even_offer=_possible(request.trade_value - difference),
        ),
        sale=TradePath(
            equity=sale_equity,
            balance=sale_balance,
            break_even_offer=_possible(request.sale_offer + difference),
        ),
        trade_price_savings=request.no_trade_price - request.trade_price,
        sale_premium=request.sale_offer - request.trade_value,
        sale_minus_trade=difference,
    )
