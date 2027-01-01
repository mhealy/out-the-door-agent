"""A sale notice can come after all the terms, including in an inline answer."""

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.inbox import check_message
from app.services.quote_text import read_local
from tests.integration.test_offer_scope import BASE, TOTAL, assert_blocked, comparison
from tests.integration.test_shopping_prices import DAY

OFFER = BASE + TOTAL


@pytest.mark.parametrize(
    "sold,available",
    [
        ("It sold this morning.", "It hasn’t sold. We have it here."),
        ("It just sold.", "We haven't sold it."),
        ("Sorry, it already sold.", "Sorry, we already sold the red one."),
        ("It sold.", "The other one sold. This one is still available."),
        ("It sold yesterday.", "If it sells I’ll let you know."),
        ("It got sold last night.", "It is sold with a full warranty."),
        ("It’s gone.", "The other color is gone."),
        ("It is no longer in stock.", "The red one is no longer in stock."),
        ("That one’s gone.", "Your last email went to my spam folder."),
        ("It's not available.", "The red one isn't available. This one is blue."),
        (
            "It’s no longer available.",
            "The earlier pickup time is no longer available.",
        ),
        ("Sold this afternoon.", "Sold as-is. No additional warranty."),
        (
            "Sorry, sold yesterday.",
            "The service plan sold yesterday was for a different buyer.",
        ),
        ("Unfortunately it sold already.", "We didn't say it sold."),
        ("It just sold to another buyer.", "The red one just sold to another buyer."),
        ("Just sold to another buyer.", "We sold to another buyer last week."),
        ("Already sold to someone else.", "I sold another one to someone else."),
        ("Sold 10 minutes ago.", "We sold 10 vehicles last week."),
        ("Sold on Saturday.", "We sold a different trim on Saturday."),
        ("No longer available.", "The other trim is no longer available."),
        ("No longer available in red.", "Red is gone. We still have this one in blue."),
        ("That one has sold.", "That one is sold with a warranty."),
        ("It's on hold for someone else.", "It's on hold for you."),
        ("It’s been reserved for another buyer.", "It's been reserved for you."),
        ("It's spoken for.", "This model has been selling well."),
        ("It has just been sold.", "It is sold with two keys."),
        ("We sold it earlier today.", "We haven't sold one today."),
        ("Sold", "Accessories sold separately."),
        ("Sold last week.", "Sold with a warranty."),
        ("Sold this morning, sorry.", "It’s still on the lot."),
        ("Now sold.", "We haven’t sold this one."),
        ("It’s been sold already.", "We’ll let you know if it sells."),
        ("Sorry to say it sold yesterday.", "It is sold as is."),
        ("It already sold this weekend.", "I never said it sold."),
        ("It's sold now.", "You don't need to reserve it."),
        ("It’s out of stock.", "The mats are out of stock."),
        ("It's been picked up by another buyer.", "It's been picked up by the shop."),
        ("This one’s gone.", "We have this one now."),
        ("This one’s been sold.", "It is sold with a spare tire."),
        ("It is now spoken for.", "I'm saving it for you."),
        ("It was sold to a customer.", "It hasn’t been sold."),
        ("Status: Sold", "Status: Available"),
        ("That unit was sold as-is.", "Unit sold as is."),
        (
            "The car is sold new with a warranty to someone else.",
            "It’s sold new with a warranty.",
        ),
        (
            "It was sold as is, with two keys.",
            "The vehicle is sold as is, with two keys.",
        ),
        (
            "It is sold as is, with two keys, to another buyer.",
            "It's sold as-is with two keys.",
        ),
        (
            "The car is sold as-is, to another buyer.",
            "The car is sold as-is, with a spare key.",
        ),
        (
            "The vehicle is sold as-is with a warranty to someone else.",
            "This car is sold new with a factory warranty.",
        ),
        ("It’s been sold as is with two keys.", "It is sold as is with 2 keys."),
        (
            "It has been sold with two keys.",
            "This one is sold with two keys and a spare tire.",
        ),
        ("Sold this morning.", "Sold this model for years."),
        ("Sold last night.", "Sold last year’s model at a discount."),
        ("That one sold this\nmorning.", "No one else has bought it."),
        (
            "This one was purchased by\na different customer.",
            "He's checking availability.",
        ),
        ("This vehicle was sold as-is.", "This vehicle is sold as-is."),
        ("It’s been sold as-is.", "Vehicle sold as is."),
        ("It’s sold with a spare key, to someone else.", "It’s sold with a spare key."),
        (
            "The vehicle is sold with two keys, to a new owner.",
            "The vehicle is sold with two keys.",
        ),
        (
            "The car is sold with a warranty, but it already sold today.",
            "We don't have any more fees.",
        ),
        ("SOLD TO ANOTHER CUSTOMER", "We’ll let you know if that changes."),
        (
            "It's been purchased by somebody else.",
            "We sold another car to somebody else.",
        ),
        ("It’s been reserved by someone else.", "It's been reserved by you."),
        ("Sorry but we sold that car already.", "We sold a different car."),
        (
            "That car was sold as is\nyesterday morning.",
            "This car is sold as is. We can answer any questions.",
        ),
        ("The car sold with a warranty last week.", "This truck's sold with two keys."),
        (
            "This vehicle is sold with a full warranty\nto someone else.",
            "It's still here.",
        ),
        (
            "This vehicle was sold as is, no returns.",
            "The car is sold as-is. No warranty.",
        ),
        ("We just accepted a deposit for it from another buyer.", "Nobody bought it."),
        ("Update: SOLD OUT", "I sold this trim before."),
        ("Sorry, it's no longer available.", "The black car is available."),
        ("Alex, sorry, already sold.", "Alex, sorry, the other one sold."),
        ("This vehicle was sold as-is yesterday.", "It's sold with a warranty."),
        ("That vehicle sold as is to a mechanic.", "This car is sold as is."),
        ("Dealer update: sold last night.", "We sold four just last night."),
        (
            "This one was just bought by someone else.",
            "It was inspected by someone else.",
        ),
        (
            "It was purchased by another customer.",
            "Another customer looked at this one.",
        ),
        (
            "A different customer put down a deposit on that car.",
            "Nobody left a deposit on it.",
        ),
        (
            "We took a deposit on it from someone else.",
            "We took a deposit on a different car.",
        ),
        (
            "We received a deposit from another buyer on this one.",
            "We can take a deposit from you on this one.",
        ),
        ("The unit isn't in stock anymore.", "The blue one isn't in stock anymore."),
        (
            "Unfortunately we don't have this car anymore.",
            "We have this car on the lot.",
        ),
        ("We no longer have that vehicle.", "We no longer have the red version."),
        ("We don't have it any longer.", "We don't have it on hold for anyone."),
        ("Sold out.", "The earlier test drives are sold out."),
        ("It’s not in stock.", "It's in stock."),
        (
            "We are no longer able to sell you that car.",
            "We can't sell it any cheaper.",
        ),
        ("It was sold with a warranty.", "It's sold with a spare key."),
        ("It’s sold out now.", "It's sold subject to prior sale."),
    ],
)
def test_worksheet_and_competing_dealer(sold, available):
    for body in [
        sold + "\n" + OFFER,
        OFFER + "\n" + sold,
        OFFER + "\n" + sold + "\nLet me know.",
    ]:
        assert_blocked(body, "unconfirmed", sold.rstrip("."))
        assert "unconfirmed" in check_message(body, today=DAY).blockers
        quote = read_local(OFFER).quote
        quote.reviewed = True
        quote.terms = "finance"
        quote.source = body
        held = compare(
            CompareRequest(offers=[Offer(id="car", quote=quote)]), today=DAY
        ).results[0]
        assert held.finance_price is held.rank is None
        assert any(issue.code == "unconfirmed" for issue in held.issues)
    for body in [available + "\n" + OFFER, OFFER + "\n" + available]:
        row = comparison(body).results[0]
        assert row.rank == 1 and row.budget_remaining == 900
        assert "unconfirmed" not in check_message(body, today=DAY).blockers
