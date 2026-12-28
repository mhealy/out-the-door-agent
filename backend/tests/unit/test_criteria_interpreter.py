import pytest

from app.providers.criteria import FixtureCriteriaInterpreter, UnsupportedCriteriaError


@pytest.mark.parametrize(
    ("goal", "condition"),
    [
        ("Find a new Hyundai Tucson Hybrid", "new"),
        ("Find a used Hyundai Tucson Hybrid", "used"),
        ("Find a new or used Hyundai Tucson Hybrid", "either"),
        ("Find either new or used Hyundai Tucson Hybrid", "either"),
        ("Find a Hyundai Tucson Hybrid", "either"),
        ("Find a Hyundai Tucson Hybrid with an unused warranty", "either"),
    ],
)
async def test_fixture_interpreter_preserves_condition_intent(
    goal: str, condition: str
) -> None:
    result = await FixtureCriteriaInterpreter().interpret(goal)

    assert result.criteria.condition == condition


@pytest.mark.parametrize(
    "goal",
    [
        "Find me a Toyota RAV4",
        "Find me a Hyundai Santa Fe Hybrid",
        "Find me a Hyundai",
    ],
)
async def test_fixture_interpreter_rejects_unsupported_or_ambiguous_vehicle(
    goal: str,
) -> None:
    with pytest.raises(UnsupportedCriteriaError, match="Hyundai Tucson Hybrid"):
        await FixtureCriteriaInterpreter().interpret(goal)


async def test_fixture_interpreter_rejects_unsupported_location() -> None:
    with pytest.raises(UnsupportedCriteriaError, match="Houston"):
        await FixtureCriteriaInterpreter().interpret(
            "Find a Hyundai Tucson Hybrid near Dallas"
        )


async def test_fixture_interpreter_rejects_unsupported_explicit_feature() -> None:
    with pytest.raises(UnsupportedCriteriaError, match="feature"):
        await FixtureCriteriaInterpreter().interpret(
            "Find a Hyundai Tucson Hybrid that must have leather seats"
        )


async def test_fixture_interpreter_rejects_partially_unsupported_required_features() -> (
    None
):
    with pytest.raises(UnsupportedCriteriaError, match="leather seats"):
        await FixtureCriteriaInterpreter().interpret(
            "Find a Hyundai Tucson Hybrid that must have AWD and leather seats"
        )


@pytest.mark.parametrize(
    "goal",
    [
        "Find a Hyundai Tucson Hybrid. Avoid green exterior.",
        "Find a Hyundai Tucson Hybrid. No ventilated seats.",
    ],
)
async def test_fixture_interpreter_rejects_unsupported_explicit_exclusions(
    goal: str,
) -> None:
    with pytest.raises(UnsupportedCriteriaError, match="exclusion"):
        await FixtureCriteriaInterpreter().interpret(goal)


async def test_fixture_interpreter_rejects_distance_from_unsupported_location() -> None:
    with pytest.raises(UnsupportedCriteriaError, match="Dallas"):
        await FixtureCriteriaInterpreter().interpret(
            "Find a Hyundai Tucson Hybrid within 40 miles from Dallas"
        )


async def test_fixture_interpreter_discloses_houston_default() -> None:
    result = await FixtureCriteriaInterpreter().interpret(
        "Find a Hyundai Tucson Hybrid"
    )

    assert result.criteria.home_location == "Houston, TX"
    assert any("Houston" in assumption for assumption in result.assumptions)


async def test_fixture_interpreter_derives_complete_hard_constraint_display() -> None:
    result = await FixtureCriteriaInterpreter().interpret(
        "Find a used 2025 Hyundai Tucson Hybrid Limited within 40 miles of Houston "
        "under $40,000. Must have AWD, no panoramic roof, avoid black exterior "
        "and gray interior."
    )

    criteria = result.criteria
    assert criteria.required_features == ["AWD"]
    assert criteria.excluded_features == ["panoramic roof"]
    assert criteria.excluded_exterior_colors == ["Black"]
    assert criteria.excluded_interior_colors == ["Gray"]
    assert criteria.hard_constraints == [
        "condition: used",
        "make: Hyundai",
        "model: Tucson Hybrid",
        "trim: Limited",
        "model year: 2025",
        "location: Houston, TX",
        "distance <= 40 miles",
        "advertised price < $40,000",
        "required feature: AWD",
        "excluded feature: panoramic roof",
        "excluded exterior color: Black",
        "excluded interior color: Gray",
    ]


