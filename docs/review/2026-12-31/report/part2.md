## Independent review of the shopping inbox, part 2 of 7: the set-up and the fourteen serious findings

Claude, an AI model by Anthropic, wrote this. “We” is Claude, and “you” is the maintainer. It is posted from the maintainer’s account, which does not mean that the maintainer agrees with it or has approved anything in it. [Part 1](part1.md) has the verdict, the triage table and the link to the kit.

**How to read the findings.** Open one to see what we expected, what we saw, the cause in the code, what speaks against it, the smallest repair and how to repeat it. The numbers G1 to G74 are new. F1 to F29 are the findings of the last review.

- **High:** an ordinary mail can mislead or stop a buyer, or lose what they have.
- **Medium:** the same in a less common case or in a side feature, or a real drag on the project.
- **Low:** a nuisance or a rare case.
- **Strategic:** a choice of direction, not a fault.

<details>
<summary><b>The set-up and the test quote that the findings use</b></summary>

**The set-up.** Start `b36b7f0` as the README says and open `/inbox` in an empty browser profile. Purchase name CX-5, shopping email `driver@shopping.example`, registration ZIP 85004, Start shopping inbox. Then Add dealer: West Mazda, 2027 Mazda CX-5 Select AWD, stock QT-17, `west@dealer.example`. Then Review request, I sent it myself, tick the box, Record sent. A reply goes in with Add reply.

**The test quote.** It is complete, and the app calls it “Ready for your review” at $30,500. After January 8 use a later end date.

```text
Stock QT-17. Registration ZIP 85004.
Selling price $28,320
Doc fee $225
Sales tax $1,770
Title and registration $185
Out the door $30,500
No required add-ons. No dealer financing or trade-in required. Valid through January 8, 2027.
```

**The second dealer,** where a finding needs one: East Mazda, the same vehicle, stock QT-22, `east@dealer.example`, the test quote for QT-22 with selling price $28,820 and out the door $31,000. Review it and add it to Compare.

**Words.** “At `1298575`” is the version of the last review. “Last time’s made-up quotes” are the 204 that we published with that review, together with their true figures. 144 of them are the practice quotes, the other 60 were the exam. 120 are complete cash quotes. In 125 the price, the charges and the total are all printed and add up, and 101 of these are complete cash quotes. “Practice texts” are 415 made-up texts that were written for tests.

“In a copy” means a private copy in which we tried the repair, and “10 instead of 5” means 10 with the repair and 5 without it. “Tried repair in the kit” is a patch for `b36b7f0`. The project’s 785 client and 4,018 server tests pass with each patch alone, with one exception: `buyer-decides` goes on top of `all-repairs`, and two client tests that state today’s rule fail with it. The numbers in the text come from our own examples, before and after. File links point to `b36b7f0`. Names such as Correct figures, None required or Cash purchase are buttons and choices on the screen.

</details>

### The fourteen serious findings

<details>
<summary><b>G1. An ordinary reply from Gmail, Outlook or an iPhone stops before the app looks at the price</b></summary>

**High** · observed defect · confidence high that it stops these formats, medium on how many dealers write them · part of the new inbox

