"""An area match can corroborate one printed tax charge on one quote."""

import json

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.domain.buyer import CompareRequest, Offer
from app.main import app
from app.portable import dispatch
from app.services.buyer import compare
from app.services.quote_text import read_local
from tests.integration.test_registration_tax import CASH, DAY, EAST, checked, taxed

DENVER = "Sales tax for Denver comes to $1,770.00"
SACRAMENTO = "Sales tax:\n1,770.00 [Sacramento rate]"


def written(line=DENVER, *, loan=False):
    quote = taxed("Sales tax", loan)
    quote.source = quote.source.replace("Sales tax: $1,770.", line)
    return quote


def match(quote, name="Denver", *, dealer=False, key="west"):
    return {"id": key, "dealer": dealer, "start": quote.source.rindex(name)}


def check(quote, *matches, option=None, sourced=True, area=None):
    request = CompareRequest(
        offers=[
            Offer(id="west", quote=quote, dealer_option=option),
            Offer(id="east", quote=checked(EAST + CASH)),
        ],
        budget="31000",
        require_source=sourced,
        registration_state=area,
        **({"tax_place_matches": list(matches)} if matches else {}),
    )
    return compare(request, today=DAY)


@pytest.mark.parametrize("line", [DENVER, SACRAMENTO])
@pytest.mark.parametrize("sourced", [False, True])
@pytest.mark.parametrize("loan", [False, True])
def test_unsupported_location_cannot_supply_a_price_even_when_typed_in(
    line, sourced, loan
):
    result = check(written(line, loan=loan), sourced=sourced, area="CO")
    west, east = result.results
    assert result.best_ids == ["east"] and east.rank == 1
    assert (
        result.savings
        is west.rank
        is west.budget_remaining
        is west.finance_price
        is None
    )
    issue = next(i for i in west.issues if i.code == "tax_registration")
    assert "registration address" in issue.detail and issue.topic == "tax"
    assert any(line in s for s in issue.excerpts)
    assert "Denver" not in issue.request and "Sacramento" not in issue.request


@pytest.mark.parametrize(
    "name,line",
    [
        ("Denver", DENVER),
        ("Sacramento", SACRAMENTO),
        ("Santa  Clara", "Sales tax for Santa  Clara County is $1,770"),
        ("St. Mary", "Sales tax for St. Mary Parish comes to $1,770."),
        ("Doña Ana", "Sales tax: $1,770.00 (Doña Ana County rate)"),
        ("Los\nAngeles", "Sales tax for Los\nAngeles comes to $1,770.00"),
    ],
)
def test_extract_a_named_positive_amount_and_keep_its_position_and_excerpt(name, line):
    original = "🌞 Written for you.\r\n" + written(line).source
    read = read_local(original)
    quote = read.quote
    assert [(c.kind, c.amount) for c in quote.charges] == [
        ("dealer", 225),
        ("government", 1770),
        ("government", 185),
    ]
    assert read.evidence["charges.1"] == line.removesuffix(".")
    quote.reviewed = True
    result = check(quote, match(quote, name))
    west = result.results[0]
    assert result.best_ids == ["west"] and west.rank == 1, west.issues
    assert result.savings == west.budget_remaining == 500
    item = west.evidence_locations["charges.1"]
    assert item.start == original.index("1,770") - int("$1,770" in line)


def test_title_and_plates_in_the_same_sentence_are_a_separate_charge():
    original = written().source.replace(
        DENVER + "\nTitle and registration $185",
        DENVER + " and title and plates are $185.",
    )
    read = read_local(original)
    assert read.evidence["charges.1"] == DENVER
    assert read.evidence["charges.2"] == "title and plates are $185"
    quote = read.quote
    quote.reviewed = True
    assert check(quote, match(quote)).best_ids == ["west"]


def test_an_offset_cannot_mark_a_different_occurrence_or_follow_an_edit():
    quote = written()
    quote.source = "Denver Motors\n" + quote.source
    correct = match(quote)
    assert check(quote, correct).best_ids == ["west"]
    assert check(quote, dict(correct, start=0)).best_ids == ["east"]
    assert check(quote, correct, sourced=False).best_ids == ["east"]
    quote.source = "Hello!\n" + quote.source
    assert check(quote, correct).best_ids == ["east"]


