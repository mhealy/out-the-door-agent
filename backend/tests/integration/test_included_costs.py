"""Keep supporting numbers separate from the cost a seller actually quotes."""

from datetime import date
from decimal import Decimal

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local

DAY = date(2026, 12, 31)
BASE = """Stock QT-17. Registration ZIP 85004.
Selling price $28,320
Doc fee $225
Sales tax $1,770
Title and registration $185
Out the door $30,500
No required add-ons. No dealer financing or trade-in required."""


def row(source, *, typed=False, total="30500"):
    quote = read_local(BASE if typed else source).quote
    quote.source = source
    quote.reviewed = True
    if typed:
        quote.claimed_otd = Decimal(total)
    request = CompareRequest(
        offers=[Offer(id="qt", reference="QT-17", quote=quote)],
        budget="31500",
        require_source=True,
    )
    return compare(
        CompareRequest.model_validate_json(request.model_dump_json()), today=DAY
    ).results[0]


def checked_pair(text):
    higher = text.replace("$30,500", "$31,000")
    for typed in [False, True]:
        correct = row(text, typed=typed)
        assert correct.rank == 1 and correct.calculated_total == 30500
        assert correct.difference == 0 and correct.budget_remaining == 1000
        wrong = row(higher, typed=typed, total="31000")
        assert wrong.rank is wrong.budget_remaining is None
        assert wrong.difference == -500
        assert any(
            i.code == "math" and "$500.00 difference" in i.detail for i in wrong.issues
        )


def note(line):
    return BASE.replace("\nNo required", "\n" + line + "\nNo required")


@pytest.mark.parametrize(
    "line",
    [
        "Window tint is optional, $299, not included.",
        "Window tint is optional, $299.00, not included in the total.",
        "Wheel locks are optional, $299, not included in the price.",
        "Optional tint, $299, excluded from the OTD.",
        "Paint protection is removable, $299 (not included).",
        "Tint is optional, $299, excluded.",
    ],
)
def test_an_explicitly_excluded_option_is_preserved_outside_the_sum(line):
    source = note(line)
    draft = read_local(source)
    item = draft.quote.charges[-1]
    assert (item.kind, item.amount) == ("optional", 299)
    assert draft.evidence["charges.3"] == line.rstrip(".")
    assert row(source).subtotals.optional == 299
    checked_pair(source)


@pytest.mark.parametrize(
    "line",
    [
        "Optional tint $299 included in total.",
        "Optional tint $299, included.",
        "Optional tint, $299, included.",
        "Window tint is optional, $299, included in the OTD.",
        "Window tint is optional, $299, in the total.",
        "Window tint is optional, $299 (already included).",
        "Wheel locks $299 optional, already included in this quote.",
        "$299 optional tint, included in the out-the-door price.",
        "Optional tint $299 added to your total.",
        "Optional tint $299 is included in the selling price.",
        "Optional tint $299 is in the quote.",
        "Optional tint $299 is included in this selling price.",
        "Optional tint $299 included, but we can remove it.",
        "Optional tint $299 included in the price before tax.",
        "Tint is optional $299 included in the OTD if you want it.",
        "Optional tint $299 included if requested.",
        "Optional tint $299 is already included in your price as shown.",
        "Optional tint $299 is part of the total.",
        "Optional tint $299 is rolled into your total.",
        "Optional tint $299, built into the price.",
    ],
)
def test_an_option_in_the_total_needs_its_own_confirmation_even_if_the_numbers_fit(
    line,
):
    for source in [note(line), note(line).replace("30,500", "30,799")]:
        for typed in [True, False]:
            result = row(
                source, typed=typed, total="30799" if "30,799" in source else "30500"
            )
            assert result.rank is result.difference is result.budget_remaining is None
            finding = next(i for i in result.issues if i.code == "optional_total")
            assert line.rstrip(".") in finding.excerpts[0]
            assert (
                finding.topic == "optional_products"
                and "without optional" in finding.request
            )


