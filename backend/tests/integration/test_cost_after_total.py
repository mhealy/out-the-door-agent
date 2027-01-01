"""A balanced price can still omit what the dealer will add at signing."""

import pytest

from tests.integration.test_included_costs import BASE, row


def package(amount, note):
    return (
        f"Our trucks come with a protection package (tint and door guards) for {amount}. "
        f"It’s already installed so {note}"
    )


@pytest.mark.parametrize("finance", [False, True])
@pytest.mark.parametrize(
    "line",
    [
        package("$1,895", "it gets added to the total above."),
        package("1895", "it gets added to the total above."),
        package("an extra charge", "it gets added to that price."),
        "Protection package will be added to your out-the-door price.",
        "Door guards get added to the quoted total.",
        "Tint is already installed and will be added to this price at signing.",
        "We’ll add the appearance package to the total.",
        "The dealer will add the $950 fee to your OTD.",
        "Dealer add-ons go on top of the quoted price.",
        "Protection package is on top of the total.",
        "It costs 1895 on top of the total shown.",
        "They'll be added to that total.",
        "The installed package gets added\nto this cash price.",
        "Tint will be added at signing.",
        "The GPS costs 1850 extra.",
        "The protection package is already installed. It is extra.",
        "That protection package costs extra.",
        "The all weather package gets added on top.",
        "The price above excludes the protection package.",
        "OTD doesn't include our dealer installed accessories.",
        "We add the dealer package to the quoted total.",
        "It just gets added to that figure.",
        "We’ll add another $1,850.00 to the quoted price.",
        "The locks aren’t optional. They cost 250 extra.",
        "Tint is already installed. It’ll cost extra at delivery.",
        "GPS is not optional and costs extra.",
        "The price above is before the required add-ons.",
    ],
)
def test_added_cost_requires_a_new_total_not_a_buyer_check(line, finance):
    source = BASE + "\n" + line
    if finance:
        source = source.replace(
            "No dealer financing or trade-in required.", "Requires dealer financing."
        )
    for typed in (False, True):
        result = row(source, typed=typed)
        assert result.rank is result.budget_remaining is result.finance_price is None
        assert not result.finance_review
        issue = next(i for i in result.issues if i.code == "partial_total")
        assert issue.topic == "added_charge"
        assert "added" in issue.detail and "required" in issue.request
        assert issue.excerpts and any(
            e and e in source and e in line for e in issue.excerpts
        )
        assert "1895" not in issue.request and "installed" not in issue.request


@pytest.mark.parametrize(
    "line",
    [
        "Protection package already included in the total.",
        "Protection package was already added to the total.",
        "Protection package will not be added to your price.",
        "No protection package will be added to the total.",
        "Protection package was removed. Nothing will be added to the total.",
        "We won't add the appearance package to the total.",
        "Protection package will only be added to the total if you choose it.",
        "Optional wheel locks get added to the total only if requested.",
        "Optional tint may be added to the total if you choose it.",
        "Dealer fee gets added to the selling price and is included in the total.",
        "We’ll add this quote to the price tracker.",
        "Nothing on top of the quoted price.",
        "The selling price excludes the protection package.",
        "No one gets added to the quote.",
        "Optional tint costs extra.",
        "The optional protection package will cost extra if requested.",
        "We can add the dealer package to the quoted total if requested.",
        "We won’t add another charge to the quoted price.",
        "Tint will be added at signing for free.",
        "The package is optional. It costs extra if selected.",
        "GPS will be added at no extra cost.",
        "GPS is already installed. It is included in the total.",
        "We won’t add anything to that figure.",
        "The appearance package does not cost extra.",
        "We love this color. It’s extra shiny.",
        "The sale price doesn't include our dealer installed accessories.",
        "The total includes the package. No extra charge on top of the total.",
    ],
)
def test_included_declined_and_opt_in_products_do_not_invalidate_a_quote(line):
    for typed in (False, True):
        result = row(BASE + "\n" + line, typed=typed)
        assert result.rank == 1 and result.budget_remaining == 1000


def test_opt_in_cannot_erase_a_separate_qualification():
    text = (
        BASE + "\nOptional wheel locks get added to the total only if requested.\n"
        "The protection package gets added to the total regardless."
    )
    result = row(text, typed=True)
    assert result.rank is None
    issue = next(i for i in result.issues if i.code == "partial_total")
    assert issue.excerpts == [
        "The protection package gets added to the total regardless."
    ]


def test_declined_amount_does_not_disappear_or_become_an_accusation():
    text = BASE + "\nWe won’t add another $1,850.00 to the quoted price."
    result = row(text, typed=True)
    assert result.rank is None
    assert not any(i.topic == "added_charge" for i in result.issues)
    assert any(i.code == "unassigned" and "1,850" in i.detail for i in result.issues)
