"""An itemized quote still has to cover the seller's very last sentence."""

import pytest

from tests.integration.test_included_costs import BASE, row


@pytest.mark.parametrize(
    "prefix",
    [
        "",
        "* ",
        "Dealer: ",
        "Seller: ",
        "Sales desk: ",
        "[10:30 AM] Sam: ",
        "Alex: ",
        "Dealer:",
    ],
)
@pytest.mark.parametrize(
    ("statement", "topic"),
    [
        ("Plus delivery.", "delivery"),
        ("Plus freight.", "delivery"),
        ("Delivery is extra.", "delivery"),
        ("The price excludes shipping.", "delivery"),
        ("Destination not included.", "delivery"),
        ("Tax is extra.", "tax"),
        ("Plus title and registration.", "tax"),
        ("Before tax.", "tax"),
        ("Plus doc fee.", None),
        ("We will add delivery.", "delivery"),
        ("The dealer will add shipping.", "delivery"),
        ("We'll also add the delivery fee.", "delivery"),
        ("I'll have to add tax.", "tax"),
        ("We need to add registration.", "tax"),
        ("Freight will be added.", "delivery"),
        ("Tax to be added.", "tax"),
        ("We also have to add the cost of shipping.", "delivery"),
        ("We still need to add the delivery charge.", "delivery"),
        ("We will add delivery and registration.", "tax"),
        ("Delivery will cost extra.", "delivery"),
        ("You'll need to add shipping.", "delivery"),
        ("Must add the freight.", "delivery"),
        ("Delivery will be added at signing.", "delivery"),
    ],
)
def test_a_seller_cost_warning_has_the_same_force_in_a_chat(prefix, statement, topic):
    source = BASE + "\n" + prefix + statement
    for typed in (True, False):
        checked = row(source, typed=typed)
        assert checked.rank is checked.budget_remaining is checked.finance_price is None
        assert any(
            i.code == "partial_total"
            and i.topic == topic
            and i.request
            and any(
                statement.rstrip(".") in excerpt and excerpt in source
                for excerpt in i.excerpts
            )
            for i in checked.issues
        ), checked.issues


@pytest.mark.parametrize(
    "statement",
    [
        "Only if you have a trade.",
        "Only if you have a trade-in.",
        "Only if you trade.",
        "Only if you trade in your car.",
        "Only when you trade.",
        "Only if the buyer trades in a vehicle.",
        "Only if you bring a qualifying trade.",
        "You'll have to trade.",
        "You have to trade in a car.",
        "You need to trade in your old car.",
        "You need to have a trade.",
        "You will need a trade-in.",
        "You will need to have a qualifying trade.",
        "You must trade in a car.",
        "We need you to trade in a car.",
        "You must bring a trade-in.",
        "The price is good only when you have a trade.",
        "The price only applies if you trade.",
        "This price applies if you have a trade.",
        "This assumes you have a trade-in.",
        "If you have a trade, the price applies.",
        "The price requires a trade.",
        "This price requires that you trade.",
        "This price requires that you have a trade.",
        "We need a trade.",
        "Price is only good if you trade.",
        "Price is based on you having a trade.",
        "Assumes you have a trade.",
        "You'll need a vehicle to trade.",
        "Only if you're trading in a car.",
        "Only if you can trade a car.",
        "We must have your trade.",
        "An extra discount only applies if you trade.",
    ],
)
@pytest.mark.parametrize("prefix", ["", "Dealer: "])
def test_an_independent_trade_requirement_overrules_an_earlier_denial(
    statement, prefix
):
    source = BASE + "\n" + prefix + statement
    for typed in (True, False):
        checked = row(source, typed=typed)
        assert checked.rank is checked.budget_remaining is checked.finance_price is None
        assert "trade" in checked.restrictions, checked.issues
        assert any(
            i.code == "conditional"
            and "trade" in i.request.lower()
            and any(
                statement.rstrip(".") in excerpt and excerpt in source
                for excerpt in i.excerpts
            )
            for i in checked.issues
        ), checked.issues


@pytest.mark.parametrize(
    "statement",
    [
        "Selling price before tax.",
        "Vehicle price plus tax.",
        "Our selling price: plus tax.",
        "All charges in the quote.",
        "We'll add delivery instructions.",
        "We won't add delivery.",
        "You don't have to pay for shipping.",
        "The dealer will not add delivery.",
        "We can add delivery if you want.",
        "Delivery is optional.",
        "We pay all delivery charges.",
        "No extra shipping.",
        "We have added all taxes.",
        "No other charges will be added.",
        "No trade required.",
        "You never have to trade.",
        "You don't need a trade.",
        "You won't need to trade.",
        "You don't have to trade.",
        "You do not need to have a trade.",
        "You can trade if you want.",
        "If you have a trade, send its VIN.",
        "If you have a trade we can price it separately.",
        "If you trade, we'll value it separately.",
        "Even if you trade, you get the same price.",
        "Same price if you have a trade.",
        "Trade value applies only if you have a trade.",
        "If you have a trade, we'd need a photo.",
        "The price above does not assume you have a trade.",
        "You need to bring your ID.",
        "We don't add delivery separately.",
        "We will add delivery at no charge.",
        "No tax to be added.",
        "You won't need to add shipping.",
        "This price doesn't require you to have a trade.",
        "The offer does not require that you trade.",
        "Your trade quote only applies when you trade.",
        "We'll ask for mileage only when you trade in your car.",
        "We'll need your registration only if you trade.",
        "We need the title only if you trade.",
        "The estimate for an appraisal is based on you having a trade.",
        "We'll need the payoff only if you trade.",
    ],
)
def test_a_fee_component_or_an_optional_trade_is_not_a_new_condition(statement):
    for prefix in ("", "Dealer: "):
        checked = row(BASE + "\n" + prefix + statement)
        assert checked.rank == 1 and checked.budget_remaining == 1000, checked.issues


def test_delivery_warning_names_the_missing_cost_and_asks_for_both_prices():
    statement = "Dealer: Delivery is extra."
    checked = row(BASE + "\n" + statement)
    issue = next(i for i in checked.issues if i.topic == "delivery")
    assert "delivery" in issue.detail.lower()
    assert "pickup" in issue.request.lower() and "total" in issue.request.lower()
    assert issue.excerpts == [statement]
