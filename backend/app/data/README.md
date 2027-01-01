# US ZIP-area points

`zcta2025.csv.gz` is a gzip-compressed copy of the public-domain US Census Bureau [2025 national ZCTA Gazetteer](https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2025_Gazetteer/2025_Gaz_zcta_national.zip) ZIP Code Tabulation Area internal points. We used the [CSV projection](https://github.com/drewthomas00/us-zip-centroids/blob/82d2d6709f94f7c0ca9745cc8ed76740e2092f61/data/zip_centroids.csv) (33,791 rows of GEOID, internal latitude and longitude rounded to four decimals). See [source and rights](https://github.com/drewthomas00/us-zip-centroids/tree/82d2d6709f94f7c0ca9745cc8ed76740e2092f61#data). No code from the package or commercial listings included. ZIP areas are approximations. A postal ZIP code without a corresponding ZCTA has no point here.

To reproduce in this directory with GitHub CLI and GNU gzip, verify the uncompressed hash before replacing the file.

```sh
gh api 'repos/drewthomas00/us-zip-centroids/contents/data/zip_centroids.csv?ref=82d2d6709f94f7c0ca9745cc8ed76740e2092f61' --jq .content | base64 -d > source.csv
echo '1caf6177213be118f3cd5dda92c2ff24a85bdac3093bca0c908dac4c164f2c02  source.csv' | sha256sum -c - &&
  gzip -n -9 -c source.csv > zcta2025.csv.gz
```

## Registration areas for tax statements

`frontend/src/garage/registrationAreas.json` contains only US Census ZIP
Code Tabulation Area codes and state or territory labels. It is a separate,
on-demand lookup in the browser. The source is the US Census Bureau's
public-domain [2020 ZCTA to county relationship file](https://www.census.gov/geographies/reference-files/time-series/geo/relationship-files.2020.html#zcta)
as [tabulated by zctaCrosswalk](https://github.com/MarketBridge/zctaCrosswalk/tree/254df4a84b756f647155bf4461cd97bdeb42a3aa).
Only the public area codes are used. No package code ships with the app.

The small state and territory legend lives in `registrationNames.json`.
It is also used when restoring a backup without the inbox. A copy can
recognize an itemized state charge and preserve the need to check it
without loading the ZIP table or keeping the buyer’s registration area.

The 33,791 area identifiers agree with the Gazetteer above. We retain a
state only when every associated county lies in that state. This leaves
33,654 single-state areas. The other 137 cross state boundaries. Unmatched
postal codes and interstate areas cannot establish a match. Even a
single-state area is an approximation. It cannot determine the buyer's
residence, tax district, rate or liability.

To reproduce the table, use the project root and a scratch Python environment
with `pyreadr==0.5.4`, pandas and pydantic. The app and CI use the generated
file directly. Review the source coverage before changing the pinned hashes.

```sh
artifacts=$(mktemp -d)
gh api 'repos/MarketBridge/zctaCrosswalk/contents/data/zcta_crosswalk.rda?ref=254df4a84b756f647155bf4461cd97bdeb42a3aa' --jq .content | base64 -d > "$artifacts/areas.rda"
echo "1c738de4f9d6bfa46636f8dbb58bb00cb86445c703e383b49ed26b29421f4ae5  $artifacts/areas.rda" | sha256sum -c - &&
python - "$artifacts" <<'PY'
from pathlib import Path
import sys
import pyreadr
directory = Path(sys.argv[1])
table = pyreadr.read_r(str(directory / "areas.rda"))["zcta_crosswalk"]
columns = ["zcta", "state_usps"]
rows = table[columns].drop_duplicates().sort_values(columns)
rows.to_csv(directory / "areas.csv", index=False, lineterminator="\n")
PY
PYTHONPATH=backend python tools/registration_areas.py "$artifacts/areas.csv"
git diff --exit-code -- frontend/src/garage/registrationAreas.json frontend/src/garage/registrationNames.json
```
