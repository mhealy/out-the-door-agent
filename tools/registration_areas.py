"""Build the offline registration lookup. See backend/app/data/README.md."""

import csv
import gzip
import hashlib
import json
import sys
from collections import defaultdict
from pathlib import Path

from app.domain.registration import STATES

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "backend/app/data/zcta2025.csv.gz"
OUTPUT = ROOT / "frontend/src/garage/registrationAreas.json"
EXPECTED = "487b13ea2505bfbf227dd7d17f6b89b2013cd629b69bddd66a9f15ef30807fca"


def build(source: Path) -> None:
    if hashlib.sha256(source.read_bytes()).hexdigest() != EXPECTED:
        raise ValueError("Check the Census projection and source version.")
    areas = defaultdict(set)
    with source.open("r", encoding="ascii", newline="") as rows:
        for row in csv.DictReader(rows):
            areas[row["zcta"]].add(row["state_usps"])
    with gzip.open(SOURCE, "rt", encoding="ascii", newline="") as points:
        gazetteer = csv.reader(points)
        next(gazetteer)
        if {row[0] for row in gazetteer} != areas.keys():
            raise ValueError("Crosswalk coverage differs from the local Gazetteer.")
    # Index by the first three digits. Every suffix has two characters.
    # Leave unassigned and interstate areas blank, even if most of the
    # population lives in one state.
    groups = defaultdict(lambda: ["--"] * 100)
    for area, codes in areas.items():
        if len(codes) == 1:
            groups[area[:3]][int(area[3:])] = next(iter(codes))
    if {s for row in groups.values() for s in row} != {*STATES, "--"}:
        raise ValueError("Check state and territory coverage.")
    # A copy that omits the inbox must recognize the affected charge
    # without loading the large ZIP table or retaining the buyer's area.
    OUTPUT.with_name("registrationNames.json").write_text(
        json.dumps(STATES, sort_keys=True, indent=2) + "\n", encoding="ascii"
    )
    data = {"prefixes": {prefix: "".join(row) for prefix, row in groups.items()}}
    OUTPUT.write_text(
        json.dumps(data, sort_keys=True, indent=2) + "\n", encoding="ascii"
    )


if __name__ == "__main__":
    build(Path(sys.argv[1]))
