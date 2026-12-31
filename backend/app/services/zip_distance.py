"""Straight-line miles from a Census ZIP area point. No external geocoding."""

import csv
import gzip
from functools import cache
from math import asin, cos, radians, sin, sqrt
from pathlib import Path

Point = tuple[float, float]


@cache
def _areas() -> dict[str, Point]:
    path = Path(__file__).resolve().parents[1] / "data" / "zcta2025.csv.gz"
    with gzip.open(path, "rt", encoding="ascii", newline="") as source:
        rows = csv.reader(source)
        next(rows)
        return {code: (float(lat), float(lon)) for code, lat, lon in rows}


def zip_point(zip_code: str | None) -> Point | None:
    return _areas().get(zip_code) if zip_code else None


def distance_miles(
    origin: str, destination: str | None, location: Point | None = None
) -> float | None:
    start = zip_point(origin)
    end = location or zip_point(destination)
    if not start or not end:
        return None
    lat1, lon1 = map(radians, start)
    lat2, lon2 = map(radians, end)
    a = (
        sin((lat2 - lat1) / 2) ** 2
        + cos(lat1) * cos(lat2) * sin((lon2 - lon1) / 2) ** 2
    )
    return 3958.7613 * 2 * asin(min(1, sqrt(a)))
