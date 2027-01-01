"""A printed fee with its own breakdown is a checkpoint, never a second charge."""

from decimal import Decimal

import pytest

from app.domain.buyer import Charge, CompareRequest, Offer
from app.services.buyer import compare
from app.services.quote_text import read_local
from tests.integration.test_request_answers import CASH, DAY, SHEET

DOC = "Doc fee $225"
DMV = "Title and registration $185"
DEALER = "Dealer fees $225.00 (documentation $205.00, electronic filing $20.00)"
TITLE = (
    "Title and registration: $185.00 (title $65.00, registration and plates $120.00)"
)
TEXT = SHEET + CASH
SPLIT = TEXT.replace(DOC, DEALER).replace(DMV, TITLE)
MANUAL = TEXT.replace(DOC, "Doc fee $205\nElectronic filing fee $20").replace(
    DMV, "Title $65\nRegistration and plates $120"
)


def review(text: str, typed: bool = False, edit=None):
    quote = read_local(MANUAL if typed else text).quote
    if typed and "tire" in text:
        quote.charges[1].name = "Tire and battery fee"
    quote.source = text
    quote.reviewed = True
    if edit:
        edit(quote)
    request = CompareRequest(
        offers=[Offer(id="west", reference="QT-17", quote=quote)],
        require_source=True,
        budget="31500",
    )
    return compare(
        CompareRequest.model_validate_json(request.model_dump_json()), today=DAY
    ).results[0]


@pytest.mark.parametrize(
    "text",
    [
        SPLIT,
        SPLIT.upper(),
        SPLIT.replace(DEALER, "Dealer fees: 205 doc + 20.00 e-file"),
        SPLIT.replace(DEALER, "Dealer fees: $205 doc fee + $20 electronic filing fee"),
        SPLIT.replace(DEALER, "Dealer fees:\n205 doc + $20 tire/battery"),
        SPLIT.replace(DEALER, "Dealer fees: 205.00 doc + 20 e-file."),
        SPLIT.replace(TITLE, "Title and registration: 65 title + $120 plates"),
        SPLIT.replace(TITLE, "Title and registration:\r\n$65 title + 120 reg"),
        SPLIT.replace(DEALER, "Dealer fees: 225.00 (205 doc and 20 tire/battery)"),
        SPLIT.replace(DEALER, "Dealer fees: $225 (205 doc, 20 e-file)"),
        SPLIT.replace(
            DEALER, "Dealer fees: 225.00 (205 doc fee, 20 tire and battery fee)"
        ),
        SPLIT.replace(
            TITLE, "Title and registration: 185.00 (65 title, 120 reg and plates)"
        ),
        SPLIT.replace(TITLE, "Title and registration: 185.00 (65 title, 120 plates)"),
        SPLIT.replace(
            TITLE, "Title and registration:\n$185 (65 title and 120 for registration)"
        ),
        SPLIT.replace(DEALER, "Dealer fees: 225.00 (205 doc + 20.00 e-file)").replace(
            TITLE, "Title and registration: $185.00 (65 title + 120 plates)"
        ),
        SPLIT.replace("Dealer fees", "- Dealer fees:"),
        SPLIT.replace("Dealer fees ", "Dealer fees:\n").replace(
            "registration: ", "registration:\n"
        ),
        SPLIT.replace(": ", ":\n").replace("\n", "\r\n"),
        SPLIT.replace(" and ", " & "),
        SPLIT.replace("$", ""),
        SPLIT.replace("documentation", "doc fee").replace(
            "electronic filing", "electronic filing fee"
        ),
        SPLIT.replace(
            "title $65.00, registration and plates $120.00",
            "65.00 title and 120.00 for registration and plates",
        ),
        SPLIT.replace(
            "title $65.00, registration and plates $120.00",
            "TITLE IS 65.00, PLATES AND REG 120.00",
        ),
        SPLIT.replace(
            "documentation $205.00, electronic filing $20.00",
            "$205 doc fee and $20 e-filing fee",
        ),
    ],
)
def test_exact_parts_are_each_charged_once_and_a_real_gap_is_still_visible(text):
    draft = read_local(text).quote
    assert [line.amount for line in draft.charges] == [205, 20, 1770, 65, 120]
    for typed in (False, True):
        result = review(text, typed)
        assert result.rank == 1, result.issues
        assert result.calculated_total == 30500 and result.difference == 0
        assert result.budget_remaining == 1000
        for index, line in enumerate(draft.charges):
            name = f"charges.{index}"
            original = result.evidence[name]
            start = result.evidence_locations[name].start
            assert text[start : start + len(original)] == original
            assert Decimal(original.lstrip("$").replace(",", "")) == line.amount
        changed = review(
            text.replace("30,500", "31,000"),
            typed,
            lambda q: setattr(q, "claimed_otd", Decimal(31000)),
        )
        assert changed.rank is changed.budget_remaining is None
        assert changed.difference == -500
        assert any(i.code == "math" for i in changed.issues)


