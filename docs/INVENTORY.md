# Find cars and connect inventory

Start with **Find cars** in the [server edition](../README.md). The default
Houston market uses fictional cars, prices and replies. No key, payment,
geolocation permission or dealer contact is required. You can also
[try four of the cars offline](PORTABLE.md).

For a first trial with real cars, use the [one-store worksheet](inventory/STORE-TRIAL.md).
Ask **one participating store** for an
authorized full US retail export and a field dictionary. Check the output
against the dealer's own stock report. A private file lets you test the
entire path through a written quote while you settle each field's permitted
uses. For a broader US coverage test there is a separate opt-in Auto.dev
adapter. It has been exercised with synthetic transport and public response
examples only. **No live inventory, partner agreement, availability
measurement or verified rate card comes with the app.**

## Choose what to try

| Goal | Path | What can be kept |
| --- | --- | --- |
| See how the screen works | Practice market, near ZIP 77002 | Saved filters only. Practice requests and vehicles stay outside purchases. |
| Check a car you already found | Check an ad | Review your own inputs before saving to a purchase. |
| Search a partner's entire snapshot | [Dealer feed](#import-a-dealer-file) | Viewing only unless the operator confirms permission for all saved fields and uses. |
| Inspect a sample of broader coverage | [Auto.dev](#try-an-authorized-api-search) | Viewing and voluntary link visits only. No direct import, generated request, result cache, photo download or automatic refresh. |

**Keep the server private.** It assumes a trusted single user. Anyone who can
reach this API could search the configured feed or consume its quota. The
consent checkbox communicates the buyer's intent. It provides no account
authentication. Use loopback, keep traffic and infrastructure logs private,
and disable request-body logging and third-party telemetry. Keep credentials
and data out of Git, frontend builds, screenshots and public issues.

## Check a listing you already have

Choose **Check an ad** even if the inventory service is unavailable. Use
**Paste text or add a photo** for the existing price checker. For a link
or a few details, enter the dealer and vehicle. Include a VIN or stock
number where possible. The form does not visit the URL, read a website,
call a model or contact the seller. Remove personal or tracking parameters.
Keep any details needed to identify that exact page.

Review the price terms before saving. Conditional and unverified amounts
stay in private notes. A price you explicitly mark unconditional can fill
the advertised price field. No written total is created. Select a personal
purchase, review the request and save it as a draft or omit it. Confirm the
current car and terms yourself before sharing. Opening a purchase sends the
figures, reference and comparison inputs to the OutTheDoor server. Private
notes, links and drafts stay in this browser and purchase backups.

## Understand the results

1. Start with an exact car or leave the model open. **Describe a car** can
   turn supported phrases into editable fields on the device. For example,
   try “New 2026 Alder Cove Touring under $31k out the door, must have heated
   seats.” This replaces the vehicle and filter choices while keeping your
   location and radius unless you give new ones. Check each field before
   searching. Use **Edit filters** for other makes, models and trims.
   Year ranges can stand alone or stay attached to a particular model.
   Try “Used 2022–2024 Honda CR-V or 2023+ Toyota RAV4, under 45k miles,
   within 30 miles of 02116.” For unqualified mileage limits, quick fill
   asks below 5,000 miles and otherwise treats the limit as odometer mileage.
   Use “on the odometer” or “within” for explicit intent.
   A familiar model name can fill its make when unambiguous. Try “Used
   2022+ CRV or RAV4, no sunroof, AWD” to clarify which cars need the
   year limit and whether to require or avoid AWD. Quick fill also asks
   when Blue could be a trim or the exterior, or a period at the end of
   a stock number could be part of the ID. You can group thousands with
   commas in prices and mileage. Check and correct any commas inside
   VINs, stock numbers or ZIP codes. Editing the sentence resets your
   answers. This is a short vocabulary of phrases, so always review
   the filled fields. The original sentence stays on this device.
2. Choose an advertised or out-the-door ceiling. An advertised amount can
   omit taxes, fees, accessories and conditions. A conditional amount is
   insufficient proof of the price available to you. If the advertised
   amount itself exceeds your ad limit, the car is ruled out even when
   the price terms are unclear. An all-in limit needs a written total.
   A real ad can never
   establish your final cost. Only the fictional exercise includes written
   totals in search. The garage separately checks your reviewed quotes.
   For 1–60 returned rows with a price limit, the server screens the same
   ads under both interpretations. Switching the price basis reuses the
   original observation and keeps comparison picks, even if a car becomes
   ruled out. No new provider request, inventory cache or quota reservation.
   This covers the entire practice market and every allowed Auto.dev page
   combination. Larger dealer files run a new local search and clear picks
   because a new lookup may include changes from the dealer.
3. **Matches** meet the selected filters on the available evidence.
   **Needs proof** has no known conflict but lacks evidence. **Ruled out**
   has at least one conflict, including a sold or withdrawn listing. Confirm
   the exact car, current availability, price eligibility and taxes before
   traveling. The 48-hour freshness window is a screening rule, never a
   guarantee. Future or missing timestamps stay unverified.
   With a VIN or stock number, search shows exact ads first, including
   ones ruled out by another limit or marked sold. Try “VIN
   1TEST2345R0000012” for two fictional sellers or “stock B-901” for a
   sold car. **See all results** includes ads with missing or different
   IDs from the same lookup. A stock number can refer to different cars
   at different stores. A missing ID or an empty result cannot establish
   availability.
4. **Browse models** appears on broad searches with named leads. Counts
   cover the ads checked, including leads below the display cutoff. A
   single year range is preserved when picking models. A search with a
   VIN, stock number or named vehicle choices keeps that scope.
   Browse up to 100 model groups and 12 exact year-and-trim options per
   group. Pick up to three vehicle choices. An unreported year and a
   separately reported trim cannot create an invented combination.
   **Check equipment** counts reports on all current leads, including
   ads below the card cutoff. In the initial practice search, one ad
   lists a sunroof, one explicitly reports it absent and one omits it.
   A missing feature list stays unknown. Try avoiding a sunroof and
   preferring AWD. You can review both edits without another lookup.
   Counts describe the original search until you run it again. Results
   may also change when a dealer refreshes its file.
5. **Try one change** appears when one supported edit would add a lead or
   resolve a match. Check a radius, an equipment preference or the previous
   model year. Each preview uses the same ads. Applying an edit reruns the
   search. The dealer file may have changed. A commercial lookup requires
   another review.
6. Sort by fit, distance, advertised price, mileage or update time.
   Matches come first, followed by ads that need proof. **Lowest ad**
   puts unconditional prices first within each group. For a large dealer
   file, the sort covers every page of the active tab. Use the page menu
   to jump to any range or continue from the bottom of the list.
   **Compare** two or three ads, even from different pages or tabs.
   **Show differences only** keeps price conditions and seller identities
   visible. Choose **Review** under the seller to check an eligible car
   without finding its page again. **View ad** opens the seller’s page
   in a new tab when a direct review is unavailable and the seller provided
   a link. Sorting and comparing use no commercial requests and have no
   effect on the ranking of written quotes. If a page fails, retry it
   without losing picks. If the snapshot changes, reload the same filters
   and choose again. Saved offers stay in the garage.
7. Open **Review car** on an eligible practice or save-enabled partner
   listing, or **Review** in a comparison. Check the dealer, VIN or stock
   number, amount and conditions.
   A changed listing needs another review. A different car, removed stock,
   conflicting seller ads, a failed refresh or partial coverage stops the save.
   A report can contain multiple sellers for one VIN or reused stock numbers.
   Each seller is a separate offer.
8. Choose a purchase or create one, check the unsent text and save. The app
   rechecks the file again. When the dealer replies, open that offer and
   choose **Add quote**. Review the evidence before comparison. Updates to
   the inventory file cannot overwrite a saved offer, a written price or its
   history. Confirm availability yourself even for a previously saved car.
   For availability updates, choose **Enter dealer reply** or use the
   **Inbox**. A labeled stock number can flag a possible match to a saved
   ad even when the main reference is its VIN. Check both identifiers
   and the seller. A shared stock number or conflicting VIN needs another
   check, as does a stock-only reply that would change the offer or end
   a follow-up. Only you choose where to save it. **Keep as private note**
   leaves written prices and follow-ups alone.

**Limits.** The initial search returns up to 60 ads per group. When a group
has more, the dealer file supports pages of 60. Sorting cannot find cars
outside the supplied file or the authorized commercial batch. A partial
file can omit cars even on its last page. Counts refer to distinct ads,
including separate sellers. Exact repeats count once. Radius is a straight-line
estimate from a [Census ZIP area point](../backend/app/data/README.md) to
another ZIP area or the provider's listing coordinates. Some ZIP codes have
no matching area. No road distance, travel time or nationwide coverage is
implied. Comparisons use unrounded distance and decimal prices. “Under” is
strict. “Within” and “up to” include their stated boundary.

## Import a dealer file

Agree on permission to receive, normalize, display and replace the snapshot
before using any real data. Ask for the store identifier, VIN or stock code,
listing ID, vehicle page, condition, odometer unit, exact trim, source update
time with offset, status and all price qualifications. Collect no buyer,
lead, employee or contact records. Agree on the refresh schedule, how to
handle corrections and deletion, and who can see the result.

### Validate locally

With the [backend environment](../README.md#develop-on-the-host) active,
run these commands from `backend/` using only the supplied fictional files.

```sh
python -m app.dealer_feed --template
python -m app.dealer_feed --expected-rows 3 --map ../docs/inventory/example-map.json ../docs/inventory/fictional-export.csv
```

Expect three valid rows and zero errors. They are deliberately old or
undated. The fictional CSV is a format test. Keep it out of a real feed.
See the [header](inventory/template.csv), [dealer-style example](inventory/fictional-export.csv)
and [column mapping](inventory/example-map.json).

- Supply a complete UTF-8 CSV, with optional BOM, up to 4 MiB and 5,000
  records. The normalized file must fit the same size. Every row needs
  `listing_id`. A canonical file may omit other columns. Unknown or duplicate
  header names fail. The mapping allows a named subset of a dealer export.
  Only selected fields reach the app. Check the meaning of each with the store.
- Use stable seller IDs per location. A VIN is 17 characters. Keep stock
  codes and ZIPs as text to preserve leading zeros. Use a direct HTTPS
  vehicle page without credentials or tracking parameters. Never use URLs
  that require confidential tokens. No webpage scraping occurs.
- Use `new` or `used` and an optional `true` or `false` for certified.
  Odometers are whole miles. Separate features with `|`. Use
  `absent_features` only for equipment the source explicitly rules out.
  Omission means unknown.
- Use USD decimal amounts without grouping or currency symbols in a
  canonical file. Keep `msrp` separate. Set `price_terms` to `conditional`,
  `unconditional` or `unknown`. Put only the applicable terms in
  `price_note`. A quoted amount of zero becomes unknown. No file may supply
  a written out-the-door total. In a mapped export, conventional dollar
  grouping, a dollar sign, a trailing USD or odometer mi are accepted.
- Set `availability` to `listed`, `sold`, `removed`, `in_transit` or
  `unknown`. Use an actual source observation in `updated_at`, such as
  `2025-01-07T15:10:00-06:00`. Leave missing data blank. File creation,
  ingestion time and a missing ID do not establish current availability.
- The optional mapping is JSON up to 64 KiB. `columns` maps each target name
  to a distinct exact source header. `dealer` can set only fixed seller
  details. `values` translates the store's exact condition, certification,
  availability and price codes. An unexpected code fails validation.
  `feature_separator` accepts a pipe, semicolon or comma. No expressions
  or scripts are executed. An incorrect code map can still misrepresent a
  price. Have the dealer confirm the meanings, especially unconditional
  eligibility.

### Install an approved snapshot

The command without `--publish` only validates the file and prints aggregate
counts and row diagnostics. **Publishing replaces the complete configured
inventory.** Inspect row counts and dates first. Run one publisher at a time.
Keep the original in an approved location subject to the retention agreement.

Ask the store for a separate delivery count. When available, add
`--expected-rows N` to **both** validation and publication. Replace `N` with
the count of data records including duplicate ads and explicit removals.
Exclude the header. The check works with files and standard input. A
mismatch stops publication, even with `--allow-empty`. A count of zero
still requires `--allow-empty` for a withdrawal. Without an independent
count a valid but truncated file can omit cars silently. Even equal counts
can hide substitutions. Compare the VINs with a separate stock report.

For a native backend set `OTD_INVENTORY_CSV` to a separate absolute path
ending in `.csv` in a private writable directory. Use the same setting for
the operator command and the server. These examples assume the shell
remains in `backend/` and a permitted export is available in the ignored
`private/` directory.

```sh
mkdir -p ../private
export OTD_INVENTORY_CSV="$(cd ../private && pwd)/inventory.csv"
python -m app.dealer_feed --map ../private/map.json ../private/export.csv
python -m app.dealer_feed --map ../private/map.json ../private/export.csv --publish
```

For a canonical file omit `--map ../private/map.json`. Restart the backend
when the configuration changes. Replacing the snapshot itself needs no
restart. Make sure the service user can read the new owner-only file.

For Compose run from the **repository root**. The optional overlay chooses
`/data/inventory.csv` in the private backend volume. The app can report an
unavailable source until a valid file arrives. The commands below stream
a canonical export into the existing container without mounting the original
directory or copying private input into an image.

```sh
export COMPOSE_FILE=docker-compose.yml:docker-compose.inventory.yml
docker compose up --build --wait
docker compose exec -T backend python -m app.dealer_feed - < private/export.csv
docker compose exec -T backend python -m app.dealer_feed --publish - < private/export.csv
```

For a mapped export in Compose, replace the last two commands with these.

```sh
docker compose exec -T backend sh -c 'umask 077 && cat > /tmp/columns.json' < private/map.json
docker compose exec -T backend python -m app.dealer_feed --map /tmp/columns.json - < private/export.csv
docker compose exec -T backend python -m app.dealer_feed --map /tmp/columns.json --publish - < private/export.csv
```

Keep the same Compose file selection for subsequent commands. On Windows
use the platform path separator or explicitly pass
`-f docker-compose.yml -f docker-compose.inventory.yml`. The mapping in the
container is temporary. The normalized snapshot in the volume persists.
Keep that volume private. Removing the overlay from the configuration
disables the feed after recreating the backend. It does not erase the file.

A bad delivery leaves the previous snapshot intact. The command refuses
an empty replacement unless you deliberately supply a valid header with
zero rows and `--publish --allow-empty`. Use this to withdraw the inventory
when appropriate. A direct file edit bypasses the publishing checks. An
inconsistent file can yield partial, view-only results. A purchase already in
a buyer's browser or backup is independent of the server file.

### Allow saving only with permission

The default `OTD_INVENTORY_ALLOW_SAVE=false` permits display alone.
Only set it to `true` and restart the private backend when the agreement
explicitly permits all of the following.

- Retention in browser storage and unencrypted, portable purchase backups,
  including offline and later restored copies. Confirm retention after the
  provider removes the car. The app cannot recall a downloaded file.
- Dealer and listing IDs, seller, VIN, stock number, vehicle description,
  exterior color, distance, listing link, ad amount, price conditions and
  source and observation times. Buyers may edit a listing or add a draft.
- Use of the retained details in buyer-controlled drafts, quote checks,
  purchase review, print and sharing features. A saved quote follows the
  existing [garage privacy rules](../README.md). Confirm attribution and
  any required deletion process.

If any use remains disputed, keep saving off. Do not install a file for which
even display is unresolved.

## Try an authorized API search

This is independent of OpenAI. Before a live query, confirm licensed display
and use, attribution, plan terms, per-call cost, provider-side hard limits,
geographic coverage and whether the host permits outbound HTTPS to
`api.auto.dev`. Never put a provider key into this repository, a
`VITE_` setting, a shell command, an issue or a chat.

1. Configure the backend-only secret `OTD_AUTODEV_API_KEY` in the runtime's
   secret manager. A private development install can use the ignored root
   `.env`. Avoid printing the expanded Compose configuration.
2. Set `OTD_AUTODEV_ENABLED=true` and `OTD_AUTODEV_MONTHLY_LIMIT=1` for
   a single first attempt. Both the flag and positive limit are required.
   Restart the backend. Confirm **Auto.dev** under the source picker.
   This confirms configuration only.
3. Open the search filters to see how many requests remain on this server
   this UTC month. That read costs no provider call and reserves no slot.
   A simultaneous search can still consume the last available request.
   If a saved search needs more pages than remain, explicitly reduce the
   page count or choose another source. No retry runs automatically.
   Choose one page, a permitted US ZIP and radius. Check the shared make,
   model and condition, then confirm the disclosure and run the search.
   The provider receives those supported fields plus pagination, sort and
   coverage options. The request omits budget, mileage preference, equipment,
   VIN or stock filter, loan, purchase history and message text. Only a make
   or model shared by all alternatives is eligible to leave the app server.
   The consent summary collapses repeated spaces and compares the remaining
   spelling and case exactly. Names with unsupported punctuation and whole
   VINs pasted into a name field are omitted from the provider request.
   Use the dedicated VIN or stock field to look up a specific car.
   Exact vehicle filters are checked on the returned pages.
4. Check the attribution, source updates and vehicle pages before expanding
   scope. A partial or empty response can miss real cars. Disable the flag
   and restart after the trial. Review actual account usage with the provider.

The adapter uses a fixed HTTPS URL, a Bearer header, no redirects and no
automatic retries. It checks one to three pages of up to 20 rows in a
12-second window with a 1 MiB limit per page. A missing or changing total,
an empty intermediate page or inconsistent navigation stops pagination.
Keep any readable ads, treat coverage as partial and disregard the unreliable
total. A repeated listing across pages can also mean another car was missed.
The adapter never visits a link from a response. Each attempted page reserves
a shared SQLite slot before transmission. The cap accepts 0 to 1,000 calls
per UTC calendar month. A failed or cancelled call can count. Reservations
are at least 250 ms apart within that month's counter. The local cap covers
only this database. Losing the volume, using multiple databases or sharing
the key outside the app defeats that accounting. Use a provider-side hard
cap as well. It is a request limit, never a guarantee of a dollar amount.

### What the adapters can establish

| Source | Evidence and coverage | Unknowns to verify before use |
| --- | --- | --- |
| [Auto.dev listings v2][listings] | US retail query by ZIP, distance, new, used and certified. [Public types][types] distinguish seller location, VIN, stock, ad price and vehicle page. [Published parameters][params] allow unpriced cars or missing photos and links. | Redisplay terms, attribution, retention, true update and removal delay, equipment coverage, seller price conditions, skipped rows and customer eligibility. |
| [MarketCheck active inventory][mc] | Public wrapper describes US and Canadian results, dealer codes, last-seen filters and [equipment options][mcfeatures]. Offset pagination up to 50 rows through that wrapper. | Validate actual REST contract, costs, licence and dealership attribution. [Off-market data][mcoff] does not prove a sale. Code rights and data rights are separate. |
| Participating dealer | Snapshot from stores that opt in. [One published format][example] illustrates a daily file by location. New, used and certified stock depend on what a store includes. No query pagination during intake. | Frequency, omissions, sold-car handling, complete price disclosures, export rights, geographic limits, partner fees and correction process all require agreement. |

Reviewed pinned developer publications on 28 December 2026. These are
provisional signals. The [vendor's pricing reference][pricing] lists a
1,000-call free monthly tier with a hard stop and five requests per second.
It lists Growth at $299 monthly plus $0.0015 per call. At 400 calls the
latter would be $299.60 before tax or other usage. Verify current account
terms and any rate changes first. The free tier does not establish a right
to display or keep data.

A local replay of four [published example records][examples] supplied a VIN,
seller ID, ad amount and listing link for each, but no reliable update time
or current availability. Creation time never substitutes for last observed.
These were documentation examples. They do not measure live coverage.
The [decision record](https://github.com/mhealy/out-the-door-agent/issues/50)
tracks remaining authorizations and alternatives.

[listings]: https://github.com/drivly/auto-dev-skill/blob/ebf962f253f6dd61b58700466f3d0a6bf1157be9/v2-listings-api.md
[pricing]: https://github.com/drivly/auto-dev-skill/blob/ebf962f253f6dd61b58700466f3d0a6bf1157be9/pricing.md
[types]: https://github.com/auto-dot-dev/sdk/blob/7e07c343867b8bbccbdd7b062b08e5bd5393d17f/src/core/types.generated.ts#L53-L141
[params]: https://github.com/auto-dot-dev/sdk/blob/7e07c343867b8bbccbdd7b062b08e5bd5393d17f/src/core/types.generated.ts#L1499-L1513
[examples]: https://github.com/auto-dot-dev/sdk/blob/7e07c343867b8bbccbdd7b062b08e5bd5393d17f/src/docs/data.ts#L16
[mc]: https://github.com/MarketcheckHub/marketcheck-api-mcp/blob/86e645c9b927ec99ccae2a8e9cff8408e129a5b1/docs/search_active_cars.md
[mcfeatures]: https://github.com/MarketcheckHub/marketcheck-api-mcp/blob/86e645c9b927ec99ccae2a8e9cff8408e129a5b1/docs/search_active_cars.md#L148-L155
[mcoff]: https://github.com/MarketcheckHub/marketcheck-mcp/blob/47bd183cd2511571402627c883e7bcc59509973a/README.md#L21-L39
[example]: https://github.com/dealerexpress/dx-blvd-feed-guidelines/blob/ae6d2813c8d0389f562e63681a6430fa15afc344/README.md#L12-L64

## Check a first trial

After explicit approval, start with one area, one page and an agreed list
of cars from a dealer at a recorded time. The next pilot could compare
urban, suburban and rural ZIP areas and both new and used cars. Record
which searches were capped. Keep raw samples private only where permitted.

| What to measure | How to calculate or verify |
| --- | --- |
| Coverage | Count distinct dealer locations and VINs. Compare with the authorized same-time reference set for the same area, vehicle criteria and status. List unknowns separately. |
| Identity | Check VIN, physical seller location, model year, trim and stock against the original. Distinguish duplicate rows, two sellers for one VIN and stock numbers reused for a different vehicle. |
| Price accuracy | Compare ad amount and eligibility side by side. Record missing conditions, required add-ons, trade, loyalty and financing discrepancies. Never compare ad price directly to a written final total as an error. |
| Freshness | Measure hours since the provider update where known. Recheck a known removal, correction and price change against the next delivery. Record how long each takes to appear. |
| Usable leads | Count distinct seller and VIN pairs with a current, traceable ad that satisfies the agreed criteria. Report unknowns and conditional prices separately. A successful search with zero usable leads has no calculable cost per usable lead. |
| Cost | Divide actual provider charges, including allocated recurring costs and failed attempts, by the usable lead count. Show calls, pages, partial responses and unknown charge amounts. |

Stop and investigate any wrong-car handoff, unexplained missing condition,
unauthorized data disclosure, unexpected charge or loss of a buyer's
existing offer. Report only aggregate counts, sources, timestamps, limitations
and reproducible synthetic cases in [#50](https://github.com/mhealy/out-the-door-agent/issues/50).
Do not extrapolate a one-store sample to nationwide coverage.

### Compare two approved snapshots locally

The optional command below reads two independent files and a trial
description. It never installs them, writes to the garage, reaches a provider
or prints listing details. Use only material you are allowed to compare.
Keep source files, filters and any real output outside the repository.

Rehearse from `backend/` with the supplied fictional files.

```sh
python -m app.inventory_pilot ../docs/inventory/fictional-export.csv \
  ../docs/inventory/fictional-reference.csv \
  --map ../docs/inventory/example-map.json \
  --trial ../docs/inventory/fictional-trial.json
```

One usable vehicle agrees between the files. One eligible reference vehicle
is missing from the export. One other ad still looks active despite the
reference marking that car sold. That pair also has a price and eligibility
difference. Those counts overlap. The $0.0015 total is a fictional input.

For a real trial, align the area, time, dealer location IDs, units and
coverage of both files first. The second file should come independently
from the dealer. Use `--reference-map` if it also needs a column mapping.
Do not use the candidate as its own reference. The command refuses the same
file twice, unreadable rows and invalid settings. Independently confirm how
the files were created, including any pagination or omissions.

Copy the [trial settings](inventory/fictional-trial.json) privately. Set
`as_of` to an ISO timestamp with timezone and `filters` to the agreed
[search fields](../backend/app/domain/dealer_search.py). Omit
`total_cost_usd` when unknown. Otherwise include all actual charges as
a decimal string with up to four fraction digits. Use an advertised cap
for this test. A required written total cannot be established by two ads.

Read the resulting aggregate JSON as follows.

- The two summaries count exact repeats before screening. Price, date and
  status counts describe distinct observations. `seller_vin_pairs` requires
  both identifiers. Ambiguous pairs include any collision on a seller’s
  listing ID, VIN or stock. A shared VIN at another store is a separate pair.
- `paired` includes ambiguous pairs. Detailed differences compare only
  pairs clear on both sides. Missing evidence is reported separately.
  `stock_with_different_vin` checks the reverse direction using the same
  seller and stock with one known VIN per side.
- `verified_usable` counts clear pairs meeting every selected hard filter
  on both sides, with current listed status, matching year, make, model,
  trim, condition, dealer ZIP and unconditional price. Stock numbers
  and certification must agree when both files report them. This excludes
  some worthwhile leads. It cannot prove a car is still available.
- Compare that count with `reference.usable_pairs`. Only reference pairs
  absent from the candidate count as `usable_reference_missing`. Investigate
  discrepancies individually before drawing conclusions about accuracy.
  `cost_per_verified_usd` is null without a supplied cost or usable match.
  Otherwise the report divides by verified pairs, rounded to eight places.

### Reproduce the offline checks

From `backend/` with the test dependencies installed, run the default
`python -m pytest`. For an optional capacity check use
`python -m tests.inventory_capacity`. It generates two fictional 5,000-row
files in memory, checks the display limit and exact-car lookup, prints
local timings and compares each preview with a full rerun across 750
seeded searches. Timings omit the network and browser.

From `frontend/` with Playwright's Chromium available,
run the following commands.

```sh
npm test -- src/search
npm run test:e2e -- dealer-search.spec.ts search-goals.spec.ts
npm run test:inventory
```

The [24 scripted goals](../frontend/e2e/search-goals.spec.ts) enter real
sentences through the app on desktop and phone. Expected stock numbers
are listed in the test, independently of the ranking logic. Each goal
checks all 15 fictional ads, the first visible lead, and which cars a
buyer can review. The first eight also appear in the offline exercise.
This checks known examples. It cannot measure success rates for buyers,
actual dealer stock or arbitrary language.

The last command starts a separate loopback harness. It writes a temporary
fictional CSV, simulates changed or missing records, and substitutes a local
HTTP transport for the commercial provider. It exercises the actual UI,
API, database reservation and garage. No live provider, dealer message or
account is required. See [architecture](ARCHITECTURE.md#find-cars) and
[the buyer issue](https://github.com/mhealy/out-the-door-agent/issues/51).
