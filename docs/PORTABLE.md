# Shopping with the portable edition

Choose the file that fits the task. All three work without a network connection.

| File | Approximate size | What you can do |
| --- | ---: | --- |
| `OutTheDoor-Example.html` | 68 KB | Switch between two fictional $40,315 orders. Read the underlying quote and see what to ask. Print both versions on one page. |
| `OutTheDoor-Search.html` | 87 KB | Explore four fictional cars around Houston with an ad or out-the-door limit, a seat preference and a travel radius. Read an unsent question. |
| `OutTheDoor.html` | 22 MB | Check your own offers, read documents, review messages, compare prices, check a loan and export a purchase. |

For a phone, open the small examples in a recent browser.
In **Search**, change the $31,000 limit from the ad price to the written
total. What happens to Brookside? Try requiring heated seats versus
preferring them, then widen the radius. The eight outcomes and questions
come from the same screening and draft services as [Find cars](INVENTORY.md).
This four-car exercise excludes the eleven unrelated practice listings.
It uses CSS `:has()` and radio buttons. No server or live listings are involved.

In the order example, use **Order A** and **Order B**
or arrow keys, then **Original documents**. The comparison is computed at build
time from the app’s sample quote and order reader. Native browser controls
work with JavaScript disabled. No personal data can be entered. Some chat and
mail apps block HTML entirely. A printed or PDF copy shows both outcomes.

The full garage needs a recent browser with JavaScript, WebAssembly, workers
and gzip decompression. It includes a Python runtime, PDF reader, OCR and
associated models, so it may exceed mobile download or preview limits. Use
a desktop for this edition. For a smaller takeaway from an existing garage,
save the phone image from the dealer visit sheet before going offline.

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

Only a purchase still open in this tab can be checked against its backup.
If you may be missing later messages, use the option on the restore screen
to keep prices on hold and outreach off. An older or conflicting file also
keeps outreach off and requires fresh terms for affected cars. Your saved
file stays unchanged. See [backup checks and limits](SHOPPING_INBOX.md#when-a-backup-may-be-out-of-date).

The order worksheet, loan contract check and messages in the temporary importer are
temporary. They stay out of a purchase backup. Keep the original paperwork
and messages. Review possible corrections before relying on an older price.
If you save a quote while another possible revision is waiting, its review
flag travels in the backup. That flag cannot restore the incoming messages.
Print a private contract copy before leaving if you need it.

The HTML file never changes. Each open tab keeps its purchases in memory.
Closing, reloading, a browser crash or a phone reclaiming the tab can erase
that session. A browser may suppress the warning when you leave. A backup is
plain JSON containing private notes and dealer text. Keep it private and
share only the dealer visit sheet with the dealer. Personal purchases stay
separate from the Tucson example.

The app checks deadlines against your device's UTC date. Check the date and
confirm any time-of-day deadline directly. Saved listing links open external
websites only if you choose them. The portable app has no model connection,
account, inventory connection, agent simulation, message delivery or automatic sync.
It can open authorized listing snapshots in v9 through v13 backups. A v10
or newer backup can include a saved shopping inbox. Quoted conversations,
automatic replies and warnings about crossed-out text or pictures need v11.
Price holds, contact restrictions and checked files can require v12. Replies
linked to an unmarked or preceding copy of a request and prices that depend
on a separate confirmation require v13. Leaving that confirmation out of a
copy means you need a fresh written quote for that price.
If you keep that history on import, it
stays in the purchase and its next backup. Use the web app to read those
conversations. A restored connected inbox cannot send or reconnect.
Browser-only saved search filters stay on their original device.

A financing message may change the cash offer too. If you edit either
of two linked quotes before restoring a copy, the app keeps the earlier
price for reference and asks for a new written quote for that car.
The same applies to a disconnected message still tied to that exact
worksheet in an older file. You can undo edits before restoring.
The original file is unchanged. Check the remaining text, including
earlier quotes and messages, for personal details before sharing a copy.

If an update is missing, use **Add current quote** with a new written
price for the same car. Removing the subject or adding a greeting to
an earlier worksheet cannot renew it. If the price is unchanged, ask
the dealer to reaffirm the cash price on the out-the-door line and
include the stock number or VIN. Check the date and conditions yourself.
A pasted quote cannot prove when the dealer sent it.

## Build and verify

Use the Python and frontend dependencies from the [host setup](../README.md#develop-on-the-host).
From `frontend/`, run `npm run build:example` for just the two small files. It uses
the installed app dependencies and the synthetic provider, without Pyodide,
network downloads or a model key.

To build all three files and run the offline browser checks, use these commands.

```sh
npm ci --prefix portable --ignore-scripts
npm run build:portable
npx playwright install --with-deps --only-shell chromium
npm run test:portable
```

All files are written under `frontend/portable/dist/`. The full build needs
network access the first time for the pinned runtime, five Python wheels and
license files. The builder verifies downloaded bytes before use and caches
them under `frontend/.vite/portable`. No API key or database is required.
The normal Vite and Docker builds do not need the extra install.

The browser tests open the file directly with networking disabled. On managed
test hosts that restrict file URLs, set `OTD_PORTABLE_TEST_ORIGIN=local` to
supply the same bytes as a browser-intercepted document on localhost. This
exercises network isolation and the UI without testing OS file handling.
Always check a direct file open before distributing a new build. A browser
can allow a module worker on localhost and refuse it from a downloaded file.
Both suites exercise the payment calculation with that restriction simulated.

## How it works

The React client switches to hash navigation and a tab-local storage adapter.
The calculation engine starts as a classic worker and dynamically imports
two embedded JavaScript modules. It hosts the Python runtime and exposes eight operations
through `backend/app/portable.py`. They use the same buyer models, local quote
reader, ranking policy and fixed-rate loan services as FastAPI. Dealer text
enters as a data argument. The worker resolves its standard library and wheels
from memory. An HTML content security policy blocks network connections.
PDF.js and the short-lived OCR worker use embedded assets. Saved email
and assistant JSON imports work locally, as does downloading a recipient-free
draft. See [assistant handoffs](ASSISTANT.md) for the privacy boundaries.
The development-only invitation server is unavailable in the portable build.

The build reads only the named Python sources in `portable/runtime_assets.py`
and obtains the example from the sample provider. It packages no private
purchase, environment file, database or secret. The Pyodide runtime uses its
own pinned Python and Pydantic versions. When upgrading either stack, check
the API parity tests and exercise the built file in an offline browser.
Dependency notices are included in the file's `licenses` template.
