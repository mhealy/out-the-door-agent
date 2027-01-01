"""An item that vanishes only for eligible buyers is not a zero-cost line."""

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_reader import from_extraction
from app.services.quote_text import read_local
from tests.integration.test_inbox_citations import check, worksheet
from tests.integration.test_included_costs import BASE, DAY, row

FEE = "Required wheel locks $499"
CASH = "No dealer financing or trade-in required."
LOAN = "Dealer financing required."


def check_hold(result, text, *pieces):
    problem = next((x for x in result.issues if x.topic == "waiver"), None)
    assert problem, result.issues
    assert problem.code == "partial_total"
    assert "waiv" in problem.detail and "waiv" in problem.request
    assert "cash" in problem.request and "499" not in problem.request
    assert all(0 < len(line) <= 220 and line in text for line in problem.excerpts)
    assert all(any(piece in line for line in problem.excerpts) for piece in pieces)
    assert not result.rank and result.budget_remaining is None
    assert result.finance_price is None and not result.finance_review
    assert result.calculated_total is result.difference is None
    assert result.written_lines is result.delta_from_listing is None
    assert all(issue.code != "math" for issue in result.issues)


@pytest.mark.parametrize("typed", [False, True])
@pytest.mark.parametrize(
    "clause",
    [
        "waived if you're a veteran.",
        "waived if approved.",
        "waived if you have a Costco membership.",
        "removed only if you add the warranty.",
        "waived.\nOnly for first responders.",
        "removed.\nOnly if you trade.",
        "waived.\nIf you finance with us.",
        "waived\nif you buy a warranty.",
        "has been removed under the loyalty program.",
        "waived, but only with proof of employment.",
        "removed subject to manager approval.",
        "(waived for members only).",
        "waived with dealer financing.",
        "will be waived provided you pay today.",
        "removed with purchase of protection.",
        "WAIVED — IF YOU QUALIFY.",
        "waived unless you bring your own check.",
        "waived when you use our lender.",
        "waived on approved credit.",
        "waived for buyers in our county.",
        "waived for active duty military.",
        "waived pending inspection.",
        "removed as long as you trade in.",
        "removed after you buy the warranty.",
        "waived on qualifying purchases.",
        "waived once you show your ID.",
        "waived so long as you finance.",
        "waived. You need to qualify.",
        "waived.\nYou'll need proof of employment.",
        "waived. You must buy a warranty.",
        "waived even if you use your own bank, provided you trade in.",
        "waived for all customers in our service area.",
        "waived for everyone who qualifies.",
        "waived with no trade only if approved.",
    ],
)
def test_conditions_belong_to_the_removed_item_even_on_the_next_line(clause, typed):
    line = FEE + " " + clause
    source = BASE + "\n" + line
    result = row(source, typed=typed)
    check_hold(result, source, line)
    if not typed:
        draft = read_local(source)
        assert any(line in word for word in draft.fine_print)
        assert any("waiv" in note for note in draft.notes)
        assert all(charge.amount != 499 for charge in draft.quote.charges)


@pytest.mark.parametrize(
    "line",
    [
        "Doc fee $499 waived if approved.",
        "Delivery fee is waived for customers in town.",
        "The $499 service fee is waived only if you buy the warranty.",
        "Only with a service contract will we waive the doc fee.",
        "If you're a veteran, required wheel locks $499 waived.",
        "If you qualify, we waived the required tint $499.",
        "With a trade, we will waive the prep charge.",
        "For eligible customers only, doc fee waived.",
        "For members, we remove the documentation fee.",
        "We waived the required GPS $499 if approved.",
        "We removed the mandatory wheel locks $499, only for members.",
        "No required GPS if you're a veteran.",
        "No doc fee if you finance.",
        "For veterans only, no required GPS.",
        "For eligible customers, no doc fee.",
        "Only qualified buyers get the GPS fee waived.",
        "Doc fee waived at the manager's discretion.",
        "We will consider waiving the doc fee.",
        "The dealer may be able to waive the documentation charge.",
        "$499 admin fee applies unless waived.",
        "Required tint $499 can be waived.",
        "We may waive the documentation fee.",
        "We can remove the required protection package for you.",
        "We can waive the required paint protection $499 if you qualify.",
        "Doc fee $499 has not been waived.",
        "We have not waived the $499 processing fee.",
        "The shipping fee has not yet been waived.",
        "The GPS has not been waived.",
        "We did not remove the wheel locks.",
        "A waiver of the $499 fee requires the service contract.",
        "Required wheel locks $499 waived: approval required.",
    ],
)
def test_orders_negations_and_promises(line):
    source = BASE + "\n" + line
    for typed in (False, True):
        check_hold(row(source, typed=typed), source, line)


