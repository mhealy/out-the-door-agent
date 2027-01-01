"""A reviewed worksheet can balance even when a footer reverses the decision."""

from datetime import date

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

BASE = (
    "Selling price $28,000. Doc fee $250. Tax, title and registration $1,850. "
    "No required add-ons. No trade or financing required. OTD $30,100."
)
CREDIT = BASE.replace("$28,000.", "$29,000. Additional dealer discount $1,000.")


def decision(start: str, footer: str):
    quote = read_local(start).quote
    quote.source = start + "\n" + footer
    # Saved worksheet or short model citation overlooked the last line.
    quote.reviewed = True
    other = read_local(
        BASE.replace("28,000", "28,500").replace("30,100", "30,600")
    ).quote
    other.reviewed = True
    return compare(
        CompareRequest(
            offers=[Offer(id="a", quote=quote), Offer(id="b", quote=other)],
            budget="31000",
        ),
        today=date(2026, 12, 27),
    )


def withheld(start: str, footer: str, code: str):
    result = decision(start, footer)
    first, second = result.results
    assert first.rank is first.budget_remaining is first.finance_price is None
    assert second.rank == 1 and result.best_ids == ["b"] and result.savings is None
    issue = next(i for i in first.issues if i.code == code)
    assert issue.request and "$" not in issue.request
    assert issue.excerpts and all(e in start + "\n" + footer for e in issue.excerpts)
    assert any(e in footer or footer in e for e in issue.excerpts)
    return first


@pytest.mark.parametrize(
    "footer",
    [
        "Discount is not available to cash buyers.",
        "Discount pending manager approval.",
        "Discount requires current GM lease.",
        "Discount is contingent on an active Costco membership.",
        "This discount applies only to returning customers.",
        "Dealer credit requires proof of membership.",
        "Discount valid for finance customers only.",
        "Discount is subject to manager approval.",
        "These savings require dealer approval.",
        "Discount doesn't apply if paying cash.",
        "Proof of current ownership is needed for the discount.",
        "Proof of current registration required to get that discount.",
        "This includes a returning customer discount. You’ll need to show an active account.",
        "The above credit is available exclusively to members of our partner credit union.",
        "To qualify for this discount you must be trading in a vehicle.",
        "To get the discount you need to finance at least 75% through our bank.",
        "The $1,000 discount would be lost if you pay by cash.",
        "Price assumes this discount will be approved.",
        "Discount can’t be combined with 0% interest.",
        "I’ve applied the savings, subject to verification.",
        "Dealer discount: must hold an active lease.",
        "Discount for recent grads only.",
        "Discount for active duty personnel, proof required.",
        "That discount is for our commercial customers only.",
        "Discount is provisional until lender verification.",
        "If you don’t qualify for the discount, the full selling price applies.",
        "To receive the discount, you must show your Costco card.",
        "Full price applies if you choose to pay cash.",
        "Paying with cash forfeits this discount.",
        "Only financing customers receive the discount.",
        "This credit is excluded on cash sales.",
        "Above total reflects a tentative discount, pending verification.",
        "Your application for the credit was denied.",
        "Discount amount subject to approval.",
        "This credit isn’t approved yet.",
        "Dealer discount for financing customers. Cash sales at list price.",
        "Cash buyers lose this rebate.",
        "You forfeit the savings when paying cash.",
    ],
)
def test_do_not_auto_apply_disputed_discounts_even_after_review(footer):
    result = withheld(CREDIT, footer, "credit")
    assert result.calculated_total is result.difference is None
    draft = read_local(CREDIT + "\n" + footer)
    assert not any(c.kind == "credit" for c in draft.quote.charges)
    assert not any("subtracts it" in text for text in draft.notes)
    assert any("discount" in text.lower() for text in draft.notes)
    assert draft.quote.terms != "cash" and draft.fine_print
    assert {k for k in draft.evidence if k.startswith("charges.")} == {
        "charges.0",
        "charges.1",
    }