@pytest.mark.parametrize(
    "line",
    [
        "Optional tint $299 excluded from price but included in the total.",
        "Optional tint $299 not included, actually mandatory.",
        "Optional tint $299, not included unless you finance.",
        "Optional tint $299 not included, added at delivery.",
        "Optional tint $299 not included in this subtotal, required on purchase.",
        "Optional tint $299 not included, but required.",
        "Window tint, $299, not included.",
        "Window tint is not optional, $299.",
        "Tint is mandatory, $299, not included.",
        "Tint is optional, $299, not included in selling price but added to total.",
        "Tint is optional, $299, not included unless required for this price.",
        "Tint is optional, $299 mandatory GPS.",
        "Tint is optional, $299 dealer fee.",
        "Optional tint, $299 GPS.",
        "Window tint is optional, $299, mandatory on this car.",
        "Tint is optional, $299, not included. However, the GPS charge of $299 is required.",
        "Optional tint, $299, not included. Wheel locks $199 required.",
        "Window tint is optional, $299, not included. We will only sell with tint.",
        "Window tint is optional, $299, not included. Tint is required to get this price.",
        "Window tint is optional, $299, not included. Price subject to final approval.",
    ],
)
def test_a_comma_cannot_assign_a_missing_charge_to_a_neighbor_or_hide_a_condition(line):
    for typed in [True, False]:
        result = row(note(line), typed=typed)
        assert result.rank is result.budget_remaining is None


@pytest.mark.parametrize(
    "line",
    [
        "Optional tint $299. All taxes included.",
        "Optional tint $299 included at no cost.",
        "Optional tint $299. Tax is included in the total.",
        "Window tint is optional at $299.",
        "Optional tint $299 included free.",
        "Optional tint $299 included at no charge.",
        "Optional tint $299. No other fees.",
        "Optional tint $299. Delivery included.",
    ],
)
def test_a_new_clause_or_a_free_offer_does_not_change_the_total(line):
    checked_pair(note(line))


@pytest.mark.parametrize(
    "clause",
    [
        "We will only sell with tint.",
        "We only sell it with the window tint.",
        "I can only sell this car with tint.",
        "We'll only sell the vehicle with window tint.",
        "We won't sell the car without the window tint.",
        "We won't sell it without tint.",
        "We cannot sell it without the window tint.",
        "I can't sell this car without tint.",
        "This price is only available with window tint.",
        "Tint is mandatory.",
        "You must purchase tint.",
    ],
)
def test_the_offer_requires_a_product_elsewhere_described_as_optional(clause):
    source = note("Window tint is optional, $299, not included. " + clause)
    for typed in [True, False]:
        result = row(source, typed=typed)
        assert result.rank is result.budget_remaining is None
        assert any(
            i.code == "addons" and any("tint" in e.casefold() for e in i.excerpts)
            for i in result.issues
        )


@pytest.mark.parametrize(
    "clause",
    [
        "We will sell with or without tint.",
        "We can sell the car with tint.",
        "I can also sell this car without window tint.",
        "We'll sell the car without tint.",
        "We won't sell the vehicle with tint.",
        "We do not require tint.",
        "We cannot sell tint without the installation kit.",
        "We only sell our trucks with tint.",
        "The prior car was only sold with tint.",
    ],
)
def test_a_clearly_optional_option_remains_separate_from_a_different_offer(clause):
    checked_pair(note("Window tint is optional, $299, not included. " + clause))


def sale(suffix):
    return BASE.replace("Selling price $28,320", "Selling price $28,320" + suffix)


def title(suffix):
    return BASE.replace(
        "Title and registration $185", "Title and registration $185" + suffix
    )


