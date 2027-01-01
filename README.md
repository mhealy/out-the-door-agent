# OutTheDoor

Find the real cost of a car before you sign. Save dealer listings, check written
quotes line by line, compare cash prices, and see how a loan changes the total.
The garage works with any vehicle and **needs no OpenAI key**.

![OutTheDoor showing two comparable Tucson quotes and a lower price that requires a trade](docs/images/garage.jpg)

In the sample, Houston advertises a Tucson for **$550 less** than Baytown.
After required products, taxes and fees, Houston costs **$1,465 more**.
A third dealer quotes $40,250 with a qualifying trade. That offer stays visible
and out of the cash ranking.

Choose **Try an example** to compare two $40,315 buyer’s orders. One adds
an $895 protection package and cuts a fee by the same amount. The other just
itemizes an existing charge. Both examples use the regular order reader.

## Take the garage offline

The [portable build](docs/PORTABLE.md) produces two script-free phone
examples for search (87 KB) and order review (68 KB), plus the full
garage in a separate HTML file (about 22 MB).
For personal quotes, download the full file to a computer, open it in a
current desktop browser and choose **Use my quotes**. Quote reading, photo
and PDF imports, comparisons and financing run entirely on your device.
Use **Save copy** for each purchase before closing or reloading. Reopen the
JSON file with **Open backup → Import backup**. Both editions understand
the same backups.

Use the server edition below for [Find cars](docs/INVENTORY.md),
the [shopping inbox](docs/SHOPPING_INBOX.md), automatic browser storage,
optional OpenAI readings or the simulated agent.

## Start with Docker

From the repository root, with a recent Docker Compose and BuildKit installed, run

```sh
docker compose up --build --wait
```