@pytest.mark.parametrize(
    ("text", "interior", "excluded", "preferred"),
    [
        ("I prefer black interior.", ["Black"], [], []),
        ("I prefer a gray interior and blue exterior.", ["Gray"], [], ["Blue"]),
        ("No black interior. Prefer blue.", [], ["Black"], ["Blue"]),
        ("Prefer blue, avoid black interior.", [], ["Black"], ["Blue"]),
        ("Prefer red exterior. No red interior.", [], ["Red"], ["Red"]),
    ],
)
async def test_preferred_interior_is_not_an_exclusion(
    text: str,
    interior: list[str],
    excluded: list[str],
    preferred: list[str],
) -> None:
    result = await FixtureCriteriaInterpreter().interpret(
        "Find a Hyundai Tucson Hybrid. " + text
    )
    assert result.criteria.preferred_interior_colors == interior
    assert result.criteria.excluded_interior_colors == excluded
    assert result.criteria.preferred_exterior_colors == preferred
    assert result.criteria.excluded_exterior_colors == []


async def test_read_each_clause_instead_of_stopping_at_the_first_requirement() -> None:
    result = await FixtureCriteriaInterpreter().interpret(
        "Find a Hyundai Tucson Hybrid. I require AWD. Must have heated seats. No black exterior."
    )
    assert result.criteria.required_features == ["heated seats", "AWD"]
    assert result.criteria.excluded_exterior_colors == ["Black"]
    assert result.criteria.excluded_features == []


@pytest.mark.parametrize(
    ("text", "ad", "otd", "label"),
    [
        ("under $38,900.50", "38900.50", None, "advertised price < $38,900.50"),
        ("under $39k", "39000", None, "advertised price < $39,000"),
        ("up to $39k", "39000", None, "advertised price <= $39,000"),
        ("OTD at most $42k", None, "42000", "out-the-door price <= $42,000"),
        ("under $40,000 out the door", None, "40000", "out-the-door price < $40,000"),
        ("OTD under $41,250", None, "41250", "out-the-door price < $41,250"),
        (
            "below $39k advertised, under $42,000 OTD",
            "39000",
            "42000",
            "out-the-door price < $42,000",
        ),
    ],
)
async def test_advertised_limits_never_stand_in_for_out_the_door_limits(
    text: str,
    ad: str | None,
    otd: str | None,
    label: str,
) -> None:
    from decimal import Decimal

    result = await FixtureCriteriaInterpreter().interpret(
        "Find a Hyundai Tucson Hybrid " + text
    )
    assert result.criteria.max_advertised_price == (Decimal(ad) if ad else None)
    assert result.criteria.max_otd_price == (Decimal(otd) if otd else None)
    assert label in result.criteria.hard_constraints


@pytest.mark.parametrize(
    "text",
    [
        "within 0 miles",
        "within 12.5 miles",
        "within ten miles",
        "under $39,00",
        "under $39,900.123",
        "under $500 a month",
        "under $40k and below $39k",
        "must have AWD. Must have leather seats.",
        "require AWD or heated seats.",
        "require AWD. Avoid AWD.",
        "under $39k CAD",
    ],
)
async def test_unrepresentable_limits_do_not_turn_into_broader_searches(
    text: str,
) -> None:
    with pytest.raises(UnsupportedCriteriaError):
        await FixtureCriteriaInterpreter().interpret(
            "Find a Hyundai Tucson Hybrid " + text
        )