@pytest.mark.parametrize("side", ["primary", "alternate", "both", "neither"])
def test_evidence_for_one_side_of_a_lender_comparison_cannot_support_the_other(side):
    quote, option = written(), written(loan=True)
    names = []
    if side in {"primary", "both"}:
        names.append(match(quote))
    if side in {"alternate", "both"}:
        names.append(match(option, dealer=True))
    row = check(quote, *names, option=option).results[0]
    pair = row.lender_comparison
    if side == "both":
        assert (pair.outside_price, pair.dealer_price) == (30500, 30000)
    else:
        assert pair.reason == "costs"
        assert pair.outside_price is pair.dealer_price is pair.rate is None
    assert bool(row.rank) == (side in {"primary", "both"})


def test_evidence_for_another_car_does_not_apply_at_the_same_offset():
    quote = written()
    other = written()
    other.source = other.source.replace("QT-17", "QT-99")
    result = compare(
        CompareRequest(
            offers=[Offer(id="west", quote=quote), Offer(id="other", quote=other)],
            require_source=True,
            tax_place_matches=[match(other, key="other")],
        ),
        today=DAY,
    )
    assert result.best_ids == ["other"] and result.results[0].rank is None


@pytest.mark.parametrize(
    "condition",
    [
        " estimated",
        " not included",
        " pending verification",
        " extra",
        ", subject to change",
        " if approved",
        " for members only",
        " due at registration",
        " payable later",
        " or $1,850",
        " [estimate]",
        "?",
        " plus county tax",
        " and registration is extra",
    ],
)
@pytest.mark.parametrize("line,name", [(DENVER, "Denver"), (SACRAMENTO, "Sacramento")])
def test_a_matching_name_cannot_remove_a_condition_or_a_second_amount(
    condition, line, name
):
    quote = written(line + condition)
    row = check(quote, match(quote, name)).results[0]
    assert row.rank is row.finance_price is row.budget_remaining is None


@pytest.mark.parametrize(
    "scope",
    [
        "Military",
        "Members",
        "Loyalty",
        "Financing",
        "Businesses",
        "Teachers",
        "Your Trade",
        "Denver Residents",
        "Employees",
        "Denver or Atlanta",
        "Denver Parish",
        "St. Mary County",
        "Denver and Pueblo",
    ],
)
@pytest.mark.parametrize(
    "line", ["Sales tax for {} comes to $1,770", "Sales tax: $1,770 [{} rate]"]
)
def test_unrecognized_or_conditional_words_are_not_a_supported_charge(scope, line):
    quote = written(line.format(scope))
    assert check(quote, match(quote, scope)).best_ids == ["east"]


def test_a_matching_place_cannot_establish_an_exemption():
    quote = written(DENVER.replace("$1,770.00", "$0.00"))
    quote.charges[1].amount = 0
    quote.claimed_otd = 28730
    row = check(quote, match(quote)).results[0]
    assert row.rank is row.budget_remaining is None
    assert "tax_registration" in {i.code for i in row.issues}


def test_validate_references_before_using_them():
    quote = written()
    item = match(quote)
    for invalid in [
        [item, item],
        [dict(item, id="other")],
        [dict(item, dealer=True)],
        [dict(item, start=-1)],
        [dict(item, start=True)],
        [dict(item, start=20000)],
        [dict(item, start="5")],
        [dict(item, zip="80202")],
    ]:
        with pytest.raises(ValidationError):
            CompareRequest(
                offers=[Offer(id="west", quote=quote)], tax_place_matches=invalid
            )


def test_fastapi_and_the_portable_engine_use_the_same_evidence():
    quote = written()
    payload = CompareRequest(
        offers=[Offer(id="west", quote=quote)], require_source=True
    ).model_dump(mode="json", exclude_none=True)
    client = TestClient(app)
    for matches in [[], [match(quote)]]:
        payload["tax_place_matches"] = matches
        response = client.post("/buyer/compare", json=payload)
        assert response.status_code == 200
        offline = json.loads(dispatch("/buyer/compare", json.dumps(payload)))
        assert response.json() == offline["data"]
        assert response.json()["best_ids"] == (["west"] if matches else [])


