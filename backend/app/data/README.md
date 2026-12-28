# US ZIP-area points

`zcta2025.csv.gz` is a gzip-compressed copy of the public-domain US Census Bureau [2025 national ZCTA Gazetteer](https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2025_Gazetteer/2025_Gaz_zcta_national.zip) ZIP Code Tabulation Area internal points. We used the [CSV projection](https://github.com/drewthomas00/us-zip-centroids/blob/82d2d6709f94f7c0ca9745cc8ed76740e2092f61/data/zip_centroids.csv) (33,791 rows of GEOID, internal latitude and longitude rounded to four decimals). See [source and rights](https://github.com/drewthomas00/us-zip-centroids/tree/82d2d6709f94f7c0ca9745cc8ed76740e2092f61#data). No code from the package or commercial listings included. ZIP areas are approximations. A postal ZIP code without a corresponding ZCTA has no point here.

To reproduce in this directory with GitHub CLI and GNU gzip, verify the uncompressed hash before replacing the file.

```sh
gh api 'repos/drewthomas00/us-zip-centroids/contents/data/zip_centroids.csv?ref=82d2d6709f94f7c0ca9745cc8ed76740e2092f61' --jq .content | base64 -d > source.csv
echo '1caf6177213be118f3cd5dda92c2ff24a85bdac3093bca0c908dac4c164f2c02  source.csv' | sha256sum -c - &&
  gzip -n -9 -c source.csv > zcta2025.csv.gz
```
