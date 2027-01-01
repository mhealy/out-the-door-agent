"""A dealer can keep its own export layout. No partial deliveries go live."""

import io
import json
import os
import sys
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path

import pytest

from app.dealer_feed import main
from app.providers.dealer_feed import COLUMNS, read_feed

NOW = datetime(2026, 12, 28, 16, 0, tzinfo=UTC)
HEADER = "Unit,Stock,Vendor price,Type,Available,Terms,Options,Odo,As of,Private memo"
ROW = 'R1,A-177,"$32,176.85",N,Yes,C,Heated seats;AWD,"1,240 mi",2026-12-27T17:00:00-05:00,never import'
LAYOUT = {
    "columns": {
        "listing_id": "Unit",
        "stock": "Stock",
        "price": "Vendor price",
        "condition": "Type",
        "availability": "Available",
        "price_terms": "Terms",
        "features": "Options",
        "mileage": "Odo",
        "updated_at": "As of",
    },
    "dealer": {"dealer_id": "D-01", "dealer": "Fictional store", "dealer_zip": "77005"},
    "values": {
        "condition": {"N": "new", "U": "used"},
        "availability": {"Yes": "listed", "No": "removed"},
        "price_terms": {"C": "conditional", "U": "unconditional"},
    },
    "feature_separator": ";",
}


@pytest.fixture
def delivery(tmp_path, monkeypatch):
    incoming = tmp_path / "private-dealer.csv"
    incoming.write_text(f"\ufeff{HEADER}\r\n{ROW}\r\n", encoding="utf-8")
    mapping = tmp_path / "map.json"
    mapping.write_text(json.dumps(LAYOUT))
    target = tmp_path / "market.csv"
    monkeypatch.setenv("OTD_INVENTORY_CSV", str(target))
    return incoming, mapping, target


def test_documented_partner_kit_matches_the_reader(delivery):
    examples = Path(__file__).resolve().parents[3] / "docs" / "inventory"
    assert (examples / "template.csv").read_text().splitlines() == [",".join(COLUMNS)]
    assert (
        main(
            [
                "--map",
                str(examples / "example-map.json"),
                "--publish",
                str(examples / "fictional-export.csv"),
            ]
        )
        == 0
    )
    _, _, target = delivery
    ads = read_feed(target, "77002", NOW).page.ads
    assert [row.availability for row in ads] == ["listed", "listed", "removed"]
    assert [row.price_terms for row in ads] == [
        "unconditional",
        "conditional",
        "unknown",
    ]
    assert "omitted" not in target.read_text()


def test_interrupting_publication_keeps_only_the_previous_snapshot(
    delivery, monkeypatch
):
    incoming, mapping, target = delivery
    args = [str(incoming), "--map", str(mapping), "--publish"]
    assert main(args) == 0
    original = target.read_bytes()
    incoming.write_text(incoming.read_text().replace("32,176.85", "39,900.00"))

    def unavailable(*_):
        raise OSError()

    monkeypatch.setattr(os, "replace", unavailable)
    assert main(args) != 0
    assert target.read_bytes() == original
    assert set(target.parent.iterdir()) == set(delivery)


def test_operator_checks_first_then_atomically_publishes_only_reviewed_fields(
    delivery, capsys
):
    incoming, mapping, target = delivery
    args = [str(incoming), "--map", str(mapping)]
    assert main(args) == 0
    assert not target.exists()
    assert main([*args, "--publish"]) == 0
    page = read_feed(target, "77002", NOW).page
    assert page.status == "ok" and len(page.ads) == 1
    ad = page.ads[0]
    assert (ad.listing_id, ad.stock) == ("R1", "A-177")
    assert ad.dealer_id == "D-01" and ad.dealer == "Fictional store"
    assert ad.distance_miles and ad.mileage == 1240
    assert ad.condition == "new" and ad.availability == "listed"
    assert ad.price == Decimal("32176.85") and ad.price_terms == "conditional"
    assert ad.features == ["Heated seats", "AWD"]
    assert ad.updated_at == datetime(2026, 12, 27, 22, tzinfo=UTC)
    assert "never import" not in target.read_text()
    assert "Private memo" not in target.read_text()
    if os.name == "posix":
        assert target.stat().st_mode & 0o077 == 0
    incoming.write_text(incoming.read_text().replace("32,176.85", "39,900.00"))
    old = target.stat()
    assert main([*args, "--publish"]) == 0
    assert target.stat().st_ino != old.st_ino
    assert read_feed(target, "77002", NOW).page.ads[0].price == Decimal(39900)
    log = capsys.readouterr().out
    for hidden in (
        "never import",
        "A-177",
        "R1",
        "32,176",
        "Fictional store",
        "private-dealer",
    ):
        assert hidden not in log


