"""State labels and rate annotations constrain only the charge they describe."""

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.services.buyer import compare
from tests.integration.test_registration_tax import DAY, taxed

LABELS = (
    "Texas vehicle tax",
    "Texas motor vehicle tax",
    "TX highway use tax",
    "Texas TAVT",
    "Texas excise tax",
    "Texas registration tax",
    "Texas sales & use tax",
    "Texas government tax",
    "TX auto sales tax",
    "TX - sales tax",
    "TX (state) sales tax",
)
RATES = (
    "(TX)",
    "(Texas)",
    "[TX]",
    "[Texas rate]",
    "(based on Texas rate)",
    "(TX rate)",
    "(TX 6.25%)",
    "for Texas",
    "in TX",
    "at the Texas rate",
)


def using(line, state, *, loan=False):
    quote = taxed("Sales tax", loan)
    # Manually verify even if the reader didn't prefill the entire row.
    quote.source = quote.source.replace("Sales tax: $1,770.", line)
    return compare(
        CompareRequest(
            offers=[Offer(id="west", quote=quote)],
            budget="32000",
            registration_state=state,
            require_source=True,
        ),
        today=DAY,
    ).results[0]


@pytest.mark.parametrize(
    "line",
    [f"{name}: $1,770." for name in LABELS]
    + [f"Sales tax: $1,770 {item}" for item in RATES]
    + ["Sales tax:\n$1,770.00 (TX rate)", "Use tax $1,770 [TX rate]."],
)
@pytest.mark.parametrize("loan", [False, True])
def test_require_the_named_state_even_for_a_manually_completed_row(line, loan):
    for state in [None, "AZ", "TX"]:
        row = using(line, state, loan=loan)
        if state == "TX":
            assert row.finance_price == 30000 if loan else row.rank == 1, row.issues
        else:
            assert row.rank is row.finance_price is row.budget_remaining is None
            issue = next(i for i in row.issues if i.code == "tax_registration")
            assert "Texas" in issue.detail and any(
                "Texas" in s or "TX" in s for s in issue.excerpts
            )


@pytest.mark.parametrize("state", [None, "AZ", "TX"])
@pytest.mark.parametrize(
    "line",
    [
        "Arizona sales tax: $1,770 (TX rate)",
        "TX motor vehicle tax: $1,770 [Arizona rate]",
        "Sales tax $1,770 (Texas rate). No sales tax is due in Arizona.",
    ],
)
def test_all_independent_tax_statements_must_match(line, state):
    row = using(line, state)
    assert row.rank is None and any(i.code == "tax_registration" for i in row.issues)


@pytest.mark.parametrize(
    "line",
    [
        "Sales tax: $1,770. Texas Motors",
        "Sales tax: $1,770\nTexas Motors",
        "Sales tax $1,770 IN TOTAL",
        "Sales tax $1,770; call us in TX.",
        "Sales tax: $1,770 (your local rate)",
        "NO TRADE OR FINANCING REQUIRED. Sales tax $1,770.",
        "Sales tax $1,770.\nShip it to TX.",
    ],
)
def test_the_address_of_a_dealer_or_shipment_cannot_create_a_tax_claim(line):
    row = using(line, None)
    assert row.rank == 1, row.issues


@pytest.mark.parametrize(
    "suffix",
    [
        "payable later",
        "excluded",
        "extra",
        "not included in the total",
        "due when you register",
        "only if approved",
        "estimate",
        "not final",
        "subject to change",
        "in addition",
    ],
)
@pytest.mark.parametrize(
    "line",
    [
        "Sales tax $1,770 (TX rate)",
        "Texas sales tax $1,770 [Texas]",
        "TX vehicle tax $1,770",
        "Sales tax:\n$1,770.00 (TX rate)",
    ],
)
def test_a_match_does_not_remove_a_qualification(line, suffix):
    row = using(f"{line} {suffix}", "TX")
    assert row.rank is row.finance_price is None
    assert any(i.excerpts for i in row.issues)


@pytest.mark.parametrize(
    "note",
    [
        "(TX rate payable later)",
        "(your rate) due when you register",
        "for Texas not final",
        "at the Texas rate excluded",
        "(based on Texas rate) only if approved",
        "in TX extra",
        "(TX 6.25%) payable later",
        "[Texas rate is only an estimate]",
        "[Texas] is provisional",
        "(your rate in 75201) subject to change",
    ],
)
def test_location_cannot_hide_the_conditions_inside_or_outside_parentheses(note):
    row = using("Sales tax $1,770 " + note, "TX")
    assert row.rank is row.finance_price is None
    assert any(i.excerpts for i in row.issues)