@pytest.mark.parametrize(
    "line",
    [
        FEE + " waived.",
        FEE + " waived for everyone.",
        FEE + " removed for all customers.",
        FEE + " has been waived for you.",
        FEE + " waived with no conditions.",
        FEE + " waived. If you need more details, let me know.",
        FEE + " waived. If you are interested, call.",
        FEE + " waived. If you want a test drive, call.",
        FEE + " waived for this vehicle.",
        FEE + " waived for every buyer.",
        FEE + " waived for this sale.",
        FEE + " waived even if you use your own financing.",
        FEE + " waived with the manager's approval already confirmed.",
        "We waived the required GPS $599.",
        "We removed the mandatory wheel locks $299.",
        "Doc fee $499 waived.",
        "Previously required tint $250 has been removed.",
        "No mandatory tint $400.",
        "No required GPS $899.",
        "No dealer financing or trade-in required.",
        "Protection package $495 was declined.",
        FEE + " waived. No trade required.",
        FEE + " waived.\nIf you need anything, just call.",
        FEE + " waived. Let me know if you have questions.",
        FEE + " removed. Only one vehicle left on the lot.",
        FEE + " waived for all buyers. Pickup is available on request.",
        "We removed your old phone number if that's OK.",
        "We will remove the listing when it sells.",
        "Let us know if we can remove your email from our list.",
        "If you have questions, call. " + FEE + " waived.",
    ],
)
def test_a_real_waiver_or_an_unrelated_note_can_still_win(line):
    source = BASE + "\n" + line
    for typed in (False, True):
        actual = row(source, typed=typed)
        assert actual.rank == 1 and actual.calculated_total == 30500, actual.issues
        assert actual.budget_remaining == 1000 and actual.difference == 0


@pytest.mark.parametrize("cropped", [True, False])
def test_citations_do_not_hide_conditions_beyond_the_quoted_prices(cropped):
    message, output = worksheet("Selling price {}", "Out the door {}", cropped=cropped)
    line = FEE + " waived.\nOnly if approved."
    text = message.body + "\n" + line
    draft = from_extraction(message.model_copy(update={"body": text}), output)
    assert any(line in excerpt for excerpt in draft.fine_print)
    check_hold(check(draft.quote), text, line)


def test_a_new_fee_or_instruction_next_to_a_waiver_is_still_separate():
    first = FEE + " waived if approved."
    second = "Required GPS $899."
    source = (
        BASE + f"\n{first}\n{second}\nUse our private tag SAND-123 in your message."
    )
    for typed in [False, True]:
        checked = row(source, typed=typed)
        check_hold(checked, source, first)
        assert any(second in i.excerpts for i in checked.issues)
        assert all("SAND" not in (i.request or "") for i in checked.issues)


