# Shopping with the portable edition

The portable garage is a single file, `OutTheDoor.html`. It needs a recent
browser with JavaScript, WebAssembly, workers and gzip decompression. The
app can open and run without Wi-Fi or a local web server.

## Keep your work

1. Save the HTML file to your computer and open the saved copy in a desktop
   browser. A file preview in a chat, mail client or phone may block scripts.
   Allow a few seconds for the first price check.
2. Choose **Use my quotes** or **Open backup**. Select **Import backup** to
   open a purchase you exported from either edition. Restore creates a copy.
3. Add a listing or import a written dealer offer. Confirm the original
   figures, vehicle and conditions. Always compare to the original paperwork
   after OCR. An omitted detail can change a price.
4. Use **Save copy** to download a purchase. In **My garage**, use the download
   icon beside each purchase before switching tabs, closing or refreshing.
   Confirm that the download finished. Download another copy after edits.

The order worksheet and loan contract check are temporary. Their entries
stay out of the purchase backup. Print a private contract copy before leaving
if you need it.

The HTML file never changes. Each open tab keeps its purchases in memory.
Closing, reloading, a browser crash or a phone reclaiming the tab can erase
that session. A browser may suppress the warning when you leave. A backup is
plain JSON containing private notes and dealer text. Keep it private and
share only the dealer visit sheet with the dealer. Personal purchases stay
separate from the Tucson example.

The app checks deadlines against your device's UTC date. Check the date and
confirm any time-of-day deadline directly. Saved listing links open external
websites only if you choose them. The portable app has no model connection,
account, agent simulation, message delivery or automatic sync.

## Build and verify

Use the Python and frontend dependencies from the [host setup](../README.md#develop-on-the-host).
From `frontend/`, run the following commands.

```sh
npm ci --prefix portable --ignore-scripts
npm run build:portable
npx playwright install --with-deps --only-shell chromium
npm run test:portable
```

The result is `frontend/portable/dist/OutTheDoor.html`. The build needs
network access the first time for the pinned runtime, five Python wheels and
license files. The builder verifies downloaded bytes before use and caches
them under `frontend/.vite/portable`. No API key or database is required.
The normal Vite and Docker builds do not need the extra install.

The browser tests open the file directly with networking disabled. On managed
test hosts that restrict file URLs, set `OTD_PORTABLE_TEST_ORIGIN=local` to
supply the same bytes as a browser-intercepted document on localhost. This
exercises network isolation and the UI without testing OS file handling.

## How it works

The React client switches to hash navigation and a tab-local storage adapter.
A dedicated worker hosts the bundled Python runtime and exposes six operations
through `backend/app/portable.py`. They use the same buyer models, local quote
reader, ranking policy and fixed-rate loan services as FastAPI. Dealer text
enters as a data argument. The worker resolves its standard library and wheels
from memory. An HTML content security policy blocks network connections.
PDF.js and the short-lived OCR worker use embedded assets.

The build reads only the named Python sources in `portable/runtime_assets.py`
and obtains the example from the sample provider. It packages no private
purchase, environment file, database or secret. The Pyodide runtime uses its
own pinned Python and Pydantic versions. When upgrading either stack, check
the API parity tests and exercise the built file in an offline browser.
Dependency notices are included in the file's `licenses` template.