LOCAL_ROWS = [
    "Sales tax for Denver County: $1,770",
    "Tax for Denver County is $1,770",
    "Sales tax (7% Denver County): $1,770",
    "Tax (7.0%, Denver Cty) 1,770.00",
    "1,770.00 - Sales tax (7.0%, Denver County)",
    "$1,770 – Tax (7% Denver Cty)",
    "Denver County sales tax $1,770",
    "Denver County tax $1,770",
    "Denver County sales tax (7%) $1,770",
]


@pytest.mark.parametrize("line", LOCAL_ROWS)
def test_a_standalone_itemized_county_charge_needs_registration_when_shopping(line):
    quote = written(line)
    assert check(quote).best_ids == ["east"]
    assert check(quote, sourced=False).best_ids == ["west"]
    row = check(quote, match(quote)).results[0]
    assert row.rank == 1 and row.calculated_total == 30500, row.issues


@pytest.mark.parametrize(
    "line",
    [
        "Sales tax $1,770 (Denver County)",
        "Sales tax $1,770 [Denver]",
        "Sales tax $1,770.00 Denver rate",
        "Sales tax $1,770 for Denver",
        "Sales tax (7%) $1,770 [Denver rate]",
        "Sales tax, 7%: $1,770 [Denver rate]",
        "Sales tax for Denver: $1,770",
        "Sales tax for Denver $1,770",
        "Sales tax:\nOnly $1,770 [Denver rate]",
    ],
)
def test_named_charges_without_a_full_itemized_county_label_still_require_a_match(line):
    quote = written(line)
    for sourced in (True, False):
        assert check(quote, sourced=sourced).best_ids == ["east"]
    assert check(quote, match(quote)).best_ids == ["west"]


@pytest.mark.parametrize(
    "line",
    [
        "Sales tax $1,770 (Denver rate + additional tax)",
        "Sales tax $1,770 [Denver rate, est.]",
        "Sales tax $1,770 (Denver rate if approved)",
        "Sales tax $1,770 [Denver rate, not Pueblo]",
        "Sales tax $1,770 [Denver rate or Pueblo rate]",
        "Sales tax $1,770 [Denver rate]",
        "Sales tax $1,770 [Denver rate)",
        "Sales tax $1,770 [Denver rate",
        "Sales tax $1,770 [Denver rate]. Estimated.",
        "Sales tax $1,770 [Denver rate].\nThis rate only applies within city limits.",
        "Sales tax $1,770 (Denver rate). Subject to verification.",
        "Sales tax for Denver comes to $1,770.\nEstimated.",
        "Sales tax for Denver comes to $1,770.\nFor Denver residents only.",
        "Sales tax $1,770 for Denver residents only.",
        "Sales tax for Denver comes to $1,770 if you register in Denver",
        "Sales tax for Denver County: $1,770 payable later",
        "Sales tax (7% Denver County) $1,770 [other fees apply]",
        "Sales tax (7% Denver County) $1,770 [Pueblo rate]",
        "Denver County sales tax $1,770 based on Pueblo rate",
        "Sales tax: $1,770 [Denver rate] for members",
        "Sales tax: $1,770 [Denver rate] or [Pueblo rate]",
        "Sales tax $1,770 [Denver or Pueblo rate]",
        "Sales tax for Denver comes to $1,770 or $1,850",
        "Sales tax:\n1,770.00 [Denver rate] plus delivery",
    ],
)
def test_matching_offsets_do_not_approve_a_partial_or_qualified_note(line):
    # Exercise a well-formed control within the same group.
    control = line == "Sales tax $1,770 [Denver rate]"
    quote = written(line)
    assert check(quote).best_ids == ["east"]
    for sourced in [False, True]:
        result = check(quote, match(quote), sourced=sourced)
        assert result.best_ids == (["west"] if control and sourced else ["east"])


@pytest.mark.parametrize("name", ["Union", "Ford", "Grant", "Price"])
def test_require_the_county_label_on_possible_eligibility_or_price_words(name):
    bare = written(DENVER.replace("Denver", name))
    assert check(bare, match(bare, name)).best_ids == ["east"]
    labeled = written(DENVER.replace("Denver", name + " County"))
    # Grant, Union and Ford each name multiple counties. Price is unique.
    expected = "west" if name == "Price" else "east"
    assert check(labeled, match(labeled, name)).best_ids == [expected]