@pytest.mark.parametrize(
    "bad",
    [
        ROW.replace(",Yes,", ",Maybe,"),
        ROW.replace("32,176.85", "32.176,85"),
        ROW.replace("32,176.85", "32,176.859"),
        ROW.replace("1,240 mi", "1,240 km"),
        ROW.replace(",N,", ",x,"),
        ROW.replace(",C,", ",unconditional,"),
        ROW + ",extra",
    ],
)
def test_a_malformed_delivery_never_replaces_the_previous_snapshot(
    delivery, bad, capsys
):
    incoming, mapping, target = delivery
    args = [str(incoming), "--map", str(mapping), "--publish"]
    assert main(args) == 0
    previous = target.read_bytes()
    incoming.write_text(f"{HEADER}\n{ROW}\n{bad}\n")
    assert main(args) != 0
    assert target.read_bytes() == previous
    log = capsys.readouterr().out
    assert "never import" not in log and "Row 3" in log


def test_publication_never_substitutes_a_file_time_for_a_source_update(delivery):
    incoming, mapping, target = delivery
    incoming.write_text(incoming.read_text().replace("2026-12-27T17:00:00-05:00", ""))
    assert main([str(incoming), "--map", str(mapping), "--publish"]) == 0
    assert read_feed(target, "77002", NOW).page.ads[0].updated_at is None


def test_independent_count_stops_a_valid_but_truncated_delivery(delivery, capsys):
    incoming, mapping, target = delivery
    args = [str(incoming), "--map", str(mapping), "--expected-rows", "2"]
    second = ROW.replace("R1,A-177", "R2,A-178").replace(",Yes,", ",No,")
    incoming.write_text(f"{HEADER}\n{ROW}\n{second}\n")
    assert main(args) == 0
    assert not target.exists()
    assert main([*args, "--publish"]) == 0
    previous = target.read_bytes()
    for data in (ROW, f"{ROW}\n{second}\n{second}"):
        incoming.write_text(f"{HEADER}\n{data}\n")
        assert main(args) == 1
        assert main([*args, "--publish", "--allow-empty"]) == 1
        assert target.read_bytes() == previous
    log = capsys.readouterr().out
    assert "Expected 2 rows" in log and "A-177" not in log and "never import" not in log


def test_expected_count_includes_repeats_and_never_authorizes_empty_stock(
    delivery, monkeypatch
):
    _, _, target = delivery

    def submit(data, count, *flags):
        monkeypatch.setattr(sys, "stdin", io.TextIOWrapper(io.BytesIO(data)))
        return main(["-", "--expected-rows", count, "--publish", *flags])

    body = b"listing_id\nR1\nR1\n"
    assert submit(body, "1") == 1
    assert not target.exists()
    assert submit(body, "2") == 0
    previous = target.read_bytes()
    assert submit(b"listing_id\n", "0") == 1
    assert submit(b"listing_id\n", "2", "--allow-empty") == 1
    assert target.read_bytes() == previous
    assert submit(b"listing_id\n", "0", "--allow-empty") == 0
    assert read_feed(target, "77002", NOW).page.ads == []