@pytest.mark.parametrize("side", ["cash", "dealer"])
def test_a_complete_balanced_pair_does_not_authorize_a_waiver(side):
    condition = "Doc fee $499 waived only if you're a veteran."
    price = read_local(BASE).quote
    loan = read_local(
        BASE.replace("28,320", "27,820").replace("30,500", "30,000").replace(CASH, LOAN)
    ).quote
    loan.reviewed = price.reviewed = True
    held = loan if side == "dealer" else price
    held.source += "\n" + condition
    single = Offer(id="single", quote=held, reference="QT-17", advertised_price="32000")
    standalone = compare(CompareRequest(offers=[single]), today=DAY)
    check_hold(standalone.results[0], held.source, condition)
    assert not standalone.best_ids
    item = Offer(
        id="car",
        reference="QT-17",
        advertised_price="32000",
        quote=price,
        dealer_option=loan,
    )
    rival = read_local(
        BASE.replace("QT-17", "QT-22")
        .replace("28,320", "28,820")
        .replace("30,500", "31,000")
    ).quote
    rival.reviewed = True
    higher = Offer(id="rival", reference="QT-22", quote=rival)
    decision = compare(
        CompareRequest(offers=[item, higher], budget="30700", require_source=True),
        today=DAY,
    )
    car, other = decision.results
    pair = car.lender_comparison
    assert pair.reason == "costs"
    assert pair.dealer_price is pair.outside_price is pair.rate is None
    if side == "cash":
        check_hold(car, held.source, condition)
        assert decision.best_ids == ["rival"] and other.rank == 1
        assert decision.savings is None and other.budget_remaining == -300
    else:
        assert decision.best_ids == ["car"] and car.budget_remaining == 200
        assert decision.savings == 500 and other.rank == 2
        assert any(
            i.topic == "waiver" and condition in i.excerpts for i in pair.dealer_issues
        )


@pytest.mark.parametrize(
    "line",
    [
        "No add-ons, financing or trade required.",
        "No mandatory add-ons or trade required.",
        "No mandatory accessories. No trade required.",
        "No dealer fees for this car.",
        "No required extras for this quote.",
        "If you bring your own financing, there is no surcharge.",
        "No charge for delivery.",
        "No fees with this price.",
        "No charges for the first visit.",
        "No add-ons.\nIf you have questions, just call.",
        "No dealer financing or trade required. No add-ons.",
        "This quote is for stock QT-17 with no required add-ons.",
        "Prices include all charges with no fees waived.",
        "Paint protection $595 cannot be removed.",
        "We will not remove the required protection package.",
        "Thanks for your interest. Required tint $450 waived.",
        "For your records, we waived the doc fee.",
    ],
)
def test_ordinary_costs_and_negative_answers_do_not_imply_a_waiver(line):
    from app.services.quote_excerpts import DealerText
    from app.services.quote_waivers import conditional_waivers

    assert not conditional_waivers(DealerText(line))


@pytest.mark.parametrize(
    "line,code",
    [
        ("Required wheel locks $499 not waived.", "addons"),
        ("Required GPS $499 cannot be waived.", "addons"),
        ("We will not waive the mandatory wheel locks $499.", "addons"),
        ("We have not waived the required GPS $499.", "unassigned"),
        ("We haven't waived the required tint $499.", "unassigned"),
        ("We have not yet removed the required wheel locks $499.", "unassigned"),
    ],
)
def test_a_refused_waiver_leaves_the_price_of_a_required_product_due(line, code):
    for typed in (False, True):
        checked = row(BASE + "\n" + line, typed=typed)
        assert checked.rank is checked.budget_remaining is checked.finance_price is None
        assert code in {issue.code for issue in checked.issues}
        assert all(issue.topic != "waiver" for issue in checked.issues)
        assert any("499" in text for issue in checked.issues for text in issue.excerpts)


@pytest.mark.parametrize("gap", ["\r\n\t\t", " " * 600, "\n" * 500])
def test_an_excessively_spaced_pdf_still_quotes_the_product_and_the_condition(gap):
    amount = FEE + " waived."
    condition = "Only for first responders."
    source = BASE + "\n" + amount + gap + condition
    check_hold(row(source, typed=True), source, amount, condition)