@pytest.mark.parametrize(
    "footer",
    [
        "An additional 5% applies to cash deals.",
        "Add 5% if paying cash.",
        "Add $950 for a cash purchase.",
        "5% surcharge for cash purchases.",
        "Add 2.5% if you use your own bank.",
        "Cash transactions carry a 3% processing fee.",
        "Must have a Costco membership.",
        "Offer available to residents of Texas only.",
        "Price applies to California residents only.",
        "A current lease is required.",
        "Only available to lease return customers.",
        "Lease price only. No cash purchase allowed.",
        "For lease only.",
        "Cash buyers are not eligible for this price.",
        "No cash sales.",
        "Price shown for current or retired GM employees.",
        "You must be a first-time buyer to qualify.",
        "Proof of graduation required.",
        "This is for employees only.",
        "Must show proof of an active Ford lease to receive this pricing.",
        "Returning owners with a valid registration qualify for this price.",
        "This assumes your vehicle meets our minimum age and mileage requirements.",
        "Price quoted presumes proof of college enrollment.",
        "The coupon code must be presented at signing.",
        "The OTD above is subject to a 3% cash processing fee.",
        "A 3% processing fee applies to cash buyers.",
        "If you pay cash, you lose the discount.",
    ],
)
def test_restricted_price_does_not_become_a_cash_or_financing_baseline(footer):
    row = withheld(BASE, footer, "conditional")
    assert row.restrictions
    draft = read_local(BASE + "\n" + footer)
    assert draft.restrictions and draft.fine_print


@pytest.mark.parametrize(
    "footer",
    [
        "The quote uses our own registration ZIP, so YOUR county tax will be collected separately.",
        "Total doesn't include state tax.",
        "Total doesn’t include state tax.",
        "State sales tax will be due at the DMV.",
        "You still owe your registration fee at the state office.",
        "Please note: Tax, title and registration are not included.",
        "Note: license plates are extra.",
        "Dealer pack is 850.00 extra.",
        "Mandatory dealer prep 795 extra at delivery.",
        "Requires subscription to our maintenance club at $45/month for 36 months.",
        "A 36-month service subscription is mandatory.",
        "Must join our protection club at $19.99/mo to buy the car.",
        "Requires a monthly maintenance plan.",
    ],
)
def test_payments_outside_the_written_total(footer):
    withheld(BASE, footer, "partial_total")
    draft = read_local(BASE + "\n" + footer)
    assert draft.fine_print and draft.notes


@pytest.mark.parametrize(
    "footer",
    [
        "Same price if you finance through your own bank.",
        "You may finance through your own credit union or pay cash.",
        "No additional 5% applies to cash deals.",
        "No credit approval required.",
        "Cash purchase allowed.",
        "No current lease is required.",
        "No Costco membership required.",
        "Residents of Texas and Oklahoma are welcome.",
        "Optional subscription to our club at $45/month.",
        "No subscription required.",
        "No need to join our club.",
        "You do not owe additional registration fees.",
        "Selling price doesn't include sales tax. Tax is included in OTD.",
        "All tax is included at 5%.",
        "Discount is available to cash buyers.",
        "Discount approved by our manager.",
        "This discount requires no membership.",
        "APR 5% for 60 months. Same price for cash.",
        "Advertised price $28,000, MSRP $29,200.",
        "Discount applies to all buyers. No proof needed.",
        "No minimum financing or trade-in required.",
        "Your discount is already approved. No verification required.",
        "You won't lose this discount for paying cash.",
        "Discount is for all customers, including cash buyers.",
        "No proof of ownership needed for the discount.",
        "We accept cash. Our finance team can provide a separate example.",
        "No fee for using your own lender.",
        "No cash processing fee. Taxes included.",
    ],
)
def test_benign_terms_and_unconditional_discounts_remain_usable(footer):
    report = decision(CREDIT, footer)
    assert report.results[0].rank == 1 and report.savings == 500
    draft = read_local(CREDIT + "\n" + footer)
    assert draft.quote.terms == "cash"
    assert sum(c.kind == "credit" for c in draft.quote.charges) == 1


FINANCE = BASE.replace(
    "No trade or financing required.", "No trade required. Dealer financing required."
)