@pytest.mark.parametrize(
    "text,field,parts",
    [
        (
            sale("\nIncludes $1,495 destination"),
            "selling_price",
            "Includes $1,495 destination",
        ),
        (
            sale("\nIncludes $1,495 destination charge."),
            "selling_price",
            "$1,495 destination charge",
        ),
        (
            sale(" (includes $1,595 destination)"),
            "selling_price",
            "(includes $1,595 destination)",
        ),
        (
            sale(" (includes $1,095.00 freight)"),
            "selling_price",
            "(includes $1,095.00 freight)",
        ),
        (
            sale(", including $1,095.00 destination and handling."),
            "selling_price",
            "$1,095.00 destination and handling",
        ),
        (
            sale(" (including $1,495 freight charge)"),
            "selling_price",
            "$1,495 freight charge",
        ),
        (title(" (includes $5 tire fee)"), "charges.2", "(includes $5 tire fee)"),
        (title(" (includes $5.50 title fee)"), "charges.2", "$5.50 title fee"),
        (title(" (including $5.50 plate fee)"), "charges.2", "$5.50 plate fee"),
    ],
)
def test_an_attached_component_keeps_one_citation_and_one_parent_amount(
    text, field, parts
):
    draft = read_local(text)
    assert draft.quote.selling_price == 28320 and draft.quote.claimed_otd == 30500
    assert [c.amount for c in draft.quote.charges] == [225, 1770, 185]
    assert parts in draft.evidence[field] and draft.evidence[field] in text
    checked_pair(text)


@pytest.mark.parametrize(
    "text",
    [
        sale(" (includes $1,495 destination)\nDestination $1,495"),
        sale("\nIncludes $1,495 destination\nDestination fee $1,495"),
        sale(" (includes $1,495 freight)\nFreight $1,496"),
        sale("\nIncludes $1,495 destination\nFreight $1,495"),
        title(" (includes $5 tire fee)\nTire fee $5"),
        title(" (includes $5 title fee)\nTitle $5"),
        title(" (includes $5 plate fee)\nPlates $5"),
    ],
)
def test_a_second_standalone_charge_or_a_near_duplicate_needs_review(text):
    for typed in [True, False]:
        result = row(text, typed=typed)
        assert result.rank is result.budget_remaining is None
        assert not any(i.code == "math" for i in result.issues)


@pytest.mark.parametrize(
    "text,alternate",
    [
        (sale("\nIncludes $1,495 destination"), "31,995"),
        (sale(" (includes $1,495 freight)"), "31,995"),
        (title(" (includes $5 tire fee)"), "30,505"),
    ],
)
def test_an_apparent_second_deduction_calls_for_scope_confirmation(text, alternate):
    for typed in (True, False):
        result = row(
            text.replace("30,500", alternate),
            typed=typed,
            total=alternate.replace(",", ""),
        )
        assert result.rank is result.difference is result.budget_remaining is None
        issue = next(i for i in result.issues if i.code == "charge_overlap")
        assert "includes" in " ".join(issue.excerpts).casefold()
        assert "included" in issue.detail


@pytest.mark.parametrize(
    "text",
    [
        sale(" (plus $1,495 destination)"),
        sale(" (add $1,495 destination)"),
        sale(" (includes $1,495 destination if we finance it)"),
        sale("\nIncludes $1,495 destination if you qualify."),
        sale("\nIncludes $1,495 destination payable later."),
        sale(" (includes $1,495 destination) payable separately"),
        sale("\nDoes not include $1,495 destination"),
        sale("\nIncludes $1,495 destination\nDestination is extra."),
        sale("\nMay include $1,495 destination"),
        sale("\nIncludes $29,000 freight"),
        sale("\nIncludes $1,495 dealer prep"),
        sale(" (includes $1,495 deposit)"),
        title(" (includes $190 tire fee)"),
        title(" (includes $5 tire fee due later)"),
        title(" (plus $5 tire fee)"),
        title(" (includes $5 discount)"),
        title(" (includes $5 tire fee subject to change)"),
    ],
)
def test_only_a_supported_attached_component_can_be_skipped(text):
    for typed in [False, True]:
        assert row(text, typed=typed).rank is None