@pytest.mark.parametrize("invalid", ["-1", "5001", "3.5"])
def test_rejects_an_impossible_store_total(delivery, invalid):
    incoming, _, target = delivery
    with pytest.raises(SystemExit) as error:
        main([str(incoming), "--expected-rows", invalid, "--publish"])
    assert error.value.code == 2
    assert not target.exists()


@pytest.mark.parametrize(
    "bad",
    [
        {"columns": {"listing_id": "Missing"}},
        {"columns": {"listing_id": "Unit", "vin": "Unit"}},
        {"columns": {"listing_id": "Unit", "email": "Private memo"}},
        {"columns": {"listing_id": "Unit", "dealer": "Stock"}},
        {"columns": {"listing_id": "Unit", "distance_miles": "Odo"}},
        {"dealer": {"availability": "listed"}},
        {"dealer": {"price_terms": "unconditional"}},
        {"dealer": {"updated_at": "now"}},
        {"values": {"price": {"": "0"}}},
        {"values": {"availability": {"": "listed"}}},
        {"values": {"availability": {"unknown": "listed"}}},
        {"values": {"price_terms": {"C": "wrong"}}},
        {"feature_separator": "#"},
        {"other": "unused"},
    ],
)
def test_mapping_rejects_invented_evidence_and_ambiguous_headers(delivery, bad, capsys):
    incoming, mapping, target = delivery
    mapping.write_text(json.dumps(LAYOUT | bad))
    assert main(["--publish", str(incoming), "--map", str(mapping)]) != 0
    assert not target.exists()
    log = capsys.readouterr().out
    assert log and "private-dealer" not in log and "never import" not in log


def test_malformed_and_duplicate_mapping_keys_fail_closed(delivery, capsys):
    incoming, mapping, target = delivery
    for data in [
        b"\x80",
        b"not JSON",
        b'{"columns":{"listing_id":"A","listing_id":"Unit"}}',
        b" " * 65_536 + b"{}",
    ]:
        mapping.write_bytes(data)
        assert main([str(incoming), "--map", str(mapping), "--publish"]) != 0
        assert not target.exists()
    assert "private-dealer" not in str(capsys.readouterr())


def test_input_from_pipe_supports_intentional_withdrawal_and_unknowns(
    delivery, monkeypatch
):
    _, _, target = delivery

    def submit(data: bytes, *flags):
        monkeypatch.setattr(sys, "stdin", io.TextIOWrapper(io.BytesIO(data)))
        return main(["-", "--publish", *flags])

    assert submit(b"listing_id,price\nR1,0\n") == 0
    row = read_feed(target, "77002", NOW).page.ads[0]
    assert row.price is None and row.availability == "unknown"
    previous = target.read_bytes()
    assert submit(b"listing_id\n") != 0
    assert submit(b"listing_id,extra\n", "--allow-empty") != 0
    assert submit(b"listing_id\n" + b"A" * 4_194_304) != 0
    assert previous == target.read_bytes()
    assert submit(b"listing_id\n", "--allow-empty") == 0
    page = read_feed(target, "77002", NOW).page
    assert page.status == "ok" and not page.ads


@pytest.mark.parametrize(
    "dest",
    ["", "inventory.csv", ".env", "directory", "symlink", "unrelated.csv", "same"],
)
def test_never_clobber_local_files_or_follow_target_links(delivery, monkeypatch, dest):
    incoming, mapping, target = delivery
    previous = incoming.read_bytes()
    if dest == "symlink":
        target.symlink_to(incoming)
    elif dest == "directory":
        target.mkdir()
    elif dest == "same":
        target = incoming
    elif dest in (".env", "unrelated.csv"):
        target = target.with_name(dest)
        target.write_text("ignore me\n")
    monkeypatch.setenv(
        "OTD_INVENTORY_CSV", dest if dest in ("", "inventory.csv") else str(target)
    )
    assert main([str(incoming), "--map", str(mapping), "--publish"]) != 0
    assert previous == incoming.read_bytes()
    if dest == "symlink":
        assert target.is_symlink()
    if dest in (".env", "unrelated.csv"):
        assert target.read_text() == "ignore me\n"
