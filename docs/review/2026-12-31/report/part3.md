## Independent review of the shopping inbox, part 3 of 7: medium findings, first half

Claude, an AI model by Anthropic, wrote this. “We” is Claude, and “you” is the maintainer. It is posted from the maintainer’s account, which does not mean that the maintainer agrees with it or has approved anything in it. [Part 1](part1.md) has the verdict, the triage table and the link to the kit.

These are the findings about prices and about reading a reply. Their patches are the ones for proposed issues 1, 4 and 5.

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

### Medium findings, first half

<details>
<summary><b>G15. A total that is $500 too high is often no longer named when the reply holds one more number</b></summary>

**Medium** · observed defect · confidence high · got worse since `1298575`

- **Who:** a buyer who wants to know whether the dealer’s sum is right.
- **Expected:** “These figures add up to $30,500, $500 below the written total.”
- **Seen:** the test quote with “Out the door $31,000” and the line “Last week this one was $28,900.” At `1298575` Check a quote said “Totals differ” and “Line items add up to $30,500.00, a $500.00 difference.” Now it says “Needs review” and “The worksheet leaves out $28,900.00.” Neither $500 nor $30,500 is on the screen. We wrote 30 quotes, typed every figure exactly and raised the total by $500. The last version named it in 30 of 30, this one in 16. They are in the kit, in `typed_quotes/`. On three larger made-up sets with 268 quotes it was 254, and is 154. No wrong total could be compared on either version.
- **Cause:** as soon as an amount is left over, both the sum and the difference are set to nothing, for the buyer too ([buyer.py 625 to 634](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/buyer.py#L625-L634)). More numbers count as left over than before ([161 to 179](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/buyer.py#L161-L179)).
- **Harm:** finding a wrong sum is a main reason to use the check. Here the app knows of it and keeps it to itself.
- **Against this finding:** this was a deliberate change. The comment in the code says that such a gap may be the app’s own slip and must not be put to a seller, and that is right. The offer stays on hold, so no wrong price wins. A wrong sum has to be there in the first place, and we do not know how often that happens.
- **Smallest fix:** keep the rule for the dealer and tell the buyer. Add one sentence to the message about the left-out amount. Tried in a copy, 13 lines: the $500 is then named in 29 of our 30 and in 241 of the 268, no gap appears on 287 quotes with a right total, and the letter does not change.
- **Tried repair in the kit:** [`gaps-and-short-answers`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/gaps-and-short-answers.diff)
- **Done when:** whenever all typed figures are found in the text and do not add up to the total, the buyer sees the difference.

**To repeat it:** open Check a quote on both commits and paste the test quote with `Out the door $31,000` and one more line: `Last week this one was $28,900.`

</details>

<details>
<summary><b>G16. The mail says “We’re at 31,400 out the door on QT-17 now”, and the $30,500 in the older sheet wins</b></summary>

**Medium** · observed defect · confidence high · the reader is the same, the inbox is new

- **Who:** a buyer whose dealer attaches an older sheet and writes the new price in the mail.
- **Expected:** two different totals stop the price. The guide says that the app checks the covering mail together with the file ([SHOPPING_INBOX.md 68](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L68)).
- **Seen:** “We’re at 31,400 out the door on QT-17 now, sheet attached.” with the test quote as the file gives “Ready for your review | $30,500 | The line items match the cash total.” After Add to Compare: “Lowest of 2 · West Mazda”. Of 12 ways to write the new total without a dollar sign 10 pass. With a dollar sign 2 of the same 12 pass, for example “the new OTD is $31.4k”. A different selling price in the mail is held in some wordings (“Selling price is 29,220 now”) and passes in others (“Sale price is now 29,220.”).
- **Cause:** words behind a number without a dollar sign count only when the number starts its line ([quote_labels.py 383 to 387](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_labels.py#L383-L387)), and a left-over number is reported only with a dollar sign or in a row ([buyer.py 167 to 176](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/buyer.py#L167-L176)). It is the same gap as in G18, but a whole second total is lost.
- **Harm:** a price that the dealer replaced in the same mail is ranked first.
- **Against this finding:** the mail stands above the file’s text on the screen, and the price window says “Verify the transcription, fine print and cover email again.” In most mails both will agree. We cannot say how often they do not. In 95 quotes that we made up for another check, 63 give the total without a dollar sign and 32 with one.
- **Smallest fix:** when a file was read, compare the covering mail with the total of the file. If the mail names another amount between half and twice as large, hold and show both: “The email names 31,400. The attached total is $30,500. Check which one applies.” Leave out the list price and every amount that the sheet prints too. Tried in a copy, about 15 lines: none of 24 such sentences passes any more (12 did), and all of 20 harmless covering mails end as they do today. With all twenty repairs together three of them are asked about once more, because the repair in G18 then reads a number such as “the sticker says 31,990” in the mail as an amount. The repair does not help when mail and quote are one text.
- **Tried repair in the kit:** [`attachments`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/attachments.diff)
- **Done when:** the sentence above cannot reach “Ready for your review” with the old sheet.

**To repeat it:** with the second dealer from the set-up saved, add `examples/mails/pdf_newer_total_in_mail.eml` from the kit: Add reply, Import saved emails, Review attachments, Read attachment, the tick box, Save checked text, Review price, Add to Compare. Any mail with an attachment and the test quote pasted into “Attachment text” does the same.

</details>

<details>
<summary><b>G17. “Total due at signing $31,000” under “Out the door $30,500” is ignored, and $30,500 wins</b></summary>

**Medium** · observed defect · confidence high · got worse since `1298575`

- **Who:** a buyer whose dealer added something after the price was agreed.
- **Expected:** the app holds the price and names the $500.
- **Seen:** the test quote plus “Total due at signing $31,000”, with an honest $31,000 from East Mazda already saved, gives “Ready for your review”. After Add to Compare: “$30,500 | Lowest of 2 · West Mazda | $500 below East Mazda.” The card never mentions $31,000. “Total due at delivery” and “Balance due” do the same, and “Total due at pickup” is held. Of 18 ways to write such a row, 9 are ready now and 3 were at `1298575`.
- **Cause:** these labels are listed as other prices and their amounts are dropped ([quote_labels.py 35 to 42](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_labels.py#L35-L42) and [341 to 342](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_labels.py#L341-L342)). New since the last review: “due at delivery” is dropped too ([143 to 147](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_labels.py#L143-L147) and [295 to 296](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_labels.py#L295-L296)). The check for unexplained amounts never sees a dropped one ([quote_text.py 186 to 189](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_text.py#L186-L189)).
- **Harm:** a price that is $500 too low takes first place, without a warning.
- **Against this finding:** such rows are left out for a reason. A down payment must not be taken for the price. The dealer’s full text is on the review screen, and the guide says not to rely on the reader ([line 44](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L44)). An amount due above the agreed price should be unusual.
- **Smallest fix:** keep ignoring these rows as a price. But when an amount is called due, payable or a balance and is higher than the total, hold the price and name the difference. Tried in a copy that names the higher amount itself, “The worksheet leaves out $31,000.00.”: ten such rows went from 9 ready to 0, the same rows with $30,500, $30,000 or $500 did not change, and no valid quote of ours was newly held.
- **Tried repair in the kit:** [`rows-and-extra-costs`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/rows-and-extra-costs.diff)
- **Done when:** a higher amount due is named beside the price, for each of the nine wordings that are ready today: “Total due at signing”, “Total due today”, “Total due at delivery”, “Total due upon delivery”, “Balance due”, “Balance due at delivery”, “Amount due at delivery”, “Cash due at delivery” and “Due at delivery”.

**To repeat it:** add this line to the test quote: `Total due at signing $31,000`

</details>

<details>
<summary><b>G18. Without a dollar sign, a required charge or a corrected total is not noticed, and an included row gives a false gap</b></summary>

**Medium** · observed defect · confidence high · the same at `1298575`, where 15 of the 24 rows gave a false gap, with a dollar sign too

- **Who:** a buyer whose dealer writes plain numbers.
- **Expected:** “795” in a row of its own is an amount, like “$795”.
- **Seen:** the test quote plus “The total should read 30,995.” is ready at $30,500 and wins. The same happens with “Theft recovery 795 (required)”. With “$795” it is held: “The worksheet leaves out $795.00.” The other way round, on a sheet without any dollar sign, the row “Cargo tray 299” that is part of the total of 30,799 gives “The amounts differ | Line items add up to $30,500.00, a $299.00 difference.” The row “Freight: extra” passes too, also with the tried repairs. Of 24 ordinary cost rows that are part of a right total, 9 give a false gap without a dollar sign, among them “Emissions 25”, and none with it.
- **Cause:** a number without a known name counts as unexplained only with a dollar sign or two decimals ([buyer.py 160 to 179](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/buyer.py#L160-L179) and [quote_arithmetic.py 135 to 138](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_arithmetic.py#L135-L138)).
- **Harm:** a price that is $795 too low, or a question to the dealer about a gap that does not exist.
- **Against this finding:** a wrong winner needs three things at once: such a row, a total that leaves it out, and the words “No required add-ons”. Known names such as “Dealer prep 795” are caught. In 524 made-up quotes we found no hidden row of this kind. The false gap is the likelier fault: 66 of 144 practice quotes have no dollar signs.
- **Smallest fix:** a short line of its own that ends in a number of 50 or more is a row with an unexplained amount, except years, stock numbers, ZIPs, miles and phone numbers. Tried in a copy, about 30 lines: 8 instead of 32 of 42 such sheets rank, a row of 299 gives a false gap on 0 instead of 16 of 20 sheets, and nothing changed for 41 ready quotes. “Emissions 25” and “E-file 35” are below 50 and still give one. “Theft recovery 10995” passes, because five digits without a comma look like a ZIP. The cost: a row with a number that is no price, such as “Quote 8841”, is asked about too. Of 20 such rows 10 instead of 18 stay ready. For a corrected total, ask about any plain number between 80% and 125% of the written total that differs from it, unless it is a mileage, an address or a reference number: 0 instead of 54 of 108 such sheets rank. 6 of 40 harmless lines more are held, and 2 of the 41 ready quotes, which print a second total close to the first. Do not count every number of 100 or more, because that catches “Over 2,000 five-star reviews” too. Together with the patch for G15 the sheet with the cargo tray still says “$299.00 below the written total”, so let the question about the row take the place of the gap.
- **Tried repair in the kit:** [`conditions-and-bare-amounts`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/conditions-and-bare-amounts.diff) (the rows), [`corrected-total`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/corrected-total.diff) (a corrected total)
- **Done when:** “Theft recovery 795 (required)” and “The total should read 30,995.” are held, and the sheet with “Cargo tray 299” gets no letter about a gap.

**To repeat it:** with the second dealer from the set-up saved, add `Theft recovery 795 (required)` to the test quote.

</details>

<details>
<summary><b>G19. “The price goes up without dealer financing” is read as proof of a cash price</b></summary>

**Medium** · observed defect · confidence high that it happens, low on how often · the same at `1298575`

- **Who:** a buyer whose dealer explains what cash costs.
- **Expected:** a sentence that says cash is dearer never makes a price a cash price.
- **Seen:** the test quote with “No required add-ons. The price goes up without dealer financing or a trade-in.” gives “Ready for your review | $30,500 | Written cash total”. The dialog says “Cash purchase” above the dealer’s sentence. Then it is “Lowest of 2”. Without that sentence the same quote is held: “Cash purchase terms are unclear.” So the condition itself supplies the cash terms.
- **Cause:** “without dealer financing” before a full stop counts as a denial, and the words in front of it are not read ([quote_terms.py 76 to 82](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_terms.py#L76-L82)). Only a short list of verbs turns the meaning round ([126 to 132](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_terms.py#L126-L132)). A denial of both sets the terms to cash ([238 to 239](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_terms.py#L238-L239)).
- **Harm:** the app says the opposite of what the dealer wrote.
- **Against this finding:** the sentence is rare in the texts we have: 5 of 600 contain “without”, none as a condition that passes. But the app’s own follow-up asks “What would I pay without dealer financing, trade-in or special incentives, including any surcharge?” ([quick.ts 142](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/quick.ts#L142)), which invites it. Nine pairs of such sentences are tested ([test_shopping_prices.py 90 to 129](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/tests/integration/test_shopping_prices.py#L90-L129)).
- **Smallest fix:** count “without …” as a denial only when every earlier word of the sentence is neutral (price, quote, valid, available) or says that nothing changes. Otherwise leave the terms open, so that the app asks. Tried in a copy, about 35 lines: 0 instead of 11 of our 14 conditions rank, 0 of 131 on three other lists, and 6 of 6 harmless sentences still pass. The cost: of ten more harmless answers, such as “You would pay the same without dealer financing or a trade-in.”, 4 instead of 9 pass, and the app asks about cash once more for the others.
- **Tried repair in the kit:** [`conditions-and-bare-amounts`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/conditions-and-bare-amounts.diff)
- **Done when:** the sentence above gives “Cash purchase terms are unclear.”

**To repeat it:** in the test quote, put the sentence above in place of the one about financing.

</details>

<details>
<summary><b>G20. A note typed onto a PDF, and the entries of a filled form, are left out without a word, and the price that is $900 too low wins</b></summary>

**Medium** · observed defect · confidence high in the app, unknown how often dealers do it · the reader did this at `1298575` too, the way through the inbox is new

- **Who:** a buyer whose dealer adds a charge or a new total with the text tool of a PDF program, or fills in a PDF form.
- **Expected:** the note is in the text, or the app says that something on the page was not read.
- **Seen:** the PDF shows the test quote and under it, in red, “+ $900.00 theft package, already on the car”. The “Attachment text” box has every printed line and not the note, and no message. The card says “Ready for your review | $30,500”, and after Add to Compare “Lowest of 2 · West Mazda | $500 below East Mazda”. The same with a comment, with “NEW TOTAL $31,400.00”, and with one filled field “Dealer installed options $900.00”. For a scanned page the preview says “Selectable text is kept separately” and does not show the note either.
- **Cause:** only the printed text of the page is read, and notes and form entries are stored apart from it ([document.ts 81 to 87](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/document.ts#L81-L87)). For a scan the picture is drawn without any text ([36 to 40](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/document.ts#L36-L40)).
- **Harm:** a price that is $900 too low is saved and called the lowest.
- **Against this finding:** the buyer ticks “This text includes all the prices and terms for this car.” Someone who looks at the page sees the note. We cannot say how often dealers type notes onto a PDF. Printing the page again puts the note into the text, and then the $900 is found.
- **Smallest fix:** read the notes and form entries of each page and add them as lines of their own. The smallest version is a message: “Page 1 has a typed note or form entries. Check them on the original.” Tried in a copy with G42 (46 added lines in four files): six samples with a note or a field now stop at the missing amount, a form with every amount in a field becomes readable, and nine other files read as before.
- **Tried repair in the kit:** [`attachments`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/attachments.diff)
- **Done when:** the note is in “Attachment text”, or the app says that it left something out.

**To repeat it:** `examples/mails/pdf_typed_note.eml` from the kit: Add reply, Import saved emails, Review attachments, Read attachment. Look for $900 in the text.

</details>

<details>
<summary><b>G21. A sheet for a different model is accepted when the mail names the right stock number</b></summary>

**Medium** · observed defect · confidence high in the app. We think it is rare · the rule is old, the inbox is new

- **Who:** a buyer whose dealer attaches the wrong file.
- **Expected:** a quote that names another car is held.
- **Seen:** the mail says “See attached for the numbers on QT-17.”, the file says “2027 Mazda CX-30 Preferred AWD” and $27,312.50 out the door. The card says “Ready for your review”, the price window is headed “2027 Mazda CX-5 Select AWD”, and after Add to Compare it is “Lowest of 2 · West Mazda | $3,687.50 below East Mazda”. The same with a 2026 model.
- **Cause:** only stock numbers and VINs are compared with the saved car ([review.ts 174 to 180](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L174-L180)), and the stock number may come from the mail alone ([230 to 236](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L230-L236)).
- **Harm:** the price of a cheaper car stands first under the name of the car you want.
- **Against this finding:** it needs a mistake by the dealer. The card asks you to check the vehicle, and you tick that you did. The guide promises the check for stock numbers and VINs only. A file with “Stock QT-71”, “Stk# QT-71” or another full VIN is held. “#QT-71” and “Inventory # QT-71” pass.
- **Smallest fix:** if the text names the saved make with a year, and never the saved year and model, hold and show both names. Leave trims alone, because dealers shorten them. Tried in a copy, about 18 lines: both files stop, and so do 7 of 8 other cars of the same make. “2027 Mazda3” is missed. Twelve spellings of the right car and 13 lines such as “2026 Mazda Dealer of the Year” stay quiet, and so do the 18 of our made-up quotes that name a year and a make. Two advertising lines still hold a good quote: “Every 2027 Mazda comes with free maintenance.” and “winner of the 2025 Mazda Gold Cup”.
- **Tried repair in the kit:** [`attachments`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/attachments.diff)
- **Done when:** the file above is held with both names on the screen.

**To repeat it:** with the second dealer from the set-up saved, add `examples/mails/pdf_other_car.eml` from the kit and take the steps of G16.

</details>

<details>
<summary><b>G22. A condition that the dealer types into your quoted letter is left out of the check, and the price wins</b></summary>

**Medium** · observed defect · confidence high · part of the new inbox

- **Who:** a buyer whose dealer answers between the lines of the letter.
- **Expected:** every line that you did not write is shown and checked.
- **Seen:** a Gmail reply holds the complete quote and, inside the quoted letter, the line “> This price requires dealer financing.” The card says “Check that the text below includes all current terms before leaving the older lines out”, and the text below it does not have that line. After Check only the top reply: “Ready for your review”, “Cash purchase”. After Add to Compare: “$30,500 | Lowest of 2 · West Mazda | $500 below East Mazda.”
- **Cause:** a block under a line such as “On Tue, Dec 29, 2026 … wrote:” is cut if each line starts with “>”. Its words are never compared with the letter you sent ([versions.ts 18 to 31](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/versions.ts#L18-L31)). When the exact comparison fails, this looser cut is used instead ([replyHistory.ts 46 to 51](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/replyHistory.ts#L46-L51)).
- **Harm:** the buyer is asked to confirm a text from which the decisive line is missing.
- **Against this finding:** the guide tells you to read the original for additions, and the price dialog says “Review the rest of the conversation”. A test already asks for the right behavior, and it tries it only without the “wrote:” line ([review.test.ts 73 to 99](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.test.ts#L73-L99)). The dealer has to type at the end of a quoted line. Pressing Enter first usually splits the quote.
- **Smallest fix:** the rule of G1. In the copy this mail gives “This price has conditions”, and the line stands in the text to check. Do not make quoted replies pass without this rule: two simpler patches let six more traps through than today.
- **Tried repair in the kit:** [`ordinary-replies`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/ordinary-replies.diff)
- **Done when:** the mail below never becomes ready, and the added line is shown.

**To repeat it:** use the test quote, followed by the line `On Tue, Dec 29, 2026 at 10:12 AM <driver@shopping.example> wrote:` and then your letter from “Hello,” to “Thank you!” with `> ` before each line and one more line inside: `> This price requires dealer financing.` On `b36b7f0` it is the letter printed in G1, without its four header lines. In a repaired copy take the letter from Review request, because the patch changes it.

</details>

<details>
<summary><b>G23. Crossed-out numbers and pictures in an HTML mail are dropped without a word</b></summary>

**Medium** · observed defect · confidence high · the reader is the same, but the warning beside it is missing in the inbox

- **Who:** a buyer whose dealer crosses out an old sheet, or sends a banner with a condition.
- **Expected:** the app says that the mail contains something it does not show.
- **Seen:** a mail says “these numbers were wrong, sorry. I will send you the corrected sheet this afternoon.” Below it the whole old sheet is crossed out. The app shows it as normal text: “Ready for your review | $29,500”, and it wins by $1,500. In another mail a banner’s own description says “This price is for buyers who finance with Mazda Financial. Cash buyers pay $1,000 more.” The quote is ready at $30,500, and nothing mentions a picture.
- **Cause:** the mail reader keeps words only. It drops the tags for crossed-out text, and pictures with their descriptions ([mailReader.ts 10 to 39](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/mailReader.ts#L10-L39)). The import in My garage at least says “HTML converted to text. Check all fine print.” ([Inbox.tsx 187](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/Inbox.tsx#L187)). The shopping inbox does not.
- **Harm:** a price that the dealer took back can win.
- **Against this finding:** the guide says that HTML is not rendered ([line 34](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L34)). Not loading web pictures is right. The price window shows “these numbers were wrong, sorry” right above the sheet, so a buyer who reads it will stop. The likelier forms are safe: an old number crossed out beside the new one is held. Text that is hidden or white is read. How often dealers do this we cannot say.
- **Smallest fix:** first show the garage’s line in the inbox too, and name crossed-out text and pictures in it. Then leave crossed-out words out of the check and show them as crossed out. Keep that mark beside the text, never inside it: in our trial a dealer who typed the mark could hide a condition.
- **Done when:** for both mails the card says what is not shown, and the crossed-out sheet is not ready.

**To repeat it:** with the second dealer from the set-up saved, add this mail file from the kit: `examples/mails/crossed_out.eml`, then `banner.eml` from the same folder for a new purchase.

</details>

<details>
<summary><b>G24. Accepting or retiring one car lifts the hold on another car that the same dealer has just called sold</b></summary>

**Medium** · observed defect · confidence high · part of the new inbox

- **Who:** a buyer with two cars from one dealer in one purchase.
- **Expected:** a car that was called sold stays out until you have decided about that car.
- **Seen:** QT-22 is saved at $29,580. In the conversation about QT-17 the dealer writes “stock QT-22 has been sold. I will send you the numbers for the other one today.” QT-22 is held. Then the quote for QT-17 comes. After Use latest reply, Review price and Add to Compare the comparison says “$29,580 | Lowest of 2 · West Mazda”, which is the sold QT-22, and Overview offers its visit sheet.
- **Cause:** accepting or retiring a price closes every other open reply of the conversation, also one about another car ([review.ts 342 to 347](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L342-L347) and [workflow.ts 323 to 333](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.ts#L323-L333)). The hold on the other car ends with it.
- **Harm:** the car that wins is not there any more.
- **Against this finding:** it is not silent. The box “Also on hold” stays on the card until the last step, and you tick that you checked both replies. The guide asks you to update the right offer first. It takes two cars from one dealer.
- **Smallest fix:** treat the other price as deletion does today: take away its review mark, so that it needs a new confirmation. The function exists ([archive.ts 19 to 51](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/archive.ts#L19-L51)). Tried in a copy: QT-22 shows “Needs review” after both ways, though its row in the inbox still says “Price saved”. It leaves the ranking too when the dealer’s sentence about it was harmless, and then you confirm that price once more.
- **Tried repair in the kit:** [`holds`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/holds.diff)
- **Done when:** QT-22 does not rank until you confirm it again.

**To repeat it:** without the second dealer, open Overview, choose Check a quote and paste the test quote with stock QT-22, selling price $27,400 and out the door $29,580. Then Check quote, Save to garage, dealer West Mazda, the tick box, Save offer. In the conversation about QT-17 add the reply above, then the test quote. Open “Check 2 replies”, tick the box, choose Use latest reply, then Review price and Add to Compare.

</details>

<details>
<summary><b>G25. When one car is saved under two addresses, “QT-17 is sold” from one leaves the other’s $30,500 in first place</b></summary>

**Medium** · observed defect · confidence high · part of the new inbox

- **Who:** a buyer who saved a salesperson’s own address as a second contact, which today is the only way to write to that person (G45).
- **Expected:** a sold car leaves the comparison, whichever of the dealer’s addresses says so.
- **Seen:** West Mazda’s QT-17 is reviewed at $30,500 and East Mazda’s car at $31,000. West Mazda is added again for QT-17 with `sam@westmazda.example`, which the app accepts without a word. That contact writes “Stock QT-17 is sold.” The comparison still says “$30,500 | Lowest of 2 · West Mazda”. After Retire offer and Retire and stop it still does, and Compare says “$500 less at West Mazda”.
- **Cause:** another conversation holds a price only when its stock number is different ([schema.ts 155 to 157](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/schema.ts#L155-L157)). The app accepts the same dealer and stock number twice as long as the address differs ([workflow.ts 66 to 73](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.ts#L66-L73)).
- **Harm:** the buyer retires a sold car and is still told that it is the cheapest one.
- **Against this finding:** it takes the same car saved twice. The second conversation does say “This offer may be gone”. Two dealers can share a stock number, and a test asks for no hold in that case ([workflow.test.ts 358 to 365](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.test.ts#L358-L365)).
- **Smallest fix:** refuse a second contact for the same dealer and stock number, and offer a checked change of address instead. Refusing alone works in a copy, but it would take away the only way to write to a salesperson. So do both together. A smaller step, not tried: a withdrawal also holds every other conversation with the same dealer name and stock number. The test above uses two dealers, so it would stay green.
- **Tried repair in the kit:** [`same-car-twice`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/same-car-twice.diff) (the refusal only)
- **Done when:** after “Stock QT-17 is sold.” and Retire, no price for this dealer’s QT-17 is ranked.

**To repeat it:** with both dealers from the set-up saved and reviewed, choose Add dealer: West Mazda, the same vehicle, stock QT-17, `sam@westmazda.example`. Add the reply `Stock QT-17 is sold.` there. Choose Retire offer, then Retire and stop, and open Compare.

</details>

<details>
<summary><b>G26. “Keep current terms” puts the old lower price back on top without naming the two totals, and there is no undo</b></summary>

**Medium** · observed defect · confidence high · part of the new inbox

- **Who:** a buyer who presses the wrong one of two buttons.
- **Expected:** the dialog says what will happen, and the choice can be taken back.
- **Seen:** West writes “The number I sent you for stock QT-17 was wrong, sorry. This replaces it:” with a complete quote of $31,900. The card rightly says “$1,400 higher than this dealer’s previous $30,500 cash quote.” After Keep current terms and No change to the offer the comparison says “$30,500 | Lowest of 2 · West Mazda”. The dialog does not mention that the two totals differ. The history says “Kept aside” and has no button. Pasting the text again gives “1 duplicate skipped”.
- **Cause:** the button stands beside Review price on every reply ([Conversation.tsx 171 to 176](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/Conversation.tsx#L171-L176)). The dialog does not use the difference that the card has already computed ([409 to 422](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/Conversation.tsx#L409-L422)). Nothing reverses the mark ([workflow.ts 314 to 321](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.ts#L314-L321)).
- **Harm:** a price that the dealer took back leads the comparison.
- **Against this finding:** it takes two clicks. The dialog shows the whole reply and says “Only continue if this message doesn’t change the car, price, availability or conditions.” The text can be entered again through My garage, or pasted into the conversation once more with one word added. Then the app takes it as a new reply and puts the $30,500 on hold.
- **Smallest fix:** name both totals in the dialog: “This reply says $31,900. Your saved price is $30,500.” Add “Review again” to the newest reply that was kept aside. Tried in a copy, where the button is called “Review the last reply again”: it takes $30,500 out of the ranking again.
- **Tried repair in the kit:** [`holds`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/holds.diff)
- **Done when:** the dialog names both totals, and one click brings the reply back.

**To repeat it:** with the second dealer from the set-up saved, accept the test quote, add it again with $29,720 and $31,900 and the sentence above, and choose Keep current terms and No change to the offer.

</details>

<details>
<summary><b>G27. A price that the dealer refuses is shown as the dealer’s own quote, “$600 below West Mazda”</b></summary>

**Medium** · observed defect · confidence high · the reading is the same, the line “$600 below” is new

- **Who:** a buyer who makes a counteroffer.
- **Expected:** a no is a no.
- **Seen:** West Mazda is saved at $30,500. East Mazda answers “I talked to my manager about $29,900 out the door on BB210 and we can’t get there.” The card shows “$29,900 | Quoted · out of the ranking | $600 below West Mazda if the dealer confirms this amount for cash.” The drafted letter asks East for the itemized price. Of 14 refusals, 9 looked like this and 2 were recognized. Three real acceptances look exactly the same.
- **Cause:** a refusal counts only when “can’t” or “won’t” stands right before a few verbs ([quote_scope.py 14 to 28](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_scope.py#L14-L28)). Any lower unconfirmed total becomes the “below” line ([decision.ts 44 to 57](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/decision.ts#L44-L57)). The app’s own counteroffer uses the words “out the door” ([dealerMessage.ts 21 to 28](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/dealerMessage.ts#L21-L28)), so a no that repeats them is likely.
- **Harm:** the buyer goes after a price that was just refused.
- **Against this finding:** the card says that the amount is not comparable and needs the dealer’s confirmation. The buyer knows their own number. Many refusals do not repeat it.
- **Smallest fix:** when the only amount in a reply is one that the buyer named in the last recorded letter, show it as a quote only if the reply clearly agrees. Otherwise use the existing hold “Check what was offered”, with a button for “The dealer agreed”. Tried in a copy, about 10 lines: the nine and one more refusal were held, with the form for the figures below, and five acceptances came through, among them “Deal.” The patch does not have the button.
- **Tried repair in the kit:** [`gaps-and-short-answers`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/gaps-and-short-answers.diff)
- **Done when:** the sentence above shows no amount as a quote.

**To repeat it:** with West Mazda saved at $30,500, add East Mazda with stock BB210, record a request that names $29,900, and add the reply above.

</details>

<details>
<summary><b>G28. “There is no sales tax in Oregon.” keeps a complete quote out, and “No sales tax is due in Oregon.” lets it in for an Arizona ZIP</b></summary>

**Medium** · observed defect · confidence high · the same at `1298575`

- **Who:** a buyer in a state without sales tax or with its own tax name, and a buyer who shops across a state line.
- **Expected:** the sentence counts when the car is registered in that state, and only then.
- **Seen:** with every figure typed right, “There is no sales tax in Oregon.” gives “Government charges are listed, but sales tax isn’t accounted for.” So do “VA SUT 4.15% $1,770” in place of the tax row, and the dealer’s full answer “Yes, everything is included. There is no sales tax in Oregon.” Of 30 ways to say that no tax is due, 21 are held, and of 21 names for the tax, 13. The other way round, a reply without a tax row but with “No sales tax is due in Oregon.” is ready at $28,730 for a car to be registered in ZIP 85004, and wins by $2,270.
- **Cause:** the accepted sentences are a short list, and the state in them is not read ([quote_coverage.py 154 to 172](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_coverage.py#L154-L172)). The tax names SUT, IMF, GET and HUT are unknown ([quote_tax.py 53](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_tax.py#L53)). The server never gets the ZIP ([buyer.py 84 to 92](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/domain/buyer.py#L84-L92)).
- **Harm:** in those states a complete quote stays out unless the dealer happens to use one of the accepted wordings, and near a state line a price without tax can win.
- **Against this finding:** the rule is right where a sales tax exists. The guide says that the app cannot tell which purchases are taxed ([line 42](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L42)), and #74 names “nonstandard tax names”. A dealer who writes “Sales tax $0” is accepted. In the second half the price window shows “Registration ZIP 85004” and the dealer’s sentence about Oregon, you tick that you checked the ZIP, and Compare shows “Tax & registration +$1,770”. State tax names and rules are general knowledge here. We did not check the law.
- **Smallest fix:** send the ZIP or its state with the check. Accept a sentence about a state only if the ZIP lies in it, and say so when it does not. Read the four names from a row that the buyer filed as tax. Adding more phrases without the ZIP would make the second half worse: we tried it.
- **Done when:** both Oregon sentences are accepted for an Oregon ZIP and held for 85004, with the reason.

**To repeat it:** take the test quote without the sales tax line, change the total to $28,730, and add `No sales tax is due in Oregon.` Then try `There is no sales tax in Oregon.`

</details>

<details>
<summary><b>G29. With two discount rows above the selling price the app subtracts one again and tells the dealer that the sheet is wrong</b></summary>

**Medium** · observed defect · confidence high · the reading is the same, the letter about it is new

- **Who:** a buyer whose dealer prints “Less dealer discount” and “Less internet discount” between the list price and the selling price.
- **Expected:** $30,120 less $1,300 less $500 is the selling price of $28,320. Nothing more comes off.
- **Seen:** the card says “The amounts differ | Line items add up to $29,200.00, a $1,300.00 difference.” The letter says “the listed items add up to $29,200 and the written total is $30,500. Could you itemize the $1,300 difference”. When you remove the row, the answer is “The text describes a separate $1,300.00 discount missing from this worksheet.” With one row, “Less dealer discount $1,800”, the quote is ready.
- **Cause:** a discount counts as already included only when the list price stands directly above it and the selling price directly below ([quote_discounts.py 56 to 63](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_discounts.py#L56-L63)). Every other row that starts with “less” comes off once more ([130 to 142](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_discounts.py#L130-L142)).
- **Harm:** the best offer is out, and the dealer gets a wrong question.
- **Against this finding:** no wrong price wins, and the letter is polite. A copy without the rows gets through as a second reply, and nothing suggests that. We believe that two discounts are ordinary on a printed sheet, but have no count.
- **Smallest fix:** read all rows from the list price down to the selling price together. If they give the selling price, they are all included. Tried in a copy, about 35 lines: 47 instead of 19 of 48 such sheets are right, and a discount below the selling price still comes off.
- **Tried repair in the kit:** [`two-discounts`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/two-discounts.diff)
- **Done when:** the sheet is ready at $30,500.

**To repeat it:** in the test quote, put these three lines above the selling price: `MSRP $30,120`, `Less dealer discount $1,300`, `Less internet discount $500`.

</details>

<details>
<summary><b>G30. Correct quotes are put to the dealer as a gap when a figure is printed twice, in parts or before tax</b></summary>

**Medium** · observed defect · confidence high · the reading is the same, the letter about it is new

- **Who:** a buyer whose dealer prints a subtotal, splits a fee or sends the quote in the mail and as a PDF.
- **Expected:** when the lines the app read add up to more than the printed total, it asks you first.
- **Seen:** the test quote with “Total before tax: $28,730” gives “the listed items add up to $59,230 and the written total is $30,500. Could you itemize the $28,730 difference”. “Title $15” and “Registration $170” below “Title and registration $185” give a gap of $185. The same quote in the mail and as a PDF gives $2,180, which is every fee counted twice. A small fee without a dollar sign, “e-file 37” in a sheet with the total $30,537, is left out, and the dealer is asked to explain the $37. Of 25 correct quotes with such ordinary lines, 11 get a letter like this.
- **Cause:** every labelled amount becomes a charge of its own ([quote_text.py 206 to 217](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_text.py#L206-L217)), the last fee or tax word before an amount decides what it is ([quote_labels.py 158 to 177](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_labels.py#L158-L177)), and any gap becomes a letter ([review.ts 262 to 267](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L262-L267)).
- **Harm:** the buyer asks a dealer to explain a mistake that is the app’s.
- **Against this finding:** the price is only held, and the buyer reads each letter first. The wording is polite. On the 125 of last time’s made-up quotes with a matching total it happened in none. All six truly wrong totals we tried were named to the cent.
- **Smallest fix:** draft no letter when the lines add up to more than the printed total, because nobody is overcharged then and a line was probably counted twice. Draft none either when the gap is a number printed in the reply that was not read. Show the number and offer Correct figures. Tried in a copy, about 12 lines: letters about a gap for our 25 correct quotes fell from 11 to 2 (8 of the 25 still get a letter about something else), and the question for a total that is too high stayed exact. Do not drop the letter just because the gap equals some printed number, or a total that is $225 too high beside a $225 doc fee goes unnoticed.
- **Tried repair in the kit:** [`gaps-and-short-answers`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/gaps-and-short-answers.diff)
- **Done when:** none of the four examples gets a letter, and a total that is $500 too high still does.

**To repeat it:** add this line to the test quote, above the last one: `Total before tax: $28,730`

</details>

<details>
<summary><b>G31. Your own ZIP code or a model year is read as money, and the drafted letter asks the dealer about an $85,004 difference</b></summary>

**Medium** · observed defect · confidence high · the ZIP as a charge is new. The ZIP as the total and the year were misread at `1298575` too, but no letter repeated them

- **Who:** a buyer whose dealer repeats the ZIP that the app’s letter asks about.
- **Expected:** a ZIP and a model year are never amounts.
- **Seen:** four forms.
    1. “Registration ZIP 85004” on a line of its own, with the last row called “Total $30,500”, gives “$85,004 difference | Sum of items | $115,504 | Printed total | $30,500”. The drafted letter says “I read $115,504 in listed items and a printed total of $30,500. Could you … explain the $85,004 difference?”
    2. “Taxes are calculated for Phoenix, AZ 85004.” below the complete quote gives “The worksheet leaves out $85,004.00.” The same happens after you type every figure.
    3. “30,500 out the door for 85004.” with the other rows below it gives “The amounts differ | $85,004 | … a $54,504.00 difference”, and the letter says “the written total is $85,004”. Three of the 80 answers in the letter test were written like this.
    4. “Good news. The OTD price for 2027 CX-5 QT-17 is attached.” gives “$2,027 | Quoted · out of the ranking | $28,973 below East Mazda if the dealer confirms this amount for cash.” The brief repeats it. The test quote in a mail with the subject “Your cash price” and “2027 Mazda” as its first words is held with “There is more than one selling price. Check the current offer.”, and exact typing is refused.
- **Cause:** a number without a dollar sign becomes a charge when a word such as tax, title or registration stands before it ([quote_arithmetic.py 215 to 239](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_arithmetic.py#L215-L239)), and since this round such a number holds the quote ([buyer.py 170 to 175](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/buyer.py#L170-L175)). A price word takes the next number, a year or a ZIP too ([quote_labels.py 276 to 325](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_labels.py#L276-L325)). The rule that skips a year comes only after that ([357 to 364](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_labels.py#L357-L364)).
- **Harm:** the buyer sends the dealer a question about $85,004 that nobody asked for. A good quote stays out.
- **Against this finding:** nothing wrong ranks, every case is held. The rule catches real charges without a dollar sign, such as “County permit fee 175”, which the last version missed. With “Out the door” as the last row, 16 of 17 ways to write the ZIP are fine.
- **Smallest fix:** a five-digit number after “ZIP”, “AZ”, “registration in” or “out the door for” is a place, and a row that says only where the car will be registered is no charge. For price and total words only, skip a bare 19xx or 20xx before a word. Do not do this for fee words, because “Dealer prep 1995” is a real charge. Tried in two copies: the row sum is right in 16 instead of 1 of 17 ways, and none of the 80 answers has a wrong total any more. `rows-and-extra-costs` cures the first, second and fourth form, and `zip-month-and-plates` the first and the third. “Sales tax rate for Phoenix 85004.” and “Dealer license 40218” are still taken for charges with both.
- **Tried repair in the kit:** [`rows-and-extra-costs`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/rows-and-extra-costs.diff) (the first, second and fourth form), [`zip-month-and-plates`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/zip-month-and-plates.diff) (the first and third form)
- **Done when:** no card and no letter contains $85,004, $115,504 or $2,027 for these replies.

**To repeat it:** write the test quote with `Registration ZIP 85004` on its own line and `Total $30,500` as the last row, then choose Review follow-up.

</details>

<details>
<summary><b>G32. Nine ordinary ways to write a row stop a complete quote, and exact typing does not help</b></summary>

**Medium** · observed defect · confidence high · five of the nine could be compared at `1298575`, one is worse, three are the same

- **Who:** a buyer whose dealer writes a list by hand.
- **Expected:** a complete quote whose rows add up is ready, or can be confirmed by typing it.
- **Seen:** each line replaces one line of the test quote.
  
    | In the reply | On the card | After typing every figure | At `1298575` |
    | --- | --- | --- | --- |
    | “Out the door $30,500. 2 keys included.” | “Some digits are separated.” | no place to type | ready |
    | “Dealer fees:” as a heading above the doc fee | “Some line items have no clear amount.” | refused | ready |
    | “Sales tax at 6.25%: $1,770” | “Check the tax calculation”, and no total | refused | refused too, but the total was shown |
    | “Total with tax and fees $30,500” | “Check which amount, if any, is the full out-the-door price.” | refused | could be saved |
    | “No add-ons, no hidden fees, no financing or trade needed. Price is good through January 8” as the last line | “The text mentions a deadline. Confirm the date and enter it under Valid through.” | “The worksheet leaves out $8.00.” | could be saved |
    | “$185.00 title and plates”, and below it “$30,500.00 out the door” | “Check which amount, if any, is the full out-the-door price.” | asks you to enter a $30,500 fee | ready |
    | “Selling price - $28,320” and so on | the same | refused | the same |
    | “Total purchase price $30,500” | the same | refused | the same |
    | “$28,320 price + $225 doc + $1,770 tax + $185 title and tag = $30,500 out the door” | the same | asks you to enter a $30,500 fee | the same |
  
    With dashes, and with “Stock QT-17” and “ZIP 85004” on lines of their own, the card even says “Printed rows add up”. Correct figures then offers “I confirmed the $28,320 price” and after it “I confirmed the $30,500 total”. After both clicks Check my figures refuses these two numbers. When a mail file has the app’s own subject, “Written cash price · QT-17”, and the stock number stands on a line of its own, a plain “Total $30,500” is not offered for confirmation. With another subject it is, if the ZIP has a line of its own too. Typing every figure works with both.
- **Cause:** each number gets its meaning from the words beside it, and nothing checks that meaning against the whole sheet. So one full stop or dash changes the result even when all rows add up. The places: [quote_fragments.py 13 to 20](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_fragments.py#L13-L20), [quote_arithmetic.py 322 to 338](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_arithmetic.py#L322-L338), [quote_coverage.py 25 to 29](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_coverage.py#L25-L29) with [quote_text.py 261 to 267](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_text.py#L261-L267), [quote_arithmetic.py 215 to 239](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_arithmetic.py#L215-L239), [quote_labels.py 168 to 171](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_labels.py#L168-L171), [297 to 300](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_labels.py#L297-L300) and [198](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_labels.py#L198). The subject is put above the text ([review.ts 38 to 43](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L38-L43)).
- **Harm:** the buyer types seven correct numbers and is told they do not fit.
- **Against this finding:** all are held, none is misread into a winner. The new rules catch real losses, for example “$30,500.” with “00” on the next line, and a fee whose amount is missing. Lists with the amount first got much better this round: 96 of 140 can be saved now, 48 before. We cannot say how often dealers write each form. In the 415 practice texts most of them are rare.
- **Smallest fix:** each has a small rule of its own. We built eight of them together with G8, G17 and the model year from G31 in one patch, 175 lines added (blank ones not counted) and 16 removed in six files, and the date in a second one, together with the ZIP. With the first patch, of 415 practice texts the total is right in 92 instead of 88 and the car price in 125 instead of 119, no right reading was lost, and no unusable text became comparable. Two columns side by side and cards with the amount above its name stay open and belong to #75.
- **Tried repair in the kit:** [`rows-and-extra-costs`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/rows-and-extra-costs.diff) (all but the date), [`zip-month-and-plates`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/zip-month-and-plates.diff) (the date, and “title and plates”)
- **Done when:** each of the nine rows gives a quote that is ready, or that can be saved after typing.

**To repeat it:** replace one line of the test quote with one from the table. For typing, choose Correct figures.

</details>

<details>
<summary><b>G33. When the app finds no figure in a complete one-paragraph reply, it offers no form to type them</b></summary>

**Medium** · observed defect · confidence high · part of the new inbox

- **Who:** a buyer whose dealer writes sentences instead of a list.
- **Expected:** the less the app could read, the more it needs the form.
- **Seen:** “I can do 30,500 out the door on QT-17. That’s 28,320 for the car, 225 doc, 1,770 tax and 185 title and registration. No add-ons, no trade or financing required.” gives “Check which amount, if any, is the full out-the-door price.” with Review follow-up and Keep current terms, and no Correct figures. The letter asks for everything the reply contains. With a dollar sign before each amount the form is there. Of 16 short replies in chat style, 7 had no form.
- **Cause:** the form is offered only if the app itself found a table, a total, a price or a charge ([review.ts 278 to 288](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L278-L288)).
- **Harm:** the buyer has all numbers on the screen and no place to put them.
- **Against this finding:** there is a way round through the Overview page, with 9 clicks and pastes besides the typing. Its last dialog asks you to confirm that the message changes nothing. Replies laid out as a list are not affected.
- **Smallest fix:** also offer the form when the reply holds an amount the size of a car price. Keep the other conditions. Tried in a copy, two changed lines: all 16 replies get the form, 13 instead of 7 reach Compare, and of the 101 usable ones among last time’s made-up quotes 21 instead of 19 reach Compare through the inbox. (The 38 in G6 leaves out whether there is a form.) “Stock QT-17 sold.” still gets none.
- **Tried repair in the kit:** [`form-for-any-price`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/form-for-any-price.diff), [`buyer-decides`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/buyer-decides.diff)
- **Done when:** every reply about the right car that holds a price-sized amount has a form. The patch does this for “30,500”, “$30500” and “30500.00”, not yet for “30500”.

**To repeat it:** add this reply: `Hi, I can do 30,500 out the door on QT-17. That's 28,320 for the car, 225 doc, 1,770 tax and 185 title and registration. No add-ons, no trade or financing required.`

</details>

---
_Generated by [Claude Code](https://claude.ai/code)_