@pytest.mark.parametrize(
    "footer",
    [
        "Minimum amount financed $25,000.",
        "Must finance at least 80% of OTD for this price.",
        "Must finance at 9.9% APR for 72 months.",
        "Must finance $15,000.",
        "Minimum loan of $20,000.",
        "Minimum of 6 payments before payoff.",
        "Minimum term 60 months.",
        "Minimum down payment $4,500.",
        "Must keep the loan for at least six months.",
        "Finance for at least 6 months to qualify.",
        "Dealer financing required at 8.25% APR.",
        "Maximum down payment is $6,000.",
        "Early payoff penalty applies.",
        "A prepayment penalty applies.",
        "Amount financed $25,000 minimum.",
        "Amount financed: $25,000 min.",
        "At least 80% of the purchase price must be financed.",
        "At least 80% financed through Dealer Finance.",
        "No less than 80% of the purchase price may be financed.",
        "80% minimum to be financed.",
        "Maximum of 15% down.",
        "No more than 10% down.",
        "Requires 72 months at 8.99% APR.",
        "Valid only at 9.99% APR for 72 months.",
        "Price valid at 8.99% APR x 72 months only.",
        "Offer based on 9.99% APR over 72 months.",
        "Financed price assumes 84 months.",
        "Dealer finance discount cannot be combined with the promotional APR.",
        "Six payments must be made to keep this price.",
        "Customer must make at least six scheduled payments.",
        "No payoff within 90 days.",
        "Early payoff requires repayment of the discount.",
        "First 6 payments must clear before you can refinance.",
        "Can only be paid in full after 90 days.",
        "Price shown for FICO 740 or better.",
        "This is restricted to Tier 1+ credit.",
        "Only available to those approved for Tier 1 at our bank.",
        "Additional origination fee equal to 1.5% of the amount financed.",
        "Loan processing surcharge of 2% payable directly to lender.",
    ],
)
def test_specific_finance_commitments_are_not_unrestricted_inputs(footer):
    row = withheld(FINANCE, footer, "finance_terms")
    assert "finance" in row.restrictions
    assert read_local(FINANCE + "\n" + footer).fine_print


@pytest.mark.parametrize(
    "footer",
    [
        "No minimum amount financed.",
        "No early payoff penalty.",
        "No prepayment penalties.",
        "No minimum down payment.",
        "No loan origination fee, no minimum amount financed and no prepayment penalty.",
        "Your credit union preapproval has no effect on the price.",
        "There is no required APR.",
        "No restrictions on early payoff.",
        "Prepayment penalty waived.",
        "No loan processing surcharge.",
        "No trade-in required.",
    ],
)
def test_no_extra_finance_commitment(footer):
    row = decision(FINANCE, footer).results[0]
    assert row.finance_price == 30100 and row.rank is None


@pytest.mark.parametrize(
    "clause",
    [
        "At least 80% of the purchase price must be financed.",
        "Valid only at 9.99% APR for 72 months.",
        "You must make at least six scheduled payments.",
        "Offer valid with FICO 740 or higher.",
    ],
)
def test_unambiguous_loan_conditions_cannot_be_hidden_by_a_cash_claim(clause):
    row = decision(BASE, clause).results[0]
    assert row.rank is row.budget_remaining is row.finance_price is None
    assert any(clause in item.excerpts for item in row.issues)


def test_manually_identified_financing_quote_rechecks_restrictions_in_evidence():
    quote = read_local(BASE).quote
    quote.source = (
        BASE.replace("No trade or financing required.", "")
        + " Amount financed $18,000 minimum."
    )
    quote.reviewed = True
    quote.terms = "finance"
    row = compare(
        CompareRequest(offers=[Offer(id="q", quote=quote)]), today=date(2026, 12, 27)
    ).results[0]
    assert row.rank is row.finance_price is None
    assert any(i.code == "finance_terms" for i in row.issues)


@pytest.mark.parametrize(
    ("text", "can_review"),
    [
        (FINANCE, True),
        (BASE, False),
        (FINANCE + " Cash buyers pay a 3% surcharge.", False),
        (FINANCE + " County tax will be collected separately.", False),
        (FINANCE + " Minimum amount financed $25,000.", False),
        (FINANCE + " Must also trade in a car.", False),
        (FINANCE.replace("$30,100", "$30,100.01"), False),
        (FINANCE + " Valid through 2025-12-31.", False),
    ],
)
def test_order_review_is_available_only_for_a_simple_financing_condition(
    text, can_review
):
    quote = read_local(text).quote
    assert not quote.reviewed
    for reviewed in (False, True):
        quote.reviewed = reviewed
        row = compare(
            CompareRequest(offers=[Offer(id="f", quote=quote)]),
            today=date(2026, 12, 28),
        ).results[0]
        assert row.finance_review is (can_review and not reviewed)
        assert (row.finance_price is not None) is (can_review and reviewed)
        if text != BASE:
            assert row.rank is row.budget_remaining is None