@pytest.mark.parametrize(
    "disclaimer",
    [
        "Destination is extra.",
        "Destination isn't included.",
        "Freight isn’t included.",
        "The destination charge isn't included.",
        "Title fees are extra.",
        "Registration is separate.",
        "Sales tax is not included.",
        "Title not included.",
        "Freight not included.",
        "Tax title and registration are extra.",
        "Title and plates aren't covered.",
        "Freight and tax will be extra.",
        "Fees excluded.",
        "Tax and title are not included.",
        "Freight TBD.",
    ],
)
@pytest.mark.parametrize(
    "before",
    [
        "Selling price $28,320",
        "Selling price $28,320\nIncludes $1,495 destination",
        "Selling price $28,320\nIncludes $1,495 freight",
    ],
)
def test_a_new_exclusion_cannot_disappear_into_the_previous_line(disclaimer, before):
    source = BASE.replace("Selling price $28,320", before + "\n" + disclaimer)
    for typed in [False, True]:
        result = row(source, typed=typed)
        assert result.rank is result.budget_remaining is None
        assert any(
            disclaimer in e
            for i in result.issues
            if i.code == "partial_total"
            for e in i.excerpts
        )


@pytest.mark.parametrize(
    "disclaimer",
    [
        "Destination is included.",
        "Freight isn't extra.",
        "Title fees are not extra.",
        "Fees are covered.",
        "Freight and tax are included in the total.",
        "Registration isn't separate.",
        "Freight isn’t in the selling price. It’s in the total.",
        "The selling price is before tax, title and registration.",
        "The sticker price excludes title.",
        "Your tax is not due later.",
        "The final total includes freight and destination.",
    ],
)
def test_clear_inclusions_remain_usable_after_a_component(disclaimer):
    checked_pair(sale("\nIncludes $1,495 destination\n" + disclaimer))


@pytest.mark.parametrize(
    "sentence",
    [
        "Tax, title, and registration\nare extra.",
        "The final price\nexcludes taxes.",
        "The total is before\nregistration.",
        "The full price does not include\nsales tax.",
        "Freight, title\nand registration are not included.",
    ],
)
def test_a_true_wrapped_exclusion_still_applies(sentence):
    result = row(note(sentence), typed=True)
    assert result.rank is None
    assert any(i.code == "partial_total" for i in result.issues)


@pytest.mark.parametrize(
    "label",
    [
        "Plates",
        "Plate fee",
        "License plates",
        "Title and license",
        "Tags",
        "DMV fees",
        "Tag",
        "Registration and plates",
    ],
)
@pytest.mark.parametrize("amount", [5, 6])
def test_a_balanced_sum_does_not_prove_a_plate_was_not_already_counted(label, amount):
    extra = f"{label} $" + str(amount)
    source = title(f" (includes $5 plate fee)\n{extra}").replace(
        "30,500", f"{30500 + amount:,}"
    )
    result = row(source)
    assert result.rank is result.budget_remaining is result.difference is None
    overlap = next(i for i in result.issues if i.code == "charge_overlap")
    assert len(overlap.excerpts) == 2 and "includes $5 plate fee" in overlap.excerpts[0]
    assert extra in overlap.excerpts[1]


@pytest.mark.parametrize("label", ["County tax", "Stamp tax", "State tax"])
def test_a_separate_identically_priced_tax_is_not_a_plate(label):
    source = title(f" (includes $5 plate fee)\n{label} $5").replace("30,500", "30,505")
    assert row(source).rank == 1


def test_unusually_wide_attachments_can_never_swallow_a_distant_charge():
    source = sale(" (includes $" + " " * 12000 + "1,495 destination)")
    result = row(source)
    assert result.rank is None
    assert max(map(len, read_local(source).evidence.values())) <= 220
