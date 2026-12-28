"""Separate a price before contributions from one that already uses them."""

from datetime import date

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

BASE = (
    "Selling price $28,000. Doc fee $250. Tax, title and registration $1,850. "
    "No required add-ons. No trade or financing required. OTD $30,100."
)
TRADE = "Trade allowance $9,500. Trade payoff $5,000. "


@pytest.mark.parametrize(
    "context",
    [
        TRADE + "Your equity has already been applied to this price.",
        TRADE
        + "The total does not include your trade. We already netted your equity out of the selling price.",
        TRADE + "I included your equity when working up these numbers.",
        TRADE + "The price already factors in the equity from your trade.",
        "Your trade-in value is already reflected in the total.",
        "We took your trade allowance off the price above.",
        "The $4,500 trade equity is credited against this price.",
        "The price has been reduced by your $4,500 trade equity.",
        "The price is after crediting $4,500 in equity.",
        "This OTD includes your $4,500 equity.",
        "Your negative equity was added to the price.",
        "We rolled your trade payoff into the quoted price.",
        TRADE.strip(),
    ],
)
def test_do_not_count_the_same_trade_twice(context):
    source = BASE + "\n" + context
    # The dealer's total and itemization can balance even after including
    # trade equity in the selling price. Model/user claims of cash cannot win.
    for quote in (read_local(BASE).quote, read_local(source).quote):
        quote.source = source
        quote.reviewed = True
        result = compare(
            CompareRequest(offers=[Offer(id="a", quote=quote)], budget="31000"),
            today=date(2026, 12, 27),
        ).results[0]
        assert result.rank is result.finance_price is result.budget_remaining is None
        finding = next(
            issue for issue in result.issues if issue.code == "partial_total"
        )
        assert "trade" in finding.detail.lower() and "trade" in finding.request.lower()
        assert finding.excerpts and all(
            excerpt in context for excerpt in finding.excerpts
        )


@pytest.mark.parametrize(
    "context",
    [
        TRADE + "Trade and loan are both separate from your cash price.",
        TRADE + "The OTD is before trade-in.",
        TRADE + "The total does not include your trade.",
        TRADE + "OTD before any down payment or trade.",
        "Your equity will be applied to the loan after OTD.",
        "No trade equity is included in these figures.",
        "You can request a separate trade appraisal.",
        "Your loan includes your payoff. The cash price is before trade.",
    ],
)
def test_written_pre_trade_basis_is_comparable(context):
    quote = read_local(BASE + "\n" + context).quote
    quote.reviewed = True
    result = compare(
        CompareRequest(offers=[Offer(id="a", quote=quote)]),
        today=date(2026, 12, 27),
    ).results[0]
    assert result.rank == 1, result.issues
