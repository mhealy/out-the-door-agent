"""Check a partner snapshot locally without printing rows or contacting a service."""

import argparse
from pathlib import Path

from app.providers.dealer_feed import COLUMNS, read_feed, utcnow
from app.services.dealer_search import FRESH_FOR


def main(args: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument(
        "--template", action="store_true", help="Print just the CSV header."
    )
    group.add_argument("file", type=Path, nargs="?")
    options = parser.parse_args(args)
    if options.template:
        print(",".join(COLUMNS))
        return 0
    now = utcnow()
    report = read_feed(options.file, "77002", now)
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
    return 1 if report.problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
