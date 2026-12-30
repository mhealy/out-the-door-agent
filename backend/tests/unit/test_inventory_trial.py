"""A quality check needs independent evidence. No customer rows in reports."""

import json
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest

from app.dealer_feed import _serialize
from app.domain.dealer_search import Ad, Filters
from app.inventory_pilot import main
from app.services.inventory_trial import compare_feeds

NOW = datetime(2026, 12, 27, 18, tzinfo=UTC)
AREA = Filters(zip_code="77002", radius=25, required=["AWD"], price_limit="32000")


def ad(i=1, **changes):
    return Ad.model_validate(
        {
            "dealer_id": "seller-x",
            "dealer": "Private example",
            "dealer_zip": "77005",
            "listing_id": "unit-" + str(i),
            "vin": "1TEST2345T" + str(i).zfill(7),
            "year": 2026,
            "make": "Alder",
            "model": "Cove",
            "trim": "Touring",
            "stock": "S-" + str(i),
            "condition": "new",
            "availability": "listed",
            "features": ["All wheel drive"],
            "distance_miles": 4.5,
            "distance_basis": "zip",
            "updated_at": NOW - timedelta(minutes=1),
            "price": "29870.20",
            "price_terms": "unconditional",
        }
        | changes
    )


def test_count_distinct_pairs_without_screen_cutoff_and_only_charge_for_verified_matches():
    truth = [ad(i) for i in range(73)]
    observed = [
        *truth[1:],
        truth[1],
        ad(74),
        ad(75, vin=None),
        ad(76, dealer_id=None),
        ad(10, dealer_id="seller-y"),
        ad(10, dealer_id="seller-y", price="27500"),
    ]
    report = compare_feeds(observed, truth, AREA, NOW, Decimal("7.20"))
    assert report["candidate"]["rows"] == 78
    assert report["candidate"]["exact_repeats"] == 1
    assert report["candidate"]["without_seller_or_vin"] == 2
    assert report["candidate"]["shared_vins"] == 1
    assert report["candidate"]["ambiguous_pairs"] == 1
    assert report["candidate"]["seller_vin_pairs"] == 74
    assert report["reference"]["usable_pairs"] == 73
    assert report["candidate_only"] == 2
    assert report["reference_only"] == 1
    assert report["usable_reference_missing"] == 1
    assert report["verified_usable"] == 72
    assert report["cost_per_verified_usd"] == "0.10000000"
    assert "seller-" not in json.dumps(report)


def test_separate_sellers_reused_stock_withdrawn_stock_and_contradictory_records():
    truth = [ad(), ad(2), ad(3, availability="removed"), ad(4), ad(5)]
    rows = [
        ad(),
        ad(99, stock="S-2"),
        ad(3),
        ad(4),
        ad(4, trim="Sport"),
        ad(5, dealer_id="seller-y"),
    ]
    report = compare_feeds(rows, truth, AREA, NOW)
    assert report["verified_usable"] == 1
    assert report["stock_with_different_vin"] == 1
    assert report["listed_against_inactive"] == 1
    assert report["paired"] == 3
    assert report["paired_ambiguous"] == 1
    assert report["usable_reference_missing"] == 2
    assert report["cost_per_verified_usd"] is None


@pytest.mark.parametrize(
    ("observed", "key"),
    [
        ({"trim": "Sport"}, "vehicle_differences"),
        ({"dealer_zip": "77010"}, "vehicle_differences"),
        ({"trim": None}, "vehicle_incomplete"),
        ({"stock": "REUSED"}, "stock_differences"),
        ({"price": "29870.21"}, "price_differences"),
        ({"price": None, "price_terms": "unknown"}, "price_incomplete"),
        ({"price_terms": "unknown"}, "terms_incomplete"),
        (
            {"price_terms": "conditional", "price_note": "With financing"},
            "terms_differences",
        ),
        ({"updated_at": None}, "unknown_time"),
        ({"updated_at": NOW + timedelta(seconds=1)}, "unknown_time"),
        ({"updated_at": NOW - timedelta(hours=48)}, "stale"),
        ({"availability": "unknown"}, "unknown_availability"),
        ({"features": []}, "unconfirmed"),
    ],
)
def test_wrong_missing_or_stale_evidence_never_earns_a_verified_lead(observed, key):
    result = compare_feeds([ad(**observed)], [ad()], AREA, NOW, Decimal(50))
    assert result.get(key, result["candidate"].get(key)) == 1
    assert result["verified_usable"] == 0
    assert result["cost_per_verified_usd"] is None


