from fastapi.testclient import TestClient

from app.dependencies import get_criteria_interpreter, get_inventory_provider
from app.domain.criteria import CriteriaExtractionResult, VehicleSearchCriteria
from app.domain.vehicle import VehicleListing
from app.main import app


def test_search_uses_configured_provider_dependencies() -> None:
    class StubInterpreter:
        async def interpret(self, goal: str) -> CriteriaExtractionResult:
            assert goal == "provider boundary"
            return CriteriaExtractionResult(
                criteria=VehicleSearchCriteria(
                    make="Toyota",
                    model="RAV4",
                    condition="either",
                    home_location="Dallas, TX",
                    max_distance_miles=25,
                )
            )

    class StubInventoryProvider:
        async def search(self, criteria: VehicleSearchCriteria) -> list[object]:
            assert criteria.make == "Toyota"
            return []

    app.dependency_overrides[get_criteria_interpreter] = StubInterpreter
    app.dependency_overrides[get_inventory_provider] = StubInventoryProvider
    try:
        with TestClient(app) as client:
            response = client.post(
                "/candidates/search", json={"goal": "provider boundary"}
            )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert response.json()["interpretation"]["criteria"]["make"] == "Toyota"


def test_search_rejects_unsupported_fixture_vehicle_without_rewriting() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/candidates/search", json={"goal": "Find me a Toyota RAV4"}
        )

    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "unsupported_fixture_criteria"
    assert "Hyundai Tucson Hybrid" in response.json()["detail"]["message"]


def test_search_rejects_unsupported_fixture_location_without_rewriting() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/candidates/search",
            json={"goal": "Find me a Hyundai Tucson Hybrid near Dallas"},
        )

    assert response.status_code == 422
    assert "Houston" in response.json()["detail"]["message"]


def test_search_rejects_distance_from_unsupported_fixture_location() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/candidates/search",
            json={
                "goal": "Find me a Hyundai Tucson Hybrid within 40 miles from Dallas"
            },
        )

    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "unsupported_fixture_criteria"
    assert "Dallas" in response.json()["detail"]["message"]


def test_search_returns_interpretation_and_only_qualified_candidates() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/candidates/search",
            json={
                "goal": "Find a new 2025 or 2026 Hyundai Tucson Hybrid Limited within "
                "40 miles of Houston under $40,000. I prefer blue and require AWD."
            },
        )

    assert response.status_code == 200
    payload = response.json()
    assert payload["interpretation"]["criteria"]["max_distance_miles"] == 40
    assert payload["interpretation"]["criteria"]["hard_constraints"]
    assert 1 <= len(payload["candidates"]) <= 5
    assert all(item["distance_miles"] <= 40 for item in payload["candidates"])
    assert all(
        float(item["advertised_price"]) <= 40000 for item in payload["candidates"]
    )


def test_search_returns_empty_without_relaxing_constraints() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/candidates/search",
            json={
                "goal": "Find a new Hyundai Tucson Hybrid under $1,000 near Houston."
            },
        )

    assert response.status_code == 200
    assert response.json()["candidates"] == []


def test_sample_missing_and_conflicting_equipment_are_separate() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/candidates/search",
            json={
                "goal": "New Hyundai Tucson Hybrid near Houston. Must have heated seats."
            },
        )

    assert response.status_code == 200
    data = response.json()
    assert [row["id"] for row in data["candidates"]] == ["baytown-blue", "katy-blue"]
    assert data["qualified_count"] == 2
    assert data["confirmation_count"] == 1
    [question] = data["needs_confirmation"]
    assert question["listing"]["id"] == "houston-white"
    assert any("heated seats" in message for message in question["questions"])


def test_sample_no_sunroof_is_not_proved_by_omission() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/candidates/search",
            json={"goal": "New Hyundai Tucson Hybrid. No sunroof."},
        )
    assert response.status_code == 200
    data = response.json()
    assert data["candidates"] == []
    assert data["confirmation_count"] == 3
    assert all("sunroof" in row["questions"][0] for row in data["needs_confirmation"])


def test_a_cap_on_the_final_total_always_needs_a_written_offer() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/candidates/search",
            json={
                "goal": "New Hyundai Tucson Hybrid within 30 miles of Houston under $40k OTD."
            },
        )
    assert response.status_code == 200
    data = response.json()
    assert data["candidates"] == []
    assert data["confirmation_count"] == 2
    assert {row["listing"]["id"] for row in data["needs_confirmation"]} == {
        "houston-white",
        "katy-blue",
    }
    assert all("$40,000" in row["questions"][0] for row in data["needs_confirmation"])


def test_zero_mile_limit_is_explained_without_internal_error() -> None:
    with TestClient(app, raise_server_exceptions=False) as client:
        response = client.post(
            "/candidates/search",
            json={"goal": "New Hyundai Tucson Hybrid within 0 miles of Houston."},
        )
    assert response.status_code == 422
    assert "mile" in response.json()["detail"]["message"]


