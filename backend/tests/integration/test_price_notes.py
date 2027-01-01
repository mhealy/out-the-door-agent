"""A price history, comparison or benefit is not another charge in today's sum."""

from decimal import Decimal

import pytest

from app.services.quote_text import read_local, scan_source
from tests.integration.test_included_costs import BASE, checked_pair, note, row, sale


def before(line):
    return BASE.replace("Selling price", line + "\nSelling price")


def change(then="29,100", now="28,320"):
    return before("Hi. My manager took it from $" + then + " down to $" + now + ".\n")


@pytest.mark.parametrize(
    "source",
    [
        sale(" (was $29,100)"),
        sale(" (was $29,100.25)."),
        sale(" (previously $29,100)"),
        sale(" (was $27,600)"),
        before("Last week this one was $28,900."),
        before("Yesterday this vehicle was $28,900.00."),
        before("Last month this car was $28,900."),
        change(),
        change("29,400.25", "28,320.00"),
        before("We reduced it from $29,100 to $28,320."),
        before("We lowered the price from $29,100 to $28,320."),
    ],
)
def test_separate_explicit_history_and_confirm_the_corroborating_current_price(source):
    draft = read_local(source)
    assert draft.evidence["selling_price"].startswith("Selling price $28,320")
    assert draft.quote.selling_price == 28320
    assert len(draft.quote.charges) == 3
    checked_pair(source)
    amounts = scan_source(source).amounts
    assert not any(
        k[1] in (27600, 28900, 29100, Decimal("29100.25"), Decimal("29400.25"))
        for k in amounts
    )
    assert (
        sum(
            len(matches)
            for (group, amount), matches in amounts.items()
            if amount == 28320
        )
        == 1
    )


@pytest.mark.parametrize(
    "source",
    [
        sale(" (now $29,100)"),
        sale(" (plus $500)"),
        sale(" (was $29,100 before fees)"),
        sale(" (was $29,100) still applies."),
        sale(" (was $29,100, now $29,000)"),
        sale(" (was $29,100 if you finance)"),
        sale(" ($29,100 with your own financing)"),
        before("Last week this one was $28,900. We need $28,950 now."),
        before("Last week this one was $28,900 before we added a fee."),
        before("Last week this one was $28,900. That is the correct price."),
        before("This one is $28,900."),
        before("Previous registration was $110."),
        before("Last week the package was $800."),
        before("This week this one is $28,900."),
        before("I cannot reduce it from $29,100 to $28,320."),
        before("You asked us to lower it from $29,100 to $28,320."),
        change(now="28,321"),
        change(now="28,319"),
        change(then="27,000"),
        change() + "\nSelling price $27,800",
        change() + "\nAlso add $195 for the cargo tray.",
        sale(" (was $29,100)") + "\nThe old price still applies.",
        before("Last week this one was $28,900.") + "\nUse last week's price instead.",
    ],
)
def test_do_not_use_a_disputed_old_amount_or_drop_a_revision(source):
    for typed in (True, False):
        result = row(source, typed=typed)
        assert result.rank is result.budget_remaining is None
        assert not any(issue.code == "math" for issue in result.issues)


@pytest.mark.parametrize(
    "source",
    [sale(" (was $29,100)"), before("Last week this one was $29,100."), change()],
)
def test_a_former_price_cannot_supply_a_replacement_field(source):
    q = read_local(source).quote
    assert "29,100" in q.source
    current = source.replace("Selling price $28,320", "Selling price $27,540")
    assert row(current, typed=True).rank is None
    # Entered amounts happen to appear in the text, but only as past prices.
    old = source.replace("$29,100", "$28,320").replace(
        "Selling price $28,320", "Selling price $27,540"
    )
    assert row(old, typed=True).rank is None


@pytest.mark.parametrize(
    "line",
    [
        "The first oil change and a full tank ($185 value) are on us.",
        "The first oil change ($185 value) is free.",
        "Your floor mats ($185 value) are included at no cost.",
        "Wheel locks ($185 value) are free.",
        "Delivery ($185 value) is on us.",
    ],
)
def test_a_stated_value_is_not_a_new_coverage_charge(line):
    text = note(line).replace("No required add-ons.", "No add-ons to buy,")
    draft = read_local(text)
    assert draft.quote.addons == "none"
    assert len(draft.quote.charges) == 3
    checked_pair(text)


