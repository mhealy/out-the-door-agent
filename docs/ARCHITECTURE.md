# Architecture

OutTheDoor has two distinct uses. A buyer tracks real offers in a private garage.
A guided simulation shows how a durable agent could gather dealer evidence under
individual approvals. Both use one React app and one FastAPI service.

```text
Browser                                 Application server
  Personal garage  ── /api/buyer/* ───► stateless checks and loan estimates
  IndexedDB           current inputs          └── explicit OpenAI reading
  Local PDF / photo processing

  Shopping inbox   ── /api/shopping/* ► single-owner mailbox controls
  Local messages                             ├── SQLite pairing and receipts
  Exact approval                             └── optional IMAP and SMTP over TLS

  Find cars        ── /api/inventory/* ► deterministic screening and review
  Optional saved filters                     ├── practice market or private CSV
                                             └── opt-in Auto.dev and SQLite usage

  Guided demo      ── /api/* ─────────► purchase, dealer and research services
                                              ├── SQLAlchemy + application SQLite
                                              ├── LangGraph + checkpoint SQLite
                                              └── sample or live semantic providers
                                                  simulated delivery and retrieval
```

Vite and Nginx strip `/api` at the proxy. Direct FastAPI paths below omit that prefix.
The app assumes one trusted user and a private server. CORS and loopback bindings
only limit exposure. There are no hosted buyer accounts. The optional mailbox
has a separate owner key and one purchase binding.

## Shopping inbox

The server edition exposes `/inbox`. React uses an existing purchase or a
separate fictional exercise. IndexedDB holds conversations, receipts, the
IMAP cursor and its purchase revision. A page of mail and its cursor are
saved together. The existing quote reader and comparison service check the
current reply. The buyer resolves holds and explicitly applies any revision.
Pending evidence removes rank and loan eligibility from the old offer without
overwriting it. The local assistant import in the tray stays temporary.

Filing a price and answering a seller are separate decisions. The app can
use a prior price after a review, but a new letter can answer only the
latest arrival. An eligible set-aside request keeps its own identifier,
including after reopening. A buyer-written response to a hold starts
empty, stays out of batch review and uses the saved recipient. The app
rechecks the sender, active contact limits, reply source, content and any
earlier open mail. The outgoing proposal names that exact source and uses
its Message-ID if available. These local checks cannot verify a sender.

Only a private installation with separate configuration accepts
`/shopping/*` operations beyond the capability check. FastAPI validates a
single envelope, serializes the approval in SQLite, and rechecks the mailbox
before reserving a submission. It commits the reservation before SMTP.
A lost acknowledgement stays unresolved until receipt reconciliation or
explicit provider verification. See [setup, limits and recovery](SHOPPING_INBOX.md).
No agent or model can access the connector through the assistant tools.

