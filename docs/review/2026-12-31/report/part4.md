## Independent review of the shopping inbox, part 4 of 7: medium findings, second half

Claude, an AI model by Anthropic, wrote this. “We” is Claude, and “you” is the maintainer. It is posted from the maintainer’s account, which does not mean that the maintainer agrees with it or has approved anything in it. [Part 1](part1.md) has the verdict, the triage table and the link to the kit.

These are the findings about two phrases that the app misreads, and about files, contacts, the mail server and the project.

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

### Medium findings, second half

<details>
<summary><b>G34. “Call or text my cell” or “I can confirm the price includes tax, title and license” stops a complete quote and hides its price</b></summary>

**Medium** · observed defect · confidence high · part of the new inbox

- **Who:** a buyer whose dealer signs with a phone number or says what is not needed.
- **Expected:** the hold is for a request, not for a word.
- **Seen:** the test quote plus “Call or text my cell 602-555-0143 with any questions.” gives “Your decision is needed | The seller may be asking for personal details, money or a commitment.” No amount is shown, and the only button is Keep current terms. Of 20 harmless sentences 12 do this, among them “We do not require a deposit to hold it.” and “Click here to unsubscribe.” Of 10 real requests 4 pass, among them “Put $500 down today and it’s yours.” and “Sign the attached buyer’s order today to lock the price.”
- **Cause:** a verb such as text, confirm or send, followed within 55 characters by cell, address, card or license, is enough. So is “require … deposit” with a “not” before it ([review.ts 104 to 105](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L104-L105)). The hold comes before the price is looked at ([199 to 202](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L199-L202)) and leaves no way to correct figures ([278 to 288](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L278-L288)).
- **Harm:** a good quote is out of the comparison, and the card gives a reason that is not true.
- **Against this finding:** the hold is deliberate and the safe side, and tests ask for it on real requests. There are two ways round: paste the reply again without the sentence, or use Check a quote. Of the 120 complete ones among last time’s made-up quotes only 4 are stopped, and 3 of those do mention a real deposit or card payment.
- **Smallest fix:** take out phrases that ask for nothing before the two checks: a denied deposit, the dealer’s own cell or card, “tax, title and license”, “click here to unsubscribe”. Tried in a copy, one expression: 2 instead of 12 of the 20 still stop, and all six real requests that are stopped today stay stopped. Beyond that, let the buyer open the price after confirming that they read the request (G6).
- **Tried repair in the kit:** [`gaps-and-short-answers`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/gaps-and-short-answers.diff)
- **Done when:** the four harmless sentences above leave the price on the screen, and “Send your pay stubs to hold it.” still stops it.

**To repeat it:** add this line to the test quote: `Call or text my cell 602-555-0143 with any questions.`

</details>

<details>
<summary><b>G35. “This vehicle is sold with a full warranty” makes the app say the car may be gone</b></summary>

**Medium** · observed defect · confidence high · the warning on the card is new, the hold is the same, and two sentences got worse