@pytest.mark.parametrize(
    "line",
    [
        "GPS ($185 value) is required.",
        "Delivery ($185 value) is on us if you finance.",
        "Wheel locks ($185 value) are free only on approved credit.",
        "The first oil change ($185 value) is free with a trade.",
        "Delivery ($185 value) is on us. Destination is extra.",
        "GPS ($185 value) is included.",
        "The first oil change ($185 value) is free. GPS $299 is mandatory.",
        "The first oil change ($185 value) will cost $100.",
    ],
)
def test_only_a_free_item_without_other_terms_can_be_context(line):
    text = note(line).replace("No required add-ons.", "No add-ons to buy,")
    for typed in [False, True]:
        assert row(text, typed=typed).rank is None


@pytest.mark.parametrize(
    "clause",
    [
        "The old price still applies.",
        "Use last week's price instead.",
        "Use the previous selling price.",
        "We went back to the original price.",
        "Please use yesterday’s price.",
        "Go back to the earlier quote.",
        "Please disregard this quote and use our prior offer.",
        "We have reverted to the old numbers.",
        "The original offer is back in effect.",
        "Last month's cash price is the one to use.",
        "Your last quoted price stands.",
        "We're back to the previous total.",
        "We will honor the old price.",
        "The original price is still good.",
        "The old price is back.",
        "We’ve gone back to yesterday's price.",
        "Please use the quote from last week.",
        "We have to charge you the original price.",
        "Please use my first quote.",
        "My first quote applies.",
        "Use the price I sent you last week.",
        "The earlier offer is valid again.",
        "Please refer back to the old pricing.",
        "Go with your previous quote.",
        "My first price is the correct one.",
        "The original numbers still stand.",
        "Use the previous numbers below.",
        "Please refer to my earlier offer instead.",
        "The price from last week applies.",
        "The price we gave you yesterday still applies.",
    ],
)
def test_direct_reversion_to_older_terms_is_never_resolved_by_matching_sums(clause):
    for source in [BASE + "\n" + clause, before(clause)]:
        for typed in [False, True]:
            result = row(source, typed=typed)
            assert result.rank is result.budget_remaining is result.difference is None
            issue = next(i for i in result.issues if i.code == "price_conflict")
            assert clause in issue.excerpts[0]
            assert "current" in issue.request and issue.topic == "prior_price"


@pytest.mark.parametrize(
    "clause",
    [
        "The old price no longer applies.",
        "Please do not use the old price.",
        "We can't go back to the original offer.",
        "That previous price was wrong.",
        "We have not reverted to the old numbers.",
        "Don't use last week's price.",
        "This price still applies.",
        "The quoted price applies.",
        "The original warranty is back in effect.",
        "We went back to the original color.",
        "I checked yesterday’s quote.",
        "No need to use the old price.",
        "You don't need to go back to last week's offer.",
        "We can't honor yesterday's price.",
        "We updated last week's price.",
        "The old price isn't valid anymore.",
        "This offer replaces my first quote.",
        "Please use the newer selling price.",
    ],
)
def test_distinguish_an_old_price_from_a_request_to_use_it(clause):
    checked_pair(BASE + "\n" + clause)


@pytest.mark.parametrize(
    "clause",
    ["The first offer expired.", "The old price has expired.", "This quote expired."],
)
def test_lapse_with_no_identified_replacement_is_a_separate_hold(clause):
    # A single undated worksheet doesn't prove it supersedes the expired one.
    for source in (before(clause), BASE + "\n" + clause):
        for typed in [False, True]:
            result = row(source, typed=typed)
            assert result.rank is result.budget_remaining is None
            assert any(
                i.code == "expired" and clause in i.excerpts for i in result.issues
            )
            assert not any(i.topic == "prior_price" for i in result.issues)