@pytest.mark.parametrize(
    "replacement",
    [
        DEALER.replace("$225.00", "$225.01"),
        DEALER.replace("$20.00", "$19.99"),
        DEALER.replace("electronic filing", "registration"),
        DEALER.replace("electronic filing", "wheel locks"),
        DEALER.replace("electronic filing", "doc fee"),
        DEALER.replace("$20.00", "-$20.00"),
        DEALER.replace("$20.00", "$20.00 extra"),
        DEALER.replace("$20.00", "$20.00 to $25.00"),
        DEALER.replace(")", ", required package $299)"),
        DEALER.replace("documentation", "optional documentation"),
        DEALER.replace("documentation", "estimated documentation"),
        "Dealer fees: 225.00 (205 doc and 20 tires)",
        "Dealer fees: 225.00 (205 doc or 20 e-file)",
        "Dealer fees: 225.00 (205 doc, -20 e-file)",
        "Dealer fees: 225.00 (205 doc + 20 tire/battery if required)",
        "Dealer fees: 225.01 (205 doc + 20 tire/battery)",
        "Dealer fees: 225.00 (205 doc + 20 tire/battery + 20 plates)",
        "Dealer fees: 225.00 (205 doc and 20 doc)",
        "Dealer fees: 225.00 (205 battery and 20 e-file)",
        "Dealer fees: 225.00 (205 doc and 20 protection)",
        "Dealer fees: 225.00 (205 doc 20 e-file)",
        "Title and registration: 185.01 (65 title, 120 plates)",
        "Title and registration: 185.00 (65 title + 120 plates waived)",
        "Title and registration: 185.00 (65 title and 120 dealer plates)",
        "Title and registration: 185.00 (65 title and 120 plates) plus license $90",
        "Title and registration: 185.00 (65 title, 120 plates, dealer incentive)",
        TITLE.replace("$185.00", "$185.01"),
        TITLE.replace("$65.00", "$64.99"),
        TITLE.replace("registration and plates", "sales tax"),
        TITLE.replace("title $65", "doc fee $65"),
        TITLE.replace("title $65", "title credit $65"),
        TITLE.replace("title $65", "registration $65"),
        TITLE.replace("$120.00", "$120.00 waived"),
        TITLE.replace("$120.00", "$120.00?"),
    ],
)
def test_a_disputed_group_blocks_the_price_without_claiming_a_math_error(replacement):
    old = DEALER if replacement.startswith("Dealer") else TITLE
    text = SPLIT.replace(old, replacement)
    for typed in (False, True):
        result = review(text, typed)
        assert result.rank is result.finance_price is result.budget_remaining is None
        assert result.calculated_total is result.difference is None
        assert not any(i.code == "math" for i in result.issues)
        issue = next(i for i in result.issues if i.code == "subtotal")
        assert replacement in issue.excerpts


