"""A buyer's financing question cannot be a charge, a price or a restriction."""

from decimal import Decimal

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.evidence_validation import EvidenceValidationError
from app.services.quote_reader import from_extraction
from app.services.quote_text import read_local, scan_source
from tests.integration.test_inbox_citations import check, worksheet
from tests.integration.test_included_costs import BASE, DAY, row

ASK = "You: Is the 28,320 on the Alder Cove with financing?"
ANSWER = "Dealer: No, that is the straight cash price."
PRICE = "Dealer: Stock QT-17. Selling price $28,320.00"
LINES = [
    "Dealer: Doc fee $225.00",
    "Dealer: Sales tax $1,770.00",
    "Dealer: Title and registration $185.00",
    "Dealer: Out the door $30,500.00",
    "Dealer: No add-ons required. No trade needed.",
]
EXCHANGE = "\n".join([ASK, ANSWER, PRICE, *LINES])


@pytest.mark.parametrize(
    "source",
    [
        EXCHANGE,
        EXCHANGE.replace("28,320 on the Alder Cove", "$28,320"),
        EXCHANGE.replace("Alder Cove", "Mazda CX-5"),
        EXCHANGE.replace("Alder Cove", "Encore GX"),
        EXCHANGE.replace("28,320 on", "28,320.00 on"),
        EXCHANGE.replace("28,320 on the Alder Cove", "$28320.00"),
        EXCHANGE.replace("28,320 on the Alder Cove", "28,320.00 for the SUV"),
        EXCHANGE.replace("the 28,320", "the $28,320.00"),
        EXCHANGE.replace("with financing?", "with dealer financing?"),
        EXCHANGE.replace("straight cash", "cash").replace("that is", "that's"),
        EXCHANGE.replace("that is the straight", "that’s our"),
        EXCHANGE.replace("You:", "Buyer:").replace("Dealer:", "Seller:"),
        EXCHANGE.replace("\n", "\r\n\t"),
        "Re: Written price for QT-17\n\n" + EXCHANGE,
    ],
)
def test_cash_answer_has_its_own_amount_and_the_buyer_supplies_nothing(source):
    matched = scan_source(source)
    written = source.index("$28,320.00", source.index("Selling price"))
    assert matched.fine_print.no_financing and matched.fine_print.no_trade
    assert not matched.fine_print.scope and not matched.fine_print.restrictions
    assert all(
        hit.start >= written for group in matched.amounts.values() for hit in group
    )
    draft = read_local(source)
    assert draft.quote.source == source
    assert draft.quote.terms == "cash" and draft.quote.addons == "none"
    assert draft.quote.selling_price == 28320 and draft.quote.claimed_otd == 30500
    for typed in (False, True):
        result = row(source, typed=typed)
        assert result.rank == 1 and result.budget_remaining == 1000, result.issues
        assert result.evidence_locations["selling_price"].start == written
        assert result.difference == 0 and not result.finance_price


@pytest.mark.parametrize(
    ("original", "instead"),
    [
        (PRICE, ""),
        (PRICE, "Dealer: Stock QT-17."),
        (PRICE, "Dealer: Stock QT-17. Selling price $28,320.01"),
        (PRICE, "Dealer: Stock QT-17. Asking price $28,320.00"),
        (PRICE, "You: Selling price $28,320.00"),
        (PRICE, "Another dealer: Selling price $28,320.00"),
        (PRICE, "Dealer: Yesterday's selling price $28,320.00"),
        (PRICE, "Dealer: Selling price $28,320.00 if approved."),
        (ANSWER, "You: No, that is the straight cash price."),
        (ANSWER, "Dealer: Yes, that is our financing price."),
        (ANSWER, "Seller: No, that's the cash price."),
        (ANSWER, "Dealer: Not the cash price."),
        (ANSWER, "Dealer: No, that's not the cash price."),
        (ANSWER, "Dealer: No, that is our cash price if you qualify."),
        (ANSWER, "Dealer: No, the cash price was $28,320."),
        (ANSWER, "Dealer: No."),
        (ANSWER, "Dealer: Call to confirm."),
        (ANSWER, "Dealer: We can discuss your financing."),
        (ANSWER, "Dealer: Cash price?"),
        (ANSWER, "Dealer: No, that's the cash price. Trade required."),
        (ANSWER, ""),
        (ANSWER, "Buyer: How about a trade?\n" + ANSWER),
        (ASK, ASK.replace("28,320", "28,320.01")),
        (ASK, ASK.replace("28,320", "28,250")),
        (ASK, ASK.replace("on the Alder Cove", "on the other vehicle")),
        (ASK, ASK.replace("on the Alder Cove", "after my trade")),
        (ASK, ASK.replace("on the Alder Cove", "on the previous offer")),
        (ASK, "You: Can you do $28,320 with financing?"),
        (ASK, "You: Selling price $28,320 with financing?"),
        (ASK, "You: Is that $28,320 with financing? Can you do better?"),
        (ASK, "You: Is the 28,320 from another dealer with financing?"),
        (ASK, ASK + " My offer is $27,500."),
        (ASK, ASK.replace("Alder Cove", "sold vehicle")),
        (ASK, ASK.replace("Alder Cove", "competing bid")),
        (ASK, ASK.replace("Alder Cove", "expired deal")),
        (ASK, ASK.replace("Alder Cove", "withdrawn price")),
        (ASK, ASK.replace("Alder Cove", "second car")),
        (ASK, ASK.replace("the Alder", "the\nAlder")),
        (ASK, ASK.replace("28,320", "28,320.01").replace("with ", "with" + " " * 120)),
        (ASK, ASK.replace("with ", "with\n")),
        (ANSWER, ANSWER.replace("straight cash", "straight\ncash")),
        (ANSWER, ANSWER.replace("Dealer:", "Dealer:\n")),
        (PRICE, PRICE.replace("price ", "price\n")),
        (PRICE, PRICE.replace("Stock QT-17.", "Stock QT-17.\n")),
        (PRICE, PRICE.replace("$28,320.00", "$\n28,320.00")),
    ],
)
def test_never_turn_a_proposal_or_an_unmatched_amount_into_an_offer(original, instead):
    source = EXCHANGE.replace(original, instead)
    for typed in (True, False):
        checked = row(source, typed=typed)
        assert checked.rank is checked.budget_remaining is checked.finance_price is None
        assert any(i.code == "history" for i in checked.issues), checked.issues
    assert not read_local(source).evidence