@pytest.mark.parametrize("position", ["", "\n"])
@pytest.mark.parametrize(
    "note",
    [
        "TX rate",
        "based on Texas rate",
        "Texas 6.25%",
        "Texas",
        "TX.",
        "Texas rate.",
        "[TX rate]",
        "(TX)",
        "TX rate, payable later",
    ],
)
def test_no_located_amount_can_count_when_the_buyer_area_is_not_the_same(
    position, note
):
    for state in ("AZ", None):
        row = using(f"Sales tax:{position}$1,770.00 {note}", state)
        assert row.rank is row.finance_price is None
        assert any(i.code == "tax_registration" for i in row.issues)


@pytest.mark.parametrize(
    "note",
    [
        "TX rate payable later",
        "based on Texas rate excluded",
        "Texas 6.25% due when you register",
        "TX rate, payable later",
        "Texas rate extra",
    ],
)
def test_a_written_rate_alone_cannot_remove_a_later_obligation(note):
    row = using("Sales tax $1,770 " + note, "TX")
    assert row.rank is row.finance_price is None
    assert any(i.excerpts for i in row.issues)


@pytest.mark.parametrize(
    "note",
    [
        "(TX or AZ rate)",
        "(TX rate, Arizona rate extra)",
        "[TX rate and Arizona]",
        "(TX rate) or (AZ rate)",
        "[TX or NM]",
        "(Texas rate if eligible)",
        "TX rate or AZ rate",
        "(TX residents only)",
        "(Texas state tax) subject to change",
        "(TX rate",
        "(TX rate]",
        "(TX rate $200 extra)",
        "(TX rate pending confirmation)",
        "(TX, tax varies by address)",
        "(TX rate applies if approved)",
        "(TX rate) or $1,920 for the other ZIP",
    ],
)
def test_do_not_stop_at_a_matching_state_in_a_compound_qualification(note):
    row = using("Sales tax $1,770 " + note, "TX")
    assert row.rank is row.finance_price is None
    assert any(i.excerpts for i in row.issues)


@pytest.mark.parametrize(
    "charge,area",
    [
        ("Georgia TAVT (7%)                       $1,770.00", "GA"),
        ("Georgia TAVT: $1,770.", "GA"),
        ("Maryland excise tax (6.00%) $1,770", "MD"),
        ("Maryland excise tax: $1,770", "MD"),
    ],
)
def test_charge_keeps_standalone_policy_but_inbox_state_must_match(charge, area):
    quote = taxed("Sales tax")
    quote.source = quote.source.replace("Sales tax: $1,770.", charge)
    for sourced, state, usable in [
        (False, None, True),
        (False, "AZ", False),
        (True, None, False),
        (True, area, True),
        (True, "AZ", False),
    ]:
        row = compare(
            CompareRequest(
                offers=[Offer(id="west", quote=quote)],
                require_source=sourced,
                registration_state=state,
            ),
            today=DAY,
        ).results[0]
        assert bool(row.rank) == usable, (sourced, state, row.issues)
        if not usable:
            assert any(i.code == "tax_registration" for i in row.issues)


@pytest.mark.parametrize(
    "charge",
    [
        "Georgia TAVT (7%)",
        "Georgia TAVT (7%) $0",
        "Maryland excise tax (6%) $1,770 later",
        "Maryland excise tax (6%) $1,770 estimate",
        "Georgia TAVT (7% of $10,000)",
        "Georgia TAVT (7%) $2,750 for TX",
    ],
)
def test_a_rate_or_qualification_is_not_a_standalone_positive_tax_charge(charge):
    quote = taxed("Sales tax")
    quote.source = quote.source.replace("Sales tax: $1,770.", charge)
    row = compare(
        CompareRequest(offers=[Offer(id="west", quote=quote)]), today=DAY
    ).results[0]
    assert row.rank is None
    assert any(i.code == "tax_registration" for i in row.issues)


@pytest.mark.parametrize(
    "label", ["Sales tax (7%)", "TAVT (7%)", "Sales tax at 7%", "Sales tax, 7%"]
)
def test_a_printed_percent_cannot_hide_the_location_at_the_end(label):
    line = label + " $1,770.00 (TX rate)"
    assert using(line, "TX").rank == 1
    for area in ("AZ", None):
        result = using(line, area)
        assert result.rank is None
        assert any(i.code == "tax_registration" for i in result.issues)


@pytest.mark.parametrize(
    "amount",
    ["$1,770.00, ", "$1,770, ", "only $1,770.00 ", "1,770.00, ", "only 1,770.00, "],
)
def test_the_whole_accepted_answer_format_still_checks_the_state(amount):
    assert using("Sales tax:\n" + amount + "[TX rate]", "TX").rank == 1
    for state in ["AZ", None]:
        row = using("Sales tax:\n" + amount + "[TX rate]", state)
        assert row.rank is None
        assert any(i.code == "tax_registration" for i in row.issues)
    assert using("Sales tax " + amount + "[TX rate] payable later", "TX").rank is None