The dedicated server pins one contact per address within a purchase.
Stopping that address through a re-added car closes the original reservation
and the new listing without reassigning either or resetting receipts. A
temporary contact instruction waits on the specific browser message. It
cannot authorize an address change, price decision or submission. The garage
respects these controls and shares the three-message limit. A buyer-recorded
garage message counts without becoming proof of delivery. If the buyer removes
a restricted conversation, the browser retains a salted address match in
that purchase and its backups, as described in [contact restrictions](SHOPPING_INBOX.md#contact-restrictions-and-removal).

## Personal garage

React Router handles `/`, `/compare`, `/financing`, `/financing/discount`,
`/financing/contract` and `/visit`. A `plan` query
parameter refers to a local IndexedDB record. A purchase URL alone cannot move
data to a different browser. The special `sample` purchase comes from
`GET /buyer/example`. It uses the same vehicle and dealer fixtures as the agent
and cannot be edited into a personal purchase.

The hosted and portable apps use the React Router data router with browser
and hash history respectively. While a dialog is open, in-app history
traversal first steps back within it or uses the same close checks as
Escape. Drafts, dealer text and order selections never enter the URL or
history state. Full page exits rely on the browser's unsaved-change warning,
which mobile browsers may skip.

The first scripts include **My garage**, read-only evidence and private
backup download. `onDemand.tsx` loads other screens through TanStack Query.
Only the code is cached under each screen name. A failed import stays inside
the current step. The buyer can retry or go back without a page reload.
Errors running an already loaded component still reach the router boundary.
If an old tab requests files retired by a new deployment, retry may fail
again. Keep any needed temporary text before reloading. This is separate
from the [standalone file](PORTABLE.md), which embeds the whole app.

Browser storage and API checks use `zod/mini` from the installed Zod package
to keep validation available on first load and during offline recovery.
Code that catches validation errors uses `$ZodError` from `zod/v4/core`.
Storage tests pin the accepted backup versions and cover normalization.

`e2e/startup.spec.ts` measures the production scripts requested on first
opening the sample. It checks every script against the 500 kB build limit
and their sum against 555 kB decoded and 175 kB compressed with gzip level 5.
The test excludes fonts, stylesheets and images. Use a cold browser and
compare the whole set again when changing the loading strategy. Check the
next action too, particularly opening the quote reader.

- `frontend/src/garage/model.ts` defines the validated purchase format. Each
  purchase owns independent listings, their current quotes, up to 20 earlier
  versions per offer, one draft, up to 20 recorded outbound messages and
  up to 20 independent replies per offer,
  plus up to four loan scenarios. The backend receives only
  the data needed for the requested calculation.
- `library.ts` validates stored records and JSON imports. An IndexedDB
  transaction compares the saved revision before updating or deleting a
  purchase. A broadcast invalidates other tabs. A stale offer editor can export
  its edits for recovery. Import always assigns a new purchase identifier.
  IndexedDB opens at the highest supported backup version (currently 13).
  An upgrade retains the original store, closes older connections and stops
  earlier tabs from silently dropping inboxes. Revisit both formats and the
  stored-field test when adding a field. Each purchase is read separately.
  A damaged record stays out of the query cache and cannot be overwritten or
  deleted through normal edits. Recovery copies only intact, unambiguous
  listings and resets quote review. Raw recovery downloads are separate
  from normal backups.
- On import, `openBackup` reads the original by exact purchase ID in this
  browser or portable tab. `backupReview.ts` compares the two normalized
  records before any redactions or change to mailbox access. Only the
  import dialog holds this context. The write transaction checks the same
  original again, including when no original existed. The comparison and
  mail APIs receive no copy of that context.
- On a conflict, compare listings by ID across active and archived records.
  Require a new written quote when a listing, its evidence or its place in
  the archive changed, when the saved purchase has a hold, or when the
  registration context differs. A stop alone can leave the price intact.
  Apply holds after exclusions. A protected copy keeps outreach stopped,
  drops drafts, and keeps earlier replies for affected cars and unfiled
  sender matches as history. Opening the saved original creates no copy.
  A buyer can choose these protections for all cars on a new device.
  There is no shared identity across restored purchases and no lookup by
  dealer, mailbox or VIN.
- `continuity.ts` compares the budget and ordered offer payloads to decide
  when a purchase edit requires another calculation. A private note, contact
  record or saved loan alone does not trigger another quote submission.
  While new checks run, React Activity keeps visit and finance forms in
  memory with their previous results hidden and effects paused. On retry,
  the latest purchase and its report take effect together. A vehicle,
  dealer or written quote revision invalidates the original starting
  point even when the total is unchanged. A change in rank alone does not.
- A lender comparison checks the two messages separately. A rate,
  deadline or refusal confined to the loan does not withdraw a cash
  price. `quote_pair.py` also checks for evidence that the shared car
  is unavailable or that the other price changed. A bank reference
  never fills an empty amount. A disagreement with the saved total
  pauses both prices. The dealer option supplies the literal excerpt
  and the main offer carries a matching hold without attributing text
  to the wrong message. Both sides must agree before displaying results.
- `contact.ts` keeps drafts and explicitly recorded messages outside the offer
  sent for checks. Only the latest request can be open. Follow-up dates use
  the buyer's local calendar. A reply comparison requires the same vehicle,
  the linked revision and two eligible prices. Editing notes or confirming
  review leaves the written revision intact.
- `dealerNotes.ts` stores a buyer-selected private reply with its recording
  time and a snapshot of the dealer and vehicle. An independent note leaves
  the quote timestamp, order check, draft and reminder untouched. Recording
  a price withdrawal or sale needs a separate choice. The picker checks the
  purchase revision, offer ID and open request again before saving. The
  comparison API, drafts and shared summaries exclude private replies.
- Backups use the earliest format that can represent the purchase. Basic
  offers use v1, correspondence v2, archive v3, classified follow-ups v4,
  price matches or earlier filings v5, pending reply checks v6, private replies
  v7, linked financing prices, filings or estimates v8, inventory snapshots v9,
  shopping inboxes v10 and inboxes with quoted history, HTML warnings or
  an automatic reply indicator v11. Per-car message decisions, missing-update
  holds, contact restrictions, attachment reviews and saved loan sources require
  v12. Answers below quoted requests, complete unmarked request copies
  and held messages marked as earlier history can require v13. Approval links the exact outgoing record. Reading the
  purchase checks the copy against that record again. Missing, modified or
  unsubmitted requests keep the price out of comparison.
  The browser database version is the highest supported backup version,
  including for a simple purchase.
  This includes archived offers and unmatched mail. Readers reject
  unknown versions to guard against silent loss during a downgrade.
- A v13 formatting flag records that the original HTML tags explained a
  bold price, a run of labelled prices or a matching signature link. Only
  plain text and the text extracted from HTML are stored. A link target is
  compared during import, never saved from markup or followed. The reader
  checks both copies again before allowing an explicit buyer review. This
  path always uses the full plain text, including punctuation.
- The garage rechecks an applied answer against the subject, selected body
  and complete checked file text. A short confirmation must still match the
  immediately preceding sheet, original outgoing question and approved total.
  A cash eligibility answer also checks the original expiry, registration ZIP
  and payment terms. This two-message approval requires v13 on export. Omitting
  the mail from a copy requires a new written quote for that price.
  A later independent garage revision can move that approval into history.
  An older filing cannot establish the link. A disagreement pauses the
  price and requires v13 on export. This checks internal consistency only.
  It cannot authenticate an email or detect coordinated changes to a file.
- On load, an active price approved with the earlier attachment reader returns
  to pending. Its figures and transcript remain available. The buyer must check
  every file, then approve the resulting price again. An older applied price
  cannot be restored by setting aside a later reply or omitting the inbox.
  Each new review records the lengths of individual transcripts for multi-file
  mail. Possible prices in separate files stay on hold.
- `shopping/priceHolds.ts` records which other listings need review on the
  validated mail record. Identifiers and prior checked conversations can
  add holds only. Each affected listing has a separate, reversible decision.
  The comparison inputs, offline engine, follow-ups and visit sheets read
  the same hold. If selective restore or deletion discards the evidence,
  `archive.ts` records only the requirement for new terms. A reviewer must
  submit a new source with matching car and total through `currentQuote.ts`.
  Normal quote validation and cash eligibility still apply.
- `estimateSource.ts` checks a saved price against the original offer ID,
  quote time, payment method, amount and current eligibility. A lender pair
  must also match the active pair. Only loan figures go to the calculator.
  An independent price and a transferred monthly limit have separate source
  labels. A matching amount alone cannot establish how a price was entered.
- `archive.ts` moves an intact listing between the active set and the private
  archive. Each set holds at most 25 listings, with unique offer IDs across
  both. Only the active set feeds comparisons, reminders and dealer visits.
  Restoring rechecks eligibility on the current date. Recovery preserves the
  separation and skips duplicates spanning both sets.
- TanStack Query associates reports with the purchase ID, revision and UTC
  day. The API supplies the comparison date. A clock change on wake or a new
  UTC day triggers a fresh check. While waiting, no prior ranking or dealer
  sheet is available. The reminder queue follows local midnight separately.
  `review.ts` joins results by offer ID and checks each price and the
  summary against the requested data before the client can use them.
  If the check fails, the garage exposes the saved figures, correspondence
  and a backup action without rankings. The dealer sheet needs a successful
  current report.
- `discovery.ts` searches only dealer, vehicle, color and reference in the
  active list. Search stays in component state. Its normalization of case,
  accents and punctuation never decides whether two vehicles match. The
  filters use verified report fields and open requests. Ending soon means
  a known deadline from the report date through three days ahead. An
  unresolved deadline needs confirmation first. A filtered list leaves
  the buyer brief, reminders, rankings and other pages unchanged.
- `document.ts` extracts text locally with PDF.js. `pdfLayout.ts` rejoins
  isolated prices and labels only on repeated, aligned two-column rows.
  A page with no selectable text interrupts the import. Sparse pages also
  flag embedded images of at least 64,000 pixels. On any page, the reader
  checks the printed size of images, including narrow strips of fine print,
  using the PDF drawing transforms. These heuristics cannot detect every
  detail. On request, the app renders flagged pages for OCR without drawing
  already extracted text, so a native price appears only once.
  `scan.worker.ts` loads packaged WebAssembly and English data from the same
  origin and runs Tesseract off the UI thread. Terminating the worker frees the
  image and model buffers. Only editable text can enter the purchase. The
  original and preview images are transient. `scanNumbers.ts` attaches at most
  120 number links per scan when the word boxes match the full transcription
  in sequence. Source offsets account for repeated values, PDF page breaks
  and native text. Each edit checks the current word and moves later offsets.
  Editing the full text discards the links to protect redactions.
- `visit.ts` builds a separate view of a single reviewed offer. A buyer's
  order total and reference check stay in component state. Only the selected
  quote goes to the clipboard or visit printout. Comparison and finance
  exports are for the buyer and can contain budget and loan information.
- `DocumentEntry` shares local decoding, OCR and text correction across
  quotes and orders. Only `QuoteSource` can submit text to a reader.
  `orderCapture.ts` identifies possible dollar amounts on the current line
  and suggests a target for unambiguous labels. Each assignment or exclusion
  requires the buyer's input. After review the visit receives only marks on
  quoted lines, a total and any additional amounts and buyer-entered names.
  The original order, dropped figures and page images stay out of storage,
  network requests, backups and print. Manual and transcribed figures use
  the same `auditOrder` check.

### Quote review

The temporary quote check reuses the document reader, worksheet and offer
comparison without creating a purchase. It checks one unreviewed quote at
a time, with no budget, and keeps only the current inputs in the open
dialog. The browser validates the returned amounts against the submitted
charges even when the quote cannot rank. A deliberate save creates a new
offer and asks for the dealer and vehicle. If the vehicle ID matches an
existing listing, the buyer sees that dealer before saving a separate offer.
Editing a saved offer or entering a reply remains a separate operation.

`POST /buyer/read` requires an explicit mode. The garage and shopping inbox
default to rules for US price labels, terms, identifiers and dates. This
deviates from the general guidance in [AGENTS.md](../AGENTS.md) to use a
language model for semantic extraction. Reading a reply works without
a model account or sending dealer text to a model by default. The server
edition still sends that text to the app server. Rules can miss a condition,
mistake an identifier for a total or reject a valid offer. See
[#88](https://github.com/mhealy/out-the-door-agent/issues/88#issuecomment-8260943075)
for examples and [#95](https://github.com/mhealy/out-the-door-agent/issues/95)
for the open decision on handling ambiguous language.

A personal OpenAI request sends only the supplied dealer text plus a synthetic
message envelope. The quote adapter pairs each fact with an inline excerpt.
The application assigns citation IDs and checks the source, including whether
the quoted figures are present in their surrounding context.

Both readers produce an unreviewed, editable worksheet. A buyer can also enter
a quote manually without attaching the original. Manual entries rely on that
buyer's confirmation in the standalone garage. For a purchase with a shopping
inbox, the comparison request carries `require_source: true`. A missing
source keeps that offer out of cash and financing recommendations. The rule
also applies to the alternate price for dealer financing. The application
cannot prove that a dealer wrote or will honor an offer. OCR, source
highlights, condition detection and name matching all need human review.

For a shopping purchase, a state-specific tax claim needs support from the
registration area the buyer entered in the shopping inbox. This applies
both to exemptions and to positive itemized state charges. `garage/registration.ts`
uses a [local Census table](../backend/app/data/README.md#registration-areas-for-tax-statements).
The comparison request can include the matching two-letter
`registration_state` when the area is named in a quote containing tax
language. It never adds the buyer's full ZIP or free-form purchase location.
The quote itself can already contain either. No state is inferred from mail.
A missing table, an area crossing state lines or an omitted inbox supplies
no match. Readings, corrections and both lender worksheets use the same
rule in FastAPI and the standalone Python runtime. A positive itemized tax
charge on a standalone worksheet can still be counted without a ZIP.

For a named local charge, the client may add `tax_place_matches` to
`/buyer/compare`. Each entry contains an offer ID, a flag selecting its
dealer loan or primary quote, and a zero-based Unicode code point offset
into that quote's trimmed source. Nothing is saved or sent about a place
absent from the quote. The client recomputes offsets using the on-demand
county table for every check. An offset is buyer input. It has no authority
outside that one quote and does not prove residence. `quote_places.py` and
`registration_tax.py` recheck the phrase at that position, the public name,
the charge's classification, the positive amount and any detected
conditions. No match can supply a missing amount or waive a tax. A city or
tax district may have different boundaries even if the names match.

A standalone worksheet can still count a positive tax under an explicit
itemized county or parish label. A shorthand rate note or bare place name
needs a match even on a standalone worksheet.

Dropping an inbox cannot turn its price into that kind of standalone
worksheet. If either current payment option has such a row, the restored
copy needs a new written quote. It keeps the hold without adding a
registration address to the saved car. No rates or tax laws are encoded.

`quote_labels.py` checks the text on either side of a number. A prefix
label can wrap onto the next line. A label after a dollar amount must be on
the same line and cannot be reused on the following row. The reader keeps
the original spacing in each citation. Conflicting required and optional
labels need buyer review. Rebates and waived charges do not become fees.

`quote_context.py` separates explicit locations and calendar days from
amounts. It works on character ranges so a ZIP cannot support a fee, even
if the buyer retypes the same digits. A total may appear on either side of
a registration ZIP. A lone five-digit number in “OTD for 31000” needs
clarification. “OTD 31000” and “OTD for $31,000” still state prices.
`quote_arithmetic.py` keeps the printed role of a cell for later checks.
A bare “Total” cannot establish an all-inclusive cash offer on its own.
A different such total can still put a reviewed offer on hold. A matching
repeat adds no second charge.

`POST /buyer/compare` runs `services/buyer.py` on current offers. Money crosses
the API as decimal strings. The calculation adds dealer charges, tax and
registration, and required products to the selling price, then subtracts only
separately stated additional discounts. Optional products stay outside the sum.

`quote_discounts.py` identifies explicit separate discounts, reductions
already applied to the selling price, and unclear wording. A minus sign
alone is ambiguous. The reader suggests at most one separate line per
distinct amount and flags repeated amounts for review. Included reductions
cannot provide evidence for another deduction. The comparison also checks
for missing separate reductions and can explain when an exact discrepancy
matches a discount or optional product. It never edits the quote to balance it.

An eligible quote needs buyer review, unconditional terms, an unexpired date
if specified, a complete itemization and an exact match to the written total.
When text is attached, checks include conflicting vehicle references, labeled
amounts, distinct evidence for repeated figures, detected restrictions and
the earliest recognized deadline. The checker reserves exact label matches
before assigning equal amounts to other rows. `evidence_locations` uses Unicode
code point offsets into the trimmed source text. The client verifies the
excerpts and numbers against each saved field, converts offsets for JavaScript
and renders the original text. A match by amount alone is labeled as such.
The same fine print checks run on both
readers. `quote_excerpts.py` maps normalized punctuation and whitespace back
to the dealer's original words. Each warning can show up to three verbatim
excerpts, each at most 220 characters. Excerpts stay out of generated follow-up
questions. A detected trade or financing condition still applies if the
worksheet says cash. Conditions can coexist. The API returns their list and
a primary condition for older clients. `quote_adjustments.py` distinguishes
price deductions and qualifications from examples, explicit zeroes and
benefits the dealer says were left out. An assumed trade allowance, a lender
surcharge or a restricted customer credit can disqualify a balanced total.
Explicitly labeled deposits and program credits cannot support unrelated fees.
`quote_payment.py` checks for links between the offered price and the way the
buyer pays. A stated cash surcharge leaves the loan price uncertain too.
The comparison never adds the difference. A separate interest or savings
comparison cannot supply a missing fee. A charge for a recurring service can
hold the price even when a loan payment field is otherwise ignored.
The reader accepts a total stated before a deposit when the qualification is
otherwise complete. Standalone tax exclusions, estimates and prices that already
subtract a deposit need clarification. Relative deadlines need an explicit
calendar date. `quote_validity.py` recognizes short deadlines in a separate
clause or attached to the offer or amount. Financing through a bank and
service hours are different uses of these phrases. An unresolved end can
return `input=expires_on` on its issue. This lets the buyer explicitly
supply a date and recheck the worksheet. It cannot clear an uncertain
start or extend an earlier deadline. Date-only offers use inclusive UTC
calendar dates. If the written terms attach a specific hour to the start or
end date, that boundary day needs a current quote. A saved approval also
expires by the next UTC day. The app can withhold an offer early in the
dealer’s local day. It never infers the dealer’s time zone.

Missing values remain distinct from zero. An offer can have multiple issues
and specific suggested follow-ups.

`services/vehicle_reference.py` tracks full stock numbers and VINs, including
printed labels and common line breaks. A conflicting identifier, multiple
distinct VINs or stock numbers, or an apparently damaged VIN in the dealer
text stops ranking and returns exact excerpts. Digits within a recognized
identifier cannot substantiate a charge. The browser compares ID characters
on the visit sheet and checks the U.S. check digit and year code locally.
Those hints assume the conventions in 49 CFR Part 565. They never rewrite an
ID, decide eligibility or validate vehicle ownership.

Rankings and budget headroom use only eligible prices in the purchase. Equal totals share a rank.
Savings are the gap between the two lowest eligible totals. Ties give zero and
one eligible total gives no savings claim. A buyer chooses which vehicles to
group together and should compare equipment, condition and mileage.

The browser validates the returned subtotals against saved charges before
showing an eligible cash or financing price. A selected pair explains the gap
in cents, with additional credits reducing cost and optional products excluded.
Changing the pair leaves purchase-wide ranks intact. Different vehicle
descriptions and matching VINs (or stock numbers at the same dealer) carry
a warning. A price-match draft needs distinct dealers, comparable descriptions,
a lower price within any budget and no draft or unanswered request for the
higher offer.
Both prices must remain current while the draft is open. Only the buyer can
save, copy or record a message.

### Earlier quotes

The browser compares any two versions for the same dealer, vehicle and ID.
It pairs unchanged fees before matching remaining unique lines. Ambiguous
repetitions stay separate. A breakdown of offsets requires two reviewed
worksheets whose items each reconcile to the written total. Earlier versions
never enter the current ranking. No archived quote is sent to the server.
`wording.ts` uses a bounded edit search over the original words, punctuation
and dollar amounts. If two texts are too different to align, the buyer sees
both in full.

### Financing

`POST /buyer/finance` computes principal as price minus cash down minus net
trade equity. Negative equity increases principal. `services/financing.py` uses
an exact rational annuity, Decimal interest and a final payoff adjustment.
Multiplication precedes division by 1,200 to preserve half-cent interest ties.
All monetary outputs use round-half-up at the cent.
It calculates a payment schedule, extra principal savings and alternative terms.
`POST /buyer/finance/compare` evaluates saved inputs without silently changing
their prices when offers change. Vehicle cost is price plus interest. Cash paid
is that cost minus net trade equity, including the cash down payment.

The browser validates the response shape and checks the financial claims
against the requested inputs in `financeReport.ts`. The independent check
in `loanProof.ts` clears annuity denominators with BigInt and verifies a
declining balance using integer cents. A loan has at most 120 payments.
Only server results that pass the check reach the UI. A failed refresh
removes payment exports, comparisons and budget actions until a successful
retry. The same checks run against portable responses.

`POST /buyer/finance/limit` takes an upper bound on monthly payments.
It searches whole cents of principal at the requested term and standard terms.
At a fixed payment, more starting principal cannot produce a smaller remaining
balance. The test requires a minimum within the cap and a complete payoff
within the term, including the last payment. A negative trade balance reduces
the available price. The service returns no vehicle price when debt consumes
the limit. The estimator checks loan payments only and does not assess credit
or the buyer’s household finances.

`POST /buyer/finance/discount` compares cash with a finance-only price on
the same car. A current, reconciled and reviewed quote with only a dealer
financing condition can supply the second price. This never makes the offer
eligible for a cash ranking. Buyers may also enter both prices by hand.
Only the two amounts and loan terms go to the calculation. Each eligible
payoff sums cash down, payments made, the remaining balance and a flat fee.
The final payment carries no early fee. The service withholds early results
until the buyer supplies the first permitted payment and fee. This scenario
assumes no trade and no additional interest between payment and payoff.

The alternative lender comparison uses two independently checked
`POST /buyer/finance` schedules. Both use the same down payment, zero
trade and no extra payments. The buyer supplies a separate price for
outside financing or explicitly links two current quotes on one listing.
The page waits for both schedules, shows the price and
interest differences in cents and plots the principal owed after any
payment. Personal purchases can save both input snapshots in one write
when two slots are available. Neither loan changes eligibility for cash.

### Two current prices on a single vehicle

The buyer assigns the two messages to lenders. `paymentEdits.ts`
retains the outside-lender quote on the original listing and stores
the other amount, its evidence and a snapshot of the vehicle separately.
An earlier review belongs to that quote alone. Neither a shared stock
number nor the lower price selects the financing method. Incompatible
worksheets, replacement language and a dealer-only price assigned to an
outside lender block linking. A price that truly supersedes another can
still become a revision.

Only the current secondary quote can travel as `dealer_option` with a
comparison request. The server checks each worksheet and message
independently. `services/lender_prices.py` checks the combined vehicle
references and returns either a specific hold or two prices for an
estimate. An incomplete breakdown or explicitly estimated tax can
support a what-if. A deposit balance, conflicting amounts, a duplicate,
a known expiration or a minimum financing commitment cannot supply
the amounts. An unambiguous rate and term can be shown with the exact
words from the message. Only the buyer can apply them to the calculator.
The alternative never supplies a cash rank, order check or contract offer.

The calculator link carries only the purchase ID and a random identifier
for the current pairing. A revision, withdrawal, edit to underlying
evidence or change of vehicle pauses the comparison. Pending replies
also suspend the link. The buyer can review a matching pair again
or file the earlier financing price in history. Re-linking creates a new
identifier. A saved estimate tied to the old one retains the original
inputs and no longer participates in a cost ranking. Versioned backups
preserve both messages. The restore preview permits editing either source
before any comparison.

### Loan contract check

`POST /buyer/finance/contract` takes amounts, payment counts and an optional
contract APR. Optional comparisons take an earlier APR and term, an earlier
regular and final payment, and the down payment on the contract if it
changed. The browser sends only numeric inputs on explicit submission. Three independent comparisons keep one
difference from hiding another.

1. Expected borrowing equals the agreed total plus accepted additions and
   prior payoff, less cash down, trade allowance and new credits. Compare
   this to the disclosed amount financed.
2. Add the disclosed amount financed and finance charge. Compare that sum
   to the disclosed total of payments.
3. Add the scheduled payments across up to 12 groups covering 1–120
   consecutive months. Compare that sum to the disclosed total of payments.

The service keeps exact differences, including cents, and reports payment
changes at each step. It compares cash plus borrowing before interest when
actual cash down is entered. When a discrepancy also matches a change on
the order, the page warns that these can be the same change. Dollars from
different checks are never summed as a loss.

A separate comparison requires positive planned borrowing, earlier terms
and balanced contract payments. It uses written earlier payments when
provided, including any different final payment. Otherwise it uses the same
fixed monthly calculation as the planner for the earlier APR and term. It
shows the first bill, sum of all payments, cash down and the last two added
together. The browser verifies both schedules independently to the cent.

For a balanced, regular disclosure, compare the scheduled total with a
fixed-rate estimate using the stated APR. A different last payment can vary
by the greater of $1 or 1% of the regular bill. Surface a question at a
difference of $1 across the schedule or a full estimated payment, whichever
is smaller. Smaller differences remain in the breakdown. Zero APR with a
positive finance charge, or the reverse, needs clarification. Deferred
payments, dates and prepaid charges can affect the comparison. The estimate
cannot establish the lender’s APR or legal compliance.

A visit can open this check in place. The order stays mounted and hidden
so the buyer can go back without losing work. The contract uses the
original quote. It never treats an entered order discrepancy as an accepted
price change. The route records only the current step and the existing
purchase and offer IDs. Contract fields live in the page and are excluded
from backups and dealer-facing printouts. Only an explicit submission
checks the disclosure. Returning to a tab or refreshing the purchase does
not resubmit the figures. If the starting quote changes, a buyer can keep
their disclosure and enter the price again without referencing that quote.

## Find cars

The hosted app loads `/search` on demand. Quick fill accepts a bounded
vocabulary in the browser. A sentence with unrecognized terms stops for
clarification. Buyers can always enter their own make, model and trim.
Structured filters have a separate, opt-in browser library. Neither raw
sentences nor saved filters enter purchase backups.

| FastAPI route | Responsibility |
| --- | --- |
| `GET /inventory/sources` | Report which providers the operator configured. This makes no inventory lookup and cannot verify connectivity. |
| `POST /inventory/search` | Validate the request, reduce it to a provider lookup, read one bounded batch, then screen, group and rank the ads. |
| `POST /inventory/browse` | Re-read a local dealer file for the original filters and revision. Order a group, all leads, all results or exact ID hits before returning a page. |
| `POST /inventory/recheck` | Read the current practice or partner snapshot, check the selected seller and listing across all records, and return changes or an unsent draft. |

The guided demo retains its fixture provider. The shared `InventorySearch`
protocol also accepts richer page results that distinguish missing data,
partial coverage, disabled sources and failed lookups. Only an explicit
external query can use the commercial adapter. Its SQLite reservation table
holds a monthly count and timestamp. The server never stores search history
or a copy of the provider response. Operator-installed inventory files
remain on the private server until replaced or withdrawn.

`services/dealer_search.py` applies hard criteria, then marks missing evidence.
Model and trim pairs, strict price boundaries and missing equipment matter.
Separate sellers can list one VIN. A repeated identical record counts once.
Exact VIN and stock hits come first within each group, including inactive
ads. Model summaries, equipment counts and single-filter previews cover
the checked set before the display limit. Equipment counts distinguish a
seller reporting an absent feature from a seller omitting it. Only the
practice provider has fictional written totals. No provider ad establishes
an eligible cash quote.

The initial response includes up to 60 ads per group. If a dealer group
exceeds that limit, FastAPI includes a revision derived from the complete
normalized batch, filters, retention permission and each ad’s freshness.
The browser reuses the initial results for the first best-fit page. When
it needs more, `services/dealer_pages.py` reads the full set passed by the
file adapter, checks the revision, sorts all ads in the requested view
and returns up to 60. Paid providers have no role in page navigation.
A changed revision requires a new search. A transient error permits a
retry. This trades a local file read per request for avoiding a server
cache of ads or buyer selections. Picks refer to whole ads in this
revision because two sellers can share a VIN and even one seller can
publish conflicting prices.

For a price ceiling and at most 60 input rows, both price interpretations
fit without truncation. FastAPI screens the original batch twice with the
same observation time. The second view returns the new counts and decisions
indexed into the first set of cars. The browser checks the indices and
group totals before enabling a switch. A change of price basis preserves
the exact picked ads and never reuses approval for an external lookup.
Larger dealer snapshots need a new local read. A review always reads
the source again, even if the buyer just switched between those views.

The partner must permit retention before the operator enables reviewed saves.
The UI rechecks once to draft and again to save. It never updates a previous
offer on refresh. Imported listings use new local IDs. Conditional and
unverified ad prices stay in the listing snapshot outside the quote payload.
An inventory snapshot requires at least v9. If the purchase also has a
shopping inbox, its backup uses at least v10. The [inventory guide](INVENTORY.md)
describes the controls, assumptions and limitations.

## Guided agent

`/agent` uses the original persisted purchase APIs. `/?purchase=…` remains valid.
One `PurchaseRun` records the goal and an ordered selection of two to five
vehicles. It coordinates independent dealer `AgentRun` records. Each dealer
has a LangGraph workflow. The graph reloads authoritative business records
when resumed and can pause for approval, wait for a response, observe analysis,
prepare a bounded clarification, or finish.

| Concern | Authority |
| --- | --- |
| Inventory constraints and shortlist | Deterministic filtering of fixture inventory |
| Workflow sequencing and durable waits | One LangGraph workflow per dealer |
| Current purchase, approval and delivery state | Application services and SQLAlchemy records |
| Authorization | Immutable proposed action and individual approval snapshot |
| Message delivery | Outreach service and simulated messaging provider |
| Dealer evidence | Persisted inbound message and exact cited excerpts |
| Quote completeness, reconciliation and ranking | Deterministic assessment and comparison services |
| Add-on context | Bounded research with target, freshness and source checks |
| Activity timeline | Read-only projection of child events |

The guided search uses the same small Houston fixture in both modes.
The interpreter marks omitted details such as an unspecified trim as
assumptions. After reading known clauses, it checks the remaining vehicle
terms against the sample vocabulary. Before querying inventory or creating
a new guided purchase, `interpret_search_goal` stops on unresolved
ambiguities. This prevents an unsupported qualifier such as “certified
pre-owned” or “with leather seats” from disappearing into a broader search.
A valid request for equipment that a specific listing omits is a separate
case. That car needs confirmation.

`POST /candidates/search` returns the interpreted limits, up to five selectable
cars and up to five separate `needs_confirmation` entries. Both groups have
counts before truncation. `screen_candidates` excludes a known conflict even
when other details are missing. Dealer selection needs at least a VIN or
stock number. A required option needs positive evidence. Excluding equipment
needs explicit absence in `absent_features`. An ad alone cannot verify an
out-the-door total. `strict_limits` preserves “under” independently for price,
final cost and distance. Other maximums keep their inclusive default. The
demo rejects year and trim pairs it cannot represent. Color preferences
affect ordering before price, distance and ID. A missing or zero ad sorts after a known price within
the same preference group.

For a lone match or unconfirmed car the UI can preview an unsent question
from the listing, equipment and missing details. It never copies the search
text, budget or radius into that example. Previewing it cannot create a
workflow or elevate an incomplete listing into a match.

The guided client discards the visible shortlist on a material goal edit and
posts `from_search: true` to `POST /purchase-runs`. Before creating a new
purchase, the service checks the selected listings by ID against the goal using
the same deterministic interpreter and filter. A stale selection returns the
buyer to search. If a response was lost, an identical retry uses the existing
creation ID and resumes the saved workflow without reinterpreting the goal.
Direct callers that omit the flag retain the original free-form comparison
API. This distinction is a workflow choice. It provides no authorization or
guarantee of availability. The separate Find cars route checks freshness,
identity and evidence without creating a guided workflow.

Application SQLite holds purchases, proposed actions, decisions, deliveries,
responses, analyzed facts, evidence and research. A separate SQLite file
holds LangGraph checkpoints. A graph phase records the last observation.
A later explicit resume reconciles a stale checkpoint with application records.
Creation retries use a stable intent ID and deterministic child IDs. A partial
failure can recover the missing work. An approval with no confirmed delivery
receipt never triggers an automatic resend.

In `sample` mode the extractor accepts only known fixture messages matching
the source provider, dealer, vehicle and complete body. Inbound receipts can
have new IDs. Local follow-ups choose from code-owned wording options and
research surfaces fixture excerpts and limitations. The guided demo still
runs through the approval, persistence, evidence, policy and comparison paths.
The demo assessment and the stricter garage itemization policy have separate
contracts.

In `live` mode the same application services call tool-free structured model
adapters. A model can propose facts, wording or bounded research. Code owns
arithmetic, policy, state, recipients and side effects. Research targets come
from the current mandatory add-ons. Findings can never change economics or
approvals. Retrieval, inventory, contacts and delivery remain fixtures.

## Deployment boundary

The Compose proxy reuses FastAPI connections for up to two idle seconds.
This leaves room before Uvicorn’s five-second idle cutoff. The 155-second
read timeout for active requests is separate. Nginx must never silently
replay a buyer’s request on a different connection. Losing a response or
aborting a paid reading in the browser cannot undo any charge.

Use only trusted infrastructure for personal data. A shared deployment would
need authentication, record isolation, limits on billable requests, secure
secret management, a retention policy and operational monitoring. A real
transport would also need delivery idempotency and reconciliation. The
[testing guide](EVALS.md) distinguishes deterministic guarantees from live
model observations.