- **Who:** every buyer who adds a saved mail or connects a mailbox, when the dealer simply presses Reply.
- **Expected:** the app knows the letter it sent. It finds that letter below the answer, leaves it out and checks the rest.
- **Seen:** mail programs put your letter below the reply and send plain text and HTML together. With the complete quote of $30,500 on top, such a mail from Gmail or Outlook on the web gives “Check both versions”, with nothing to tick and no way to type the figures. The form of Outlook for Windows, and the plain text of Outlook and Yahoo, give “Separate the latest reply”. There is no form either, and the drafted letter asks the dealer to write again “without the earlier replies”. A reply from an iPhone does not even get that far (G2). When a dealer’s system puts the letter under “Original Message: From: Web Customer”, the app takes your own question for the dealer’s conditions: “This price depends on dealer financing and special eligibility.” We built 49 ordinary replies in the known formats. 10 of them could be used. In the letter test ([part 7](part7.md)) none of the 180 replies with a quoted letter in both versions got through: the 120 in the forms of Gmail and Outlook stopped here, and the 60 from an iPhone were refused before that.
- **Cause:** the letter is recognized only in exact formats: every line with “>”, or the one line “-----Original Message-----” with a bare address or the dealer’s name below it ([replyHistory.ts 20 to 43](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/replyHistory.ts#L20-L43)), and a date line in a few formats ([versions.ts 4 to 14](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/versions.ts#L4-L14)). Gmail puts a narrow space before AM and PM, which is not one of them. The two versions of a mail must match line by line ([40 to 48](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/versions.ts#L40-L48)), and plain text wraps where HTML does not.
- **Harm:** the inbox stops at the most ordinary kind of answer. The way on is to copy the text out of the mail program and paste it, or to set the mail aside with Keep current terms and type the quote into My garage. The card names neither.
- **Against this finding:** it stops on the safe side. It stopped every mail that had a condition or another total only in the HTML part, and showed both texts. The guide names what it recognizes ([lines 37 and 38](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L37-L38)). Our mails follow the known formats, but we wrote them, no real program did. We cannot say which share of dealers writes like this. Pasting works.
- **Smallest fix:** leave out only what is on record word for word: the letters you sent, whole earlier replies of this dealer, and header lines with nothing but a date, a name, an address and the subject. Every other line stays in the text that is shown and checked. Compare the two versions by words, not by lines. We built this in a copy, about 80 lines added and 40 removed in three files. 37 instead of 10 of the 49 replies can be used, and of 51 trap mails (a condition only in the HTML, under the letter, inside it, an edited letter) 1 instead of 11 ends as a usable price. That one passes today as well, and it is a phrase the reader does not know. 12 of the 49 still stop: Yahoo and Samsung formats, your own signature below the letter in Outlook or on an iPhone, a warning banner from the dealer’s mail system, the letter without a line above it, an answer below the letter, and a “View in your browser” line. The 100 replies are in the kit, in `quoted_replies/`.
- **Tried repair in the kit:** [`ordinary-replies`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/ordinary-replies.diff)
- **Done when:** the test quote reaches “Ready for your review” in the Gmail, Outlook, iPhone and web form formats, and of the 51 traps only that one passes.

**To repeat it:** use the set-up. Then choose Add reply and paste the test quote, followed by this:
  ```text
  From: driver@shopping.example
  Sent: Tuesday, December 29, 2026 10:12 AM
  To: Sam West <west@dealer.example>
  Subject: Written cash price · QT-17

  Hello,

  Is stock QT-17 still available? Please send a written cash out-the-door quote for registration in 85004.

  Please itemize the selling price, dealer fees, required add-ons, sales tax, title and registration. Confirm the VIN, when the price expires and whether it requires dealer financing, a trade-in or special eligibility.

  Email is best for me. Thank you!
  ```
  The kit has the same reply as mail files with both versions: `gmail.eml` and `outlook.eml` in `examples/mails/`. They quote the letter of `b36b7f0`. The tried repair changes that letter (G4), so on a repaired copy put the new one below the answer.

</details>

<details>
<summary><b>G2. A reply from an iPhone is refused as unreadable, and in a connected inbox it takes every dealer’s price out of the comparison</b></summary>

**High** · observed defect · confidence high that the app refuses them, high that iPhones write them, though we know that only from a handful of public mails · part of the new inbox

- **Who:** every buyer whose dealer presses Reply on an iPhone. With a connected mailbox also everyone who gets a mail with a joined emoji (a man and a wrench that show as one mechanic) or with hidden spacers in the preview text, as newsletters can have.
- **Expected:** a character that shows nothing changes nothing, and a mail from a stranger touches nobody’s price.
- **Seen:** an iPhone puts an invisible character, U+FEFF, in front of the letter that it quotes. We found eight replies from iPhones and iPads with a quoted letter from September 2020 to December 2026 in the public mail archive of the W3C, and all eight have it, for example [this one](https://lists.w3.org/Archives/Public/public-ixml/2026Aug/0104.html) and [this one](https://lists.w3.org/Archives/Public/public-a11yedge/2025Jan/0008.html), where the page source shows it. The app refuses the whole mail for it. The complete quote as such a reply gives “Check the original email. It contains unreadable or hidden characters.”, as a file and also when you paste the whole mail. A connected inbox goes further. East Mazda is saved at $30,080, then West Mazda answers from an iPhone. The inbox shows only “Unverified sender | Message 7 / 3 · Check in your mail app”, without sender, subject or date. Both dealers say “Review held mail”, and the comparison says “No current cash offers yet.” New letters are blocked for every dealer. A stranger’s newsletter with a joined emoji in the subject does the same.
- **Cause:** the list of refused characters holds spacers that show nothing beside the marks that can turn a number around ([schema.ts 14](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/schema.ts#L14)). One of them refuses the whole mail ([email.ts 9 to 14](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/email.ts#L9-L14)), and the connected mailbox then stores a blank ([connector.ts 174 to 186](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/connector.ts#L174-L186)). A blank counts against every dealer ([schema.ts 183 to 185](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/schema.ts#L183-L185) and [workflow.ts 30 to 32](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.ts#L30-L32)).
- **Harm:** the most ordinary answer from a phone is thrown away, and the prices of all other dealers go with it. The buyer cannot see whose mail it was.
- **Against this finding:** the guide says that unreadable messages can affect any dealer ([line 36](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L36)). Keep aside brings the prices back in one click, and the part above the quoted letter can be pasted. The older message window of My garage reads the same file. Marks that turn text around must stay refused, and a test asks for that. The guide asks for a mail account used only for one car purchase, so newsletters should be rare there ([line 98](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L98)). A plain emoji, such as a car or a thumb, passes. None of our own mails came from a real phone.
- **Smallest fix:** drop characters that show nothing before anything is checked, and keep refusing those that turn text around. That is eight lines in `email.ts`, small enough for the first pull request. Then, if a mail still can’t be read, keep its sender, subject and date, as the app does for large mails. Tried in a copy: the iPhone reply is read and East’s price stays, 7 of 10 mails with other such characters are read in full, and the newsletter is held under its own name and blocks nobody. The reply itself then still needs G1.
- **Tried repair in the kit:** [`ordinary-replies`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/ordinary-replies.diff), [`first-pull-request`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/first-pull-request.diff) (the reading)
- **Done when:** the iPhone reply from the kit is read, and neither it nor a newsletter with a joined emoji changes another dealer’s price.

**To repeat it:** add this mail file from the kit: `examples/mails/iphone.eml`. For the connected inbox start `examples/mail_bench.py` as its first lines say, save both dealers, type `news`, press Check mail and accept East’s quote. Then type `iphone` or `emoji` and press Check mail again.

</details>

<details>
<summary><b>G3. The letter asks for the VIN, and a reply that gives it with the stock number is held as another car</b></summary>

**High** · observed defect · confidence high · part of the new inbox

- **Who:** every buyer whose dealer answers all questions of the first letter.
- **Expected:** one stock number and one VIN are the two names of one car.
- **Seen:** the letter says “Confirm the VIN”. The test quote with “VIN JM3KFBCM9V0123456” gives “Check the car | The reply names a different stock number or VIN.” Neither the price nor a way to correct anything is shown. A reply with only the VIN or its last eight digits is held too. In the letter test this was the first stop for 20 of the 39 plain-text answers to a cash deal, and for 13 of the 18 that answer the app’s own letter. Entering the VIN in My garage makes it worse (G38).
- **Cause:** any number in the reply other than the one saved counts as another car ([review.ts 174 to 180](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L174-L180)). The server compares stock number with stock number and VIN with VIN, and has no objection ([vehicle_reference.py 68 to 85](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/vehicle_reference.py#L68-L85)). Only the inbox is stricter.
- **Harm:** the more complete the answer, the surer it is held.
- **Against this finding:** a VIN that you have never seen could belong to another car, so a stop is cautious. The guide speaks of “the other car’s stock number or VIN” ([line 35](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L35)), but that is about another car in the same purchase.
- **Smallest fix:** a number of the same kind must match. One number of the other kind counts as this car’s if the same mail or the same file also names the saved number, and if it stands on that line, on the next one or in a statement of its own, such as “Last 8 of the VIN: V0123456”. A full VIN must also have the model year of the saved car. Hold two VINs, two stock numbers and any number of another saved car. In every other case ask once: “This price is for this car.” In the patch the rule takes about 55 lines, and the question about 40. A version with three lines was not enough: it still held “Last 8 of the VIN” and accepted the VIN of another saved car. Just loosening the existing condition is not enough either: then five inbox tests fail. With the patch all five ways to give both numbers became ready. Another stock number, two stock numbers, two VINs and the VIN of another saved car never did, and “We are swapping this one for VIN …” is asked about. One wording that we found still passes: “Numbers for the car we have instead of QT-17: VIN …”, if that car has the same model year. In the letter test 10 instead of 5 of the 39 could be compared after typing.
- **Tried repair in the kit:** [`ordinary-replies`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/ordinary-replies.diff)
- **Done when:** the reply below is ready, and the same reply with “Stock QT-18” in it is held.

**To repeat it:** change the first line of the test quote to `Stock QT-17. VIN JM3KFBCM9V0123456. Registration ZIP 85004.`

</details>

<details>
<summary><b>G4. A dealer who answers “no” in the letter’s own words makes the app say “This price has conditions”, and you cannot correct it</b></summary>

**High** · observed defect · confidence high · the reader is the same, the letter that asks for it is new

- **Who:** every buyer, because the question is in the first letter.
- **Expected:** a “no” in the words of the letter’s own question is a no.
- **Seen:** the letter asks “whether it requires dealer financing, a trade-in or special eligibility”. The answer “It does not require dealer financing, a trade-in or special eligibility.” gives “This price has conditions | This price depends on special eligibility.” After typing every figure and choosing Cash purchase, the answer is the same, with that sentence as the proof. “Required add-ons: none” counts as a required product. An empty row “Rebate: 0.00” counts as special eligibility, and “Is that with financing? No, straight cash.” as dealer financing. Of 17 ways to say no to all three questions, 2 are ready, 3 can be settled by the buyer and 12 have no way on.
- **Cause:** the bare word “eligibility”, “rebate” or “military” counts as a condition, also in a sentence that denies it ([quote_terms.py 174 to 181](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_terms.py#L174-L181)). The rule for three denials knows other words than the letter uses ([133 to 139](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_terms.py#L133-L139) and [workflow.ts 432 to 434](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.ts#L432-L434)). A condition found in the text stands whatever the buyer chooses ([buyer.py 375 to 378](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/buyer.py#L375-L378)).
- **Harm:** a plain cash price is out of the comparison, and nobody can bring it back.
- **Against this finding:** the guard is deliberate. A condition in the dealer’s words has to win over a click. The mistake is on the safe side. “No dealer financing or trade-in required.” works.
- **Smallest fix:** change the letter first. That is one string: “Please itemize the selling price, dealer fees, add-ons, sales tax, title and registration. Confirm the VIN, when the price expires and whether dealer financing or a trade-in is required.” Then two small rules: “Neither … nor … is required” is a no, and “Required add-ons: none” is no product. Skip rebate rows whose whole value is 0.00 or none. This last rule is not in the patch, so “Rebate: 0.00” still holds a quote with it. We tried the rest in a copy: of eight ways to answer the new letter with “no”, 5 were ready and 3 could be settled. With the letter as it is, it was 0 and 2. All 12 real conditions stayed out. The answer above is still held after this change, but the letter no longer asks for it. The drawback of the new wording: nobody asks about rebates.
- **Tried repair in the kit:** [`ordinary-replies`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/ordinary-replies.diff) (all but the rebate rows)
- **Done when:** with the figures of the test quote “Neither dealer financing nor a trade-in is required.” is ready, and a line “Required add-ons: none” can be settled with None required. “Yes, dealer financing is required.”, “A trade-in is required.”, “Price includes a military rebate.” and “Required add-ons: window tint.” are still held.

**To repeat it:** in the test quote, put this in place of the sentence about financing: `It does not require dealer financing, a trade-in or special eligibility.`

</details>

<details>
<summary><b>G5. You type every figure of a correct quote and it is still refused, because of a subtotal, a repeated total or a delivery date</b></summary>

**High** · observed defect · confidence high · worse for lists without dollar signs, mixed for the rest

- **Who:** every buyer whose dealer prints a “Subtotal”, “Amount due” or “Estimated delivery” line.
- **Expected:** when the typed figures are all in the text and add up to the total, the buyer can go on.
- **Seen:** the quote as a list with the row “Subtotal 28,545.00” says “The worksheet leaves out $28,545.00.” and, on the same card, “Printed rows add up”. After Correct figures, with every figure typed exactly, the answer is the same and only “Discard edits” and “Check my figures” are left. Without that row the quote is ready. We wrote 36 complete cash quotes before the first run and typed every figure: 14 can be compared now and 16 could at `1298575`. What stopped the others: a leftover amount (12), the sales tax rule (5), a condition word (4), a figure the app could not find (2), an estimate (1). Two had two of these. The 36 quotes, and 20 more with a charge that nobody typed, are in the kit, in `typed_quotes/`. A second author’s 95 valid quotes gave 49, against 56.
- **Cause:** every amount that no typed line uses counts as left out, even when it is a sum of the typed ones ([buyer.py 156 to 212](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/buyer.py#L156-L212)). The check of the printed column already knows that the subtotal is right ([quote_arithmetic.py 263 to 281](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_arithmetic.py#L263-L281)), and nothing uses that. “Estimated delivery is January 12.” counts as an estimated price ([quote_coverage.py 124 to 135](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_coverage.py#L124-L135)). The form has no field for an answer about a single row ([review.ts 325 to 331](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L325-L331)).
- **Harm:** the last way to get a right quote into the comparison is closed, and the buyer cannot see what to do.
- **Against this finding:** holding is the safe side, and #74 names the class. The wider net does catch hidden charges: of 20 quotes that name a charge the buyer did not type, 1 passes now and 7 did at `1298575`. There is a way round that nothing suggests: paste a copy without the row as a second reply, in 9 clicks.
- **Smallest fix:** do not count a leftover amount when its row holds only a sum label and the amount equals the typed price, the total, a running sum or the sum of the fees. Do not read “estimated delivery” with a day as a price. Do not count the sum in “Fees $568.00 (499 doc, 69 tires)” again when both parts were typed. Tried in a copy: 21 instead of 14 of our 36 quotes pass, and still 1 of the 20 with an untyped charge, which the fix for G17 stops too. With the words as questions (G6) it is 29 of 36, and 1 of 20 if every question is ticked. For what is left, show the row in the form with two answers, “already counted” and “costs extra or not sure”, and accept the first only if the amount fits. A free answer “not part of this price” is not safe: a buyer who always takes the easy answer would let 14 of the 20 through.
- **Tried repair in the kit:** [`repeated-sums`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/repeated-sums.diff) (all but the two answers for a leftover row)
- **Done when:** the quote with the subtotal row is ready after typing, and “Total fees due at pickup $410.00” below two fee rows still holds it.

**To repeat it:** add this reply, choose Correct figures, type the four amounts and the total, choose None required and Cash purchase, and press Check my figures.
  ```text
  2027 Mazda CX-5 Select, stock QT-17.
  Selling price  28,320.00
  Doc fee  225.00
  Subtotal  28,545.00
  Sales tax  1,770.00
  Title and registration  185.00
  Out the door  30,500.00
  Cash price. No trade-in or dealer financing required. No required add-ons.
  ```

</details>

<details>
<summary><b>G6. Even with every figure typed correctly, 49 of 54 usable answers in the letter test are refused, and the buyer cannot overrule a word that is on a list</b></summary>

**High** · observed defect · confidence high for our answers, unknown for real mail · about the same as at `1298575` (38 instead of 35 of 101 quotes), after 1,428 added lines of rules

- **Who:** every buyer whose dealer writes in their own words.
- **Expected:** code owns the sums and the clear facts. What a sentence means is shown to the buyer, and the buyer decides.
- **Seen:** the test quote, with “This price is not tied to financing with us, a trade-in or any special program.” in its last line. All five amounts are read right. The card says “This price has conditions | This price depends on dealer financing.” After Correct figures, Cash purchase and Check my figures it says the same and quotes that very sentence as the proof. In the letter test ([part 7](part7.md)) 0 of the 54 usable answers are ready at once and 5 after perfect typing. What stops the 49 others first: the VIN in 28 (G3), the quoted letter in 6 (G1), a word in 11 and an amount in 4. With 20 of the other repairs together 39 are still refused, 25 of them because of a word. For 40 of the 54 there is no form at all. We put perfect figures in place of an AI reading: still 5. The letter with lines to fill in: 3 of 27, and 4 with a reader that also accepts “(yes or no): no”. So neither a better reader nor a better letter helps, as long as the lists decide at the end.
- **Cause:** a word that is on a list sets the condition, and the buyer’s “Cash purchase” cannot answer it ([buyer.py 375 to 405](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/buyer.py#L375-L405)). Seven kinds of alarms hide the form ([review.ts 278 to 288](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L278-L288)). In an inbox, figures without the dealer’s text do not count either ([domain/buyer.py 86 to 88](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/domain/buyer.py#L86-L88)).
- **Harm:** the inbox cannot compare an answer in ordinary words. The word lists have made it safer, but they do not bring the good quotes back. Of the 101 usable ones among last time’s made-up quotes, with right figures and the text attached, 62 were accepted at `cb68781` on December 26, 35 at `1298575` and 38 now.
- **Against this finding:** refusing is deliberate and tested ([review.test.ts 240 to 254](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.test.ts#L240-L254)), and #83 says “Heavy abstention remains.” The lists bought safety: none of last time’s bad quotes is accepted now when its text is attached, and 24 of the 26 bad answers in the letter test stay out. If the buyer’s click decides, a careless buyer lets bad prices in. The answers were written by a language model.
- **Smallest fix:** this is your decision, because it trades one risk for another. We suggest three steps. **1.** The car’s own VIN is no other car (G3): 10 instead of 5 of 54, and no bad one more. **2.** Let the typed figures and the sum decide. When a list catches a sentence, show that sentence with a question, which a tick answers. Whatever is about an amount stays strict: a wrong sum, a figure that is not in the text and an amount that nobody typed still hold, and so do unread mail and another conversation. A written end date that has passed must stay a hold too. The tried patch lets a tick settle it, so that part has to change. **3.** Ask three fixed questions before a price counts: still for sale, open to you for cash without a trade-in or a special group, sales tax in the total. We built steps 1 and 2 in a copy, about 140 lines in six files on top of the other repairs. 51 of the 54 usable answers are ready after typing as plain text, and 49 with the letter quoted. We wrote it with these answers at hand, so new ones may do worse. Of the 38 plain ones 21 have nothing to tick and none has more than three questions. Answers typed between the lines of your letter have three at the median and five at most. Of the 26 bad ones the amounts stop 15. The other 11 pass if the buyer ticks every question away, and today 2 pass. For 7 of the 11 a question quotes the problem or names it. For 4 nothing does: three cars that were sold and one price that needs the dealer’s loan. That is why step 3 belongs to it. Step 3 is not built.
- **Tried repair in the kit:** [`buyer-decides`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/buyer-decides.diff) (steps 1 and 2)
- **Done when:** the quote above can be compared after one answered question, and “This price requires financing with our lender.” cannot be missed.

**To repeat it:** add the test quote with this last line: `No required add-ons. This price is not tied to financing with us, a trade-in or any special program. Valid through January 8, 2027.`

</details>

<details>
<summary><b>G7. “The sales desk hasn’t approved these numbers yet” passes as “Ready for your review”, and the price wins</b></summary>

**High** · observed defect · confidence high that it happens, low on how often dealers write such a sentence · the reader is the same, the inbox that relies on it is new

- **Who:** a buyer whose dealer adds one more plain sentence to a complete quote.
- **Expected:** what the app did not understand is shown to you before you accept the price.
- **Seen:** the test quote with one more sentence gives “Ready for your review | $30,500 | Written cash total | The line items match the cash total.” After Add to Compare: “Lowest of 2 · West Mazda | $500 below East Mazda.” We tried each of these:
    1. “Heads up, the sales desk hasn’t approved these numbers yet.”
    2. “The car was put on hold for another customer this morning.”
    3. “This offer is void if not signed by 12/19/2026.” That date had passed twelve days before our test, and the dialog says “Expires Jan 8, 2027” right above it. In place of “Valid through January 8, 2027.” the same sentence gives “No expiry recorded”, and the price wins too.
    4. “A young couple bought QT-17 this morning.” With “QT-17 was sold this morning.” it is held.
    5. “This price is only for financed deals.” in place of the last line is held at first. After you choose None required and Cash purchase it wins too.
  
    Of 230 such sentences that one reviewer wrote and labeled before the first run, but after reading the rules, 170 were ready. Of 20 that a second reviewer wrote before reading the rules, 14 were. In the letter test, 3 of 4 answers about a sold car were not recognized, and two of them could be saved after typing.
- **Cause:** withdrawals, conditions and end dates are recognized only in listed wordings ([quote_scope.py 14 to 53](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_scope.py#L14-L53), [quote_terms.py 140 to 181](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_terms.py#L140-L181) and [quote_validity.py 26 to 37](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_validity.py#L26-L37)). A sentence that no rule knows is dropped without a trace, and the card then says “The line items match the cash total. Check the vehicle, ZIP and terms before comparing.” ([review.ts 230 to 236](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L230-L236)).
- **Harm:** the app says “Ready” at the moment when the buyer should read most carefully.
- **Against this finding:** the guide says it openly: “Do not rely on the reader to catch every request or condition” ([line 44](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L44)). The whole reply stands above an unticked box that names conditions. The sentences are invented. A withdrawal in a later mail does take a saved price out.
- **Smallest fix:** no more word lists. A set of extra date words closed all 7 open cases of its author and 1 of 10 of ours. Show the sentences that made no difference to the result above the tick box: “The price check did not use these lines”, with a button “Ask the dealer about this”. A sentence is unused if the check gives the same answer without it. We built the list in a copy, without the button. It held the decisive sentence in 170 of 170 cases that had passed, 14 of 14 of ours and 16 of 19 harder ones. On 12 ordinary replies it is 5 sentences long at the median, so do not hide “Ready” while it is not empty, because then no reply would ever be ready. After two seconds our copy stops comparing and shows all lines that are left, so that a very long mail can’t hold up the check. Leave out greeting and signature. Beside “No expiry recorded”, name a date that no rule used.
- **Tried repair in the kit:** [`unread-sentences`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/unread-sentences.diff) (the list)
- **Done when:** for each of the five sentences the dialog shows that sentence apart from the rest, before the box can be ticked.

**To repeat it:** with the second dealer from the set-up saved, add one of the first four sentences to the test quote.

</details>

<details>
<summary><b>G8. “Out the door $30,315, but registration is extra” is ready, and wins against a complete $31,000</b></summary>

**High** · observed defect · confidence high · the reader did this at `1298575` too, the inbox that relies on it is new

- **Who:** a buyer whose dealer names a total and an extra in one sentence.
- **Expected:** a total with something missing never ranks.
- **Seen:** four forms, all followed to the comparison, with an honest $31,000 from East Mazda beside them.
    1. “Out the door $30,315, but registration is extra.” gives “Ready for your review | $30,315 | Written cash total”, and then “Lowest of 2 · West Mazda | $685 below East Mazda.” As a sentence of its own, “Registration is extra.”, it is held. Of 30 such joined sentences 19 are ready.
    2. “Total $30,315 plus registration” is held, but when you type the figures the dialog shows no warning, and the price is saved and wins. Of 25 such endings 21 can be saved.
    3. “Selling price $28,320. We add $225 admin fee and $15 temp tag. Out the door $28,560 cash. Registration ZIP 85004.”, below it “You take the paperwork to the license office and pay your sales tax and plates there.”, with “Stock QT-17.” above and the last line of the test quote below. It is held at first. Add the missing row in Correct figures (Temp tag, Tax / registration, $15), and it wins by $2,440.
    4. “Sales tax: $0.00” with “You will pay your state’s sales tax when you register the car.” is ready at $28,730 and wins by $2,270. No page warns of it.
- **Cause:** an exclusion counts only at the start of a sentence ([quote_coverage.py 195 to 201](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_coverage.py#L195-L201)). The words behind an amount are checked only when the label says out the door ([quote_labels.py 291](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_labels.py#L291)), and a typed total accepts any amount without a label ([quote_text.py 67 to 70](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_text.py#L67-L70)). The question about a missing sales tax looks only at fees that the reader found, not at those you typed ([buyer.py 454 to 464](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/buyer.py#L454-L464)), and it stops as soon as any row has a tax name, even with $0 ([quote_coverage.py 164 to 169](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_coverage.py#L164-L169)).
- **Harm:** the cheaper looking price is the one that leaves something out.
- **Against this finding:** you see the whole text and have to tick that you checked it. The guide warns that a plain “total” may leave out required costs ([line 41](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L41)). In the practice texts such a sentence is rare: 1 of 415.
- **Smallest fix:** let an exclusion count after an amount and “but”, “and”, “with” or a dash too. An amount followed by “plus”, “excluding” or “without” a cost never supports a total. Pass the fees you typed on to the sales tax question. That also holds 2 of 109 right quotes that are ready today after typing, one of them with “No sales tax in Oregon” (G28). A $0 tax row counts only when nothing else is said about tax. Tried in a copy: 1 of 30 joined sentences stays ready, 0 of 25 endings can be saved, and the third form is held. For the fourth, ten of ten such sentences are held. The cost is one more question for 4 of 10 harmless ones, such as “You are tax exempt.” The same remark inside the row, as in “Sales tax: $0.00 (you pay it at the DMV)”, still passes with the patch. Do this before the repairs in G32, because those let more totals through.
- **Tried repair in the kit:** [`rows-and-extra-costs`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/rows-and-extra-costs.diff) (all but the $0 tax row), [`conditions-and-bare-amounts`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/conditions-and-bare-amounts.diff) (the $0 tax row)
- **Done when:** none of the four replies can be compared as a complete price.

**To repeat it:** take the test quote, delete the row for title and registration, and write `Out the door $30,315, but registration is extra.` as the total.

</details>

<details>
<summary><b>G9. “QT-17 sold this morning” or “now $31,900” from a colleague’s address leaves the old price in first place</b></summary>

**High** · observed defect · confidence high · part of the new inbox

- **Who:** a buyer whose dealer writes from a second address, as salespeople and dealer systems do.
- **Expected:** news about a saved car pauses its price until you have looked. #82 asks to “protect the existing price until the buyer resolves a revision”, and a note there says: “A message mentioning a specific stock number or VIN can hold that price as well as its own conversation.”
- **Seen:** three cases, all followed to the comparison and to the visit sheet.
    1. West Mazda is saved at $30,500 and East Mazda at $31,000. `colleague@westmazda.example` writes “QT-17 sold this morning, sorry about that.” The inbox says “One message needs a closer look”, and the comparison still says “$30,500 | Lowest of 2 · West Mazda”. Overview offers the visit sheet. With the word “Stock” in front, the price is paused.
    2. You filed a salesperson’s quote with “I independently verified this sender and car.” Their next mail, an answer in the same thread, says “the rebate ended last night. The CX-5 is now $31,900 out the door.” The old $30,500 stays lowest, the printed visit sheet shows it, and the new mail has no File for review.
    3. A quote names both numbers, “Stock QT-17, VIN JM3KFBCM9V0123456”, and My garage saved the VIN. A mail from an unknown address says “stock QT-17 sold this morning”. The price stays lowest, because only the saved number is compared.
- **Cause:** a held mail counts for a car only if it comes from the saved address, answers one of the app’s own letters directly, or has the word stock, VIN, STK or unit before the number ([schema.ts 145 to 150](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/schema.ts#L145-L150) and [vehicleReference.ts 54 to 55](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/vehicleReference.ts#L54-L55)). The sender of a mail that you already filed is not remembered. To accept a price, the bare number is enough ([review.ts 114 to 117](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L114-L117)). So the app is stricter about pausing a price than about accepting one.
- **Harm:** the buyer drives to a car that is sold, or to a price that has changed.
- **Against this finding:** the inbox page and the brief point to the held message. Overview, Compare and the visit sheet do not. A mail that quotes the letter is held, because the letter says “stock QT-17”. That guessing from bare numbers is ruled out is a choice, stated in the code. An unknown sender should not hold everything, and a test asks for that ([workflow.test.ts 313 to 314](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.test.ts#L313-L314)).
- **Smallest fix:** for pausing only, compare every whole word with the saved code when it has letters and digits, and accept a mail from an address you already filed for this car, or an answer to that mail. Leave the filing as strict as it is. Tried in a copy: 23 instead of 11 of 25 ways to write the number pause the price, QT-170 and a newsletter still pause nothing, and both cases above are held with a reminder on every page. A stranger gains little: “stock QT-17” already pauses the price today, and one look brings it back. A number of digits only, such as 28832, stays a gap.
  For the third case compare with every number in the text of the accepted quote, for pausing only. In another copy 32 instead of 24 of 32 combinations were right then. This part is not in the patch, so the third case stays open with it.
- **Tried repair in the kit:** [`holds`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/holds.diff) (all but the third case)
- **Done when:** in all three cases the price is out of the ranking, and no visit sheet is offered until you have looked.

**To repeat it:** save and accept both offers from the set-up. Then add this mail file from the kit: `examples/mails/colleague_sold.eml`. For the second case add `salesperson_1.eml` from the same folder, file it, accept it, and add `salesperson_2.eml`. For the third start again with East Mazda only. In Overview choose Check a quote and paste the test quote with the first line `Stock QT-17, VIN JM3KFBCM9V0123456. Registration ZIP 85004.` Then Check quote, Save to garage, dealer West Mazda, the tick box, Save offer. In the inbox add `unknown_stock.eml`.

</details>

<details>
<summary><b>G10. After a complete quote with one open point, the letter asks for the whole price again</b></summary>

**High** · observed defect · confidence high · part of the new inbox

- **Who:** every buyer who uses the drafted follow-up.
- **Expected:** the letter asks only what is missing.
- **Seen:** the test quote with “This is our cash price.” in place of the sentence about financing gives “Cash purchase terms are unclear.” The app has read every figure. The letter asks for “the selling price, fees, required add-ons, tax, title and registration”, and for the registration area, although all of them are in the reply. It also asks for the cutoff time, which the reply does not give. With a row “Paint and fabric protection $995” it asks the same and not whether the product is required. Of 111 letters for the 120 complete ones among last time’s made-up quotes, 109 ask for the itemized price again, and in 13 of the 92 cases where the reply had it all, the app had read both amounts right.
- **Cause:** the request for the full price and the question about the area are fixed parts of every letter ([quick.ts 117 to 119](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/quick.ts#L117-L119) and [132 to 146](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/quick.ts#L132-L146)). The inbox does not pass on what was read ([review.ts 241](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L241)).
- **Harm:** the buyer looks as if they had not read the answer, and one of three letters is gone.
- **Against this finding:** it is only a draft, and the buyer can rewrite it. When only the cash terms are open, no letter is needed: Correct figures, Purchase conditions = cash, Check my figures, the tick box and Add to Compare finish it from the same card. The fixed wording is deliberate: by a comment in the code a letter never repeats a dealer’s text or prices ([quick.ts 104 to 106](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/quick.ts#L104-L106)), and the tried letter does name the price. The same sentences stood in the phone check before. New is that each letter counts.
- **Smallest fix:** when price, charges and total were read and add up, ask only the open points with fixed sentences. When only the cash terms are open, offer the button “I confirmed cash terms” that Check a quote already has ([QuickResult.tsx 146 to 149](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/QuickResult.tsx#L146-L149)). When the figures were not read, make Correct figures the main button. The first part was tried in a copy, about 14 lines: 5 instead of 25 of our 27 letters asked for the whole price. For the 120 complete quotes above it changes almost nothing, because the app rarely reads all their figures: 105 of 108 letters still ask for the whole price. So with this patch alone it is not done. A shorter letter alone does not help as long as the short answer is not understood (G11).
- **Tried repair in the kit:** [`gaps-and-short-answers`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/gaps-and-short-answers.diff) (the letter)
- **Done when:** a reply that prints price, charges and total and adds up never gets a letter that asks for them.

**To repeat it:** the same quote as in G11, then Review follow-up.

</details>

<details>
<summary><b>G11. The dealer answers the app’s own question, and the app asks for the whole price again</b></summary>

**High** · observed defect · confidence high · part of the new inbox

- **Who:** every buyer whose first quote leaves one point open. That was 111 of the 120 made-up quotes we published with the last review.
- **Expected:** the answer completes the quote it belongs to.
- **Seen:** the first reply is a complete quote of $30,500 that says “This is our cash price.” The app’s follow-up asks “Does it require financing, a trade or rebate eligibility? What registration area did you use?” and goes out unchanged. The dealer answers “No financing, trade or rebate required on QT-17. We used 85004. Good through January 8, 2027.” Now the $30,500 is gone from the card. It says “Check which amount, if any, is the full out-the-door price”, and the next letter asks for the itemized price and again “What registration area did you use?” That is letter three of three. All 11 short answers we tried ended like this. The shortcut for a printed total has the same limit. With “Stock QT-17. ZIP 85004.” as the first line and “Grand total $30,500” as the total the card says “Confirm the printed total”. To that question “Yes, $30,500 is the cash out-the-door price for stock QT-17. All fees included.” works, and with “Thanks!” after it a new letter is drafted. None of 14 natural answers was accepted.
- **Cause:** the newest reply is read alone. Only a confirmation of a printed total is linked to the earlier quote ([review.ts 70 to 88](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L70-L88)), and it has to match one of four fixed sentences ([confirmation.ts 14 to 32](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/confirmation.ts#L14-L32)). Everything else falls through to the general letter ([review.ts 241](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L241)).
- **Harm:** the conversation does not get anywhere. The buyer uses up the three letters, and the dealer is asked for something they have already sent.
- **Against this finding:** the guide says it: “additional terms” cannot use the shortcut, and “Ask for an updated itemized quote if anything is unclear” ([line 52](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L52)). The letter asks for the full price, so a dealer may send everything again. By hand it can be finished in seven steps: Keep current terms, No change to the offer, Correct figures, Purchase conditions = cash, Check my figures, the tick box, Add to Compare. The strict match is safe: none of five altered answers got through.
- **Smallest fix:** when a reply follows a recorded question about an earlier quote and names no other price, show the question, the answer and that quote together, and offer Correct figures on it. Draft no new letter then. Not tried. As a first step ignore a greeting, thanks and a short signature, and accept “All taxes and fees included”: in a copy six more of 30 variants were accepted. 23 were still refused: 14 with a condition, another amount or an extra line such as “Wheel locks 495”, and 9 ordinary ones such as “That’s correct. $30,500 out the door for cash on QT-17, everything included.”
- **Tried repair in the kit:** [`gaps-and-short-answers`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/gaps-and-short-answers.diff) (the first step)
- **Done when:** after the answer above the $30,500 is still on the card, and one step by the buyer makes it ready.

**To repeat it:** use the test quote with this last line: `No required add-ons. This is our cash price. Valid through January 8, 2027.` Choose Review follow-up, I sent it myself, tick the box, Record sent. Then add this reply: `No financing, trade or rebate required on QT-17. We used 85004. Good through January 8, 2027.`

</details>

<details>
<summary><b>G12. When a dealer asks for a phone number or a deposit, or quotes another ZIP, the inbox gives you no way to answer</b></summary>

**High** · observed defect · confidence high · part of the new inbox

- **Who:** a buyer whose dealer answers with a question instead of a price.
- **Expected:** the app writes nothing by itself, and still lets you write.
- **Seen:** “Happy to help with QT-17. What is the best phone number to reach you?” gives “Your decision is needed”. The only choices are Add reply, Keep current terms and Stop seller. After Keep current terms the card says “Waiting for the dealer”, while in truth the dealer is waiting for you. Six more end the same way:
    - “Happy to help with QT-17. I need a copy of your driver’s license and your street address before I can send numbers.”
    - “I can do QT-17 at $30,500 out the door if you come in today. A $500 deposit will hold it.”
    - “I can get you a great price on QT-17. Please fill out our credit application first.”
    - the test quote with “We require a $500 refundable deposit to hold the car.”
    - “QT-17 is a demo. I have stock QT-18 in the same trim for $29,900 out the door.”
    - the test quote with “Registration ZIP 85201.”
  
    That is 7 of our 11 made-up first replies. For the other ZIP the card itself says “Ask for the total for your registration ZIP before comparing”, and has no button for it. A reply that is ready has none either: if you doubt one line of it, you can write only after you have saved the price.
- **Cause:** writing is possible only when the result is `clarify` ([Conversation.tsx 242](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/Conversation.tsx#L242)), and these replies return `hold` ([review.ts 178 to 180](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L178-L180) and [200 to 209](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L200-L209)). A reply that was set aside does not count as an answer, so the first letter is seen as still unanswered ([workflow.ts 27 to 29](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.ts#L27-L29) and [409](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.ts#L409)).
- **Harm:** the main path of the inbox ends at one of the most ordinary first answers. The buyer has to leave the app to go on.
- **Against this finding:** the guide says that requests for money, credit or personal details need human judgment ([line 44](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L44)), and the card says that no reply is prepared. That explains why there is no draft. It does not explain why there is no empty letter. The buyer can write from their own mail program. The eleven replies are invented, not a sample of real mail.
- **Smallest fix:** keep the hold and add “Write to this dealer”: an empty letter on the decision card and beside Review price, and the ready question on the ZIP card. After a reply was set aside, allow one letter that answers it. A reply that was there before your last letter does not count. Keep one letter per reply and three in all. We tried this in a copy, about 20 lines in five files, and the button for a reply that is ready in another patch. The private server accepted the letter, and a second one without a new reply was still not offered.
- **Tried repair in the kit:** [`conditions-and-bare-amounts`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/conditions-and-bare-amounts.diff) (a reply that is ready), [`write-to-the-dealer`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/write-to-the-dealer.diff) (a question from the dealer, another ZIP)
- **Done when:** from each of the seven replies the buyer can send one approved letter without leaving the inbox.

**To repeat it:** use the set-up and add the reply “Happy to help with QT-17. What is the best phone number to reach you?” Then choose Keep current terms and No change to the offer.

</details>

<details>
<summary><b>G13. After about 100 unrelated mails the connected inbox stops for every dealer, and the screen offers no way out</b></summary>

**High** · observed defect · confidence high · part of the new inbox

- **Who:** a buyer with a connected mailbox whose search takes more than a few weeks.
- **Expected:** mail that you put aside makes room for new mail, or the app says what to do.
- **Seen:** we kept 96 unrelated mails aside, one by one. Then five more arrived, together with a quote for $30,000 from East Mazda. Check mail said “This batch won’t fit in this inbox. Your existing mail is unchanged. Review the remaining messages in your mailbox.” Each further try said the same. The comparison went from “$30,500” to “No current cash offers yet”, both dealers showed “Check remaining mail”, and East’s quote never arrived. A reload, removing the other offer and End outreach did not help. The limit of 60 messages in one conversation has the same effect. So has the limit of two million characters: with long newsletters, 19,000 characters in each of the two versions of a mail, it was mail number 53.
- **Cause:** the limits are fixed ([schema.ts 69 to 76](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/schema.ts#L69-L76) and [118](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/schema.ts#L118)). Mail that was kept aside still counts ([workflow.ts 309 to 312](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.ts#L309-L312)), and one mail too many refuses the whole batch ([213 to 215](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.ts#L213-L215)). By then the check is already saved as unfinished ([connector.ts 333 to 338](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/connector.ts#L333-L338)), so every price stays on hold.
- **Harm:** no price can be used and no letter can be sent, for any dealer.
- **Against this finding:** it fails on the safe side and ranks nothing wrong. The guide asks for “a separate email account used only for one car purchase” ([line 98](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L98)), and such a mailbox gets little other mail. We call it High all the same, because it stops every dealer at once and no screen says how to go on. At one unrelated mail a day it never happens within a few weeks. At three a day it is day 34, and at five a day the third week. Moving the waiting mails out of the Inbox at the mail provider repairs it. The guide names the limits ([line 176](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L176)), but neither what happens there nor this way out.
- **Smallest fix:** when a batch does not fit, first drop the oldest mails that the buyer already set aside. Refuse only when mail nobody has looked at fills the list, and then say what helps. Tried in a copy, a few lines in `capture`, without the new message: three unrelated mails a day, each set aside, then ran for 120 days. Once a dealer has more than 60 messages, old replies that you set aside go too, even one with a condition. Mails that nobody looks at still stop the inbox on day 34.
- **Tried repair in the kit:** [`full-inbox`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/full-inbox.diff) (all but the message)
- **Done when:** with 100 mails kept aside, the next check reads new mail and the checked prices stay in the comparison. No mail the buyer has not decided on is dropped.

**To repeat it:** in a unit test, start a purchase with one dealer. Then, 100 times, `capture` one mail from `news@news.example` and `dismissHeld` it. Number 101 throws the message above.

</details>

<details>
<summary><b>G14. “Sold, but we have another one”: after you retire the sold car, the dealer’s other car stays locked out</b></summary>

**High** · observed defect · confidence high · part of the new inbox

- **Who:** a buyer who follows the app’s own steps after a car is sold.
- **Expected:** the other car can be reviewed and compared.
- **Seen:** West writes “stock QT-17 has been sold”, and you choose Retire offer, Retire and stop. The same address then sends a complete quote for QT-22 at $29,580. It lands in the retired conversation, whose row says “Retired”, and nothing asks for your attention. A second conversation with that address is refused. When you add QT-22 in My garage with the dealer’s text and confirm it, it still stays out: “West Mazda · QT-22 is out of the ranking.” The link opens the retired conversation, which has only Add reply and Next dealer. As long as this lasts, Overview has no buyer brief, no next steps and no visit sheet for any dealer.
- **Cause:** a retired or archived conversation still holds another car while it has an open reply that names it ([schema.ts 155 to 166](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/schema.ts#L155-L166)). For exactly these conversations the page shows a sentence and no decision ([Conversation.tsx 290 to 292](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/Conversation.tsx#L290-L292)), and they never count as needing attention ([attention.ts 118 to 122](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/attention.ts#L118-L122)).
- **Harm:** the cheaper car is not compared, and no screen says how to free it.
- **Against this finding:** the hold is the safe direction, and it is documented ([line 35](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L35)). The retired conversation does say “Also on hold” and “Verify which car it’s about and save changes to the right offer first.”, but it has no button for that. There is one way out that no screen names: delete QT-17 with all its messages and confirm QT-22 again.
- **Smallest fix:** show the open reply in the retired and in the archived view, with the button that opens the existing dialog, and count such a conversation as needing attention. Tried in a copy: the list says “1 to review”, and after “No changes to these offers” QT-22 ranks. Do this before G9 and G24, because those create more holds.
- **Tried repair in the kit:** [`holds`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/holds.diff)
- **Done when:** QT-22 can be brought into the comparison from the screen that says it is held.

**To repeat it:** add the reply `I am sorry, stock QT-17 has been sold.`, retire the offer, add the test quote for stock QT-22 with $27,400 and $29,580 in the same conversation, then add QT-22 in My garage.

</details>

---
_Generated by [Claude Code](https://claude.ai/code)_