def test_possible_revision_cancels_even_a_provisional_financing_review():
    offers = [Offer(id=name, quote=read_local(FINANCE).quote) for name in ("a", "b")]
    rows = compare(
        CompareRequest(offers=offers, possible_revisions=["a", "b"]),
        today=date(2026, 12, 28),
    ).results
    for row in rows:
        assert row.status == "mismatch"
        assert not row.finance_review
        assert row.finance_price is row.rank is None


@pytest.mark.parametrize(
    ("footer", "restriction"),
    [
        ("Cash buyers pay a 3% surcharge.", "finance"),
        ("Cash purchasers will pay an additional $450 processing fee.", "finance"),
        ("Cash customers pay $250 more.", "finance"),
        ("Cash buyers must pay a fee of $395.", "finance"),
        ("You must also trade in a vehicle.", "trade"),
        ("Buyer must also have a qualifying trade.", "trade"),
        ("Requires you to trade in your current car.", "trade"),
    ],
)
def test_an_additional_requirement_overrides_an_earlier_denial(footer, restriction):
    first = withheld(BASE, footer, "conditional")
    assert restriction in first.restrictions


@pytest.mark.parametrize(
    "footer",
    [
        "Cash purchasers will pay no extra fee.",
        "Cash buyers pay the same price.",
        "Cash customers do not pay a 3% surcharge.",
        "No need to trade in a car.",
        "Cash buyers pay $30,100 out the door.",
    ],
)
def test_same_terms_and_negated_fees_are_not_new_restrictions(footer):
    row = decision(BASE, footer).results[0]
    assert not row.restrictions
    assert row.rank == 1


@pytest.mark.parametrize(
    "footer",
    [
        "The selling price is net of the $1,500 deposit.",
        "The dealer has already netted your down payment from the price.",
        "Your cash down has already been netted out of that amount.",
        "We've taken your $500 deposit off the vehicle price.",
        "We took your deposit of $500 out before printing this quote.",
        "Your down payment was subtracted from the out-the-door number.",
        "Dealer price after subtracting your cash down.",
        "The deposit is already reflected in that total.",
        "We've netted the trade allowance out of this quote.",
        "We haven't applied your deposit yet. We did deduct your cash down.",
        "The loan is separate, but we did subtract your deposit.",
        "We didn't subtract the trade. We netted out your deposit instead.",
        "We have not yet deducted the deposit, but the advertised price already credits your cash down.",
    ],
)
def test_netted_contribution_prevents_a_second_deduction(footer):
    for source in (BASE, FINANCE):
        row = withheld(source, footer, "partial_total")
        assert not row.finance_review
        assert read_local(source + "\n" + footer).fine_print


@pytest.mark.parametrize(
    "footer",
    [
        "We have not yet subtracted your $500 deposit.",
        "We haven’t deducted your refundable deposit from the vehicle price.",
        "We didn't subtract your $1,500 cash down.",
        "Your deposit hasn't been netted out of this price.",
        "We have not applied your down payment to this worksheet.",
        "We never deducted the trade allowance.",
        "We have not credited your deposit toward the selling price.",
        "The separate loan balance is after your down payment.",
        "The total is before your cash down.",
        "A deposit will be credited to the balance at delivery.",
    ],
)
def test_undiscounted_price_is_usable_before_a_buyer_contribution(footer):
    cash = decision(BASE, footer).results[0]
    assert cash.rank == 1, cash.issues
    finance = decision(FINANCE, footer).results[0]
    assert finance.finance_price == 30100, finance.issues