@pytest.mark.parametrize(
    "condition",
    [
        "Dealer: Plus delivery.",
        "Dealer: Only if you have a trade.",
        "Dealer: Required wheel locks $499 waived for members only.",
        "Dealer: That price requires financing with us.",
        "Dealer: The price goes up without dealer financing.",
        "Dealer: Subject to manager approval.",
        "Dealer: The car has been sold.",
        "Dealer: That price was for stock QT-170.",
        "You: My selling price $28,320.",
        "Dealer: Previously quoted selling price $28,320.",
    ],
)
def test_a_cash_answer_does_not_clear_other_conditions(condition):
    source = EXCHANGE + "\n" + condition
    for typed in (True, False):
        checked = row(source, typed=typed)
        assert checked.issues
        assert checked.rank is checked.budget_remaining is checked.finance_price is None
        assert not checked.finance_review


def test_answer_about_financing_does_not_speak_for_trade_or_required_extras():
    for original in ("No trade needed.", "No add-ons required."):
        checked = row(EXCHANGE.replace(original, ""))
        assert checked.rank is None
        assert any(
            i.code == ("terms" if "trade" in original else "addons")
            for i in checked.issues
        )
        assert checked.evidence_locations["selling_price"].start == EXCHANGE.index(
            "$28,320.00"
        )


def test_citing_only_the_buyers_amount_cannot_support_the_dealer_price():
    message, output = worksheet("Selling price {}", "Out the door {}")
    lead = ASK.replace("28,320", "26,700") + "\n" + ANSWER + "\nDealer: "
    note = message.model_copy(update={"body": lead + message.body})
    supported = from_extraction(note, output)
    assert supported.quote.selling_price == Decimal("26700.00")
    checked = check(supported.quote)
    assert checked.rank == 1, checked.issues
    assert checked.evidence_locations["selling_price"].start == note.body.index(
        "26,700.00"
    )
    output.evidence[0].excerpt = ASK.replace("28,320", "26,700")
    with pytest.raises(EvidenceValidationError):
        from_extraction(note, output)


def test_a_cheaper_car_beats_a_complete_rival_only_after_a_real_seller_answer():
    higher = read_local(
        BASE.replace("QT-17", "QT-22")
        .replace("28,320", "28,820")
        .replace("30,500", "31,000")
    ).quote
    higher.reviewed = True
    east = Offer(id="east", reference="QT-22", quote=higher)
    for accepted in [False, True]:
        west = read_local(
            EXCHANGE
            if accepted
            else EXCHANGE.replace(ANSWER, "You: No, that is the cash price.")
        ).quote
        west.reviewed = True
        request = CompareRequest(
            offers=[Offer(id="west", reference="QT-17", quote=west), east],
            budget="30700",
            require_source=True,
        )
        result = compare(request, today=DAY)
        assert result.best_ids == ["west" if accepted else "east"]
        assert result.savings == (500 if accepted else None)
        assert result.results[0].budget_remaining == (200 if accepted else None)