@pytest.mark.parametrize(
    "note",
    [
        "local rate",
        "state rate",
        "your rate",
        "sales tax rate",
        "county rate",
        "city rate",
    ],
)
def test_generic_rate_labels_are_not_specific_places(note):
    quote = written(f"Sales tax: $1,770 [{note}]")
    assert check(quote).best_ids == ["west"]


@pytest.mark.parametrize(
    "line,name",
    [
        ("1,770.00 - tax (5.5% Dane Cty)\n185.00 title", "Dane"),
        ("Tax (7% Dane County) $1,770.00\n185.00 title", "Dane"),
        (
            "Doc fee is $225, tax for Rutherford County is 1,770.00 and title/tag is 185.00",
            "Rutherford",
        ),
        (
            "Doc fee is $225, tax for Dane County is 1,770.00 and title/tag is 185.00",
            "Dane",
        ),
    ],
)
def test_an_itemized_label_neither_owns_a_neighboring_fee_nor_names_the_wrong_county(
    line, name
):
    quote = written()
    prefix = "" if line.startswith("Doc") else "Doc fee $225\n"
    quote.source = quote.source.replace(
        "Doc fee $225\n" + DENVER + "\nTitle and registration $185", prefix + line
    )
    assert check(quote, sourced=False).best_ids == ["west"]
    assert check(quote).best_ids == ["east"]
    expected = "west" if name == "Dane" else "east"
    assert check(quote, match(quote, name)).best_ids == [expected]


@pytest.mark.parametrize("name", ["Washington", "Rutherford", "Union", "Ford", "Grant"])
def test_a_name_shared_between_counties_cannot_corroborate_the_charge(name):
    quote = written(DENVER.replace("Denver", name + " County"))
    assert check(quote, match(quote, name)).best_ids == ["east"]


@pytest.mark.parametrize(
    "line",
    [
        "estimated doc fee is $225, tax for Dane County is 1,770.00 and title/tag is 185.00",
        "Doc fee is $225, tax for Dane County is 1,770.00 and title/tag is extra.",
        "Doc fee is $225, tax for Dane County is 1,770.00 and title/tag is 185.00 extra.",
        "This is provisional, tax for Dane County is 1,770.00 and title/tag is 185.00.",
    ],
)
def test_a_sentence_with_neighboring_price_conditions_is_not_a_clean_worksheet(line):
    quote = written()
    quote.source = quote.source.replace(
        "Doc fee $225\n" + DENVER + "\nTitle and registration $185", line
    )
    for sourced in [True, False]:
        assert check(quote, match(quote, "Dane"), sourced=sourced).best_ids == ["east"]


@pytest.mark.parametrize(
    "label",
    [
        "Your county sales tax",
        "State and county tax",
        "Required county tax",
        "County tax",
    ],
)
def test_a_generic_county_tax_row_is_not_a_registration_claim(label):
    row = check(written(f"{label} $1,770")).results[0]
    assert "tax_registration" not in {i.code for i in row.issues}
    assert row.rank == 1, row.issues


@pytest.mark.parametrize(
    "name", ["Los Angeles", "San Diego", "Los Angeles County", "St. Mary Parish"]
)
@pytest.mark.parametrize("prep", ["for", "in"])
def test_a_location_following_an_amount_can_have_several_words(name, prep):
    quote = written(f"Sales tax $1,770 {prep} {name}.")
    assert check(quote).best_ids == ["east"]
    assert check(quote, match(quote, name)).best_ids == ["west"]


@pytest.mark.parametrize(
    "note",
    [
        "[Rutherford]",
        "for Rutherford County",
        "for members",
        "for eligible customers",
        "in Washington County",
        "for Denver residents",
        "for Los Angeles or San Diego",
    ],
)
def test_an_ambiguous_or_qualified_label_after_the_amount_does_not_disappear(note):
    quote = written("Sales tax $1,770 " + note)
    assert check(quote).best_ids == ["east"]


def test_missing_name_reference_cannot_make_a_local_charge_eligible(monkeypatch):
    from app.services import quote_places

    monkeypatch.setattr(quote_places, "_names", lambda: (frozenset(), frozenset()))
    for line in [DENVER, "Sales tax $1,770 [Denver rate]", "Sales tax $1,770 [Denver]"]:
        quote = written(line)
        assert check(quote, match(quote)).best_ids == ["east"]