def test_shortlist_counts_and_missing_evidence_do_not_relax_other_limits() -> None:
    from app.providers.inventory import FixtureInventoryProvider

    class ManyCars:
        async def search(self, criteria: VehicleSearchCriteria):
            [car, *_] = await FixtureInventoryProvider().search(criteria)

            def row(key: str, **changes):
                return car.model_copy(update={"id": key, "dealer_id": key, **changes})

            return [
                *(row(str(i)) for i in range(9)),
                row("over", distance_miles=41, advertised_price=None),
                row("missing", trim=None, advertised_price=None, distance_miles=None),
                row("wrong", trim="SE", distance_miles=None),
            ]

    app.dependency_overrides[get_inventory_provider] = ManyCars
    try:
        with TestClient(app) as client:
            response = client.post(
                "/candidates/search",
                json={
                    "goal": "New Hyundai Tucson Hybrid Limited within 40 miles of Houston under $40,000."
                },
            )
    finally:
        del app.dependency_overrides[get_inventory_provider]

    assert response.status_code == 200
    data = response.json()
    assert data["qualified_count"] == 9
    assert len(data["candidates"]) == 5
    assert data["confirmation_count"] == 1
    [question] = data["needs_confirmation"]
    assert question["listing"]["id"] == "missing"
    assert len(question["questions"]) == 3


def test_under_stays_strict_and_up_to_includes_the_boundary() -> None:
    with TestClient(app) as client:
        for phrase, expected, operator in (
            ("under $37,800", ["houston-white"], "<"),
            ("below $37,800", ["houston-white"], "<"),
            ("less than $37,800", ["houston-white"], "<"),
            ("up to $37,800", ["houston-white", "baytown-blue"], "<="),
            ("at most $37,800", ["houston-white", "baytown-blue"], "<="),
        ):
            data = client.post(
                "/candidates/search",
                json={"goal": "New Hyundai Tucson Hybrid " + phrase},
            ).json()
            assert [row["id"] for row in data["candidates"]] == expected
            constraints = data["interpretation"]["criteria"]["hard_constraints"]
            assert f"advertised price {operator} $37,800" in constraints


def test_ad_and_written_caps_preserve_their_separate_boundaries() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/candidates/search",
            json={
                "goal": "New Hyundai Tucson Hybrid up to $37,800 advertised. Under $39k O.T.D."
            },
        )
    assert response.status_code == 200
    data = response.json()
    assert data["qualified_count"] == 0
    assert data["confirmation_count"] == 2
    assert all(
        "under $39,000" in car["questions"][0] for car in data["needs_confirmation"]
    )


def test_radius_is_strict_only_when_requested() -> None:
    with TestClient(app) as client:
        for phrase, expected in (("under", 1), ("within", 2)):
            data = client.post(
                "/candidates/search",
                json={
                    "goal": f"New 2025 Hyundai Tucson Hybrid {phrase} 34 miles from Houston."
                },
            ).json()
            assert data["qualified_count"] == expected


def test_wider_radius_keeps_the_unidentified_car_outside_agent_selection() -> None:
    with TestClient(app) as client:
        data = client.post(
            "/candidates/search",
            json={
                "goal": "New 2025 Hyundai Tucson Hybrid Limited within 155 miles of Houston. Under $37,500 advertised."
            },
        ).json()
    assert [row["id"] for row in data["candidates"]] == ["houston-white"]
    [row] = data["needs_confirmation"]
    assert row["listing"]["id"] == "too-far"
    assert "VIN" in row["questions"][0] and "stock" in row["questions"][0]


def test_unrecognized_qualifiers_cannot_contact_inventory_or_return_matches() -> None:
    class NoSearch:
        async def search(self, criteria: VehicleSearchCriteria) -> list[VehicleListing]:
            raise AssertionError("Clarify the goal before querying the provider.")

    app.dependency_overrides[get_inventory_provider] = NoSearch
    try:
        with TestClient(app) as client:
            for goal in (
                "CPO Hyundai Tucson Hybrid.",
                "Certified pre-owned Hyundai Tucson Hybrid.",
                "New Hyundai Tucson Hybrid N Line.",
                "New Hyundai Tucson Hybrid XRT.",
                "New Hyundai Tucson Hybrid Limited or Toyota RAV4 Hybrid.",
                "New Hyundai Tucson Hybrid. Blue only.",
                "New Hyundai Tucson Hybrid with leather seats.",
            ):
                response = client.post("/candidates/search", json={"goal": goal})
                assert response.status_code == 422, goal
                error = response.json()["detail"]
                assert error["code"] == "unsupported_fixture_criteria"
                assert "sample" in error["message"].lower()
    finally:
        del app.dependency_overrides[get_inventory_provider]