@pytest.mark.parametrize(
    ("footer", "topic", "keyword"),
    [
        ("The OTD is only a ballpark pending confirmation of tax.", "tax", "tax"),
        ("This is an estimate until I get your ZIP.", "tax", "tax"),
        ("We haven't included your local sales tax in the total yet.", "tax", "tax"),
        ("I have not yet added the county excise tax.", "tax", "tax"),
        ("City sales tax isn't part of that figure.", "tax", "tax"),
        (
            "Selling price doesn't include tax. We haven't added county tax to the total.",
            "tax",
            "tax",
        ),
        ("This out-the-door price doesn't include local tax.", "tax", "tax"),
        ("Freight is not included in these figures.", "delivery", "freight"),
        (
            "We didn't include the destination fee in that number.",
            "delivery",
            "freight",
        ),
        (
            "The safety inspection will be billed separately.",
            "inspection",
            "inspection",
        ),
        ("The emissions test is extra.", "inspection", "inspection"),
        ("Smog check isn't in the quoted total.", "inspection", "inspection"),
        (
            "We already netted the refundable deposit out.",
            "deposit_basis",
            "before any deposit",
        ),
        ("You've got our members’ price.", "membership", "membership"),
        ("The member-only pricing applies here.", "membership", "membership"),
        ("Please show your membership card to qualify.", "membership", "membership"),
        ("That figure includes your private offer.", "private_offer", "code"),
        ("Your targeted offer has been applied.", "private_offer", "code"),
        ("Price requires a valid offer code.", "private_offer", "code"),
        ("We already used your personal offer code.", "private_offer", "code"),
    ],
)
def test_a_held_price_gives_the_buyer_a_specific_question(footer, topic, keyword):
    for basis in (BASE, FINANCE):
        reason = (
            "conditional"
            if topic in {"membership", "private_offer"}
            else "partial_total"
        )
        first = withheld(basis, footer, reason)
        question = next(i for i in first.issues if i.code == reason)
        assert question.topic == topic
        assert keyword in question.request.lower()
        assert footer not in question.request
        assert not first.finance_review


@pytest.mark.parametrize(
    "footer",
    [
        "No special offer code needed.",
        "No matching offer code is required.",
        "No private offer is included.",
        "Price does not require a valid offer code.",
        "No membership card is required to qualify.",
        "We haven’t applied any private offer.",
        "Sticker price doesn't include state taxes. Tax is in the total.",
        "The car price doesn't include fees. They are in the total.",
        "We didn't apply your private offer. You can use it later.",
        "There’s no need for a membership card here.",
        "The $600 employee incentive isn't included in this quote.",
        "You can ask about a military rebate. It would be extra savings.",
        "The loyalty discount is not part of this price.",
        "The member discount isn't in this price.",
        "The inspection fee is already in these figures.",
        "No emissions test required.",
        "An optional inspection is billed separately.",
        "We included the mandatory inspection and freight.",
        "Freight isn’t in the selling price. It’s in the total.",
        "We haven't added optional delivery to the quote.",
        "We didn't include the optional inspection.",
        "We have already added all county taxes.",
        "The trade estimate is a ballpark until you come in.",
        "Your loan payment is a ballpark based on your credit.",
        "This is not a ballpark. It’s final.",
        "No minimum amount to finance.",
        "There is no minimum loan amount.",
    ],
)
def test_unrelated_estimates_and_excluded_benefits_are_not_conditions(footer):
    cash = decision(BASE, footer).results[0]
    assert cash.rank == 1, cash.issues
    finance = decision(FINANCE, footer).results[0]
    assert finance.finance_price == 30100, finance.issues


@pytest.mark.parametrize(
    "footer",
    [
        "No offer code needed. We already used your private offer.",
        "Your private offer isn't included, but the price assumes a valid loyalty discount.",
        "No private offer code required. This is our members' price.",
        "A military rebate isn't included in this price. Your employee pricing is.",
        "A military rebate isn't included in this price unless you qualify. This number includes a loyalty rebate.",
        "The discount isn't in the original ad. It is a military rebate.",
    ],
)
def test_disclaiming_one_benefit_does_not_disclaim_another(footer):
    assert "other" in withheld(BASE, footer, "conditional").restrictions


@pytest.mark.parametrize(
    "footer",
    [
        "Minimum amount to finance is $15,000.",
        "Minimum amount to be financed is $15,000.",
        "You must finance a minimum of $10,000.",
    ],
)
def test_mandatory_borrowing_is_a_price_condition_even_with_an_earlier_denial(footer):
    for basis in (BASE, FINANCE):
        first = withheld(basis, footer, "finance_terms")
        assert "finance" in first.restrictions


