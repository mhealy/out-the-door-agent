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
COUNTIES = "7318a06e81beef2d647961eb5f3ddefa4f2fd14badc05893c1fbd6380a22b172"


def build(source: Path, counties: Path | None = None) -> None:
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

    if counties:
        build_counties(counties, areas)


def build_counties(source: Path, areas: dict[str, set[str]]) -> None:
    if hashlib.sha256(source.read_bytes()).hexdigest() != COUNTIES:
        raise ValueError("Check the Census county projection and source version.")
    counties = defaultdict(set)
    distinct = defaultdict(set)
    with source.open("r", encoding="utf-8", newline="") as rows:
        for row in csv.DictReader(rows):
            code, name = row["county_fips"], row["county_name"]
            counties[row["zcta"]].add((code, name))
            if name.endswith((" county", " parish")):
                distinct[name.rsplit(" ", 1)[0]].add(code)
    if areas.keys() != counties.keys():
        raise ValueError("Check coverage against the state projection.")
    # Count *all* the associated codes first, even if some of the names
    # coincide or have a suffix that we don't support.
    selected = {}
    for zip_area, labels in counties.items():
        if len(labels) == 1 and len(areas[zip_area]) == 1:
            _, name = next(iter(labels))
            # A name such as Rutherford County can still mean either
            # of two counties, even when each ZIP area has only one.
            short, _, suffix = name.rpartition(" ")
            if suffix in {"county", "parish"} and len(distinct[short]) == 1:
                selected[zip_area] = name
    names = sorted(set(selected.values()))
    indices = {name: index for index, name in enumerate(names, 1)}
    groups = defaultdict(lambda: [0] * 100)
    for zip_area, name in selected.items():
        groups[zip_area[:3]][int(zip_area[3:])] = indices[name]
    # Only names travel with the reader. The separate browser table uses
    # one-based indices, with zero reserved for no evidence.
    # The reader also recognizes a short name that cannot be confirmed.
    others = sorted(set(distinct) - {name.rsplit(" ", 1)[0] for name in names})
    SOURCE.with_name("registration_counties.json").write_text(
        json.dumps({"names": names, "unresolved": others}, indent=2) + "\n",
        encoding="ascii",
    )
    prefixes = ",\n".join(
        f'    "{prefix}": ' + json.dumps(group, separators=(",", ":"))
        for prefix, group in sorted(groups.items())
    )
    OUTPUT.with_name("registrationCounties.json").write_text(
        '{\n  "names": '
        + json.dumps(names, indent=2).replace("\n", "\n  ")
        + ',\n  "prefixes": {\n'
        + prefixes
        + "\n  }\n}\n",
        encoding="ascii",
    )


if __name__ == "__main__":
    build(*map(Path, sys.argv[1:]))