@pytest.mark.parametrize("charge", [0, 1, 3, 4])
def test_a_buyer_cannot_remove_one_part_even_if_the_price_changes_too(charge):
    def edit(quote):
        removed = quote.charges.pop(charge)
        quote.claimed_otd -= removed.amount

    price = 30500 - [205, 20, 1770, 65, 120][charge]
    text = SPLIT.replace("$30,500", f"{price:,}")
    result = review(text, True, edit)
    assert result.rank is result.finance_price is result.difference is None
    assert any(i.code == "subtotal" for i in result.issues)


@pytest.mark.parametrize("keep", [False, True])
def test_a_typed_combined_amount_cannot_replace_or_duplicate_the_two_printed_parts(
    keep,
):
    def edit(quote):
        if not keep:
            del quote.charges[:2]
        quote.charges.append(Charge(kind="dealer", name="Dealer fees", amount="225"))

    result = review(SPLIT, True, edit)
    assert result.rank is result.finance_price is None
    assert not any(i.code == "math" for i in result.issues)


def test_different_parts_may_have_the_same_price_and_are_still_individually_required():
    text = SPLIT.replace("$205.00", "$112.50").replace("$20.00", "$112.50")
    result = review(text)
    assert result.rank == 1 and result.difference == 0
    assert (
        result.evidence_locations["charges.0"].start
        != result.evidence_locations["charges.1"].start
    )
    result = review(text, edit=lambda q: q.charges.pop(0))
    assert not result.rank
    assert any(i.code == "subtotal" for i in result.issues)


@pytest.mark.parametrize(
    "extra",
    [
        "Doc fee $205",
        "Title $65",
        "Admin fee $225",
        "Processing $205",
        "Electronic filing $20",
        "Registration and plates $120",
    ],
)
def test_an_independent_fee_is_not_silently_merged_even_if_it_has_the_same_amount(
    extra,
):
    result = review(SPLIT + "\n" + extra, typed=True)
    assert result.rank is result.finance_price is result.budget_remaining is None


@pytest.mark.parametrize(
    "old,extra",
    [
        ("$225.00 (", "$225.00 ($15 optional, "),
        ("$205.00", "$205.00 less $5"),
        ("title $65.00", "title $65.00 less discount"),
    ],
)
def test_extra_language_cannot_be_ignored_if_the_amounts_still_match(old, extra):
    result = review(SPLIT.replace(old, extra), True)
    assert result.rank is result.finance_price is result.difference is None
    assert any(i.code == "subtotal" for i in result.issues)


def test_an_independent_disclosed_charge_is_still_included():
    text = (SPLIT + "\nAdmin fee $55").replace("$30,500", "$30,555")
    wrong = review(text, True, lambda q: setattr(q, "claimed_otd", Decimal(30555)))
    assert wrong.rank is wrong.difference is None
    assert any(i.code == "source" and "$55" in i.detail for i in wrong.issues)
    result = review(text)
    assert result.rank == 1 and result.calculated_total == 30555


@pytest.mark.parametrize(
    "suspect",
    [
        DEALER[:-1],
        DEALER + " before any changes",
        DEALER.replace("$", "").replace(".00", ""),
        DEALER.replace("$205.00", "205").replace("$20.00", "20"),
        DEALER.replace("(", "[").replace(")", "]"),
        DEALER.replace("Dealer fees", "Dealer charges"),
        DEALER.replace("(", " = ")[:-1],
        TITLE.replace("$185.00", "185"),
        "Title and registration: 185 (65 title, 120 plates)",
        "Title and registration: 185.00 (00065 title, 120 plates)",
        "Dealer fees: 225.00 (205 doc, 020 e-file)",
        "Dealer fees: $2,045 (2025 doc and 20 e-file)",
        TITLE.replace("(", " - ")[:-1],
        TITLE.replace(" and ", " / "),
        TITLE + " - subject to approval",
    ],
)
def test_incomplete_or_unfamiliar_grouping_cannot_provoke_a_dollar_challenge(suspect):
    old = DEALER if suspect.startswith("Dealer") else TITLE
    text = SPLIT.replace(old, suspect)
    for typed in (False, True):
        row = review(text, typed)
        assert row.rank is row.budget_remaining is row.finance_price is None
        assert row.difference is None
        assert any(i.code == "subtotal" and suspect in i.excerpts for i in row.issues)


