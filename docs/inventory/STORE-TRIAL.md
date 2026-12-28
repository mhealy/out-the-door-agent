# One-store inventory trial

**Purpose**  Can one buyer find an advertised car, identify the right store
and get to a verifiable written price? Start with a private, read-only trial
at one US store. Agree on the questions below before transferring any data.
This worksheet records decisions. It grants no permissions.

Keep the completed copy in the agreed private location. Leave real contacts,
identifiers, files and contracts out of GitHub.

## 1. Agree on the trial

| Question for the store and its inventory supplier | Record privately |
| --- | --- |
| Which location, stock types, ZIP area and time window are included? What is excluded? | |
| Who may provide the data? Who may view it, in what software and for how long? | |
| May we normalize, display and compare these fields with the stock report? What attribution and links are required? | |
| How will we transfer the files, protect them and confirm deletion? Who handles a correction or withdrawal? | |
| What fees or usage limits apply? Who has approved the total cost? | |
| When is stock updated? How do we identify a partial export, a correction, a sale or a removal? | |

If display or verification rights are uncertain, stop here. Leave saving
disabled. Saving has [additional permission requirements](../INVENTORY.md#allow-saving-only-with-permission)
including offline copies that cannot be recalled.

## 2. Request a matched pair of files

- One complete retail export, its field definitions and a separate count of
  the data records in this delivery, including any repeats and removals.
  The store can keep its own column names. The [optional CSV header](template.csv)
  shows which fields the app understands.
- A second report from the store’s independent stock system for the same
  location and time. Confirm any difference in scope or timing. Record
  the timestamp with a UTC offset and how each report was generated.
- Stable location and listing IDs, seller name and ZIP, VIN, stock code,
  model year, make, model, trim, new or used status, certification, miles,
  equipment, price, every eligibility condition, inventory status, source
  update time and a direct public vehicle page where available.
- Ask which fields mean “unknown.” Separate a missing feature from one
  explicitly absent, and an advertised price from MSRP. Confirm how
  trade-ins, financing, loyalty and mandatory accessories affect each price.

Exclude customer, lead and employee information, credentials, private notes,
tracking links and photos. Never send a production export as a sample.

## 3. Decide whether to expand

1. [Validate both files privately](../INVENTORY.md#validate-locally). Use
   `--expected-rows` with each independent count. Resolve failures before
   installing a file. Compare seller and vehicle pairs with the
   [offline trial](../INVENTORY.md#compare-two-approved-snapshots-locally).
2. Inspect a known car, a conditional price and a removed car. Recheck a price
   change or withdrawal in the next authorized delivery. Record time to
   correction, unexplained omissions, false leads and missing terms.
3. Report aggregate counts, verified leads and actual cost per verified lead
   when known. Record unresolved questions. Choose **stop**, **repeat with a
   correction** or **propose a wider trial**. A wrong vehicle, an unexplained
   price condition, an unapproved cost or a disclosure requires investigation
   before proceeding. Follow the agreed deletion plan.

A successful trial describes one location and one time window. Obtain
separate permission before expanding coverage, enabling buyer retention,
incurring new costs or contacting a dealer.