@pytest.mark.parametrize(
    "text",
    [
        "under $400/month",
        "under $500 a week",
        "under $399 per mo",
        "under $40 thousand",
        "under $0",
        "under $40k after taxes",
        "under $40k plus fees",
        "under $40k including fees only",
        "under $40,000 before tax and registration",
        "near Houston or Dallas",
        "within 40 miles of NotHouston",
        "near Houston, OK",
        "near Houston and within 20 miles of Dallas",
        "near Houston. Under $39,900 advertised OTD",
        "near Houston. Must have an exterior.",
        "no interior",
        "must have AWD or no heated seats",
        "not under $39,000",
        "do not require AWD",
        "no more than $39,000 per year",
        "a maximum of $39,500 to $42,000",
    ],
)
async def test_ambiguous_or_unsupported_limits_are_actionable_errors(text: str) -> None:
    with pytest.raises(UnsupportedCriteriaError):
        await FixtureCriteriaInterpreter().interpret(
            "New Hyundai Tucson Hybrid " + text
        )


@pytest.mark.parametrize(
    "text",
    [
        "under $39k including taxes and fees",
        "under $39k all-in",
        "under $39,000 including tax and fees",
        "all in under $39,000",
    ],
)
async def test_explicit_total_budget_is_separate_from_ad_price(text: str) -> None:
    criteria = (
        await FixtureCriteriaInterpreter().interpret(
            "New Hyundai Tucson Hybrid " + text
        )
    ).criteria
    assert criteria.max_advertised_price is None
    assert criteria.max_otd_price == 39000


@pytest.mark.parametrize(
    "text",
    [
        "must have heated seats within 40 miles of Houston, TX.",
        "requires heated seats near Houston. Within 40 miles.",
        "with heated seats within 40 mi of Houston",
        "within 40 miles from the Houston area. Heated seats required.",
        "near Houston, Texas. Within 40 miles. Must have heated seats.",
        "near Houston. Within 40 miles. Must have\nheated seats.",
    ],
)
async def test_independent_requirements_can_surround_the_location(text: str) -> None:
    result = await FixtureCriteriaInterpreter().interpret(
        "New Hyundai Tucson Hybrid " + text
    )
    assert result.criteria.required_features == ["heated seats"]
    assert result.criteria.max_distance_miles == 40
    assert not any("Using Houston" in assumption for assumption in result.assumptions)


async def test_limit_location_and_exclusion_do_not_consume_one_another() -> None:
    result = await FixtureCriteriaInterpreter().interpret(
        "Find a new Hyundai Tucson Hybrid. No sunroof near Houston. "
        "Maximum of $39,850. Prefer grey interior."
    )
    assert result.criteria.excluded_features == ["sunroof"]
    assert result.criteria.max_advertised_price == 39850
    assert result.criteria.preferred_interior_colors == ["Gray"]


async def test_price_qualifier_and_punctuation_do_not_change_default_city() -> None:
    result = await FixtureCriteriaInterpreter().interpret(
        "Find a new Hyundai Tucson Hybrid. Maximum of $39,850 advertised, OTD under $42k."
    )
    assert result.criteria.max_advertised_price == 39850
    assert result.criteria.max_otd_price == 42000
    assert any("Using Houston" in assumption for assumption in result.assumptions)


@pytest.mark.parametrize(
    "text",
    [
        "near Houston. Need heated seats.",
        "near Houston, heated seats required.",
        "near Houston. Must include heated seats.",
        "Heated seats only.",
    ],
)
async def test_short_equipment_requests_still_apply(text: str) -> None:
    result = await FixtureCriteriaInterpreter().interpret(
        "New Hyundai Tucson Hybrid " + text
    )
    assert result.criteria.required_features == ["heated seats"]


@pytest.mark.parametrize(
    "text",
    [
        "prefer heated seats",
        "prefer green interior",
        "leather seats required",
        "no red interior and must have leather seats",
        "require a blue exterior",
        "no brown or blue interiors",
        "under $40k and over $37,000",
        "less than 40k",
        "OTD up to 40k",
        "under $40k down",
        "under $40k or within 30 miles",
        "under $39k or must have heated seats",
        "30 miles or less",
        "within 30 miles or under $39,000",
        "must have AWD or under $39,000",
        "2025 or newer",
        "from 2023 through 2026",
    ],
)
async def test_unsupported_and_either_or_requirements_are_not_dropped(
    text: str,
) -> None:
    with pytest.raises(UnsupportedCriteriaError):
        await FixtureCriteriaInterpreter().interpret(
            "New Hyundai Tucson Hybrid " + text
        )