def test_conflicting_certification_never_counts_as_equivalent_used_vehicles():
    observed = ad(condition="used", certified=True)
    truth = ad(condition="used", certified=False)
    report = compare_feeds([observed], [truth], AREA, NOW)
    assert report["vehicle_differences"] == 1 and report["verified_usable"] == 0


def test_reference_must_be_usable_too_and_same_stock_may_exist_at_other_locations():
    truth = [ad(1), ad(1, year=2024), ad(2, features=[]), ad(3), ad(4)]
    rows = [ad(), ad(2), ad(3), ad(4), ad(5, dealer_id="seller-y", stock="S-1")]
    result = compare_feeds(rows, truth, AREA, NOW, Decimal("0.0015"))
    assert result["stock_with_different_vin"] == 0
    assert result["verified_usable"] == 2
    assert result["paired_ambiguous"] == 1
    assert result["cost_per_verified_usd"] == "0.00075000"
    assert (
        compare_feeds([ad()], [ad()], AREA, NOW, Decimal(0))["cost_per_verified_usd"]
        == "0.00000000"
    )


def test_run_is_read_only_rejects_same_input_or_invalid_data_and_reports_no_rows(
    tmp_path, capsys
):
    source, truth, config = (
        tmp_path / x for x in ("candidate.csv", "source-of-truth.csv", "trial.json")
    )
    source.write_bytes(_serialize([ad(1), ad(2, price="28000")]))
    truth.write_bytes(_serialize([ad(1), ad(2)]))
    example = {
        "as_of": NOW.isoformat(),
        "filters": AREA.model_dump(mode="json"),
        "total_cost_usd": "0.0015",
    }
    config.write_text(json.dumps(example))
    args = [str(source), str(truth), "--trial", str(config)]
    assert main(args) == 0
    report = capsys.readouterr().out
    assert json.loads(report)["verified_usable"] == 1
    for text in [
        "Private",
        "1TEST",
        "S-1",
        "29870",
        "77002",
        "seller-x",
        "Alder",
        "unit-",
        "AWD",
        str(tmp_path),
    ]:
        assert text not in report
    assert main([str(source), str(source), *args[2:]]) == 1
    assert main([str(source), str(tmp_path / "missing.csv"), *args[2:]]) == 1
    for bad in [
        {**example, "as_of": "2025-04-25T04:22:00"},
        {**example, "total_cost_usd": "-0.10"},
        {**example, "total_cost_usd": "nan"},
        {**example, "filters": {"zip_code": "77002", "radius": 0}},
        {**example, "filters": {"zip_code": "00000", "radius": 25}},
    ]:
        config.write_text(json.dumps(bad))
        assert main(args) == 1
    config.write_text(json.dumps(example)[:-1] + ',"as_of":"2025-12-20T00:00:00Z"}')
    assert main(args) == 1
    config.write_text(json.dumps(example))
    source.write_bytes(source.read_bytes() + b"SECRET,garbage\n")
    assert main(args) == 1
    failures = capsys.readouterr()
    for text in [
        "SECRET",
        "seller-x",
        "29870",
        "77002",
        "source-of-truth",
        str(tmp_path),
    ]:
        assert text not in failures.out + failures.err
    assert truth.read_bytes() == _serialize([ad(1), ad(2)])
