"""Read an operator-provided snapshot. No browser-selected paths or remote fetches."""

import csv
import io
import re
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from fastapi.concurrency import run_in_threadpool
from pydantic import ValidationError

from app.domain.dealer_search import Ad, InventoryPage, Lookup
from app.providers.dealer_layout import COLUMNS, MISSING, DealerLayout
from app.services.zip_distance import distance_miles, zip_point

MAX_SIZE = 4 * 1024 * 1024
MAX_ROWS = 5_000


def utcnow() -> datetime:
    return datetime.now(UTC)


@dataclass(frozen=True)
class FeedReport:
    page: InventoryPage
    problems: list[str]


def _value(field: str, text: str):
    value = text.strip()
    if value.casefold() in MISSING:
        return None
    if field in {"year", "mileage"} and re.fullmatch("[0-9]{1,7}", value):
        return int(value)
    if field in {"price", "msrp"} and re.fullmatch(r"0+(\.0{1,2})?", value):
        return None
    if field in {"features", "absent_features"}:
        return [item.strip() for item in value.split("|")]
    if field == "certified":
        return {"true": True, "false": False}.get(value.lower(), value)
    if field in {"availability", "condition", "price_terms"}:
        return value.lower()
    if field in {"state", "vin"}:
        return value.upper()
    if field == "updated_at" and not re.match(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T", value):
        # Pydantic also accepts epoch strings. Require a timestamp with timezone.
        return "invalid"
    return value


def _parse_row(values: dict[str, str], zip_code: str) -> Ad:
    fields = {k: v for k, text in values.items() if (v := _value(k, text)) is not None}
    distance = distance_miles(zip_code, fields.get("dealer_zip"))
    return Ad.model_validate(
        {
            **fields,
            "distance_miles": distance,
            "distance_basis": "zip" if distance is not None else None,
        }
    )


def read_feed(
    path: Path,
    zip_code: str,
    now: datetime,
    layout: DealerLayout | None = None,
) -> FeedReport:
    try:
        if not path.is_file():
            raise OSError
        with path.open("rb") as stream:
            raw = stream.read(MAX_SIZE + 1)
    except OSError:
        return FeedReport(
            InventoryPage(status="unavailable", observed_at=now),
            ["Cannot open the configured file."],
        )
    return parse_csv(raw, zip_code, now, layout)


def parse_csv(
    raw: bytes,
    zip_code: str,
    now: datetime,
    layout: DealerLayout | None = None,
) -> FeedReport:
    def error(reason: str) -> FeedReport:
        return FeedReport(InventoryPage(status="invalid", observed_at=now), [reason])

    if len(raw) > MAX_SIZE:
        return error("The file exceeds 4 MiB.")
    rows: list[Ad] = []
    problems: list[str] = []
    try:
        source = csv.reader(
            io.StringIO(raw.decode("utf-8-sig"), newline=""), strict=True
        )
        columns = next(source, [])
        if len(set(columns)) != len(columns) or not all(columns):
            return error("Use nonempty, distinct column names.")
        if layout and set(layout.columns.values()).difference(columns):
            return error("A mapped column is absent from the file.")
        if not layout and (
            "listing_id" not in columns or set(columns).difference(COLUMNS)
        ):
            return error(
                "Use the template header with a listing_id and no extra or repeated fields."
            )
        for index, values in enumerate(source, 2):
            if index - 1 > MAX_ROWS:
                return error("The file exceeds 5,000 rows.")
            if len(values) != len(columns):
                problems.append(f"Row {index} has the wrong field count.")
                continue
            try:
                row = dict(zip(columns, values, strict=True))
                rows.append(
                    _parse_row(layout.map_row(row) if layout else row, zip_code)
                )
            except ValidationError as exc:
                # Names come from the schema only. Never print an ad, a VIN or a value.
                fields = sorted(
                    {
                        str(e["loc"][0]) if e["loc"] else "inconsistent details"
                        for e in exc.errors()
                    }
                )
                problems.append(f"Row {index} needs review ({', '.join(fields)}).")
            except ValueError:
                problems.append(f"Row {index} needs review (mapping or units).")
    except (UnicodeError, csv.Error):
        return error("Check quoting and UTF-8 encoding.")
    return FeedReport(
        InventoryPage(
            status="partial" if problems and rows else "invalid" if problems else "ok",
            ads=rows,
            pages=1,
            skipped=len(problems),
            total=len(rows) + len(problems),
            observed_at=now,
        ),
        problems,
    )


class DealerFeed:
    def __init__(self, path: Path, now: Callable[[], datetime] = utcnow):
        self.path = path
        self.now = now

    async def search(self, criteria: Lookup) -> InventoryPage:
        now = self.now()
        if not zip_point(criteria.zip_code):
            return InventoryPage(status="unsupported_area", observed_at=now)
        report = await run_in_threadpool(read_feed, self.path, criteria.zip_code, now)
        return report.page