- **Who:** a buyer with a used car, where “sold with two keys” is ordinary wording.
- **Expected:** “sold with”, “sold new” and “sold subject to prior sale” are not a sale.
- **Seen:** the test quote plus “This vehicle is sold with a full warranty.” gives “This offer may be gone” with the buttons Retire offer and Keep current terms. A complete quote of $30,500 is left out, and the comparison shows the other dealer’s $31,000 as the only price. After Retire and stop the archive says “Vehicle sold”. “The other CX-5 is sold, QT-17 is still here.” now holds a good quote in My garage too. At `1298575` that quote ranked.
- **Cause:** “sold” right behind a word such as “vehicle” or “car”, or behind a stock number, means gone, whatever follows, except “sold as is” ([quote_scope.py 28 to 44](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_scope.py#L28-L44)). Any word with a letter and a digit counts as a stock number there, so CX-5 does too. The card in the inbox has a similar rule of its own ([review.ts 102 to 103](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L102-L103)).
- **Harm:** the best price is put aside, and two more clicks end contact with that dealer.
- **Against this finding:** a false warning is the safe side. The card asks you to check the dealer’s words, and Retire asks once more. The wider rule closed real gaps: “QT-17 has been sold.” still ranked at `1298575` and is held now.
- **Smallest fix:** treat “sold with”, “sold new”, “sold at this price” and “sold subject to prior sale” like “sold as is” in both places, as long as the sentence names no other buyer, no day and no deposit after it. Skip a match that has “other” before it. Tried in a copy, 14 lines in two files: all ten such sentences of ours became ready (two are today), and none of 40 sentences about a real sale did. “The RAV4 is sold but QT-17 is still here.” stays wrong. Comparing the word with this offer’s own stock number would solve that too.
- **Tried repair in the kit:** [`sold-with`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/sold-with.diff)
- **Done when:** these sentences leave the quote ready, and a sold QT-17 still gets the warning.

**To repeat it:** add this line to the test quote: `This vehicle is sold with a full warranty.`

</details>

<details>
<summary><b>G36. “Please do not contact me until Monday” closes the dealer for good</b></summary>

**Medium** · observed defect · confidence high · part of the new inbox

- **Who:** a buyer whose salesperson is away for some days, or adds a warning about card numbers.
- **Expected:** a request that is limited to a time, an address or a topic holds new letters and asks you. Only a plain request to stop is final.
- **Seen:** the test quote plus “Please do not contact me until Monday, I am off.” gives “Contact stopped” and “The dealer asked for no more emails. Outreach is closed.” The price can still be reviewed. No button opens contact again. With a connected mailbox the server has recorded the stop before you see it, and there it is permanent. A mail in a dealer’s name that fails SPF and DMARC and has no DKIM signature, with the words “Please don’t contact us again.”, closed that dealer too.
- **Cause:** the patterns read the start of a sentence and look on only for words like “by phone” or “via text” ([workflow.ts 139 to 144](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.ts#L139-L144)). The stop is final at once ([175 to 182](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.ts#L175-L182)) and goes to the server right away ([Board.tsx 196 to 211](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/Board.tsx#L196-L211)).
- **Harm:** a good dealer is lost through one polite sentence. With a connected mailbox this is final. In an inbox filled by hand you can delete the car and add the dealer again, and you lose the history (G57).
- **Against this finding:** leaning towards a stop respects the dealer, and two tests ask for an immediate stop on clear requests ([workflow.test.ts 491](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.test.ts#L491) and [502](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.test.ts#L502)). The guide says that a stop is permanent. That the app recognizes one by itself it only hints at, with “an explicit email opt-out” ([line 28](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L28)). You can still write from your own mail program. Of 19 footer labels such as “Unsubscribe”, the most common do not trigger it. Nine in the first person or as a command do.
- **Smallest fix:** count a plain request as a stop, unless the same sentence limits it to a time or a topic, or names another address to use. Tried in a copy, six lines. Of 52 limited requests that we made up, 51 then keep the dealer open, and today 2 do. Of 69 plain ones 66 still close the dealer, and today all 69 do. The patch does only this. It neither holds the next letter nor mentions Monday, so add a question before the next letter. Asking the buyer before a stop counts would be better. It goes against five to seven of the 133 inbox tests, depending on how it is done, so it is your decision.
- **Tried repair in the kit:** [`until-monday`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/until-monday.diff)
- **Done when:** a sentence with “until”, “about trades” or “unless” keeps the dealer open and says why the letter waits, and “Please do not contact me again about this car.” still closes it.

**To repeat it:** add this line to the test quote: `Please do not contact me until Monday, I am off.`

</details>

<details>
<summary><b>G37. A quote with the stock number only in the subject ends at “Confirm the stock number”, and you cannot confirm it</b></summary>

**Medium** · observed defect · confidence high · part of the new inbox

- **Who:** a buyer whose dealer answers in the thread and does not repeat the number.
- **Expected:** one tick: “This price is for this car.”
- **Seen:** the subject says “Re: Written cash price · QT-17”, and the mail holds a complete quote for $30,500 without the number. The card says “Confirm the stock number | $30,500 | Quoted · out of the ranking | The reply doesn’t identify the saved car in its text.” There is no Correct figures and nothing to tick. The drafted letter asks the dealer whether the price is for QT-17.
- **Cause:** the number is looked for in the body only ([review.ts 230 to 240](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L230-L240)), and typing is closed for the same reason ([278 to 284](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L278-L284)).
- **Harm:** one of three letters goes for something that the buyer can see.
- **Against this finding:** the subject is usually your own line coming back, so it proves nothing about the car the dealer priced. Pasting the reply with the subject line on top works, which shows that the rule is uneven.
- **Smallest fix:** a box “I checked the original email. This price is for 2027 Mazda CX-5 Select AWD, QT-17.”, kept with this reply only and refused when the text names another stock number. (A VIN alone or “number 4471” does not stop it in our copy, so the tick is the buyer’s own check.) Do not accept the subject by itself. Tried in a copy and clicked: the same mail is then ready. The patch offers it only when this is the last open point. Offer it also when others are open.
- **Tried repair in the kit:** [`ordinary-replies`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/ordinary-replies.diff)
- **Done when:** after that tick the quote is ready, and a reply that names QT-18 is still held.

**To repeat it:** add this mail file from the kit: `examples/mails/subject_only.eml`

</details>

<details>
<summary><b>G38. Entering the VIN or correcting a stock number in My garage cuts the car off from its conversation</b></summary>

**Medium** · observed defect · confidence high · part of the new inbox

- **Who:** a buyer who fixes a typo, or adds the VIN the dealer sent.
- **Expected:** the conversation stays with the car.
- **Seen:** a car was entered with stock 817 instead of 00817. The inbox offers Edit for the address only, and only before the first letter. After the correction in My garage the inbox says “This listing was edited or archived. These messages stay with the original car.” Only Add reply and Stop seller are left. Adding the dealer again gives “Use one conversation per car and dealer address.” This happens before the first letter too. Correcting the trim or entering the VIN does the same. If the number stays wrong, the dealer’s “Stock 00817.” gives “Check the car”. The list import accepts “N/A”, “TBD” and “28320” as stock numbers, and the letter then asks “Is stock N/A still available?”
- **Cause:** a conversation finds its car only while dealer, vehicle text and number are exactly unchanged ([workflow.ts 88 to 91](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.ts#L88-L91)). The editor says nothing about it ([OfferEditor.tsx 166 to 176](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/OfferEditor.tsx#L166-L176)). The list checks only the form of the number ([shortlist.ts 47 to 54](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/shortlist.ts#L47-L54)).
- **Harm:** a small correction ends the conversation, and the message does not say how to get it back.
- **Against this finding:** the exact match is deliberate. It keeps a message about one car from pricing another. Typing the old value back brings the conversation back.
- **Smallest fix:** let a contact that was never used follow the corrected listing, with the rule that already exists for the address ([addresses.ts 6 to 20](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/addresses.ts#L6-L20)). For a contact in use, ask “Is this still the same car?” Tried for the first part in a copy: one function and one call. The contact follows only while the dealer’s name stays the same. In the list, point out a number without a digit or one that looks like a price.
- **Tried repair in the kit:** [`listings-and-copies`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/listings-and-copies.diff) (the first part)
- **Done when:** after 817 becomes 00817, the letter asks for 00817. After the VIN is entered, the conversation is still there.

**To repeat it:** use the set-up with stock 817, once with and once without recording the first request. Then open Overview, choose West Mazda and Edit listing, change it to 00817, save, and go back to the inbox. The patch changes only the case without a recorded request.

</details>

<details>
<summary><b>G39. A mistyped registration ZIP cannot be corrected, and a dealer’s footer with “ZIP: 85281” counts as a different one</b></summary>

**Medium** · observed defect · confidence high · part of the new inbox

- **Who:** a buyer who mistypes the ZIP at the start or moves the registration, and anyone whose dealer writes “ZIP:” in the footer.
- **Expected:** the ZIP can be edited like the address. A footer is not a registration ZIP.
- **Seen:** we started with 85040 instead of 85004. Edit opens only “Edit shopping email”. The location in My garage can be changed, and the inbox keeps 85040. The first letter asks for “registration in 85040”, and the right quote for 85004 gives “Different ZIP code” with only Keep current terms. With the right ZIP, the line “West Mazda | 1200 W Example Ave | Tempe AZ | ZIP: 85281” does the same to a quote that names 85004. “Tempe, AZ 85281” is fine.
- **Cause:** the ZIP is set only at the start ([workflow.ts 54 to 59](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.ts#L54-L59)). Any number after the word ZIP counts, and one that differs is enough, even when the right one is there too ([review.ts 106](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L106) and [206 to 209](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L206-L209)).
- **Harm:** every right quote that names your ZIP is refused from then on.
- **Against this finding:** the ZIP stands at the top of the inbox all the time, and a typo is rare. Most addresses leave out the word ZIP. Pasting the quote again without the footer works.
- **Smallest fix:** add the ZIP to the Edit dialog, drop unsent drafts and mark saved prices for a new check. When the text names your own ZIP too, ignore one that follows a state on an address line, as in “AZ | ZIP: 85281”. The second part was tried in a copy: about ten lines. “Registration ZIP 85281.” is still held, and so is an address with “Zip: 85281” on a line of its own.
- **Tried repair in the kit:** [`dealer-address`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/dealer-address.diff) (the second part)
- **Done when:** after a corrected ZIP the same quote is ready, and the footer above no longer holds it.

**To repeat it:** start an inbox with ZIP 85040, record the first request and add the test quote.

</details>

<details>
<summary><b>G40. Paste “See attached for the numbers”, and there is no place for the file. The app drafts a request for the quote you just got</b></summary>

**Medium** · observed defect · confidence high · part of the new inbox

- **Who:** a buyer who pastes the mail, which is the first way the inbox offers.
- **Expected:** a way to add the PDF or the photo to this reply.
- **Seen:** “A few details are missing | Cash purchase terms are unclear.” with Add reply, Review follow-up, Keep current terms and Stop seller. There is no file button on the page. The draft asks “Could you send the itemized cash out-the-door price for vehicle QT-17?”
- **Cause:** a pasted reply always counts no attachments ([email.ts 48 to 52](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/email.ts#L48-L52)), and Review attachments appears only when there is one ([Conversation.tsx 295 to 311](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/Conversation.tsx#L295-L311)).
- **Harm:** the main way stops, and the prepared letter asks for what the dealer has just sent. It would use one of three messages.
- **Against this finding:** you can paste the text of the PDF together with the mail, if the PDF has text. A saved `.eml` with one clean file or photo works in 6 steps, and it also works after you pasted the text (12 steps in all). Without the saved mail the only way we found for a photo leads through My garage and takes 14.
- **Smallest fix:** when a pasted reply says “attached”, “attachment” or “enclosed”, count one file, so that Review attachments appears. Tried in a copy, a few lines: ready after 7 steps on a phone. The drawback: a complete quote that says “Worksheet attached.” or “The hitch is not attached to this car.” is then held too. Four more clicks bring it back: Review attachments, No prices or terms in these attachments, the tick, Use email text only.
- **Tried repair in the kit:** [`attachments`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/attachments.diff)
- **Done when:** a pasted “see attached” leads to the file reader.

**To repeat it:** add the reply `See attached for the numbers on QT-17.`

</details>

<details>
<summary><b>G41. One worksheet in two files, or a quote with a flyer, stays on hold, and you cannot write to the dealer</b></summary>

**Medium** · observed defect · confidence high in the app, medium for how common it is · part of the new inbox

- **Who:** a buyer who gets two photos of one sheet, or a quote with a sticker or a flyer.
- **Expected:** a way to say “these belong together”, or at least a way to ask for one sheet.
- **Seen:** “Check separate prices | More than one file appears to quote a price. … Check the original or ask the dealer for a single, current worksheet.” The card has no way to ask. A flyer with “Towing capacity 2,000 lb” beside the quote has the same effect. The other way round, a second file with “Theft package 900” and no dollar sign is not noticed at all, and $30,500 wins.
- **Cause:** any two files with a number that could be a price count as two prices ([fileSections.ts 27 to 37](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/fileSections.ts#L27-L37)), and no letter can be written while they do ([workflow.ts 405](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.ts#L405)).
- **Harm:** a complete price stays out, or an extra charge is missed.
- **Against this finding:** the hold is deliberate, and right for two different prices. For a flyer the way out is short and honest: choose “No terms in file 2” (8 steps). For two pages it takes 14: paste both texts under file 1 and confirm that file 2 “contains no prices or terms”, which is not true.
- **Smallest fix:** add the choice “These files belong to one quote” and read the texts together under the usual rules. Count equal copies once. We put 11 pairs of files together by hand: two pages are ready, a total that is $100 too high is still found, two different sheets are still held. Let the buyer write during the hold (G12). For the missed charge see G18. The choice itself is not built.
- **Done when:** two photos of one sheet can reach Compare without a false confirmation.

**To repeat it:** add `pdf_two_pages.eml`, `pdf_towing_flyer.eml` or `pdf_addendum.eml` from `examples/mails/` in the kit. Choose Review attachments. For each file choose Read attachment and Keep text for file. Then tick the box and choose Save checked text.

</details>

<details>
<summary><b>G42. A PDF with a picture is read twice or not at all, and the letter then asks about a $2,180 gap that does not exist</b></summary>

**Medium** · observed defect · confidence high for our files, unknown for real ones · the same at `1298575`

- **Who:** a buyer whose dealer sends a searchable scan, or a PDF with a car photo, a colour bar or a signature.
- **Expected:** each line is read once, and text that can be selected is read.
- **Seen:** **Searchable scan:** after “Scan PDF on this device” the text is in the box twice. The card says “The amounts differ | Line items add up to $32,680.00, a $2,180.00 difference.”, and the draft asks the dealer to itemize the $2,180. **Picture above selectable text:** first “Page 1 may contain text inside an image. Nothing was imported.”, and after the scan “Couldn’t read every PDF page. Nothing was imported.” The box stays empty. On a letter page a picture asks for a scan from about 3 inches in length, even a strip 0.2 inches high, or from about 3.6 square inches.
- **Cause:** the text behind a scan and the text recognized in the picture are joined ([document.ts 90 to 103](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/document.ts#L90-L103)). Every larger picture asks for a scan ([pdfLayout.ts 130 to 131](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/pdfLayout.ts#L130-L131)), and a scan that finds no letters counts as an error that discards the whole file ([scan.ts 46](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/scan.ts#L46)).
- **Harm:** readable files end in a hold, a false gap or typing by hand.
- **Against this finding:** no wrong price is accepted. The doubled text is visible and can be deleted. All files were made by us, and we could not count real ones.
- **Smallest fix:** after a scan drop those lines of the page’s own text that the new reading repeats. If the scan worked and found no letters, keep the page’s own text and say “No text was found in it.” at the picture. Tried in a copy together with G20: four of five searchable samples and all four picture samples are ready. The fifth has a misread digit and stays held.
- **Tried repair in the kit:** [`attachments`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/attachments.diff)
- **Done when:** both files above are read once and are ready at $30,500.

**To repeat it:** add `pdf_searchable_scan.eml`, `pdf_colour_bar.eml` or `pdf_car_photo.eml` from `examples/mails/` in the kit. Choose Review attachments, Read attachment 1 and Scan PDF on this device. Then tick the box and choose Save checked text.

</details>

<details>
<summary><b>G43. An automatic “we received your request” with a signature is treated as an incomplete quote</b></summary>

**Medium** · observed defect · confidence high · part of the new inbox

- **Who:** a buyer who writes to dealers with a customer system, which usually answers at once.
- **Expected:** the app says that this is only a receipt and waits.
- **Seen:** “Your inquiry has been received. Our internet team is open 9 AM to 8 PM and will be in touch with you shortly.” gives “This looks like an update”. With an address and a phone number below it, the same text gives “A few details are missing”, and the drafted letter is the first request in other words. Of 12 such texts 7 were recognized without a signature and none with one. Of four saved emails with the header `Auto-Submitted: auto-replied` one was recognized.
- **Cause:** the note appears only if the text has no number of four or more digits, so a ZIP code, a street number or a year is enough to break it ([review.ts 216 to 218](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L216-L218)). The header is never read.
- **Harm:** the buyer is led to send the same request twice within minutes, and with a connected mailbox an approval that is already open is refused because “new mail” came in (G65).
- **Against this finding:** nothing is sent without approval. The number test is there so that a price in such a mail is not missed.
- **Smallest fix:** read `Auto-Submitted`, and leave phone numbers, a state with a ZIP code, street lines and years out of the number test. Tried in a copy: 8 of the 12 texts and all four emails were recognized, a complete quote with the same header stayed ready, and seven of eight texts with a price were still checked. “QT-17 would be 489 a month.” above a signature is not: today the street number keeps it out by luck. A first version took “is 28320” for a state with a ZIP code and hid a price. Add both as tests. An address with a suite number still breaks the note.
- **Tried repair in the kit:** [`gaps-and-short-answers`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/gaps-and-short-answers.diff)
- **Done when:** the four saved emails and the text with a signature get the note, and “QT-17 is 28320 plus fees.” does not.

**To repeat it:** add the reply above with these two lines below it: `West Mazda, 1200 W Example Ave, Tempe, AZ 85281` and `602-555-0143`

</details>

<details>
<summary><b>G44. A dealer who never answers stays “Waiting for the dealer” for good, with no word on how long and without a reminder</b></summary>

**Medium** · observed defect · confidence high · part of the new inbox

- **Who:** every buyer who writes to more than a few dealers.
- **Expected:** the inbox says how long a dealer has been silent and lets you send one reminder.
- **Seen:** ten days after the first letter (we moved the browser’s clock) the card still says “Waiting for the dealer”, with the choices Add reply and Stop seller, and Next dealer if there is a second one. The card and the list of dealers name no date. The date of your letter stands only further down, under Conversation. The server refuses a second first letter with `already_submitted`. After a bounce, Review held mail says “This may be a delivery failure”. After Keep aside the card waits again, and the wrong address has no Edit any more. You can add the same car again with the right address, which opens G25.
- **Cause:** no second letter without a new reply ([workflow.ts 27 to 29](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.ts#L27-L29) and [409](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.ts#L409)), the status has no date ([attention.ts 94](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/attention.ts#L94)), and the server holds the same rule ([shopping.py 220 to 224](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/shopping.py#L220-L224)).
- **Harm:** the buyer forgets the dealer, or writes from another program that the inbox does not know about.
- **Against this finding:** the rule is documented: “This is a ceiling, never a schedule” ([line 159](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L159)). My garage has a reminder with a date and a second letter. The inbox does not mention it, and the two do not know of each other’s letters (G46). How many dealers stay silent we cannot say.
- **Smallest fix:** show “No answer since” with the date. After some days offer one reminder that counts towards the three. This changes the documented rule and the server. Until then, link to the reminder in My garage. After a bounce offer “Correct the address”. Not tried.
- **Done when:** a dealer who has been silent for a week is named on the inbox page with the date, and one more approved letter is possible.

**To repeat it:** record the first request as in the set-up, move the clock ten days forward and open the dealer.

</details>

<details>
<summary><b>G45. Letters keep going to the saved address when a salesperson answers from their own, and one address allows only one car</b></summary>

**Medium** · UX hypothesis · confidence medium · part of the new inbox

- **Who:** a buyer whose request is answered by a named person, or who likes two cars at one dealer.
- **Expected:** once you have checked the person, you can write to that person. A dealer can have two cars for you.
- **Seen:** the letter went to `west@dealer.example`, and the answer came from `sam@westmazda.example`. The app held it as “The sender isn’t a saved dealer”. After File for review the next letter went to `west@dealer.example` again. Sam’s second mail, a full quote without the stock number, was held with only “Decide later” and “Keep aside”. Adding a second car for the same address fails with “Use one conversation per car and dealer address.”
- **Cause:** one conversation per address ([workflow.ts 66 to 73](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.ts#L66-L73)), filing a mail does not change the contact ([239 to 251](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.ts#L239-L251)), and the server ties an address to its first car ([shopping.py 65 to 86](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/persistence/shopping.py#L65-L86)).
- **Harm:** each mail from the person who sells the car has to be filed by hand, and the answers go to someone else.
- **Against this finding:** this is a documented choice ([line 17](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L17) and [line 33](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L33)). A sender line proves nothing, so taking an address from a mail would be unsafe. The screen says where the letter goes. There is a way: after checking, add the person as a second contact for the same car. That opens G25.
- **Smallest fix:** when you tick “I independently verified this sender and car.”, offer as a separate choice to send the next letter to this address. Close the old contact on the server and keep the count of three. A second car for one address can wait. Not tried.
- **Done when:** after one checked choice the next letter goes to the person who answered, and the limit of three still counts across both addresses.

**To repeat it:** add `salesperson_1.eml` from `examples/mails/` in the kit. Choose Review held mail, tick the box and choose File for review. Then choose Review price, tick, Add to Compare and Review final ask, and read the line “To”.

</details>

<details>
<summary><b>G46. Overview tells you to ask dealers for a quote whom you have already asked in the inbox, even one who said stop</b></summary>

**Medium** · observed defect · confidence high · part of the new inbox

- **Who:** every buyer who starts in the inbox and then opens the purchase’s first page.
- **Expected:** one answer to “whom have I asked, and who has answered?”
- **Seen:** three requests are recorded, and the inbox says “Waiting for reply” three times. On Overview “Next steps” says “Request a written quote” for all three. The step opens a different first letter that does not mention the one already sent. A dealer who wrote “Please stop emailing me” is listed again as soon as that reply is set aside. The other way round, a request recorded on Overview leaves the inbox at “Draft ready”. A quote entered there does reach the inbox (“Reviewed in garage”), but after a recorded request the list still says “Waiting for reply”.
- **Cause:** the list is built from the offers alone ([Overview.tsx 196 to 246](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/Overview.tsx#L196-L246) and [discovery.ts 156 to 163](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/discovery.ts#L156-L163)). My garage keeps its own log of messages ([contact.ts 45 to 48](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/contact.ts#L45-L48)).
- **Harm:** a second, different first letter to the same dealer, or one after a no.
- **Against this finding:** My garage never sends anything, so you would have to copy the text yourself. The inbox’s own list is right.
- **Smallest fix:** leave a car out of this step when its conversation has a recorded request or is closed, and show “Waiting for a reply · West Mazda · Open shopping inbox”. Tried in a copy, 14 lines and 735 bytes, and the browser tests for the start size, navigation and the inbox pass. Write the lines in `Overview.tsx` itself: importing the inbox code would break the size test. The other direction is still open.
- **Tried repair in the kit:** [`screens-and-stored-data`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/screens-and-stored-data.diff)
- **Done when:** after a recorded request Overview no longer asks for one, and never for a stopped dealer.

**To repeat it:** do the set-up, then open Overview and read “Next steps”.

</details>

<details>
<summary><b>G47. The brief can name a winner that is missing from its own list</b></summary>

**Medium** · observed defect · confidence high · part of the new inbox

- **Who:** a buyer who has one quote by mail and one on paper.
- **Expected:** the car in the headline is in the list, with its stock number and date.
- **Seen:** one dealer in the inbox at $30,500 and one quote in My garage at $29,500 for another model year. The brief says “1 DEALER · 0 TO REVIEW … $29,500 · Airport Mazda | Lowest of 2 reviewed cash quotes. Check vehicle differences.” and lists only West Mazda. The saved file is the same. The car, its stock number and the expiry date are nowhere.
- **Cause:** the rows come from conversations only, the headline from the whole ranking ([brief.ts 135 to 153](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/brief.ts#L135-L153)).
- **Harm:** the page you take along does not say which car won.
- **Against this finding:** the price is right, and the caption tells you to check the vehicle. The inbox page links to Compare, which shows both.
- **Smallest fix:** add a row for every ranked offer that has no conversation. Tried in a copy: the row is in the brief and in the file.
- **Tried repair in the kit:** [`listings-and-copies`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/listings-and-copies.diff)
- **Done when:** every dealer named in the headline has a row.

**To repeat it:** accept the test quote in the inbox. On Overview choose Add offer and Written quote: Airport Mazda, 2026 Mazda CX-5 Select AWD, stock AP-26, and the test quote as dealer text, with that stock number, selling price $27,320 and $29,500 out the door. Choose Find figures and Use these figures, tick the box and choose Save offer. Then open the inbox and View brief. With figures alone and no dealer text the second quote does not count.

</details>

<details>
<summary><b>G48. Adding a dealer again after deleting its first car lets one stop request lock the mailbox for every dealer</b></summary>

**Medium** · observed defect · confidence high · part of the new inbox

- **Who:** a buyer who drops one car and asks the same dealer about another.
- **Expected:** a stop always counts, and never blocks the other dealers.
- **Seen:** West was asked about QT-17. The offer was deleted in My garage and West added again for QT-19, which the app accepts. Check before sending fails with “A contact changed or is closed. Check the original dealer address and car.” Then West writes “Please do not email me again.” The page locks. Unlocking with the right key fails every time, also after a reload. Check mail is gone, Pause and End outreach are disabled, and the next quote from East is not read. The server has recorded no stop at all. After deleting West’s second car, unlocking works again, but the app never says so.
- **Cause:** the address belongs to the first car for good, and even a stop is refused for the second ([shopping.py 65 to 86](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/persistence/shopping.py#L65-L86)). One refused stop fails the whole sync, which runs before each unlock and each check ([connector.ts 136 to 150](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/connector.ts#L136-L150) and [Board.tsx 168 to 175](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/Board.tsx#L168-L175)).
- **Harm:** all dealers are cut off, and a dealer’s wish to stop is recorded only in the browser, not on the server.
- **Against this finding:** it takes several steps. Refusing the reused address is right, because it protects the limit of three letters. Nothing is lost at the mail provider.
- **Smallest fix:** on the server, let a stop always count: close the contact that holds the address. Tried in a copy, nine lines in `contact()`: unlock and check then work, both contacts are closed, a further letter is refused for both cars, and you can still retire them. In the app, say at Add dealer that this address is still tied to a deleted car.
- **Tried repair in the kit:** [`stop-lock`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/stop-lock.diff)
- **Done when:** a stop request from any known address closes that address on the server, and the other dealers’ mail is still read.

**To repeat it:** with `examples/mail_bench.py` from the kit, send one letter for QT-17, delete that offer in My garage and add West again for QT-19. Unlock the inbox again, type `stop` in the bench, which delivers “Please do not email me again.” from West, and choose Check mail. Then try to unlock.

</details>

<details>
<summary><b>G49. One odd mail blocks every later check, and one failed check empties the comparison</b></summary>

**Medium** · observed defect · confidence high that it happens, low on how often · part of the new inbox

- **Who:** a buyer with a connected mailbox.
- **Expected:** a mail that cannot be read is set aside, the others are read. A failed connection changes nothing.
- **Seen:** West Mazda is saved at $30,500. The provider announces a newsletter 37 bytes too large, and East Mazda’s quote lies behind it. Three checks give three times “The mail service couldn’t be reached.” The comparison says “No current cash offers yet.” East’s quote never appears, and nothing names the newsletter. It is the same when the provider refuses to hand over one mail. The second half happens alone too: if the provider does not answer one check, for example without internet, all prices are gone until a later check works. A reload does not help.
- **Cause:** a length that differs from the announced one ends the whole check ([shopping_mailbox.py 82 to 87](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/providers/shopping_mailbox.py#L82-L87) and [185 to 197](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/providers/shopping_mailbox.py#L185-L197)). The browser marks the inbox as unfinished before it reads and does not take that back when nothing was read ([connector.ts 333 to 341](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/connector.ts#L333-L341)).
- **Harm:** the inbox stays blocked until the buyer finds and deletes a mail that nobody names.
- **Against this finding:** stopping protects against half-read quotes. The guide says that prices wait when a check was interrupted ([line 146](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L146)). A wrong size breaks the mail rules, and the only documented source we found is an Exchange server in a company. Compare still lists the totals.
- **Smallest fix:** accept a complete answer even if its length was announced wrongly, because the answer carries its own length. When the provider refuses one mail, hold only that one. After that, and only after that, put the old state back when the very first read fails with a connection error. Tried in a copy: with the wrong size one check gives “1 new reply · 1 held for review” and $30,500 stays. A mail that the provider announces and then does not hand over gets its own sentence, and it is held with the next check. A cut connection still stops everything.
- **Tried repair in the kit:** [`mailbox`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/mailbox.diff)
- **Done when:** with `badsize` one check brings East’s quote, with `badbody` the second one does, and with `down` the saved price stays. With `badbody` all prices wait until you have put the unreadable mail aside.

**To repeat it:** start `examples/mail_bench.py` from the kit, add West Mazda and East Mazda, and connect. Type `west`, choose Check mail, Review price and Add to Compare. Then type `badsize` and `news` and check the mail.

</details>

<details>
<summary><b>G50. Nine different mailbox mistakes give one sentence, “The mail service couldn’t be reached”, even when the provider answered</b></summary>

**Medium** · observed defect · confidence high · part of the new inbox

- **Who:** anyone who connects a mailbox for the first time.
- **Expected:** the app says whether the password, the server name, the port or the certificate is wrong.
- **Seen:** a wrong password, IMAP switched off, an account that allows only OAuth, a typo in the server name, the SMTP server in the IMAP field, a STARTTLS port, a closed port, an untrusted certificate and a password with an “ä” all give “The mail service couldn’t be reached. Check the mailbox settings and connection.” In the first three the provider had answered and refused. With the “ä” the app never tried to sign in. `python -m app.shopping_admin doctor` finds nothing in any of the nine. When sending, a wrong password, an unknown recipient, “try again later” and “rejected as spam” share one sentence too.
- **Cause:** every error of the provider becomes the same code ([shopping.py 148 to 163](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/shopping.py#L148-L163) and [connector.ts 61](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/connector.ts#L61)), and every refusal when sending another ([shopping_mailbox.py 253 to 275](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/providers/shopping_mailbox.py#L253-L275)).
- **Harm:** the first setup is guesswork. Gmail and Fastmail both want a separate app password, so a first try with the normal one fails.
- **Against this finding:** the provider’s own words are hidden on purpose, so that no address or secret leaks. The guide says that OAuth is not supported ([line 100](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L100)) and that the check cannot test the provider ([line 138](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L138)).
- **Smallest fix:** map the kind of error, never its text, to a few fixed sentences: sign-in refused, server not found, port without TLS, certificate not trusted, everything else. Let `doctor` refuse a password with other than ASCII letters. Tried in a copy: six of the nine get one of four new sentences, and `doctor` names the password letter. The SMTP server in the IMAP field and a closed port keep the old sentence. Add a short, dated table of providers to the guide. Their own pages said on December 31, 2026: [Gmail](https://developers.google.com/workspace/gmail/imap/imap-smtp) works on 993 and 465 and needs an [app password](https://support.google.com/accounts/answer/185833), which needs 2-Step Verification. [Outlook.com](https://support.microsoft.com/en-us/outlook/pop-imap-and-smtp-settings-for-outlook-com) wants OAuth2 and STARTTLS, so it cannot work today. [Fastmail](https://www.fastmail.com/help/articles/1500000278342/) fits technically, but its terms forbid “programmatically generated emails” to outside addresses, so ask before you name it.
- **Tried repair in the kit:** [`mailbox`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/mailbox.diff)
- **Done when:** a wrong password and a wrong server name give two different sentences.

**To repeat it:** start `examples/mail_bench.py` from the kit, type `nologin`, and choose Connect mailbox.

</details>

<details>
<summary><b>G51. After the server starts with a new database, the app says that your mailbox belongs to a different purchase</b></summary>

**Medium** · observed defect · confidence high · part of the new inbox

- **Who:** a buyer who renames the folder, or changes between Docker and a start by hand.
- **Expected:** “This server has no record of this pairing.”
- **Seen:** the purchase was connected. The server starts again with the same settings and an empty database. After the right key: “This mailbox is paired with a different purchase. Open the original in My garage.” This is the original. Pause, End outreach and Stop seller are off. Docker names its volume after the folder, so a second checkout in a folder with another name has a new one.
- **Cause:** a missing record and a foreign record give the same error ([persistence/shopping.py 39 to 43](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/persistence/shopping.py#L39-L43)).
- **Harm:** the buyer looks for a purchase that does not exist.
- **Against this finding:** it is rare. The saved data in the browser is safe. Not pairing again by itself is right, because the record of sent letters is gone. The command in the terminal says it correctly.
- **Smallest fix:** give the missing record its own sentence, and describe the way back: use the old database, or restore a copy without the inbox, start an inbox, add the dealer, and only then connect. Warn that the count of three letters starts again. The sentence was tried in a copy. The way back works too, but it is in no guide yet.
- **Tried repair in the kit:** [`mailbox`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/mailbox.diff)
- **Done when:** after a start with an empty database the app names the missing record.

**To repeat it:** start `examples/mail_bench.py one.db` from the kit, connect, stop it, start `mail_bench.py two.db`, reload the page and unlock.

</details>

<details>
<summary><b>G52. A quote in the Spam folder stays invisible, and the app never tells you to look there</b></summary>

**Medium** · UX hypothesis · confidence high that nothing is said, medium that it costs a quote · part of the new inbox

- **Who:** a buyer with a connected mailbox, who writes from a new address.
- **Expected:** one sentence that says which folder is read.
- **Seen:** the dealer’s quote lies in Junk. The app says “No new mail.” and “Waiting for the dealer”. The words spam and junk appear nowhere in the app or its documents.
- **Cause:** only the Inbox is opened ([shopping_mailbox.py 153](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/providers/shopping_mailbox.py#L153)), and the card does not say so ([Conversation.tsx 374 to 378](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/Conversation.tsx#L374-L378)).
- **Harm:** an answer is missed, and the dealer seems silent.
- **Against this finding:** the guide says that other folders are not watched ([line 144](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L144)). Reading Junk by itself would be wrong.
- **Smallest fix:** on the waiting card: “This app reads only the Inbox, so look in Spam too.”
- **Tried repair in the kit:** [`mailbox`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/mailbox.diff)
- **Done when:** the card says it.

**To repeat it:** send a letter with `examples/mail_bench.py` from the kit, type nothing, and check the mail.

</details>

<details>
<summary><b>G53. A tab from before the inbox, left open during the update, deletes the whole inbox with its first small edit</b></summary>

**Medium** · observed defect · confidence high · part of the new inbox

- **Who:** anyone who ran an earlier build at the same address. Today that is you. After a release it is every early user.
- **Expected:** the old tab cannot save. The architecture guide promises that the database number “prevents earlier tabs from silently removing newer fields” ([ARCHITECTURE.md 93 to 95](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/ARCHITECTURE.md#L93-L95)).
- **Seen:** a tab of `1298575` stayed open while `b36b7f0` was served at the same address. In a new tab we filled an inbox with two dealers, five messages, one request to stop and one price on hold. Then we set a budget in the old tab. It saved without a message. The new tab now says “Start with CX-5”, everything in the inbox is gone, and the price that was on hold stands in the comparison again. Going back to the older release for a while does the same.
- **Cause:** the browser database is still opened with number 9, the number from before the inbox ([library.ts 22 to 24](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/library.ts#L22-L24)). The older code drops the field it does not know ([model.ts 185 to 186](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/model.ts#L185-L186)) and saves the rest. The backup format was raised to 10, the database was not.
- **Harm:** contacts, letters, replies, holds and requests to stop are gone from this browser without a word.
- **Against this finding:** there is no release, and main has no garage yet. It happens once per update. A private backup made before brings the inbox back as a copy, and with a connected mailbox the mails are still at the provider.
- **Smallest fix:** change 9 to 10 in line 24, add 9 to the list in [library.test.ts 31 to 35](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/library.test.ts#L31-L35), and raise the number with every later stored field. Tried in a copy, only the number: the old tab says “A newer version has opened this garage. Reload the latest app to access your purchases.” and cannot save. The drawback: an older release can no longer open this garage.
- **Tried repair in the kit:** [`first-pull-request`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/first-pull-request.diff), [`screens-and-stored-data`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/screens-and-stored-data.diff)
- **Done when:** a test fails when a new stored field arrives without a new number.

**To repeat it:** serve a build of `1298575` and a build of `b36b7f0` one after the other at the same address, for example with `scripts/two_builds.mjs` from the kit. `scripts/old_tab.cjs` then does the rest by itself. By hand: make a purchase in the first, keep the tab open, start an inbox in the second, then edit the budget in the first.

</details>

<details>
<summary><b>G54. With AI reading on, a rightly cited total is thrown away unless the free rules read it too</b></summary>

**Medium** · observed defect · confidence high · got worse since `1298575`

- **Who:** an owner who adds a key so that the reading gets better.
- **Expected:** the AI helps exactly where the rules fail.
- **Seen:** we called no AI. We passed a flawless answer to the app’s own check instead. “$30,500 total OTD” and “TOTAL OUT THE DOOR (cash) ........ $30,500.00” were kept at `1298575`. Now the total stays empty. The app quotes the line and says “Check which amount, if any, is the full out-the-door price.”, exactly as it does without AI. Of 12 lines that say out the door, 11 were kept and now 5 are, exactly the 5 that the free rules read without AI. With last time’s answer key as a perfect reading, the app keeps 21 of 106 totals on the practice quotes (72 at `1298575`) and 15 of 48 on the exam quotes (34).
- **Cause:** the total is deleted unless the rules recognize its label as well ([quote_reader.py 205 to 212](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_reader.py#L205-L212)).
- **Harm:** the paid reading can only confirm what the free one found. This is the part of the job that `AGENTS.md` gives to an AI.
- **Against this finding:** the rule is deliberate: “Even a precisely cited ‘Grand total’ may exclude taxes and registration.” For a bare “Grand total” that is fair. The feature is off without a key. More of the rest survives than before: 90 instead of 82 prices and 285 instead of 252 charges.
- **Smallest fix:** keep the cited amount and ask the buyer to confirm it with one tap, instead of leaving the field empty. That button exists (“I confirmed the … total” under Correct figures), but today it appears only when all printed rows were read and add up, for 1 of the 62 totals that were dropped on the practice quotes. Keep a total without asking when its own line says out the door, OTD or drive out and holds no other amount: tried in a copy, 11 of the 12 lines are kept again, but only 8 more totals on the practice quotes and none on the exam quotes. If the AI cites “OTD for the other car $30,500”, that passes as well, as it did at `1298575`. So the button matters more.
- **Tried repair in the kit:** [`gaps-and-short-answers`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/gaps-and-short-answers.diff) (lines that say out the door)
- **Done when:** a cited total is filled in, or you can confirm it with one tap beside its line.

**To repeat it:** `scripts/perfect_ai_answer.py` from the kit, once with each version. The answers of the last review’s kit play the AI, and the first lines of the script say how to start it. It prints the counts, not the 12 single lines.

</details>

<details>
<summary><b>G55. Take one word out of the safety lists and in half of the cases no test notices. Four safety rules of the mail server have no test either</b></summary>

**Medium** · observed defect · confidence high for our draws, the shares are estimates · the same for the word lists, new for the mail server

- **Who:** the maintainer, at the next change.
- **Expected:** a rule that protects the buyer has a test that turns red without it.
- **Seen:** we removed one alternative at a time. In the inbox’s lists the client’s unit tests missed 23 of 45 removals, and in the price rules added since `1298575` the server tests missed 14 of 24. We did not run the browser journeys for each removal. For 27 of these 37 we found a plain sentence for which the buyer then sees something else: 10 times a hold becomes “Ready for your review”, for example for “I just sold it.”, 4 times a request to stop is missed, 3 times a dealer is stopped by mistake, and 10 times another card appears that fits less well. In the mail server four rules have no test: no new letter while outreach is paused or ended, no discarding of a letter that may be out, at most 25 dealers for one purchase, and no erasing of the send history while outreach is active. All four work today. With all four taken out, the 4,018 server tests and the mailbox journey still pass.
- **Cause:** each list has only a few sentences in the tests ([review.ts 102 to 112](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts#L102-L112), [workflow.ts 141 to 144](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.ts#L141-L144) and [quote_scope.py 14 to 44](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_scope.py#L14-L44)). The mail rules are in [shopping.py 209 to 210](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/shopping.py#L209-L210) and [110](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/shopping.py#L110), and in [persistence/shopping.py 80](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/persistence/shopping.py#L80) and [116](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/persistence/shopping.py#L116).
- **Harm:** a later clean-up can remove a protection, and everything stays green.
- **Against this finding:** nothing is broken today. The samples are small: the true share lies between 37% and 65% for the inbox’s lists and between 39% and 76% for the price rules. Ten removals made no difference in what we tried, mostly because another word covers the sentence.
- **Smallest fix:** keep one table of example sentences with the expected card, run it in both suites, and change a word only together with a sentence in it. Add a short test for each mail rule. All four are in the kit, in `tests/`. They pass today, and each fails without its rule.
- **Done when:** removing any of the four mail rules turns a test red, and every word in the lists has a sentence in the table that fails without it.

**To repeat it:** in `quote_scope.py` line 41 change `(?:we|i|they)` to `(?:we|they)` and run `python -m pytest` in `backend`: nothing fails. Then add “I just sold it.” above the test quote (with Docker, build again first): “This offer may be gone” has become “Ready for your review”. Undo the change afterwards with `git checkout backend/app/services/quote_scope.py`.

</details>

---
_Generated by [Claude Code](https://claude.ai/code)_