async def test_a_year_choice_is_not_a_budget_or_feature_alternative() -> None:
    result = await FixtureCriteriaInterpreter().interpret(
        "New 2025 or 2026 Hyundai Tucson Hybrid. Must have AWD. Avoid black or red interiors. "
        "Under $39,950 including taxes & fees."
    )
    assert result.criteria.years == [2025, 2026]
    assert result.criteria.excluded_interior_colors == ["Black", "Red"]
    assert result.criteria.max_otd_price == 39950


@pytest.mark.parametrize(
    "text",
    [
        "AWD and heated seats",
        "with a sunroof",
        "heated seats preferred",
        "with a red interior",
        "with a grey exterior",
        "must have heated seats or AWD",
        "no red or black interior and blue exterior",
        "under $39 k",
        "under $40k or 35000",
        "less than $41,000 before taxes",
        "maximum of $38000 plus TTL",
        "under $40,000 excluding taxes",
        "40,000 or less",
        "budget 38000",
    ],
)
async def test_known_but_unparsed_requirements_need_clarification(text: str) -> None:
    with pytest.raises(UnsupportedCriteriaError):
        await FixtureCriteriaInterpreter().interpret(
            "New Hyundai Tucson Hybrid " + text
        )


async def test_repeated_years_are_a_single_choice() -> None:
    result = await FixtureCriteriaInterpreter().interpret(
        "New 2025 Hyundai Tucson Hybrid. 2025 or 2026. Must have AWD."
    )
    assert result.criteria.years == [2025, 2026]
    assert result.criteria.hard_constraints.count("model year: 2025") == 1


@pytest.mark.parametrize(
    "priority",
    [
        "I care most about true out-the-door price.",
        "We care about the lowest OTD price.",
        "Prioritize the out the door total.",
    ],
)
async def test_a_final_price_priority_does_not_change_a_separate_ad_cap(
    priority: str,
) -> None:
    result = await FixtureCriteriaInterpreter().interpret(
        "New Hyundai Tucson Hybrid under $40,000. I require AWD. " + priority
    )
    assert result.criteria.max_advertised_price == 40000
    assert result.criteria.max_otd_price is None
    assert result.criteria.required_features == ["AWD"]
    assert any(
        "written" in item and "out-the-door" in item for item in result.assumptions
    )


@pytest.mark.parametrize(
    "text",
    [
        "OTD. Under $39,000.",
        "I care about OTD price under $40,000 advertised.",
        "Under $40,000. Prioritize the out-the-door total under $39k advertised.",
    ],
)
async def test_ambiguous_price_labels_still_need_clarification(text: str) -> None:
    with pytest.raises(UnsupportedCriteriaError):
        await FixtureCriteriaInterpreter().interpret(
            "New Hyundai Tucson Hybrid. " + text
        )


@pytest.mark.parametrize(
    "phrase",
    [
        "Under $39k total.",
        "Keep the final price under $39k.",
        "Under $39k O.T.D.",
        "O.T.D. under $39k",
        "Under $39k all-inclusive.",
        "Total price under $39,000",
    ],
)
async def test_a_final_price_cannot_be_read_as_an_ad_limit(phrase: str) -> None:
    response = await FixtureCriteriaInterpreter().interpret(
        "New Hyundai Tucson Hybrid. " + phrase
    )
    assert response.criteria.max_otd_price == 39000
    assert response.criteria.max_advertised_price is None


@pytest.mark.parametrize(
    "phrase",
    [
        "MSRP under $39k.",
        "Sticker price under $39k.",
        "Under $39k MSRP.",
        "Keep my car payment under $500.",
        "Under $400 every month.",
        "Under $400 bi-weekly.",
        "Under $39k. I can live without heated seats.",
        "I could go without AWD.",
        "I'd be okay without a panoramic roof.",
        "Heated seats optional.",
        "Under $38k financed.",
        "Total financed under $38k.",
    ],
)
async def test_other_costs_and_optional_equipment_are_not_hard_filters(
    phrase: str,
) -> None:
    with pytest.raises(UnsupportedCriteriaError):
        await FixtureCriteriaInterpreter().interpret(
            "New Hyundai Tucson Hybrid. " + phrase
        )


