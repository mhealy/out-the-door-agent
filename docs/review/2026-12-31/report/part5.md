## Independent review of the shopping inbox, part 5 of 7: low and strategic findings

Claude, an AI model by Anthropic, wrote this. “We” is Claude, and “you” is the maintainer. It is posted from the maintainer’s account, which does not mean that the maintainer agrees with it or has approved anything in it. [Part 1](part1.md) has the verdict, the triage table and the link to the kit.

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

### Low findings

<details>
<summary><b>G56. A dealer goes back to an earlier price in the same words, and the paste is skipped as a duplicate</b></summary>

**Low** · observed defect · confidence high · part of the new inbox

- **Who:** a buyer who pastes replies by hand.
- **Expected:** the newest reply counts, even if it repeats an older one.
- **Seen:** West Mazda is saved at $31,200 and then at $30,500. Now the dealer goes back to $31,200 with the same sheet. After the paste: “1 duplicate skipped”, and $30,500 stays “Lowest of 2”.
- **Cause:** pasted text has no date and no number, and it is compared with every earlier message ([workflow.ts 125 to 137](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.ts#L125-L137) and [188 to 202](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.ts#L188-L202)).
- **Harm:** a price that is no longer offered wins.
- **Against this finding:** it needs the very same words, and the app says that it skipped something. Mail files are not affected.
- **Smallest fix:** compare a paste only with the newest message of that dealer. Tried in a copy, five lines.
- **Tried repair in the kit:** [`listings-and-copies`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/listings-and-copies.diff)
- **Done when:** the third paste puts the saved price on hold.

**To repeat it:** with the second dealer from the set-up saved, add and accept the test quote with selling price $29,020 and total $31,200, then the test quote itself, then paste the first one again.

</details>

<details>
<summary><b>G57. Deleting a car also deletes the dealer’s request to stop, and the app then prepares a new letter</b></summary>

**Low** · observed defect · confidence high · part of the new inbox

- **Who:** a buyer who deletes a sold car and later adds the same dealer again.
- **Expected:** the app remembers who asked for no more mail, and asks you.
- **Seen:** after “Please stop emailing me.” the row says “Contact stopped”. The offer is deleted on Overview and West is added again. The card shows “First request” with a new letter and nothing about the stop. When the mailbox is connected later, the letter goes out. The same happens after your own Stop seller.
- **Cause:** the stop is deleted with the conversation ([archive.ts 53 to 70](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/archive.ts#L53-L70)).
- **Harm:** a dealer who asked for silence gets another letter.
- **Against this finding:** you delete the car, add the dealer and approve the letter by hand. If the mailbox was connected when the stop came, the server still refuses. The window for deleting says that the messages are removed too, and so does #82. Archiving keeps the stop.
- **Smallest fix:** when a conversation with a stop is deleted, keep the address and ask before it is used again. A question is better than a refusal, because a forged mail can cause a stop. Remembering was tried in a copy with a refusal. The question was not tried.
- **Tried repair in the kit:** [`holds`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/holds.diff)
- **Done when:** adding that address again shows the earlier stop.

**To repeat it:** add the reply `Stock QT-17 is sold. Please stop emailing me.`, open West Mazda on Overview, press the trash can (Remove offer) and confirm, and add West Mazda in the inbox again with another stock number.

</details>

<details>
<summary><b>G58. A price without an end date never gets old, and the price window does not say when the mail was written</b></summary>

**Low** · observed defect · confidence high · part of the new inbox

- **Who:** a buyer whose dealer names no end date. That is so in 84 of the 120 complete cash quotes among last time’s made-up quotes.
- **Expected:** before you confirm an undated price, you see how old it is.
- **Seen:** a saved mail dated October 1 with the test quote, without its end date, is “Ready for your review” on December 31. The price window asks you to confirm the dates and says “No expiry recorded”, and October is not mentioned. After Add to Compare it says “$30,500 | Lowest of 2 · West Mazda”, and Compare shows a dash beside “Valid through”. The other way round, a price accepted today is still “Lowest price” with the same dash 60 days later, beside a second price without an end date. We moved the clock for that.
- **Cause:** when only one reply waits, the date of its mail is shown only where you open the message in the conversation ([Conversation.tsx 68](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/Conversation.tsx#L68)), and a mail counts as older only beside another mail of the same dealer ([workflow.ts 110 to 120](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.ts#L110-L120)). The price window and Compare know only a written end date ([QuoteReview.tsx 135](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/QuoteReview.tsx#L135) and [Comparison.tsx 72 to 74](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/Comparison.tsx#L72-L74)).
- **Harm:** a price from October can win against one from today, and nothing beside it says so.
- **Against this finding:** it is documented that a date counts only “if specified” ([ARCHITECTURE.md 222 and 223](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/ARCHITECTURE.md#L222-L223)), and Overview reminds you: “Confirm when this price expires.” The opened message shows its date, and the app calls that date unverified, because the sender writes it. In a real purchase the reply is usually only days old.
- **Smallest fix:** show “Dated Oct 1, 2026” in the price window. Where no end date is known, show in Compare the day of the mail or of the entry. Do not invent an end date. Not tried.
- **Done when:** the buyer sees the age of an undated price before confirming it and in Compare.

**To repeat it:** with the second dealer from the set-up saved, add this mail file from the kit: `examples/mails/october.eml`. Then choose Review price and Add to Compare.

</details>

<details>
<summary><b>G59. While the price check is unreachable, the page “Saved offers” shows a price on hold without saying so</b></summary>

**Low** · observed defect · confidence high · part of the new inbox

- **Who:** a buyer who opens Overview or Compare while the app’s server is not running.
- **Expected:** a price on hold says so on every page that shows it.
- **Seen:** two prices are saved. West Mazda writes “Sorry, stock QT-17 sold this morning.”, and the inbox takes its price out. Then the server stops, and Overview is loaded again. It shows “Saved offers” with the names of the two dealers, and when you open West Mazda “Written out-the-door price | $30,500” and “Cash purchase · Expires Jan 8, 2027”, without a word about the new reply.
- **Cause:** the page gets the saved cars and never asks whether a reply holds the price ([App.tsx 366 and 367](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/App.tsx#L366-L367) and [SavedOffers.tsx 93 to 96](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/SavedOffers.tsx#L93-L96)).
- **Harm:** the buyer takes along a price for a car that is sold.
- **Against this finding:** the page ranks nothing and says on top “We cannot verify current prices. Showing the figures saved in this browser without rankings or recommendations.” The inbox still names the hold, and a retired car is marked “Archived”.
- **Smallest fix:** call `holdPrice(plan, id)` there too. It needs no server ([schema.ts 168 to 186](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/schema.ts#L168-L186)). Write beside the dealer “A newer reply is waiting. This price is on hold.” Not tried.
- **Done when:** with the server stopped, a price on hold is marked as such.

**To repeat it:** save and accept both offers from the set-up, add the reply `Sorry, stock QT-17 sold this morning.` to West Mazda, stop the backend, load Overview again, and open West Mazda.

</details>

<details>
<summary><b>G60. Three new notices disappear with a third offer, an open end date or one missing sentence</b></summary>

**Low** · observed defect · confidence high · new since `1298575`

- **Who:** a buyer with three offers, or a dealer who writes “good through Saturday”.
- **Expected:** the notice stays as long as its facts do.
- **Seen:** West Mazda at $30,500 with $1,770 tax and East Mazda at $30,660 with $2,250 tax give “Sales tax changes the order. Before the separately listed tax, West Mazda is $320 higher.” After a third offer at $30,563 the notice is gone, although East is still $320 cheaper before tax. In the inbox “$600 below West Mazda if the dealer confirms this amount for cash” disappears when the reply adds “Good through Saturday.” “$995 in required products is already included in this price” disappears with “Good through Friday.” instead of a date, and also when the reply does not say that no financing is required.
- **Cause:** only the first two offers are compared ([Overview.tsx 163](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/Overview.tsx#L163) and [attention.ts 46](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/attention.ts#L46)), and an open deadline is not on the list of allowed open points ([decision.ts 51 to 53](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/decision.ts#L51-L53) and [31 to 33](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/decision.ts#L31-L33)).
- **Harm:** a buyer who saw the notice yesterday believes today that its reason is gone.
- **Against this finding:** silence is the safe way to fail, and at `1298575` none of these notices existed. In Compare the tax notice comes back when you pick the two offers by hand.
- **Smallest fix:** compare the winner’s tax with every ranked offer and name the other dealer. Allow an open deadline in the lower-price line. Tried in a copy: both stay in Overview and in the inbox, and Compare still shows no tax notice with three offers. The notice about required products needs a change of its own ([Conversation.tsx 159](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/Conversation.tsx#L159)), which we did not try.
- **Tried repair in the kit:** [`gaps-and-short-answers`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/gaps-and-short-answers.diff)
- **Done when:** the tax notice stays with a third offer.

**To repeat it:** save West Mazda, East Mazda and a third dealer at $30,563, also with $1,770 tax, in My garage, with the tax on its own line each time. For the inbox, with West Mazda saved at $30,500, paste as East Mazda’s reply `Stock QT-22 is available. $29,900 out the door.`, then the same with `Good through Saturday.` For the products use the test quote with the selling price $27,325, the line `Required protection package $995` and without “No required add-ons.”: once with the date, once with `Good through Friday.` and once without the sentence on financing.

</details>

<details>
<summary><b>G61. The practice dealers leave out exactly the two answers that stop a real reply</b></summary>

**Low** · UX hypothesis · confidence high on what the replies contain, medium on what buyers learn from it · part of the new inbox

- **Who:** a buyer who starts with the practice week, as the page suggests.
- **Expected:** practice looks like what comes next.
- **Seen:** the first letter asks for the VIN and for special eligibility. None of the five practice replies gives either. With “The VIN is JM3KFBCM9V0123456.” added, the first of them is held as another car. With “No special eligibility required.” it “has conditions”. What you write makes no difference: after “No need to lower anything, $30,500 is fine.” the dealer goes down to $29,905. Practice has no Add reply step, although that is how every reply gets in without a mailbox.
- **Cause:** the replies are fixed ([practice.ts 28 to 46](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/practice.ts#L28-L46)).
- **Harm:** practice shows an inbox that works, and the first real reply does not.
- **Against this finding:** the page says that dealers and replies are made up, and an exercise should be short. The two refusals are faults of the reader (G3 and G4), not of practice. That buyers draw the wrong lesson is our guess.
- **Smallest fix:** let the practice dealers answer every question of the letter, together with the fix for those two. The existing practice test then guards the letter and the reader together.
- **Done when:** the first practice reply contains a VIN and “no special eligibility”, and is ready.

**To repeat it:** in a normal inbox add a dealer with stock HW402, record the request, and paste the first practice reply with one of the two sentences added.

</details>

<details>
<summary><b>G62. A photo can lose amounts, and the screen does not ask you to count them</b></summary>

**Low** · observed defect · confidence high · better than at `1298575`, but not gone

- **Who:** a buyer who photographs a paper worksheet.
- **Expected:** the screen tells you to count the amounts.
- **Seen:** from a drawn form, tilted by 3 degrees, the doc fee and the sales tax are missing from the text. The screen says “Check every digit and condition against the original.” and “Number 1 of 4”. On the 20 made-up photos of the last review 123 of 145 printed amounts were kept, 117 at `1298575`. Six of the 20 lost some.
- **Cause:** the note is a fixed sentence ([PhotoProof.tsx 66 to 67](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/PhotoProof.tsx#L66-L67)).
- **Harm:** small. The buyer corrects a sheet that lacks rows.
- **Against this finding:** the next step catches it. None of 20 scans became a price, as read or after confirming the terms. The guide says that a scan can miss amounts, and the pull request says so too.
- **Smallest fix:** “4 dollar amounts found. Count the amounts on the paper before you go on.” Dates, the model year, the ZIP and the stock number must not count.
- **Done when:** the sentence names the number of dollar amounts.

**To repeat it:** unpack `out-the-door-starter-kit.zip` from [the folder of the last review](https://github.com/mhealy/out-the-door-agent/tree/claude/fervent-lovelace-odhiy5/docs/review/2026-12) and add `quote_test/photos/photo-16.jpg` in Check a quote. Of its seven amounts only 9,200.00 is left.

</details>

<details>
<summary><b>G63. The restore window does not say that a newer reply, a stop or saved letters are left out</b></summary>

**Low** · observed defect · confidence high · part of the new inbox

- **Who:** a buyer who restores a backup without its messages, or one from a connected mailbox.
- **Expected:** the window names what this copy will not know.
- **Seen:** East was saved at $30,000 and then wrote $31,500, not reviewed yet. A copy without the mail shows East at $30,000 with “Needs review”. After one confirmation it wins, and nothing mentions $31,500. A dealer who asked for no more mail can be added again without a hint. For a connected inbox the window offers to include “drafts”, and the saved letters are gone.
- **Cause:** the window has a fixed text ([RestoreCopy.tsx 94 to 103](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/RestoreCopy.tsx#L94-L103)). Letters of a connected inbox are removed before it opens ([library.ts 149 to 155](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/library.ts#L149-L155)).
- **Harm:** an old price can be confirmed by a buyer who has forgotten the newer mail.
- **Against this finding:** leaving the mail out is your own choice and not the default. The old price never wins by itself. A restore with the mail is complete for an inbox filled by hand. For a connected one the window says “A connected backup opens as history only.”
- **Smallest fix:** when the mail is left out, name the dealers whose price had unchecked mail and those whose contact has ended. Take “drafts” out of the sentence for a connected backup. The texts were tried in a copy. They name the dealer and not the amount.
- **Tried repair in the kit:** [`listings-and-copies`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/listings-and-copies.diff)
- **Done when:** the window names East Mazda as a dealer with an unchecked message.

**To repeat it:** accept a price, add a higher one from the same dealer without reviewing it, back up the purchase, and restore it with the messages unticked.

</details>

<details>
<summary><b>G64. The file window shows no file names, and for a file it cannot read no type and no reason, so a Word quote is only “File 2 of 3”</b></summary>

**Low** · observed defect · confidence high · part of the new inbox

- **Who:** a buyer with several files in one mail.
- **Expected:** enough to find the same file in the mail program.
- **Seen:** a logo, a Word quote and a privacy notice give “3 attachments. … Check any other files in your mail app.” and “File 2 of 3” without a Read button, a name or a type. A PDF that needs a password says “Couldn’t read every PDF page.” A PDF or photo that the mail declares with a general type, `application/octet-stream` or `image/jpg`, gets no Read button either.
- **Cause:** types that cannot be read are dropped without a trace, and names are left out on purpose ([documents.ts 6 to 18](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/documents.ts#L6-L18)). The heading is only the number ([FileChecklist.tsx 42](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/FileChecklist.tsx#L42)).
- **Harm:** you have to guess which file is meant. A wrong guess and “No terms in file 2” leave the quote out.
- **Against this finding:** a name in a mail is written by the sender and proves nothing. The offer stays on hold until you confirm.
- **Smallest fix:** show type, size and a shortened name as plain text, for example “File 2 of 3 · Word document · 24 KB”. Say when a PDF needs a password. For the general types look at the first bytes of the file. Only the last part was tried in a copy: PDF, JPEG and PNG get their button, a program file does not.
- **Tried repair in the kit:** [`screens-and-stored-data`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/screens-and-stored-data.diff) (the file type)
- **Done when:** each file can be told apart.

**To repeat it:** save a mail with a picture, a Word file and a PDF, in this order, as `.eml`. Add it with Add reply, choose Review attachments and then No terms in file 1.

</details>

<details>
<summary><b>G65. Every automatic answer that comes in between cancels the next approval, which costs five clicks</b></summary>

**Low** · UX hypothesis · confidence high on the mechanism, low on how often · part of the new inbox

- **Who:** a buyer who sends the first letter to ten dealers in a row.
- **Expected:** mail from one dealer does not cancel a letter to another.
- **Seen:** without automatic answers ten letters take 31 clicks. With an answer four seconds after each letter it was 66 clicks and 7 of 17 approvals refused, and with immediate answers 76 clicks. Exactly ten letters went out each time.
- **Cause:** an approval is refused as soon as the mailbox has anything new, whoever wrote ([shopping.py 271 to 276](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/shopping.py#L271-L276)), and the list of drafts closes ([DraftReview.tsx 24 to 34](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/DraftReview.tsx#L24-L34)).
- **Harm:** more clicks. Nothing is lost.
- **Against this finding:** it is documented and it is the safe side, because the new mail could come from this very dealer ([line 157](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L157)). The timing is our assumption.
- **Smallest fix:** read new mail at “Check before sending”, and stay on the draft unless the new mail is from this dealer. Keep the check at the approval. Tried in a copy: it helps when the answer arrives before you press Check before sending, and gains almost nothing when it arrives while the last window is open. Depending on the pace, ten dealers took 36 instead of 66 clicks, or 66 instead of 71. One browser journey expects today’s behavior.
- **Tried repair in the kit:** [`check-before-sending`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/check-before-sending.diff)
- **Done when:** an automatic answer from West does not cancel the letter to East.

**To repeat it:** start `examples/mail_bench.py` from the kit, type `auto`, and approve the letters to several dealers one after another.

</details>

<details>
<summary><b>G66. Without Docker, a computer name with a dot goes to the mail provider with every letter</b></summary>

**Low** · observed defect · confidence high · part of the new inbox

- **Who:** an owner whose computer name contains a dot, for example a Mac (we think) or a company laptop.
- **Expected:** nothing about the computer leaves it.
- **Seen:** with the name `owners-macbook-pro.local` the mail server receives `ehlo owners-macbook-pro.local`. With a name without a dot it receives `[127.0.0.1]`. The name is not in the letter itself.
- **Cause:** Python’s mail library uses the full name when none is given ([shopping_mailbox.py 254 to 259](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/providers/shopping_mailbox.py#L254-L259)).
- **Harm:** small. By the mail standard a provider should write this name into a header that the dealer receives. We did not see that with a real provider.
- **Against this finding:** the provider knows the owner anyway, and may replace the name.
- **Smallest fix:** pass `local_hostname="[127.0.0.1]"`. Tried in a copy.
- **Tried repair in the kit:** [`mailbox`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/mailbox.diff)
- **Done when:** the mail server gets the same greeting on every computer.

**To repeat it:** on Linux as root, in the backend’s environment: `unshare --uts sh -c "hostname owners-macbook-pro.local; python -c 'import smtplib; print(smtplib.SMTP().local_hostname)'"`

</details>

<details>
<summary><b>G67. On some Python builds, erase leaves fingerprints of your address and the dealers’ in the database file</b></summary>

**Low** · observed defect · confidence high · part of the new inbox

- **Who:** an owner who ends a pairing and erases it.
- **Expected:** what was erased is gone from the file.
- **Seen:** Python 3.13.18 with SQLite 3.55.0 does not overwrite deleted rows. After one letter, stop and erase, seven copies of the SHA-256 fingerprint of the shopping address, two of the dealer’s and one of the purchase number were still in the file. With Ubuntu’s Python nothing was left. The address itself was never in the file.
- **Cause:** deleted rows are overwritten only if SQLite was built that way, and the app does not ask for it ([persistence/shopping.py 113 to 122](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/persistence/shopping.py#L113-L122) and [db.py 10 to 12](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/persistence/db.py#L10-L12)).
- **Harm:** small. Who knows the address can check it against the fingerprint.
- **Against this finding:** the guide promises that the records are deleted, not that the disk is wiped, and it warns about backups. Who can read this file can read more on that computer.
- **Smallest fix:** switch on `PRAGMA secure_delete=ON` for every connection. Inside the erase alone it is not enough when two purchases have used the same file. Tried on such a build: nothing is left. A file that the old code has written to keeps one fingerprint of the address and one purchase number until you run `VACUUM` once.
- **Tried repair in the kit:** [`mailbox`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/mailbox.diff)
- **Done when:** after the erase the file holds no fingerprint on any build.

**To repeat it:** check `PRAGMA secure_delete` of your Python. If it is 0, pair, send one letter, stop, erase, and search the database file for the SHA-256 of the address.

</details>

<details>
<summary><b>G68. A mail padded with blanks keeps the server busy for seconds</b></summary>

**Low** · observed defect · confidence high · the same at `1298575`

- **Who:** a buyer whose dealer sends a printout with lines padded to a fixed width.
- **Expected:** 700 characters are read at once.
- **Seen:** the test quote with an empty line after the total and every line padded to 80 columns, the empty one too, takes about 3 seconds instead of 0.02. An unrelated request waited just as long. Six totals with 165 blanks each took 26 seconds. The price was right each time.
- **Cause:** several groups of blanks stand next to each other in one pattern, so every way to split them is tried ([quote_labels.py 24 to 25](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_labels.py#L24-L25)). A currency rule has the same weakness with long numbers ([quote_scope.py 61](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/quote_scope.py#L61)), and a new one runs in the browser ([fileSections.ts 31 to 33](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/fileSections.ts#L31-L33)).
- **Harm:** the app stands still for one user.
- **Against this finding:** a mail with nothing but HTML is not affected. The app is for one person. It was the same at `1298575`.
- **Smallest fix:** make the groups possessive (`\s*+`, Python 3.11 and later) and limit the number. Tried in a copy: 0.00 to 0.02 seconds at every width. The pattern in the browser was not changed.
- **Tried repair in the kit:** [`mailbox`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/mailbox.diff)
- **Done when:** the padded quote is read in under 0.1 seconds.

**To repeat it:** put an empty line after the total of the test quote, pad every line with blanks to 80 columns, the empty one too, and add it.

</details>

<details>
<summary><b>G69. Financing starts with your private budget in the field “Out-the-door price” and prints it under that name</b></summary>

**Low** · observed defect · confidence high · the same at `1298575`. With the inbox it also happens while a reply is open

- **Who:** a buyer who sets a budget and opens Financing.
- **Expected:** the field is empty until there is a price.
- **Seen:** with a budget of $33,017 and no quote the field holds 33017. The word budget is neither on the screen nor on the paper, which says “Out-the-door price $33,017” and “$646.02 / mo”. With a reviewed $30,500 it starts at 33017 again as long as any dealer’s reply is waiting.
- **Cause:** the loan starts with the budget as its price ([Financing.tsx 131](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/Financing.tsx#L131)), and no quote is preselected while any reply is open ([126](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/Financing.tsx#L126)).
- **Harm:** you can take your own limit for a price, or hand over a sheet that shows the limit.
- **Against this finding:** the architecture document says that finance exports “are for the buyer and can contain budget and loan information” ([lines 162 to 163](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/ARCHITECTURE.md#L162-L163)), you typed the number, and you can change it.
- **Smallest fix:** start with an empty field at lines 131 and 208. The page already has the text “Enter an out-the-door price to start.” Skip only the offers with an open reply, not all of them. The first part was tried in a copy.
- **Tried repair in the kit:** [`screens-and-stored-data`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/screens-and-stored-data.diff)
- **Done when:** no budget appears under “Out-the-door price”.

**To repeat it:** New purchase with the budget 33017, then open Financing.

</details>

<details>
<summary><b>G70. In the loan form “Add payment group” puts the cursor in the first row, so typing 1 turns 59 into 591</b></summary>

**Low** · observed defect · confidence high · the same at `1298575`

- **Who:** a buyer who enters a loan with a different last payment, and the maintainer.
- **Expected:** the cursor is in the new row.
- **Seen:** 591 in 10 of 10 tries, with mouse and keyboard, on desktop and phone size. It also makes the project’s own browser tests fail now and then: two in our full run, and [contract.spec.ts 231](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/e2e/contract.spec.ts#L231) in 3 of 40 repeats.
- **Cause:** the search for the new field starts at the whole page and not at the list ([DisclosureForm.tsx 50 to 53](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/DisclosureForm.tsx#L50-L53)).
- **Harm:** you have to find and repair a number that was right. For the maintainer a check turns red by chance.
- **Against this finding:** the form notices the slip in every case we tried. It was F29 last time, and #77 is open.
- **Smallest fix:** begin the selector in line 52 with `:scope > `. Tried in a copy: the cursor was right in 40 of 40 tries, and the failing test passed 40 of 40 times.
- **Tried repair in the kit:** [`first-pull-request`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/first-pull-request.diff), [`screens-and-stored-data`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/screens-and-stored-data.diff)
- **Done when:** the test at line 231 passes 40 times in a row.

**To repeat it:** open `/financing/contract`, Start blank, type 59 in the first field Count, press Add payment group and type 1.

</details>

<details>
<summary><b>G71. Ten small things on the screen, on paper and in files</b></summary>

**Low** · observed defect · confidence high that they happen · see the table

- **Who:** see the table.
- **Expected:** see the table.
- **Seen:** each of these was repeated in the browser, and a repair for all but two was tried in a copy. Together with the repairs for G46, G53, G64 (the file type), G69 and G70 they add about 70 lines.
- **Cause:** the inbox was added beside older parts that were not told about it, and small gaps inside the new screens.
- **Harm:** each is a nuisance. None makes a price wrong.
- **Against this finding:** each is small, and most have a way round on the same screen.
- **Smallest fix:** as in the table.
- **Tried repair in the kit:** [`screens-and-stored-data`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31/patches/screens-and-stored-data.diff)
- **Done when:** each row is gone.

| What happens | Where | Repair |
| --- | --- | --- |
| After **Stop seller** while you wait for an answer, the list still says “Waiting for reply” and the card “Waiting for the dealer”. Nothing says that the stop worked. New. | [attention.ts 94](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/attention.ts#L94), [Conversation.tsx 374 to 387](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/Conversation.tsx#L374-L387) | Say “Contact ended”. Tried. |
| **Ctrl+P while one offer is open** prints the page behind it with every dealer and price. The budget is no longer on it, thanks to #86. | [pages.css 224](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/pages.css#L224) | While a window is open, print one line that says how to print. Tried. |
| **At 1280 pixels** the name in the header breaks into “OutTheDoo” and “r”. New. | [base.css 136 to 147](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/base.css#L136-L147) | Hide the menu icons from 1300 pixels down and keep the name on one line from 641 pixels up. Tried at every width from 320 to 1500. |
| **After Record sent, Add to Compare, No change to the offer, Pause outreach, Resume outreach, Confirm stop and End all outreach** the keyboard focus is on no element. Save contact, Confirm stop and End all outreach announce nothing. In Chromium the next Tab continues where the button was. New. | [ui.tsx 86 to 90](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/ui.tsx#L86-L90), [Board.tsx 305 to 309](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/Board.tsx#L305-L309) | Focus the dealer’s heading, and keep one status region on the page. The first half was tried for the actions that close a window. After Pause outreach and Resume outreach the focus is still on no element. |
| **Copy message** copies only the text of a letter, not the address or the subject. Only the file from “Download draft” beside it holds all three. New. | [Composer.tsx 147 to 190](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/Composer.tsx#L147-L190) | Add “Open in mail app” and two small copy buttons. Tried. |
| **At 5 pm in Phoenix**, when the UTC day changes, an open letter can no longer be saved, and closing it as told loses the edits, after the question “Discard your unsaved edits?”. New. | [Composer.tsx 74 to 101](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/Composer.tsx#L74-L101) | Keep Save draft working. Tried. |
| **“You can connect a dedicated mailbox later”** is not true once a letter from another address is recorded. New. | [ShoppingInbox.tsx 113](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/ShoppingInbox.tsx#L113), [addresses.ts 11 to 16](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/addresses.ts#L11-L16) | “To connect a mailbox later, enter that mailbox’s address now.” |
| **The header has two inboxes.** The link shows the word “Inbox” and is read aloud as “Shopping inbox”. The older icon beside it has no word and is read aloud as “Inbox”. It forgets its messages on reload, as its window says. Apart from the link, the home page does not mention the shopping inbox. New. | [App.tsx 299 to 311](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/App.tsx#L299-L311) | Rename the older one “Import a message”. |
| **In the exported CSV** the column “Change vs. listing” is text, `'-500`, when the written total is $500 below the listed price, and drops out of sums. The same at `1298575`. | [worksheet.ts 39 to 46](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/worksheet.ts#L39-L46) | No apostrophe before a plain negative number. The protection against formulas stays. Tried. |
| **A restored copy without a dealer and without your budget** can still hold both in its saved loan estimates. The same at `1298575`. | [privacy.ts 73 to 99](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/privacy.ts#L73-L99) | Drop that dealer’s estimates and ask about the others. Tried. |

**To repeat it:** `node ../docs/review/2026-12-31/examples/run.cjs small-things`, from the root of the repository, repeats four of them. The others: do what the first column says.

</details>

<details>
<summary><b>G72. Nine sentences in two guides, the README, Help and two dialogs say something the app does not do, or leave out what a buyer needs</b></summary>

**Low** · observed defect · confidence high · mostly new

- **Who:** buyers and later contributors who rely on the text.
- **Expected:** the text matches the screen.
- **Seen:** we compared the new claims in the documents with the app, except those about running Docker, a real mail provider and the paid reading. Most of them hold, also the unfavourable ones. The table below has the exceptions. The first two matter most.
- **Cause:** see the table.
- **Harm:** small. Each screen has a hint that limits the damage.
- **Against this finding:** only the first two rows are plain errors. Most of the others leave something out, and one could call that a matter of taste.
- **Smallest fix:** change the sentences as in the table.
- **Done when:** each sentence matches what the app does.

| Where | What it says | What happens | Proposed text |
| --- | --- | --- | --- |
| [SHOPPING_INBOX.md 38](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L38) | The app can offer the email version that contains “every line of the other one plus more text”. | Only when the extra text stands at the end. A line on top, such as “View this email in your browser”, gives a hold without the button “Check complete text”. | “… when it repeats the other completely and only adds text at the end … In any other case compare both yourself. If they agree, choose **Add reply** and paste the complete current text.” |
| [README 68 to 69](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/README.md#L68-L69) | “A later manual date cannot extend a written deadline.” | It can for the README’s own example, “Through Friday at 5”. With June 30, 2027 typed in, the price is ready until June 30. The same at `1298575`. | “A date you enter cannot extend a full written date such as January 8, 2027. For “Friday at 5” or “1/8” the app uses the date you enter, so get it from the dealer first.” |
| [HelpDialog.tsx 28](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/HelpDialog.tsx#L28) and [README 246](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/README.md#L246) | Help: “For your own quotes, only confirming ‘Send text to OpenAI’ shares the displayed text”, and of messages only that sharing them “requires a separate choice”. The README’s table lists only that button for your own texts. | The inbox has a second paid button, “Share this text with OpenAI”. Only the inbox guide names it. | Name both. |
| [RestoreCopy.tsx 98 to 99](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/RestoreCopy.tsx#L98-L99) in the offline edition | “Include shopping inbox addresses, drafts and messages. Connected mail stays offline.” | The messages stay in the file, but this edition has no page to read them. It says “Check the latest dealer reply” and shows no reply. | “Messages stay in the copy, but this edition has no page to read them. Open the backup in the server edition for that.” |
| [SHOPPING_INBOX.md 159](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L159) | Three messages per dealer, explained only for sending through the app. | Letters that you send yourself and record count too. | “Messages you record with **I sent it myself** count too. Keep one for the final ask.” |
| [Board.tsx 368 to 375](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/Board.tsx#L368-L375) | “Stop contacting this seller?” | It is permanent. The dialog for ending all outreach says so and so does the guide ([line 168](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L168)), this dialog does not. | “You can’t undo this for this dealer. To take a break from all dealers, use Pause outreach.” |
| [ARCHITECTURE.md 118 to 122](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/ARCHITECTURE.md#L118-L122) and [482 to 483](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/ARCHITECTURE.md#L482-L483) | Backup formats end at version 9. | A purchase with an inbox is saved as version 10. | “A purchase with a shopping inbox uses v10.” |
| [SHOPPING_INBOX.md 128](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L128) | “Connect mailbox → Set up a private mailbox” | The button exists only after an inbox was started. The guide describes that at line 17 and, for the mailbox, at line 142, but does not say here that it is needed. | “After you have started the inbox, choose …” |
| [README 225](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/README.md#L225) | “The reader recognizes common US dealer wording.” | #83 itself reports that the first read matched the printed and the calculated total in 3 of 83, 0 of 42 and 22 of 82 cases. The README and the guides do not say so. | Give the three counts there, with the sentence that follows in #83: “No incorrect pairs among these results.” |

**To repeat it:** row 2: Check a quote, the test quote with “Through Friday at 5.” in place of “Valid through January 8, 2027.”, Check quote, then type June 30, 2027 under Confirmed last day and press Use confirmed date.

</details>


### Strategic findings

<details>
<summary><b>G73. AGENTS.md gives the reading of dealer text to a language model. Word rules now do it, and no document names this as a deviation</b></summary>

**Strategic** · strategic opinion · confidence high on the facts · got worse since `1298575`

- **Who:** the maintainer and every later contributor.
- **Expected:** the guide and the code agree, or the difference is written down as a decision.
- **Seen:** the guide says “Use LLMs for semantic interpretation: natural-language requirements, dealer quote extraction, conditional-language interpretation” ([AGENTS.md 34 to 36](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/AGENTS.md#L34-L36)). The README says “Local rules, no model calls” ([README.md 245](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/README.md#L245)). By our sorting, about half of the 1,428 lines that were added to the rule files (`quote_*.py`, `buyer.py` and `evidence_validation.py` in `backend/app/services`) since `1298575` find amounts or decide what a phrase means, and one line in seven is arithmetic. In the browser ten more lists with 208 alternatives decide whether a dealer asks to stop, has sold the car or wants personal details. The architecture document ([lines 185 to 192](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/ARCHITECTURE.md#L185-L192)) and the inbox guide ([line 174](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L174)) describe a rule-based reader with a model only on request, and #74 and #75 rule out model calls for their own work. In the documents, 22 pull requests and 21 issues we found no sentence that names this as a deviation from AGENTS.md or gives the reason.
- **Cause:** the rules came one example at a time.
- **Harm:** the guide does not tell a contributor when to stop adding words.
- **Against this finding:** the reasons for rules are good: dealer mail is private, the app works without a key or a bill, the offline file cannot call a model, and a dealer’s text cannot talk a rule into anything. In the last small paid check the one quote failed, for an unknown reason ([EVALS.md 93 to 98](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/EVALS.md#L93-L98)). The full paid run in August had read 14 of 15 ([277 to 290](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/EVALS.md#L277-L290)). It may be decided in `ENGINEERING_SPEC.md`, which is not in the repository.
- **Smallest fix:** decide it in one paragraph of AGENTS.md. A proposal: “Local rules read dealer text by default, because that is private, free and works without a key. Rules find amounts and check sums. A rule that guesses what a sentence means shows the sentence and asks the buyer. It does not decide alone. A language model may fill in the form on request and meets the same questions.”
- **Done when:** the paragraph is there, or the code follows the old one.

**To repeat it:** `git grep -n -i deviat -- '*.md'` finds the duty to report deviations and no deviation.

</details>

<details>
<summary><b>G74. By hand the inbox takes more clicks than My garage, so its value has to come from keeping order, and nobody has measured that</b></summary>

**Strategic** · strategic opinion · confidence high on the counts, unknown for minutes · part of the new inbox

- **Who:** a buyer with three dealers.
- **Expected:** you know which job the inbox does better.
- **Seen:** every click, tick, filled field and paste counts as one step, and every reply is worded so that the app reads it at once. For three dealers with one follow-up: My garage 29, the inbox by hand 54, with a connected mailbox 45. For eight dealers with three follow-ups: 76, 127 and 90. 16 of the 54 steps copy the three first letters and the follow-up and record them, which My garage does not do. Replies in the form that Gmail or Outlook sends (`gmail.eml` and `outlook.eml` in the kit) make the connected way 69, because each of the four has to be pasted again (G1). Those from an iPhone take at least as many (G2).
- **Cause:** each letter by hand takes four steps ([Composer.tsx 112 to 211](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/Composer.tsx#L112-L211)), and each pasted answer three before anything is checked ([Contacts.tsx 83 to 126](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/Contacts.tsx#L83-L126)).
- **Harm:** none for the buyer. It is a risk for the plan: about 14,000 of the 20,000 new lines, tests included, rest on a benefit that nobody has seen.
- **Against this finding:** #72 says the same and warns that steps “cannot establish time savings”. The inbox does more: it keeps the letters, takes a price out when new mail arrives, and sends only what was approved. The count leaves out the mail program, reading and typing.
- **Smallest fix:** say in the guide that by hand the inbox is for keeping track. Let one action record several letters that were sent by hand (7 instead of 13 steps for three). Then measure minutes with people, as #72 plans, after ordinary replies get through.
- **Done when:** #72 holds times from real people.

**To repeat it:** for three dealers, check each reply with Check a quote in My garage and save it. Then do the same in the inbox with Add several dealers, and count every click, tick, filled field and paste, from the open page to the click on Compare, the browser’s questions included. One of the three first writes only a price plus tax and fees, so it needs a follow-up.

</details>

---
_Generated by [Claude Code](https://claude.ai/code)_