@pytest.mark.parametrize(
    "note",
    [
        "Dealer fees $225 (including every charge we collect)",
        "Dealer fees $225 (doc fee only)",
        "Dealer fees $225 (updated 01/05/2027)",
    ],
)
def test_a_note_without_any_itemized_costs_is_not_a_second_fee(note):
    row = review(TEXT.replace(DOC, note))
    assert row.rank == 1 and row.difference == 0


@pytest.mark.parametrize(
    "fee",
    [
        "205 doc + 20 e-file",
        "205 doc + 20.00 loan fee",
        "$205 doc + $20 doc",
        "205 doc + 20.00 e-file, if required",
        "205 doc + 20.00 e-file waived",
        "205 doc + 20.00 e-file or $20 registration",
        "205 doc + -20.00 filing fee",
        "205 doc + 20.00 e-file +",
        "205 doc + 20.00 e-file + 55 tire/battery",
        "205 doc + 20.00 e-file for members",
        "205 doc + 20.000 e-file",
        "205 doc + 20.00% e-file",
        "205 doc + 2027 plates",
        "205 doc + 20.00 e-file for stock QT-17",
        "205 doc + $20 delivery",
        "225 doc + tax",
    ],
)
def test_an_unexplained_operand_prevents_both_a_price_and_a_false_gap(fee):
    for join in (" ", "\n"):
        text = SPLIT.replace(DEALER, "Dealer fees:" + join + fee)
        for typed in (False, True):
            result = review(text, typed)
            assert result.rank is result.budget_remaining is result.difference is None
            assert any(i.code == "unpriced_line" for i in result.issues), result.issues


@pytest.mark.parametrize(
    "fee",
    [
        "225.00 (205 doc + 20 tire/battery)",
        "225.00 (205 doc and 20 e-file)",
        "205 doc + 20.00 e-file",
    ],
)
def test_fee_roles_cannot_be_swapped_during_review(fee):
    text = SPLIT.replace(DEALER, "Dealer fees: " + fee)
    for typed in (False, True):
        result = review(text, typed, lambda q: setattr(q.charges[1], "name", "Doc fee"))
        assert result.rank is result.calculated_total is None
        assert any(i.code == "charge_label" for i in result.issues)


@pytest.mark.parametrize("index", [0, 1])
def test_a_dropped_part_of_a_printed_sum_stays_unresolved(index):
    text = SPLIT.replace(DEALER, "Dealer fees: 205 doc + 20.00 e-file")
    for typed in (False, True):
        result = review(text, typed, lambda q: q.charges.pop(index))
        assert result.rank is result.calculated_total is None
        assert any(i.code == "unpriced_line" for i in result.issues)


@pytest.mark.parametrize(
    ("heading", "answer", "labels"),
    [
        ("Dealer fees", "205 doc + 20.00 e-file", ("doc", "e-file")),
        ("Dealer fees", "$20 tire/battery + $205 doc", ("tire/battery", "doc")),
        ("Title and registration", "65 title + $120 plates", ("title", "plates")),
        ("Title and registration", "$120 reg + $65 title", ("reg", "title")),
    ],
)
def test_reversing_a_printed_pair_preserves_the_exact_labels(heading, answer, labels):
    dealer = heading == "Dealer fees"
    text = SPLIT.replace(DEALER if dealer else TITLE, heading + ": " + answer)
    charges = read_local(text).quote.charges
    pair = charges[:2] if dealer else charges[-2:]
    assert tuple(item.name for item in pair) == labels
    row = review(text)
    assert row.rank == 1 and row.difference == 0