@pytest.mark.parametrize(
    "vehicle",
    [
        "2025 Hyundai Tucson Hybrid Limited or 2026 Hyundai Tucson Hybrid SEL Convenience.",
        "Hyundai Tucson Hybrid. 2025 Limited or 2026 SEL Convenience.",
        "2025 Hyundai Tucson Hybrid Limited or 2026 SEL.",
    ],
)
async def test_two_distinct_year_trim_pairs_cannot_be_crossed(vehicle: str) -> None:
    with pytest.raises(UnsupportedCriteriaError, match="separate"):
        await FixtureCriteriaInterpreter().interpret("New " + vehicle)


async def test_blue_trim_is_different_from_a_color_preference() -> None:
    interpreter = FixtureCriteriaInterpreter()
    direct = await interpreter.interpret("New 2025 Hyundai Tucson Hybrid Blue.")
    named = await interpreter.interpret(
        "New 2025 Hyundai Tucson Hybrid. Blue trim only."
    )
    color = await interpreter.interpret(
        "New 2025 Hyundai Tucson Hybrid. I prefer blue."
    )
    assert named.criteria.trims == direct.criteria.trims == ["Blue"]
    assert color.criteria.trims == []
    assert color.criteria.preferred_exterior_colors == ["Blue"]


@pytest.mark.parametrize(
    "goal",
    [
        "CPO Hyundai Tucson Hybrid.",
        "Certified pre-owned Hyundai Tucson Hybrid.",
        "New Hyundai Tucson Hybrid N Line.",
        "New Hyundai Tucson Hybrid XRT.",
        "New Hyundai Tucson Hybrid Limited or Toyota RAV4 Hybrid.",
        "New Hyundai Tucson Hybrid. Blue only.",
        "New Hyundai Tucson Hybrid with leather seats.",
        "New Hyundai Tucson Hybrid Limited. Pearl paint only.",
        "New 2026 or used 2025 Hyundai Tucson Hybrid Limited.",
        "New Hyundai Tucson Hybrid with an unused warranty.",
        "New Hyundai Tucson Hybrid Limited, plug-in only.",
        "New Hyundai Tucson Hybrid Limited within 30 mi. FWD only.",
        "Hyundai Tucson Hybrid Limited. Dallas TX.",
    ],
)
async def test_unrecognized_request_is_a_blocking_ambiguity(goal: str) -> None:
    result = await FixtureCriteriaInterpreter().interpret(goal)
    assert result.unresolved_ambiguities
    assert all(
        "sample" in reason.casefold() for reason in result.unresolved_ambiguities
    )


@pytest.mark.parametrize(
    "goal",
    [
        "Please find me a Hyundai Tucson Hybrid.",
        "I am looking for a new or used 2025 or 2026 Hyundai Tucson Hybrid.",
        "Find a new Hyundai Tucson Hybrid Limited under $40,000. I prefer blue and require AWD.",
        "Show me the 2026 Hyundai Tucson Hybrid Blue trim only.",
        "Find a new Tucson Hybrid. Within 40 miles of Houston. No red interior.",
        "New 2025 Hyundai Tucson Hybrid SEL or SEL Convenience.",
        "Keep the final price under $39k. Hyundai Tucson Hybrid.",
    ],
)
async def test_supported_requests_do_not_need_clarification(goal: str) -> None:
    result = await FixtureCriteriaInterpreter().interpret(goal)
    assert not result.unresolved_ambiguities
    if not result.criteria.trims:
        assert any("No trim" in item for item in result.assumptions)


async def test_explicit_sel_and_sel_convenience_do_not_collapse_into_one_trim() -> None:
    result = await FixtureCriteriaInterpreter().interpret(
        "New 2025 Hyundai Tucson Hybrid SEL or SEL Convenience."
    )
    assert set(result.criteria.trims) == {"SEL", "SEL Convenience"}