Open [localhost:5173](http://localhost:5173). The [API health check](http://localhost:5173/api/health)
uses the same proxy as the app. Interactive [FastAPI docs](http://localhost:8000/docs)
are also available. Use `docker compose down` to stop the app and preserve its named volume.

Both services bind to loopback. Use `OTD_FRONTEND_PORT` and `OTD_BACKEND_PORT`
to change the published ports. Keep this single-user app behind a trusted local
connection. Anyone with access to the API can read demo records and use a
configured paid provider.

## Take it shopping

**Still looking for a car?** Choose [Find cars](http://localhost:5173/search).
Start with the fictional Houston exercise. Switch the $31,000 limit from
**Ad price** to **Out the door**, then choose **Try one change**. Check what
Summit would need to prove, compare up to three ads or review the unsent
request for an exact car. Use **Edit filters → Reset filters** to explore
models by budget or required equipment.

For real listings, use **Check an ad** with your own details or follow the
[private inventory guide](docs/INVENTORY.md) to validate a permitted dealer
export. An optional Auto.dev adapter is for viewing only. Both connections
are off by default. No model key is needed for search.

**Have one reply already?** Choose **Check a quote** on the opening screen.
Paste the reply, scan a photo or import a document, review the text and
choose **Check quote**. Inspect any flagged conditions and copy questions
for the dealer. For “Through Friday at 5,” ask for the exact date, cutoff
time and time zone. The app uses the earlier of a recognized written end
date and a date you enter. A confirmed day needs to match any weekday,
month or day the app recognizes. If it recognizes a time, it puts the offer
on hold during the last UTC day. Ask for fresh written terms if the price
has expired. The app can miss a deadline or rely on your entry when the
wording is incomplete. Check the original before relying on a price.
Closing discards this temporary check. **Save to garage**
lets you add an offer or review a revision against the earlier quote.

**At the dealership?** When only your review is missing, choose **Check
buyer’s order** from the quote result. Check the original and confirm. Read
the order on this device or enter the total, ID, changed lines and new
items by hand. Comparing each line catches differences even when the total
stays the same. **Save quote** can carry the order to a dealer visit for
that reviewed quote in this tab. Reloading drops the order. The purchase
backup contains the quote only.

**Collecting several dealer quotes?** Open **Inbox** in the navigation bar
and choose **Try a shopping week**. Three fictional sellers answer your
requests. Review an itemized price, challenge a financing condition, retire
a sold vehicle and check which offer wins after a revision. Use **View
brief** to see what still needs your attention and save a small, dated
summary to open offline at a dealership.

For your own purchase, use a separate shopping address, add a verified
dealer contact and stock number, then review the request. Paste replies
or add saved emails. A [private mailbox connection](docs/SHOPPING_INBOX.md)
can check a dedicated Inbox over IMAP and submit an exact message over SMTP
after you approve it. Reading and sending have separate switches, both off
by default. No OpenAI account is needed.

**Importing a one-off email or ChatGPT update?** Open the **Inbox tray icon** to read saved .eml files,
or copy a prompt and paste the assistant's reply as an inbox update. Check
each message before saving. For a payment pitch or appointment, use
**Keep with offer** (or **Log reply** with an open follow-up). Choose the
vehicle and **Keep as private note** to preserve the price and reminders.
Open any personal offer and choose **Enter dealer reply** to add one
directly. If you pasted into **Check a quote**, you can use **Keep with offer**
before submitting the text for analysis. You can also download your own draft as an unsent email.
The [assistant and email guide](docs/ASSISTANT.md) includes a practice
update, the optional local MCP tools and their privacy boundaries.

1. Choose **Use my quotes** or **New purchase**. Enter a vehicle or shortlist
   name, an optional location, and your out-the-door budget.
2. Add a listing. Save a VIN or stock number, advertised price, bookmark, and
   private notes. Open the offer to draft an itemized quote request. Send it
   yourself and record it to put a reminder in **Follow-ups**.
3. Choose **Written quote**. Paste one reply, scan a photo or screenshot,
   import a PDF or TXT, or enter the figures by hand. **Find figures** uses the free reader.
   Review the proposed amounts and conditions against the dealer's original.
4. Check the figures. Only buyer-reviewed, current, unconditional quotes with a
   complete breakdown and a matching written total can rank. Look for
   excerpts next to warnings about restrictions and deadlines. In **Price
   breakdown**, select an underlined amount to read the exact source line.
   If a mandatory product is missing, the warning points to the dealer's
   wording and amount, even when the other figures add up. Check separate
   discounts against the selling price. If the gap matches an optional
   product or an unclear discount, ask which amount the dealer used. Confirm what
   the price includes before changing your worksheet. A missing amount
   stays unknown. Enter zero only if the dealer confirmed it. To find one
   car later, use the search icon in **Dealer offers**. With five or more
   offers the search box stays open. Try a color and the last few VIN digits,
   or filter for quotes within budget, ending soon or awaiting a reply.
   Search changes only this list. The buyer brief still uses all active offers.
5. Use **Compare** to see which fees or discounts explain the price gap.
   Expand a cost to see both itemizations. Print or export the visible offers.
   Choose two revisions to check where the price moved and step through changes
   in the dealer's wording. For a reviewed offer, draft a counteroffer
   and record it. **Enter reply** compares an eligible response with the
   earlier price and your target. **Financing** compares up to four loan
   options, including trade payoff, extra payments and the cost of a lower APR.
   **Find my price limit** works backward from a monthly cap, including the
   last payment. See which cash quotes fit and decide whether to update the
   purchase budget. **Check a dealer discount** compares the written cash
   and finance-only totals for one car. It shows when interest consumes
   the discount and what a permitted early payoff could cost. Choose **My
   lender** to compare a bank or credit union offer with dealer financing,
   see what you’d owe at any month and save both loan estimates. If the dealer
   [quotes two prices for one car](docs/DEMO.md#two-current-prices-for-one-car),
   update the same offer, select **Both prices still apply** and identify
   which needs dealer financing. Check the two messages together before
   comparing the estimated full cost.
6. Open **Dealer visit sheet** for a reviewed cash quote or **Check financing-only
   order** for an eligible dealer loan quote. Check the order total, vehicle ID
   and each charge by hand, or choose **Read an order** to match prices from
   a photo, PDF or text on your device. To [give the dealer a copy](docs/SHOPPING_INBOX.md#give-one-dealer-a-copy),
   check the dealer and VIN or stock number on **Dealer visit**, then choose
   **Print sheet** or **Print conditional sheet**. The printable quote leaves
   out order entries, your budget, notes, other offers and correspondence.
7. **Check a loan contract** from Financing or the visit sheet. Compare
   the disclosed amount financed to the deal, reconcile the finance charge
   and monthly schedule, and check for changes to the APR or term. Enter
   earlier payments if you have them. Compare the first bill, total payments
   and cash down side by side. This temporary check has a separate **private**
   printout for your records.

The separate **Agent demo** runs a guided search with sample dealers, individual
approvals, simulated delivery, cited responses and add-on research. It cannot
contact a real dealer. [Try both flows with sample data](docs/DEMO.md).

## Privacy and limits on the server edition

- Personal purchases live in **IndexedDB** for this browser, profile and site
  address. Switching between `localhost`, `127.0.0.1`, a preview, or another port
  can show a different garage. Back up each purchase in **My garage** before
  switching devices or clearing data. Restore always creates a new copy.
- If a purchase can’t be read, **My garage → Review recovery options** can
  copy intact offers to a new purchase. Review the figures again. Keep the
  original and any raw recovery file for manual repair. A raw recovery file
  can contain invalid data and cannot be imported as a normal backup.
- Backups are plain JSON and include quote text, earlier versions, messages and notes.
  Keep them private.
- Your browser prints the screen that’s open. **Overview** prints the visible
  offers for your records and leaves out budget figures and follow-ups. Both
  **Overview** printouts and **Compare** exports can identify multiple dealers
  and vehicles. Use the visit sheet when a dealer needs a copy. Check print
  preview for browser-added headers and footers before sharing.
- If a screen won’t open, keep the tab open. Reconnect and choose **Try again**
  or go back to the previous step. If the server cannot recheck your offers,
  **Saved offers** shows the original evidence without rankings. You can
  still download a backup. It only includes saved work. Before reloading,
  keep a separate copy of temporary checks and inbox messages you need.
  For a whole trip without service, use the [offline edition](docs/PORTABLE.md).
- The shopping inbox stores addresses, drafts and message text with the purchase.
  Backups include them in plain text. Opening that inbox sends current pending
  dealer replies to the app server for rule-based checks. A connected check
  reads the entire dedicated Inbox in batches. The server keeps pairing,
  stop and submission records separately. A restored backup cannot unlock
  the mailbox. [Read the setup and retention details](docs/SHOPPING_INBOX.md)
  before connecting.
- File parsing runs in the browser. The server receives current quote text,
  prices, vehicle references and budget for checks, and loan inputs for estimates.
  The buyer API processes those requests without saving them in the demo database.
  The comparison request omits listing links, private notes, other messages
  and revision history.
  Find cars sends structured filters to the app server. A listing recheck
  also sends the selected ad back to that server. Optional external searches
  share only the [supported location and vehicle fields](docs/INVENTORY.md).
  Remove sensitive details from correspondence before using the reader.
  The browser can help you find email addresses, U.S. phone numbers and
  labeled Social Security numbers. Check the rest yourself. Editing a saved
  quote normally keeps earlier text. Use **Clear earlier dealer text** to
  remove it while keeping the price history. This leaves the current quote,
  notes, messages and previously downloaded backups intact.
- A purchase holds 25 active offers and 25 archived offers. Open a saved
  offer and choose **Archive offer** if a car sells or you want to move on.
  The car leaves price checks, reminders, comparisons and visits. The local
  archive and purchase backups retain your private records. **Archived offers**
  lets you review or restore one. Restoring rechecks the price and resumes
  any open follow-up on its original date. Each offer can keep a separate
  dealer-financing price, a draft, up to 20 earlier quotes, 20 sent messages
  and 20 private replies. Follow-up dates use the local calendar. Reminders
  appear in the garage without background notifications. TXT and PDF
  imports allow 5 MB, PDFs up to 12 pages, and quotes up to 20,000 characters.
  **Scan photo** accepts JPEG, PNG or WebP up to 10 MB and 32 megapixels.
  The English OCR worker loads about 5 MB of local assets on the first scan.
  You can scan up to three flagged PDF pages with missing text or large image layers.
  The reader uses printed positions to rejoin clear two-column price rows.
  Select a detected number to zoom to its position and correct it in the text.
  Editing the full transcription clears these links. Images stay on your device.
  Check every number, the reading order, and any small print against the original.
- **Check the original before trusting a ranking or sending a follow-up.**
  The reader can miss an excluded cost, a changed price, a sold car or a condition.
  It can also reject complete quotes. In [three overlapping synthetic checks](https://github.com/mhealy/out-the-door-agent/pull/83)
  the first reading matched both printed and calculated totals in 3 of 83,
  0 of 42 and 22 of 82 checkable cases. Every pair it returned in those
  checks was correct, but most cases lacked a pair.
  In a separate [inbox replay](https://github.com/mhealy/out-the-door-agent/issues/88#issuecomment-8260943075)
  only 5 of 54 valid replies could be compared after correct entry, and two
  sold cars got through. These examples show known failure modes. We have
  no accuracy measurement on real dealer mail. Verify the car, fees, availability,
  cash terms and eligibility. Checks use USD and calendar days in UTC.
  Confirm time-of-day deadlines with the dealer. Compare equipment, mileage,
  and condition yourself. Loan calculations assume monthly interest at a fixed
  annual rate. A lender's daily interest and fees can differ.
- The app has no account sync, background mail or inventory monitoring, lending,
  deposit or purchase execution. It needs the app server for fresh checks.
  If checks fail after the UI loads, saved offers remain readable and exportable.

## Optional OpenAI access

A ChatGPT subscription and OpenAI API billing are separate. Create a project
[API key](https://platform.openai.com/api-keys), set project spend alerts,
and store it as `OTD_OPENAI_API_KEY` in the backend's secret settings. For local
development the backend also reads an ignored repository-root `.env`. See
[.env.example](.env.example) for configuration. Keep keys out of chat, frontend
variables, source control and logs. Restart the backend after changes.

| Action | What runs |
| --- | --- |
| Find figures, compare, finance, draft a personal message | Local rules, no model calls |
| Read with OpenAI → Send text to OpenAI | One paid attempt on the displayed dealer text, followed by buyer review |
| Shopping inbox → Get a second reading with AI → Share this text with OpenAI | Sends the displayed text for a paid reading. Review it for private details first. This action sends no email. |
| Agent demo with `OTD_DEMO_MODE=sample` (default) | Bundled dealer replies and reviewed labels, even with a key set |
| Agent demo with `OTD_DEMO_MODE=live` | Paid structured extraction, bounded follow-up wording and research synthesis on demo inputs |

The demo uses synthetic inventory, contacts, messaging, responses and research
sources in both modes. A failed live reading stays visible. Stopping a browser
request cannot undo a charge that has already occurred. See [evaluation notes](docs/EVALS.md)
for provider limits and opt-in smoke checks.

## Develop on the host

Use Python 3.12+, Node.js 24+, npm and a current browser. Start in the
repository root. In one terminal, set up the backend.

```sh
cd backend
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -c constraints.txt -e ".[dev]"
python -m app.demo init
python -m app.demo preflight
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

On Windows, use `py -3.12 -m venv .venv` and `.venv\Scripts\Activate.ps1` for
the first two Python setup steps. In a second terminal, start from the repository root.

```sh
cd frontend
npm ci
npm run dev
```

Vite forwards `/api` to FastAPI. The proxy uses `OTD_API_TARGET`, then
`VITE_API_BASE_URL`, then `http://127.0.0.1:8000`. If port 8000 is reserved,
use `--port 8004` and set `VITE_API_BASE_URL=http://localhost:8004` in the
root `.env` before starting Vite. Use `VITE_PUBLIC_API_URL` only when building
for a separate API origin and configure the backend's `OTD_CORS_ORIGINS`
accordingly. Everything prefixed `VITE_` is public.

`init` creates missing local demo stores and preserves purchases. `preflight`
checks fixture integrity, database compatibility and configuration without
calling a model. For Docker, run each command through `docker compose exec backend`.
Avoid `python -m app.demo reset` unless you intend to erase demo history.
See [the walkthrough](docs/DEMO.md) for upgrade and troubleshooting notes.

### Run the checks

From `backend/` with the virtual environment active, run

```sh
python -m pip check
python -m pytest
python -m compileall -q app
```

From `frontend/`, run

```sh
npm test
npm run build
npx playwright install --with-deps --only-shell chromium
npm run test:e2e
npm run test:inventory
npm run test:assistant
npm run test:mailbox
```

The browser tests launch an isolated API on `8174` and a production frontend
on `5177`. Set `OTD_CHROMIUM` to an existing Chromium executable to use it
instead of installing the Playwright browser. CI also tests the two Compose
images together. To replay just the 24 labeled buyer requests on phone and
desktop, use `npm run test:e2e -- search-goals.spec.ts`.
The separate inventory journey on ports 8178 and 5178
changes a fictional dealer file and uses an in-process provider simulation.
The mailbox journey uses 8182 and 5182, a temporary database and local TLS
mail servers. It requires OpenSSL and sends no real email.
Default tests exclude paid evaluations.

The [architecture guide](docs/ARCHITECTURE.md) describes the React, TypeScript,
TanStack Query and FastAPI boundaries, including the separate SQLite and
LangGraph stores used by the guided agent. To refresh the Python constraints,
run the command at the top of [constraints.txt](backend/constraints.txt) with
`--upgrade` and verify the full suite before committing the result.
