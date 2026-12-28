"""Check a partner export locally. Optionally replace the server's configured CSV."""

import argparse
import csv
import io
import os
import sys
from datetime import datetime
from pathlib import Path
from tempfile import NamedTemporaryFile

from app.config import Settings
from app.domain.dealer_search import Ad
from app.providers.dealer_feed import MAX_ROWS, MAX_SIZE, parse_csv, read_feed, utcnow
from app.providers.dealer_layout import COLUMNS, read_layout
from app.services.dealer_search import FRESH_FOR


def _serialize(rows: list[Ad]) -> bytes:
    stream = io.StringIO(newline="")
    writer = csv.DictWriter(stream, fieldnames=COLUMNS, extrasaction="ignore")
    writer.writeheader()
    for ad in rows:
        data = ad.model_dump(mode="json", exclude_none=True)
        for field in ("features", "absent_features"):
            data[field] = "|".join(data[field])
        writer.writerow(data)
    return stream.getvalue().encode("utf-8")


def _publish(rows: list[Ad], now: datetime, source: Path) -> None:
    target = Path(Settings().inventory_csv)
    if (
        not target.is_absolute()
        or target.suffix.lower() != ".csv"
        or target.is_symlink()
        or target.resolve() == source.resolve()
        or (target.exists() and read_feed(target, "77002", now).page.status != "ok")
    ):
        raise ValueError("Invalid inventory destination.")
    data = _serialize(rows)
    # Detect size growth or loss of precision before touching the last delivery.
    check = parse_csv(data, "77002", now)
    if check.problems or check.page.ads != rows:
        raise ValueError("Unable to reproduce the validated input.")
    with NamedTemporaryFile(dir=target.parent, delete=False) as tmp:
        temp = Path(tmp.name)
        try:
            tmp.write(data)
            tmp.flush()
            os.fsync(tmp.fileno())
            tmp.close()
            os.replace(temp, target)
        finally:
            temp.unlink(missing_ok=True)


def main(args: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument(
        "--template", action="store_true", help="Print just the CSV header."
    )
    group.add_argument(
        "file", type=Path, nargs="?", help="Dealer CSV or - for standard input."
    )
    parser.add_argument(
        "--map", type=Path, help="Local JSON file with column and code translations."
    )
    parser.add_argument(
        "--publish", action="store_true", help="Replace OTD_INVENTORY_CSV if valid."
    )
    parser.add_argument(
        "--allow-empty",
        action="store_true",
        help="Allow an intentional withdrawal of all stock.",
    )
    parser.add_argument(
        "--expected-rows",
        type=int,
        help="Require the store's record count, including repeats and removals but excluding the header.",
    )
    options = parser.parse_args(args)
    expected = options.expected_rows
    if expected is not None and (options.template or not 0 <= expected <= MAX_ROWS):
        parser.error(
            f"Use --expected-rows with a file and a count from 0 to {MAX_ROWS}."
        )
    if options.template:
        print(",".join(COLUMNS))
        return 0
    now = utcnow()
    try:
        layout = read_layout(options.map) if options.map else None
        if options.file == Path("-"):
            report = parse_csv(
                sys.stdin.buffer.read(MAX_SIZE + 1), "77002", now, layout
            )
        else:
            report = read_feed(options.file, "77002", now, layout)
    except (OSError, ValueError, RecursionError):
        print(
            "Check the input and mapping. Use a UTF-8 JSON object with unique keys and permitted columns."
        )
        return 1
    rows = report.page.ads
    print(f"{len(rows)} valid rows. {len(report.problems)} problems.")
    for problem in report.problems[:20]:
        print(problem)
    if rows:
        print(
            sum(not (r.dealer and r.dealer_id and (r.vin or r.stock)) for r in rows),
            "without a seller and vehicle reference.",
        )
        print(
            sum(r.distance_miles is None for r in rows),
            "without a usable dealer ZIP area.",
        )
        print(
            sum(
                not (r.updated_at and now - FRESH_FOR < r.updated_at <= now)
                for r in rows
            ),
            "without an update in the last 48 hours.",
        )
        print(
            sum(r.price_terms != "unconditional" or r.price is None for r in rows),
            "without an unconditional ad amount.",
        )
    if report.problems:
        return 1
    if expected is not None and len(rows) != expected:
        print(
            f"Expected {expected} rows but received {len(rows)}. Check the full delivery."
        )
        return 1
    if options.publish:
        if not rows and not options.allow_empty:
            print("No rows. Use --allow-empty only to withdraw all cars.")
            return 1
        try:
            _publish(rows, now, options.file)
        except (OSError, ValueError, RuntimeError):
            print(
                "Could not publish. Use a separate absolute OTD_INVENTORY_CSV path, a valid existing feed or a new file, and a writable folder. Verify the normalized file fits 4 MiB."
            )
            return 1
        print("Published the validated dealer snapshot.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