@pytest.mark.parametrize(
    "removed",
    [
        "We took our online coupon off the table.",
        "The coupon is no longer available.",
        "Our coupon expired.",
        "That coupon has been withdrawn.",
    ],
)
@pytest.mark.parametrize(
    "assurance",
    [
        "Anyone can buy at this figure, even without the coupon.",
        "Anyone can buy at this price without a coupon.",
        "All buyers get this price without the coupon.",
        "This price still applies without the coupon.",
    ],
)
def test_an_explicitly_unnecessary_coupon_does_not_change_the_price(removed, assurance):
    text = removed + " " + assurance
    result = decision(BASE, text)
    assert result.best_ids == ["a"] and result.savings == 500
    draft = read_local(BASE + "\n" + text)
    assert draft.quote.terms == "cash" and not draft.restrictions


@pytest.mark.parametrize(
    "comment",
    [
        "The coupon is no longer available.",
        "The coupon expired. You can buy without it.",
        "We took our coupon off the table. Anyone can still buy a car without a coupon.",
        "Our coupon expired. Anyone can buy at the list price without the coupon.",
        "Our coupon expired. Anyone can buy at this price with the coupon.",
        "Our coupon expired. Anyone can buy at this price without the coupon if they bring $500.",
        "Our coupon expired. Anyone can buy at this price without the coupon, but only today.",
        "Our coupon expired. Anyone can buy at this price without the coupon?",
        "Our coupon expired. Can anyone buy at this price without the coupon?",
        "This price assumes a coupon. Our coupon expired. Anyone can buy at this price without a coupon.",
        "Your $500 coupon expired. Anyone can buy at this price without a coupon.",
        "The internet discount expired. Anyone can buy at this price without the coupon.",
        "The coupon code must be presented at signing. Our coupon expired. This price still applies without the coupon.",
        "The coupon expired. This price still applies without the coupon. A second discount is pending.",
    ],
)
def test_a_lost_or_required_benefit_must_still_be_clarified(comment):
    withheld(BASE, comment, "conditional")


def test_declining_the_coupon_does_not_waive_separate_financing_terms():
    assurance = "Our coupon expired. This price still applies without the coupon."
    required = "You must finance with us. " + assurance
    for start, comment in [(FINANCE, assurance), (BASE, required)]:
        report = decision(start, comment)
        candidate = report.results[0]
        assert report.best_ids == ["b"]
        assert candidate.rank is candidate.budget_remaining is None
        assert candidate.finance_price == 30100
        assert candidate.restrictions == ["finance"]
    # Conflicting instructions in separate messages still need clarification.
    withheld(BASE, "\n" + required, "conditional")


def test_a_benefit_already_in_the_calculation_needs_fresh_confirmation():
    withheld(
        CREDIT,
        "Our coupon expired. This price still applies without the coupon.",
        "conditional",
    )


@pytest.mark.parametrize(
    "clause",
    [
        "Membership required for this price.",
        "Club membership is required.",
        "Active membership required to qualify.",
        "A Costco membership is mandatory.",
        "Membership needed.",
        "Membership ID needed for the price above.",
        "Member card is required.",
        "You have to be a member to get this price.",
        "You must be a member to qualify.",
        "You need to be a member for this price.",
        "Members only.",
        "No loyalty discounts. Membership required.",
    ],
)
def test_membership_requirement_cannot_hide_behind_an_empty_rebate(clause):
    for extra in [clause, "Rebate 0.00\n" + clause]:
        for base in [BASE, FINANCE]:
            r = withheld(base, extra, "conditional")
            question = next(i for i in r.issues if i.code == "conditional")
            assert question.topic == "membership"
            assert "membership" in question.request
            assert any(clause.split(". ")[-1] in e for e in question.excerpts)


@pytest.mark.parametrize(
    "clause",
    [
        "No membership required for this price.",
        "No Costco membership required.",
        "No active membership is needed.",
        "No club membership required.",
        "No membership ID required.",
        "A membership is not required.",
        "A membership card is not needed.",
        "You don't have to be a member to get this price.",
        "You do not need to be a member.",
        "Not for members only.",
        "Join our club if you like.",
    ],
)
def test_a_clear_denial_or_invitation_is_not_a_membership_requirement(clause):
    assert decision(BASE, clause).results[0].rank == 1
