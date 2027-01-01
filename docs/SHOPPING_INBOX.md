# Shopping inbox

Use **Inbox** in the navigation bar of the server edition. The shopping inbox keeps one set of dealer conversations with a purchase. The tray icon in the toolbar opens [temporary email and assistant imports](ASSISTANT.md). The offline HTML edition can keep saved messages in a backup. Open the backup in the server edition to read them.

**Check every quote and draft against the original.** In [a replay with fictional replies](https://github.com/mhealy/out-the-door-agent/issues/88#issuecomment-8260943075), a price excluding registration ranked ahead of a complete offer. A dealer’s note inside a quoted letter or on a PDF can also be missed. Confirm availability, car, full cash price and deadline before a visit. No real mailbox or buyer study was used for these checks.

## Try it without a mailbox

1. [Start the server edition](../README.md#start-with-docker). Open [the local inbox](http://localhost:5173/inbox) and choose **Try a shopping week**.
2. Review Hawthorn’s request. **Simulate send** reveals a fictional reply. Check that stock HW402 and the VIN describe the same car in **Review price**. Verify the figures, ZIP, dates and the dealer’s answer about eligibility before adding the price to Compare.
3. Repeat with Lakeview. Its cheaper figure requires dealer financing. Review the follow-up for a cash price, simulate it, then check the new quote.
4. Eastline’s stock has sold. Read its reply and retire the offer. This archives the listing and stops contact.
5. Revisit Hawthorn and review a final ask. Compare the revised prices. The gap between the two reviewed cash totals is $85.

Only the messages and contacts are scripted. The regular rule-based reader, price checks, approval screens and saved purchase are used. Practice needs no OpenAI key and cannot be connected to a mail server. Nothing is submitted to a dealer.

## Shop with saved messages

Choose a purchase or create one in the inbox. Enter a shopping address you own and the registration ZIP. If you plan to connect a dedicated mailbox, use that address now. You can’t change it after recording a request or receiving a reply. Before adding a dealer, verify its address independently. Use one car and one dealer address per conversation. A dealer reply cannot change the destination.

Starting an inbox changes which prices can enter this purchase’s comparison. An offer needs the original dealer text, including charges and conditions. This also applies to earlier garage quotes, stopped inboxes and purchases restored with their inbox. A reviewed amount alone can stay on the worksheet but cannot supply a ranked price or a loan comparison.

Use **Add dealer text** next to the dealer and car. Your saved figures stay in the editor. Paste the quote, scan a photo or import a PDF. Check the figures against that text and review the conditions again before saving. Sending a draft stays separate. A standalone purchase without an inbox still accepts figures that you checked against a quote yourself. When you leave the inbox out of a backup restore, figures without their text need a fresh review in that copy.

If this car already has a written quote from the garage, the inbox leaves it out of the first-request queue. **Reviewed in garage** shows a current price. **Review price update request** starts a new conversation using your verified contact, stock number and ZIP. The suggested message leaves out your budget and the earlier total. A saved draft keeps your own wording. An incoming reply can put the earlier price on hold.

- **Add several dealers** lets you enter just the email for saved cars that already have a stock number or VIN. Leave an address blank to skip that car. For new listings, paste one row per car using tabs or `|` between dealer, stock number or VIN, email and vehicle. For example, `West Auto | W832 | sales@west.example | 2027 Cove`. You can leave the vehicle column off and enter a shared vehicle instead. Omit headings. Choose **Check contacts**, verify every match and save together. If one row fails, the list stays editable and nothing is saved. Once a dealer is on the board, open **Add dealer** for the same option. Each draft still needs individual review.
- To fix a typo, choose **Edit** beside an unused address. You can correct the shopping account before pairing or adding messages. For a dealer, verify the address on the dealer’s own site before the first contact. A reply, related held mail, a stop, or choosing **Check before sending** locks the contact even if you cancel a preview. With a connected inbox, unlock first. Read saved drafts again and replace any files you downloaded with the old address.
- **Review request** lets you edit the subject and text. **Save draft** keeps it locally. **Set aside** skips it. A saved draft does not authorize delivery.
- New mail or a change to the evidence can invalidate a draft. **Earlier draft · reference only** keeps the last subject and text on this dealer’s conversation. It stays out of new proposals and price summaries. Use **Delete earlier draft** to remove it. Saving, recording or submitting another message clears this copy. Stopping outreach, an explicit email opt-out, retiring the offer or restoring a connected backup also clears it. Existing private backup files can still contain the earlier text.
- With two or more requests or clarification drafts ready, choose **Review drafts** from the dealer list. Check one dealer at a time. Open **Read the reply behind this draft** to see the source and any checked attachment text. Each submission still needs a separate review and approval. Closing the review leaves the remaining dealers untouched.
- After an answer, the app checks whether it already has that exact question on record for this dealer. It ignores subject changes, spacing and letter case. A repeated message drops out of the draft queue. Review the revised total in Compare, or choose **Write a new question** for a blank message with the earlier text available for reference. A refused attempt or one you verified was never sent can be prepared again. An uncertain result still needs a receipt check.
- **Download draft** creates an addressed, unsent `.eml`. Mail apps vary in their support for unsent files. Check the account and recipient in your mail app or copy the text. Use **I sent it myself** only for a message you already sent.
- **Add reply** accepts a complete pasted reply or saved emails for multiple dealers. Include the conditions in the subject when pasting. Files are matched to saved contacts. The sender header is unverified.
- **Confirm cash terms** means the figures balance and the remaining question is about eligibility. Review the short follow-up or use **I confirmed cash terms** only if the dealer has already confirmed that you can pay this price without a trade, dealer financing or a special program. Check the original and approve the price separately before comparing it.
- When the reply looks like a breakdown but the app missed figures, check **Correct figures** before sending another request. The app can ask which charges are mandatory or which total applies without repeating an unverified amount. A single total still needs a breakdown.
- **Check repeated charges** flags a possible duplicate or a combined cost with a separate breakdown. Use **Correct figures** to remove a repeated copy only after checking the original. Both copies stay in the message. Two distinct fees can cost the same. If the dealer may charge both, ask for a new itemized quote.
- **Check the subtotal** means the other rows don’t explain a labeled summary. For example, a $28,730 total before tax plus $1,770 in tax can support a $30,500 final price if the individual charges also add up. Check the original for missed rows or ask for an itemized update. A separate note that you owe more tax at pickup still needs an answer.
- If the dealer lists several discounts between the sticker and selling prices, the app checks whether they explain that selling price together. A separate reduction below the selling price needs its own wording. If a discount no longer applies, check which reductions you can use and ask for a fresh cash total.
- **Check what was offered** can mean a dealer turned down a price or repeated an amount from your message. Read the actual reply before relying on it. The app checks the last recorded message or an open garage counteroffer for this car. It can miss unfamiliar wording or an offer you made elsewhere. Even a direct “We can do that” needs an itemized written price before it can enter Compare.
- **This looks like an update** asks you to check an acknowledgment or appointment. If the dealer only confirmed receipt, wait for an answer. Common US street and phone lines can be part of a signature. A single `Auto-Submitted: auto-replied` header is a hint from the sender. Always check the original for changed terms. This message can still stop outreach, hold a previous price and invalidate an outstanding approval. No automatic response is sent.
- **Review held mail** shows unrecognized senders, changed reply addresses and conflicts. Choose **Next held message** to inspect another without dismissing this one. If an address, request or exact stock reference points to just one car, you may see **File for review**. First verify the sender independently using a known dealer phone number or site. Filing preserves the original email and puts any earlier price on hold. Future drafts still use your original saved contact. A different sender must be checked each time.
- If filing is unavailable, review the original mailbox. If a verified reply changes a price, paste the corrected terms into the right conversation **before** keeping the held copy aside. The app does not open links or render HTML mail.
- **Check the original email** means the shopping inbox detected crossed-out text or a picture that could change the price. Neither the picture nor the strike marks appear in the saved text. Check the full message in your mailbox and get one complete current quote in plain text. Add that as a new reply and check both messages before using the new price. Even a signature logo can trigger this caution. The reader recognizes common strike tags, inline styles, line-through rules in embedded stylesheets, image descriptions, some background images and inline drawings. It can’t tell which styles were applied or recover marks lost in an earlier import. A blank 1 × 1 pixel with no styling cues can pass.
- In **My Garage → Inbox**, **For reference only** keeps either version of a saved email available to read in this tab. Get a complete written reply before using a marked-up price. A bare image with no label, sizing or style can be a logo or a price. In this case the local checker lets you look at the figures, but a saved offer needs your confirmation that you read the original picture and included its terms. The shopping inbox holds either kind of picture.
- **Confirm the car** means the reference appears only in the email subject. A reply can repeat it for a different car. For a message from the saved contact, an exact vehicle description or a direct reply to the recorded request can let you check the original and confirm this one price. A pasted subject cannot do this. An earlier date can mean you logged a manually sent letter later. Check the dates as well as the car. A subject alone cannot replace an offer with an older or undated price.
- **Review price** can show both a stock number and a full VIN. Check both against the dealer’s listing and the original worksheet before adding the price. The stock is local to that dealer. A valid U.S. VIN check digit does not prove the VIN belongs to the car. If the numbers or model disagree, ask for a corrected worksheet. Your saved reference stays the same. A later change naming either number can pause a price, even if the latest quote omits one of them and the earlier pair is still in this car’s reviewed history.
- If a saved contact mentions a different car in this purchase, check both offers. A pending reply with the other car’s stock number or VIN can hold both prices and drafts. On the affected car, choose **Review update for** its stock number. You can do this even if the sender’s offer has been retired or the affected car has no contact. Check the sender, original words and saved price. If the terms changed, update the correct offer first. **Reopen update for** puts that car back on hold. A decision about one car cannot clear an outstanding update for another.
- A pending revision holds the prior quote out of the ranking. An exact stock code like QT-17 in a subject or reply can be enough, even without the word “stock”. QT-170 is a different code. A verified conversation or a single stock and VIN pair on a reviewed worksheet can also prompt a check. These clues never authorize filing or a new recipient. Unreadable messages and unfinished mail checks can affect any dealer. Check the original mailbox and finish all batches before comparing.
- Choose **Review before setting aside** to read the reply and see which cars it affects. On a first reply, **Set reply aside** keeps the message without adding a price to Compare. On a revision, check both totals when available. Only keep a saved offer if you verified that the price, eligibility, vehicle and availability still apply. If a reply also affects another car, the button naming only the current stock number leaves the other price on hold. Choose **Review the last reply again** to reopen the latest decision. **Review price** can apply a checked revision. Earlier terms remain in quote history. A financing condition, unexplained gap or missing itemization can lead to a question instead.
- **Check saved price** means the inbox can’t match an approval to the complete written terms. The earlier figure stays on file. It can’t win, start a loan estimate or appear as a current deal on a visit sheet. Check the original email and use **Add reply** to paste all current terms, including the subject and every file. An exact manual paste can start a new review of the conflicting reply. It never approves the price. A restored connected inbox needs a fresh backup from the original browser.
- **Check the latest reply** previews the dealer’s answer above or below a copy of your recorded request. Common phone, webmail, Outlook and web form headers can be recognized. Every word and figure of the request must match, allowing for wrapping. A nested dealer message must match the saved reply that your follow-up answered. Check **Read the original reply** for continuing conditions. A long request pasted without quote marks must match the entire first letter on separate lines. An answer below the request needs a clear attribution and quoted lines. **Check only the top reply** or **Check only the bottom reply** keeps the subject and any checked attachment text. Choose **Check the whole email** to go back. A price still needs a separate review. The full message stays in this conversation after you save a price.
- **Check inline answers** is available for some plain-text replies to your first request. The sender, reply headers and every quoted line must match the recorded conversation. The app shows the email subject and the dealer’s answers, including text before and after the quoted lines. If the dealer filled in the nine fields of a matching blank form, you’ll also see the original field labels. Read the original for conditions. Check the stock number and VIN against the car, then review the price separately. A pasted reply, an attachment, a second email version or an incomplete set of fields can prevent this shortcut.
- **Check both versions** shows the plain text and HTML as text. For an ordinary email, the app can offer the longer version if it adds only complete lines to the end. Some mail programs mark a bold price with asterisks, add bullets to a list of charges or spell out a link in a signature. When the original HTML accounts for these differences, check both copies. The app keeps the full plain text and never opens a link. For recognized quoted history, both copies must agree on the current reply and match the same recorded conversation. The app may ask you to check different line wrapping. Phone replies with joined emoji or an invisible marker at the start of a quoted line can reach this step.
- **Request a current quote** means a price or term may come from the buyer, an older offer or another car. Check the highlighted words and the original. Ask the dealer for one current itemized quote. After it arrives, review both replies before using the new terms. Setting the reply aside can return a saved price to Compare. Only do that if the saved offer still applies.
- **Check the quoted text** means some of the history could not be verified. A changed word, a line added inside the quotation marks, a different address or even an added signature can stop a price. This can also put an older approved price back on hold. Check the original, then add a complete new reply identifying the vehicle, price and conditions. Keep the earlier replies for reference. Quotation marks alone cannot authorize dropping a line.
- When a price has no recorded end date, **Review price** and **Compare** show the date on the message with the figures. An email date is supplied by the sender. **Added** and **Saved** are dates from your own records, so the dealer’s date is unknown. A separate answer confirming the worksheet leaves the original date in place. The day count follows the UTC calendar. A price does not expire on age alone. Check that the dealer still honors the total and ask for a deadline.
- When several replies arrive before you respond, choose **Check replies** and read the latest and earlier messages together. Verify their order, conditions and any attachments. Only choose **Use latest reply** if it includes all the terms that still apply. The price stays on hold. Setting the latest aside will surface any earlier outstanding reply. If you already followed up on a message, you can still see it during price review. Only applying a checked quote or retiring an offer replaces outstanding replies.
- Choose **Show written rows** when a dealer sends an itemized column. This separate calculation compares the printed total with the sum of the written rows, in cents. When a list price, discounts and separate selling price are all explicit, the app can verify the discount calculation before using the selling price. It checks a labeled running subtotal separately. A wrapped amount can show a range of line numbers. A fee on its own line can hold an offer even when the rest of the worksheet adds up. Neither the subtotal nor an already applied discount is counted twice. A discrepancy can include optional items or estimates. Even a perfect match cannot establish cash terms. The check skips ambiguous layouts, payment or deposit schedules and unclear credits.
- Choose **Correct figures** for a recognized car or **Edit figures** while reviewing its price. You can add a missed charge from its original row, then select its type. With no full table, **Unclassified amounts** can still show an isolated item from an exact line the price check flagged. Check that it belongs to the offer. The amount starts as an unclear charge. Repeated labels, payment terms and other ambiguous items can require manual entry. Confirm each entry against the dealer’s words. A generic “total” may exclude mandatory costs. On a balanced sheet you may be able to confirm the exact printed price or total without typing it. First verify what that amount covers with the dealer. Choose **Check my figures** and review the result before adding it to Compare. Unsaved corrections stay in the open dialog. The original reply and your saved quote remain unchanged until you approve the price.
- When you type a selling price or out-the-door total, check the words attached to that number. For example, “Your trade is worth $28,320” cannot verify a $28,320 selling price. “VIN number” followed by 225 cannot verify a $225 document fee. A dealer can put the prices and fees in one sentence. Each amount still needs its own evidence. If a correct price stays on hold, ask for one current, itemized quote with a separate label for each amount.
- Check the tax line against the original. For a row such as “Sales tax (7% of $20,000) $1,400” the app can check the multiplication and count the $1,400 once. If the charge is missing or the calculation disagrees, ask the dealer to show the taxable amount, rate and tax in dollars. The app can’t determine which purchases are taxable or which rate applies to you.
- **Check tax for your address** means the app couldn’t verify that a tax statement covers your registration. For example, “No sales tax is due in Oregon” can explain a missing tax row for an Oregon ZIP area. It cannot settle the tax for an Arizona ZIP. Ask the dealer for a complete price for your address. A matching state alone cannot establish an exemption, remove a condition or excuse a fee payable later.
- The registration lookup uses [public Census areas](../backend/app/data/README.md#registration-areas-for-tax-statements) on this device. The price check can send a matching state abbreviation if the dealer’s tax text names that state. For a local tax such as “Sales tax for Denver comes to $1,770,” it can point to the matching word in the quote. The check adds no ZIP or county field. The dealer’s words may already contain your ZIP. If you leave the inbox out of a backup, a price that relied on the match may need new written terms.
- A price such as “$30,500 out the door for 12207” can put the offer on hold if your ZIP differs. Confirm which address the dealer used for the cash and financing amounts. A matching number alone cannot verify the tax.
- A ZIP area may cross boundaries. Two counties can share a name. The app leaves those local charges for you to confirm. Even a matching name cannot tell you whether a city tax applies. Ask the dealer for the amount for your registration address before relying on it.
- Check **Confirm deadline** when a reply or a previously saved price needs fresh dates. The comparison uses the UTC calendar day. Date-only end dates include that day. The earlier of your date and the recognized written date controls. For a partial date like “through Friday” ask for the exact last day. Make sure it matches the weekday and any month and day shown. A recognized start or end time puts the offer on hold throughout the corresponding UTC day. A new date you type cannot undo a recognized statement that the price has already ended. Get a fresh written offer. The dealer’s local date or cutoff can differ. Verify the terms with the dealer. An older saved draft stays available while you review a new question about timing.
- Before you accept an offer or set a change aside, read **Check the dealer’s terms**. A warning quotes the dealer’s words. Otherwise the dialog separates additional text from common price rows, including language the reader might have missed. Read the full original too. If the dealer has not approved the price, the car may be gone, or the deadline is unclear, leave the reply open until you have current written terms. Setting it aside can bring the saved offer back into Compare.
- Use **Next decision** to move between dealers who need you. A possible withdrawal or request for money, credit or personal details needs human judgment. Do not rely on the reader to catch every request or condition.

### Answering a request without accepting a price

Choose **Write to dealer** to respond to a short request for a phone number, documents, credit or a deposit. You may also see it for the wrong registration ZIP, a substitute stock number or a price you want to question before review. The message starts blank. Open **Read the reply behind this draft** and check the saved address.

- Write your own question or choose the optional button to insert an editable decline, ZIP question or stock question. These use your saved details. A different stock number, price or destination in the dealer’s reply stays out of the draft.
- Keep sensitive information and commitments out of the subject and message. The app blocks some recognizable phone numbers, financial details, links and agreements. It can miss others. Verify the contact independently. Never use this for a payment, credit authorization or identification documents.
- These replies stay out of **Review drafts**. **Save draft** keeps your edits locally. You still need to review the exact letter and approve any submission. In manual mode, **I sent it myself** records a message you already sent elsewhere.
- Writing leaves the price decision unchanged. A pending quote remains out of Compare. **Review before setting aside** opens a separate decision about the offer. Setting the reply aside can leave the option to answer the same request once. Reopening it gives no extra send. The limit remains three messages to the dealer.
- The option can be unavailable when the original sender, reply order, attachments or earlier messages need checking, the request looks unsafe, or contact is restricted. Check the original conversation and any holds. A verified price or matching sender alone gives no permission to write.

### When the price depends on how you pay

A loan requirement can make the lowest number unavailable for cash. If the dealer says “financed purchases only,” ask which lenders qualify. If the cash price or the price with your bank is higher, get the itemized total for each method, including any surcharge. A conflicting email and attachment need clarification even if the worksheet adds up.

Check whether a trade credit, deposit or down payment has already reduced the amount shown. Ask for the price **before** these credits. Applying the same contribution twice can make a deal look cheaper than it is. A price that already includes a credit and a price quoted before any credit need different treatment.

The app can show a separately identified loan amount as a lead for a question. It skips the difference when it recognizes a dispute about how much you would pay. Check the original. Some wording and amounts split across lines can be missed or flagged for review.

### When a short answer finishes a worksheet

If the figures balance and a single question remains, review the suggested message. There are two ways the next reply can lead to **Check the dealer’s confirmation**.

- **What does the printed total cover?** A worksheet might just say “Grand total.” Look for a reply like “Yes, $32,400 is the cash out-the-door price for stock AJ543. All fees included.”
- **Who qualifies for this price?** The dealer gave a dated out-the-door price for your ZIP. You asked whether a loan, trade, rebate or special eligibility was required. A reply like “No financing, trade or rebate required on QT-17. We used 85004. Good through January 8, 2027.” can confirm the existing terms. Check that any repeated ZIP and date agree. The dealer’s answer cannot extend the deadline.

**Review price** shows your question, the answer and the price breakdown. Check all three against the original correspondence before approving. Every amount in Compare comes from that single worksheet.

- The app needs the unedited recorded question, the same dealer, stock and total, and a matching registration ZIP in the worksheet. It checks the whole answer against a small set of phrases. A pasted answer works with **I sent it myself**. An app submission needs a matching reply ID and subject. If the reply quotes your exact question, review the full email before deciding whether to check the top reply.
- A bare “yes”, additional terms, attachments, other open replies, a changed price or date, uncertain delivery or a worksheet that still needs corrections can’t use this shortcut. Ask for an updated itemized quote if anything is unclear. A matching sender or reply ID does not verify a dealer’s identity.
- After saving, **Dealer confirmation** shows the supporting reply in the inbox. Both originals remain in the conversation. A further reply puts the price back on hold. A copy that leaves out the conversation loses the confirmation. That price needs a fresh written quote in the copy.

### When only part of an AI reading checks out

For an unresolved reply, you can choose **Get a second reading with AI** and review exactly what would be shared. See the privacy details below. If one or more dollar amounts lack support in the message, the app can keep independently cited figures from that same response. **Check the partial AI reading** identifies what was left out. **Correct figures** shows the original alongside the fields that survived. Check all prices, fee types and purchase conditions, then choose **Check my figures**. Adding a price to Compare still requires your approval.

A printed total may include only some costs. Confirm what it covers before using it as an out-the-door price. The app still rejects broken citation links, unsupported vehicle identification and responses without usable numbers after a failed check. It never retries a paid reading automatically. You can return to the rule-based reading at any time.

### When the quote is attached

Pasting a reply copies only the text. If the dealer mentions an attachment, **Files to check** starts at one. Choose the actual count, up to 12, even if the email says only “Here you go.” Save the reply and choose **Review attachments** to select a local PDF, scan a photo or transcribe each file. If the original has no extra terms, confirm that after checking it. If you’re still looking for a file, go back. The price and any follow-up stay on hold.

**Check the missing attachment** means the saved email mentions a file but none came through. Check your mailbox. Choose **Review attachments** and supply the complete file or enter all its terms. The app keeps that text with the original email and records that you supplied it. If a file is missing from an older approved price, add the complete current offer as a new reply. A complete original is still needed if a note in the subject or either version of the email mentions an attachment.

In the one-off **My Garage → Inbox** tray, a cover message stays available for reference. Use the shopping inbox to check it together with the files, or ask for a complete written quote in one message.

**Review attachments** appears on a matched reply, even if the only attachment is a logo. Check who sent it and look at the original before opening any files. The offer stays on hold.

1. Choose **Read attachment** for a PDF or text file, or **Scan attachment** for a JPEG, PNG or WebP photo. Reading and text recognition run on this device only when you choose a file. For a scanned PDF you can request an extra scan. Check any other formats in the original mailbox.
   If the PDF has a readable note or filled field, you’ll see the page number and the added text. Check it against the printed figures. A crossed-out price, a bare amount with no usable label, a hidden entry or an unsupported form may stop the whole import. Enter the full terms manually from the original if this happens. Links in the PDF stay closed.
   A searchable scan can contain two readings of the same page. Use **Compare both readings** to inspect the original selectable text and the image transcription on this device. A matching hidden copy of a worksheet is included once. If the readings may overlap, or pages repeat several price rows, check the original and enter the complete current figures manually. Neither the photo nor the extra reading is saved with the quote.
2. Check the transcript against **every** attachment. Keep all prices, restrictions and dates for this car. Remove private details. A scan can miss digits or fine print. Select a number to inspect it on the original and correct the entire amount. The reader can match some printed columns on a slightly tilted page. Check the rows and any missing fees even when the printed total adds up.
3. For more than one file, **Keep text** for each document. Choose **No terms** only after checking a file such as a logo. Use **Edit file** in the final review to fix an earlier entry. Reading a replacement within a file replaces just its transcription. If several files may quote prices, saving keeps their text separate on hold. Ask the dealer for one current itemized quote.
4. Confirm and save. The original subject and covering email remain part of the evidence. The app checks them together with the text you approved. Review the result separately before applying a price or following up. You can **Recheck attachments** before acting on the reply.

**Recheck the original** means an older reader may have missed a note or counted a page twice. Your saved figures and transcript are still available. Choose **Recheck attachments**, verify each page in the original and review the price again before comparing. If you restored a copy of connected mail, do this in the original browser. If you no longer have the files, get a new complete quote from the dealer.

Check the car on the worksheet itself. An explicit different model, model year or inventory code can hold the price even when the cover message names the right stock. **Check the car** shows the conflicting line and your saved description. The browser also checks saved quotes and linked financing worksheets when you reopen a purchase. Short descriptions and trim names can be ambiguous. Verify the complete VIN, model, options and condition yourself before comparing.

Compare the covering email and the sheet. A message such as “We’re at 31,400 out the door now” can put a $30,500 worksheet on hold. **Confirm which total applies** shows the difference and the dealer’s words. A price written in shorthand can raise a question without filling in a new total. If the terms or figures have changed, ask for a current itemized quote. A review checkmark cannot resolve conflicting prices.

The file review shows each item in order, including formats the app cannot read. It displays the file type and size. For connected mail it starts with the file number. Choose **Show file names** to reveal the short names on this device and **Hide file names** to conceal them again. Locally imported files start with the short names visible. Folder paths are removed. The sender can supply misleading names. Check the contents against the original email, especially if names repeat. For an unsupported document, open the original with a trusted reader and enter the full terms. Never paste a password into the app.

The browser temporarily keeps these labels and any supported attachments from the latest batch containing files. Reloading, locking or leaving the page clears them. For mail received through the private connector, unlock the inbox, choose **Review attachments** and then **Retrieve from mailbox**. This fetches only that email in read-only mode. The server and browser check it against the saved fingerprint. Retrieving does not read a file, mark the message as read or check for new replies. The retrieved file leaves memory when you close the review.

If the message has moved, changed or disappeared, use a saved copy or import the exact same email again. A saved purchase includes a fingerprint of the email, its mailbox position when available and any checked transcript. File names and originals stay out of backups. If the email has conflicting plain-text and HTML versions, verify both and the files separately before pasting a complete reply. If the details disagree, ask for one corrected offer.

## Take a brief to the dealership

Choose **View brief** on the dealer list to see decisions, prices and outstanding questions together. It includes every ranked cash quote, even if you entered it separately. Select the vehicle to open its conversation. **View garage quote** opens the written offer for a car without an inbox conversation. Check the stock number and date, especially when two offers come from the same dealer.

**Save offline brief** downloads a small, dated HTML file. It works in a browser without a connection. Open a copy before your visit to check that your phone can display it.

The file includes dealer and vehicle names, stock numbers or VINs, dates and price decisions. An unclear vehicle reference is omitted. Keep it private. It leaves out email addresses, messages and your budget. It cannot update, check for new mail or restore your purchase. Check later replies, expiry and final terms in the app before signing. For a full backup use **My garage**.

### Give one dealer a copy

Printing **Inbox** directly can include email addresses and correspondence. Keep the inbox and your multi-dealer brief private.

1. Open **Overview** and select the offer. For a reviewed cash quote, choose **Dealer visit sheet**. For an eligible financing-only quote, choose **Check financing-only order**.
2. Wait for **Dealer visit**. Match the dealer, VIN or stock number, total and payment terms to the quote. A reminder about a different seller can still appear on your screen. If the current offer has a pending reply, review it first.
3. Choose **Print sheet** or **Print conditional sheet**. The sheet leaves out your budget, notes, correspondence, order entries and other offers. Check the preview, including any browser headers and footers, before sharing.

### Opening a purchase link on a different device

A link identifies a purchase stored in the original browser profile at that site address. Changing the device, profile, hostname, port or protocol can open a separate garage. Use **My garage → Download backup** on the original device, then **Import backup** at the destination. A restored connected inbox is history only.

A restored history with an incomplete mail check cannot refresh its prices. Finish checking mail in the original browser before exporting a new copy.

Use a current copy of the app. Plain inboxes need at least a v10 reader. Quoted history, automatic replies or warnings about missing pictures or strike marks need v11. Decisions about other cars, a missing update, contact restrictions or a saved financing price source need v12. A short answer linked to a worksheet or an outgoing draft or decision linked to a set-aside reply requires v13 on export. A request copied without markers or above an answer, matching email formatting or a saved price that disagrees with the recorded reply can also require v13. A held message saved as earlier history needs v13 as well. These protections also apply to held mail and archived offers. Opening this garage prevents older builds from writing to it.

### Contact restrictions and removal

- Overview and Shopping inbox share a contact status. A recorded request in either place suppresses another first draft. The three-message limit counts garage messages for the same car, even if you later delete the private text. A garage record cannot confirm delivery or set an address. If an earlier contact might match a new car, enter its address in Shopping inbox for a check. Private notes don’t stop email. Use **Stop seller** in the linked conversation.
- A late reply with an older date or mailbox position stays separate from newer prices. When the sender matches the saved address and the usual address checks pass, a direct stop or pause still applies. **Keep aside** settles the price question only. Review a temporary restriction separately.
- **Contact paused** means the sender appears to limit timing, subject or circumstances. Read **Review contact limit** at the saved address. Choose **Keep paused** if uncertain. Each instruction waits for its own confirmation, even after newer mail, setting a reply aside or reviewing a price. No timer or model can resume contact. A review cannot approve a price, change an address or send a message.
- Clear requests like “Please stop emailing me” end contact even when another part of the message gives a time limit. A time or topic restriction alone never sends a permanent stop to the server. Check the original yourself. Common English wording is recognized, but a sender can be misidentified or a restriction missed. Existing permanent stops stay final.
- **Stop seller** lasts for this purchase. You can still review incoming terms. Removing a car or leaving out its inbox during a restore cannot undo a stop. A previous send also makes a removed address review-only if you add it again. Archive instead to preserve the original conversation and remaining allowance. Resolve any uncertain delivery in the original inbox before removing a car.
- Removing a restricted conversation leaves a private code in the purchase and its backups. It uses a random salt and SHA-256 of the normalized address with that salt. The code omits message text and the address itself. Anyone with the copy could still check a guessed address. The match ignores case and surrounding spaces. A different address or alias can belong to the same person. Always check the original, especially when using a file that predates the stop. At 500 retained addresses, all new contacts are review-only.
- **End outreach** stays final, including when you leave out all mail. A pause still requires an explicit resume. A restored connected inbox remains history only. If recovery cannot preserve the contact history, the recovered copy allows price review only.
- **Delete purchase** erases that browser copy including local restrictions. It cannot erase an older file, the original purchase in a different browser, the provider’s mailbox or the connected server’s ledger. There is no shared contact directory. Honor earlier stops in separate purchases too.

### Leaving out part of a purchase

- The restore preview names cars that will need a new quote. Removing a conversation or editing a quote can also remove a warning about a different car. If an unresolved update goes missing, the earlier figures stay in the purchase for reference. On that car select **Add current quote**. Enter the dealer’s new itemized terms with the stock number or VIN and the labeled out-the-door total. Confirm you received them after the missing update. Editing a note, approving the previous sheet or backing up the copy again cannot lift the hold.
- If the dealer confirms the same amount, ask for a new dated statement with the full terms. The app can check the car and total and reject a repeat of a saved worksheet. Only you can verify when and from whom the terms came. An older copy that already lost an update may have no warning. Check the original mailbox.
- **Financing** starts with an available reviewed price or a blank field. A saved loan tied to a changed or held quote stays under earlier estimates and drops out of comparisons, contract starting points and printed estimates. Entering an independent price keeps it separate even when it equals your budget.
- In **Review active offers**, excluding a car also omits its linked loan estimates. Leaving out the budget also omits estimates transferred from a monthly limit. Estimates from older files may have no recorded source. When you exclude a budget or offer these start unchecked. Open **Review saved estimates** to inspect them individually before deciding what to keep. Check names, notes, other messages and histories for private details. The original file stays unchanged.

Use a current browser on HTTPS or localhost. Plain HTTP over a local network may lack the secure identifiers the app requires. In that case OutTheDoor shows browser guidance before reading your saved purchases. Keep the original site data while recovering access.

## Connect a private mailbox

This option is for **one trusted owner on one private installation**. Set up a separate email account used only for one car purchase. An alias on a personal account is unsuitable. **Check mail** can read the entire Inbox, including unrelated messages and password resets. Avoid forwarding personal mail to it.

The provider must support IMAP over implicit TLS with password authentication. Optional sending uses SMTP over implicit TLS with the same account. The SMTP greeting uses a fixed address literal (`[127.0.0.1]`) to avoid disclosing your device name. Your provider can still see your network address and account. The login name must be the full email address. Use a revocable app-specific password with printable ASCII characters. The offline settings check flags unsupported characters. OAuth-only providers, STARTTLS-only services, shared mailboxes and different SMTP credentials are unsupported. Never enter your mail password or OpenAI key into the inbox form.

### Server settings

Keep the server private and use one stable browser origin. The browser requires a same-origin API through the app proxy on HTTPS or loopback. Keep both service ports on loopback. A public preview, shared server or untrusted reverse proxy is inappropriate for personal mail.

Set these values in private backend configuration or the ignored repository-root `.env`. With Compose, provide the values for interpolation to the optional overlay. Protect the file with owner-only permissions. Never put these settings in frontend variables, source control, screenshots, issues or chat.

| Setting | Value |
| --- | --- |
| `OTD_SHOPPING_ENABLED` | `true` to enable the private connector |
| `OTD_SHOPPING_ADDRESS` | The exact dedicated email address |
| `OTD_SHOPPING_PASSWORD` | Provider-issued app password |
| `OTD_SHOPPING_ACCESS_KEY` | A separate random secret for this app. Generate it locally with `openssl rand -hex 32` and keep it in a password manager. Use at least 32 printable ASCII characters without spaces. Reusing a mailbox password or provider API key disables the connector. |
| `OTD_SHOPPING_IMAP_HOST`, `OTD_SHOPPING_IMAP_PORT` | Provider hostname without a scheme or path. Port defaults to `993`. |
| `OTD_SHOPPING_SEND_ENABLED` | Leave `false` for the first connection. |
| `OTD_SHOPPING_SMTP_HOST`, `OTD_SHOPPING_SMTP_PORT` | Only needed for submissions. Provider hostname, default port `465`. |

Restart the [native backend](../README.md#develop-on-the-host) or start Compose from the repository root.

```sh
docker compose -f docker-compose.yml -f docker-compose.mail.yml up --build --wait
```

Use the same files when restarting after a settings change. Avoid printing resolved Compose settings. The runtime environment contains the secrets. Restrict Docker access to the owner.

### Check settings without accessing mail

First start a shopping inbox with the address you intend to connect. On an installation with mail turned off, choose **Connect mailbox → Set up a private mailbox** for a blank settings template. Keep other settings intact. Use the local owner command to check the configuration. It runs without a browser, network connection, pairing or database.

```sh
# Native backend, from backend/
python -m app.shopping_admin doctor

# Inside a running Compose backend, from the repository root
docker compose -f docker-compose.yml -f docker-compose.mail.yml exec backend python -m app.shopping_admin doctor
```

Look for `read-only` on a first install. With optional SMTP configured, the mode is `approval-required`. An `off` result or an incomplete SMTP configuration lists the settings to check and returns a nonzero exit status. The report omits addresses, hosts and secret values. It cannot verify the provider, credentials or delivery. Use your provider's implicit TLS ports. If a setting is malformed and Compose cannot start, run the command using `run --rm --no-deps backend` in place of `exec backend` after building the image. After edits, restart with the mail overlay and choose **Check setup again**.

### Pair and check first

1. In the browser where you keep your garage, start a shopping inbox using the exact configured address. Verify your purchase and dealers.
2. Choose **Connect mailbox**. Enter the separate **private inbox key**. Confirm ownership. The first connection checks IMAP and pairs the address to this purchase ID in the server database.
3. Choose **Check mail**. One click reads up to five batches of twelve messages, fewer for large emails. The connector opens the Inbox read-only without marking messages read. It does not monitor mail in the background, watch other folders or fetch Sent mail.
   - Each completed batch and its position are saved together. Choose **Stop after this batch** to take a break. You can also leave the page. An in-flight batch may finish.
   - Prices and new submissions stay on hold during an unfinished check. Choose **Check next batch** to resume from the last saved position after an interruption or when more mail remains. A new purchase with no saved position uses **Check mail**.
   - If the provider refuses one message, reports a mismatched size or returns an incomplete copy, the app saves a hold for that Inbox ID and continues with the next reply. An interrupted connection or inconsistent mailbox ID still stops the page. **Review held mail** shows the available sender, date and subject as unverified clues. No partial body is a quote. The placeholder stays in this browser and in private backups.
   - Finish checking the rest of the Inbox. When the message has identifying headers, use **Retry this email**. It checks the same mailbox position and headers, then requests one fresh copy up to 2 MB and requires a complete response. A failure leaves the hold intact. A successful retry goes through the normal sender, attachment, price and timing checks. Nothing retries automatically.
   - For unreadable text, a missing header or another failed attempt, check the original in your mail app. Use **Add reply** to record changed terms or instructions for the right dealer first. Keep a message aside only if you can verify the original and it changes nothing. Otherwise use **Decide later**. All prices and new messages wait while an unreadable item might affect them.
   - If an email exceeds 2 MB, **Check mail** only requests selected headers (From, Subject, Date and Message-ID, up to 8 KB). Open **Review held mail**. The app shows the size and any usable sender, subject and date. The header cannot establish who wrote the message. Until you resolve it, all prices and new submissions are on hold.
   - For a larger email up to 8 MB, finish checking the inbox, then choose **Read this email** to fetch that one message. **Unlock to read** returns to the message without downloading it. The connector checks the mailbox identity, position, size and a fingerprint of the selected headers before fetching. It has never seen the body, so it cannot check for a body change with identical headers and size. The full message goes through the usual checks as new evidence. A delayed download keeps its original arrival order.
   - If the message is larger, has moved, has unreadable headers or cannot be verified, open it in the original mailbox. Use **Add reply** to save any changed terms or retire an unavailable car before choosing **Keep aside**. An unchecked attachment remains a reason to wait.
4. Check the original messages and confirm that the right dealer and vehicle are shown. If a provider resets the mailbox index, use **Recheck from start** and review any duplicates or conflicts.
5. To enable submission later, configure the SMTP host, set `OTD_SHOPPING_SEND_ENABLED=true`, restart the backend and unlock again. Keep sending off to continue using your own mail app.

**Lock** discards the page's access to the connection. Leaving the page also requires a new unlock. Local saved mail remains visible in this browser. To revoke provider access, disable the connector, restart the backend and revoke its app password at the provider. Rotate the separate access key if exposed.

## When a check cannot finish

| What you see | Next step |
| --- | --- |
| Inbox unavailable | Check the private app server and provider settings. Choose **Retry mail check** after correcting the problem. Saved totals are reference copies. Prices and outreach stay on hold through a reload, unlock or backup until the check completes. |
| Sign-in refused | Verify the full mailbox address, IMAP access and app password with the provider. The app cannot tell which account policy caused the refusal. |
| Inbox access denied | The provider accepted sign-in. Verify read access to the Inbox. Check spam and other folders yourself. |
| Server name, port or secure connection problem | Check the provider’s IMAP hostname, implicit TLS port and certificate. Do not bypass certificate validation or switch to plaintext. |
| Inbox reset | **Recheck from start** reads the updated index. Keep the saved copies while reviewing any repeated messages. |
| No server pairing record | The server cannot find this mailbox in its database. Stop and check the configured database path or Compose volume. Recover the original server database with its receipts and stops. Do not pair a fresh purchase to bypass missing delivery history. |
| Paired with a different purchase | Open the original purchase in **My garage** on its original device. Restoring a backup creates a separate copy. |

The last completed check is when the app reached the end of the Inbox. A partial page or a failed service check cannot confirm that a price is still current. A successful check resumes at the last saved position. Review any outstanding replies before comparing.

If the original database is lost, preserve a private backup of the browser purchase. Verify prior deliveries, outstanding replies and stop requests directly before any further contact. The server cannot reconstruct the original limits from a browser export. Continue with saved evidence and avoid repeat outreach.

## What approving does

Inspect **From**, **To**, car, subject and message. Choose **Check before sending**, review the exact proposal, check the confirmation and choose **Approve and send** once. The submission has one recipient and no attachments or copies. A changed draft needs a new approval. A preview lasts up to ten minutes and ends at midnight UTC if that comes first. The comparison day can change which offers are current. Reopen any drafts still under review when that happens. A failed provider check or new mail detected at approval cancels pending previews. Complete a new check and review a new preview before approving. If a preview could not be prepared because mail needs checking, your draft stays in this browser. A reply can still arrive between that check and SMTP acceptance.

A server contact is pinned to a listing and a dealer address when a preview is prepared or a stop is recorded. The inbox allows up to three messages per dealer and one per reply or initial request. Messages you record with **I sent it myself** count toward that limit. Leave room for a final question. There are no autonomous sends or retries. The connector cannot control messages you send outside the app.

| What you see | What to do |
| --- | --- |
| Submitted to mail server | SMTP accepted it. Delivery and a copy in Sent are not guaranteed. Watch for replies or bounces. |
| Not submitted | Check provider settings and the address before preparing a new draft. |
| Submission uncertain, or a tab closed during approval | Unlock and **Refresh status**. Do not send a second copy. A saved submission can be matched by Message ID. A preview that never reached submission is discarded. |
| Still uncertain | Verify with the provider. A missing copy in Sent is insufficient proof. Record what you verified. A stalled server reservation has a three-minute hold before manual resolution. Leave the hold in place if uncertain. |
| Pause outreach | Stops new submissions across the purchase until you resume. |
| Stop seller or end outreach | Permanently stops new submissions to that contact or across the purchase. This cannot recall a message in progress or control another mail app. |

## Data and recovery

- **Browser.** This site’s IndexedDB holds addresses, saved text, drafts, conversation history and price evidence. Anyone with the same profile can read it. Keep purchase backups private. They include this information in plain JSON. A fresh backup is especially useful before a device change.
- **Server.** A connected check passes complete MIME messages through the private server to the browser, including any attachment bytes within the size limit. The browser extracts the email text, counts attachments and offers supported files for local review. The mailbox service stores a purchase ID, account and recipient fingerprints, IMAP position, stops, proposal fingerprints, IDs, times and outcomes in SQLite. It does not store message bodies, raw recipient addresses or credentials in this ledger. These records persist with the server database. Keep request and header logging off.
- **Price checks.** Opening the shopping inbox can send the subject and text of each current matched reply to the private server for rule-based checks. Active quote text is also checked with the garage. If you confirm an attachment transcript, it travels with that text. **Get a second reading with AI** is optional on unresolved price questions. The app previews the exact message text to share. It removes recognizable email addresses, US phone numbers and labeled Social Security numbers from that copy. It can miss private information and leave names, links and addresses intact. Review the preview before choosing **Share this text with OpenAI**. This action can incur API charges. The rule-based comparison still checks the original text on your app server. No mailbox key, attachment file or delivery authority goes to the model.
- **Backups.** A restore creates a new purchase. A connected backup opens as stopped history and cannot reconnect or submit. You may omit shopping mail while restoring. Quote evidence and older price history can still contain personal details. Keep the original purchase and browser profile for access to the paired mailbox. Deleting local data cannot erase mail at the provider, old backups or the server ledger.
- **Limits.** A shopping inbox holds 25 contacts, 60 incoming and 40 outgoing entries per conversation, 100 held messages and two million message body characters. Each checked page covers at most 12 messages, 4 MB of raw mail plus limited headers and a range of 20,000 IMAP UIDs. The complete email including MIME encoding can be up to 2 MB for automatic reading or 8 MB when selected individually. The subject, body and confirmed attachment text together can be up to 20,000 characters. Manual import accepts up to 12 files and 8 MB combined.

### Make room for a stalled check

A check saves one whole page at a time. A single extra newsletter can stop a page containing a quote. **Check next batch** resumes at the first unsaved page. Prices and new messages wait while a connected check is unfinished. Closing the page, clearing site data or ending outreach won’t complete that check.

1. Near the limit, look for **Make room**. If you have undecided messages, check the original terms in **Review held mail** first. Use **Keep aside** only for mail that has no effect on your purchase. Keep a private backup if you might need a copy later.
2. Check the sender, subject and text of each copy you select. The list only offers messages you already set aside from unrecognized senders. The app excludes known dealer links, attachments and common signs of a price or contact request. It can miss an unfamiliar instruction. Keep anything you’re unsure about.
3. Confirm your selection, then choose **Clear selected copies**. This permanently clears only those copies from this purchase. The original mailbox and previous backups are unchanged. Up to 500 private records in the purchase and its backups can recognize duplicates, reused message IDs and sender addresses. Someone with a backup and a likely address or message could test a guess. Omitting shopping mail on restore also omits these records.
4. Check the next batch, or repeat the file import. A new quote still needs its own review. A message with a changed subject or body still needs attention, even with the same message ID.

A full conversation, a purchase with no unrelated mail or 500 cleared messages can still run out of space. Check the remaining messages in your mail app. You can move **verified unrelated** waiting mail out of the provider’s Inbox before checking again. Never move an unread message or a possible revision to get a check to finish. The app cannot trim dealer history or check other folders.

### Check your private backup

Before switching builds, save your work, download a private backup and close
other tabs. Opening this release updates the browser database in place. An
older tab that asks you to reload can no longer save to that garage. Reopen
it with the current release. If you roll back the app, keep the newer build
available to open your purchases. A code rollback cannot restore lost mail.
Test older builds in a separate browser profile with fictional data.

From the inbox choose **Back up purchase** and **Download private backup**. Make sure the file is in your downloads, then choose **Check downloaded file** and select that JSON file. The app compares the full export with this purchase on the device, without uploading it or importing a copy. A match records the time and purchase version in this browser when storage is available. A later change makes the reminder stale. It cannot tell if you subsequently move or delete that file.

**Restore a backup** on a fresh home page or inbox opens **My garage**. Choose **Import backup**, review any personal information, then choose **Restore a copy**. The copy gets a new purchase ID. Restoring a connected purchase keeps its history offline from the mail provider. Use the original browser and purchase to check for new mail and send.

### When a backup may be out of date

Check the last change shown on the restore screen. It dates the saved purchase. A download can happen later.

- If this browser has the original purchase, **Open saved purchase** takes you back to it when the records conflict. The backup may predate a changed price, sale or contact stop. A file with a matching revision number can still differ.
- **Restore a copy** keeps the original and the file untouched. When the records conflict, the new name starts with **Backup ·**. Outreach stays off, drafts are omitted, and affected prices need new written quotes. Open **Review active offers** to see which cars. A reply held for sender verification stays available for reference. A stop alone can leave an unchanged price available.
- On another device, or after deleting the original, the app cannot tell what arrived later. Check the latest messages and any contact stops. If in doubt, select **I may be missing later messages**. This keeps all prices on hold and outreach off in the copy. Without that choice a complete backup can still show the last reviewed terms. Keep the original file private.
- If another tab changes the purchase during review, cancel and reopen the file. The browser checks the original again before saving. Separate copies do not stay in sync.

## If you lose access to the browser

The private server owner can review submission status, pause or stop the purchase from a terminal. The command uses the configured shopping address and the local application database. It requires no mailbox password, inbox key or live mail connection. It cannot retrieve email, unlock a copy or send. Restrict shell and database access to the owner. Keep the output private.

Use the same backend directory, virtual environment and database settings as the app. With Compose, run the command inside the backend instead.

```sh
# Native backend, from backend/
python -m app.shopping_admin status

# Compose, from the repository root
docker compose -f docker-compose.yml -f docker-compose.mail.yml exec backend python -m app.shopping_admin status
```

The report lists the purchase ID, phase, number of closed contacts and receipt IDs, Message IDs, outcomes and update times in Unix seconds. Replace `status` with `pause` or `stop` to block new submissions and cancel open approvals. Stop is permanent for the pairing. To record an independently confirmed outcome when the browser is lost, use `verify RECEIPT_ID sent --checked-with-provider` or `verify RECEIPT_ID not-sent --checked-with-provider`. A stalled submission still has a minimum three-minute hold. If in doubt, leave it unresolved.

### Remove the pairing and its records

1. Save any private copies you need, end outreach and resolve uncertain submissions with your provider. Record the exact purchase ID from `status`.
2. Stop the application server. Disable `OTD_SHOPPING_ENABLED` and `OTD_SHOPPING_SEND_ENABLED`, keep the shopping address and database location configured, and revoke the app password at the provider.
3. Only if you intend to delete this account's pairing, stops and submission history, run `python -m app.shopping_admin erase --confirm-purchase PURCHASE_ID` from the backend. For Compose use `docker compose -f docker-compose.yml -f docker-compose.mail.yml run --rm --no-deps backend python -m app.shopping_admin erase --confirm-purchase PURCHASE_ID` with the existing project and volume. This command refuses active pairings and unresolved submissions.
4. Remove the remaining mailbox settings. Use a fresh address for a future purchase.

The `erase` command deletes the selected pairing, contacts and receipts from the active database. Treat this as irreversible. On every application database connection the app asks SQLite to overwrite deleted row data (`secure_delete=ON`). Supported builds do extra writes. This reduces remnants from new changes. It does not rebuild existing files, clear already unused space from earlier versions or wipe physical storage.

Protect the database, journal files, backups and logs. Old copies can retain private data. Erase leaves browser purchases, saved exports, mail at your provider and recipients’ copies intact. Manage those separately.

## Verification

From the backend virtual environment, with the development dependencies installed, run the focused tests. The browser journey also needs the frontend dependencies, Playwright Chromium and OpenSSL.

```sh
cd backend
python -m pytest -qs tests/test_inbox_scorecard.py
python -m pytest tests/integration/test_shopping_mail.py tests/integration/test_mail_transport.py tests/integration/test_shopping_tls.py
cd ../frontend
npm test -- src/shopping
npm run test:e2e -- shopping
npm run test:mailbox
```

The last test runs isolated, synthetic IMAP and SMTP servers over TLS. It exercises approval, mail checks, a buyer-requested attachment after reload, three reviewed offers including a follow-up on a printed total, a lost response, an interrupted browser and a stop. This establishes local protocol behavior. Deliverability and provider-specific account policies require a separate owner trial.

### Reading the decision checks

The [scorecard](../backend/tests/inbox_scorecard.py) uses original fictional text and hand-written labels created for this repository. It compares each reply to the same reviewed car on March 8, 2028 UTC. Each version of a car tests a different fact. Never pool variants or put different versions of one car in separate evaluation sets. All examples are visible during development. Independent labeling, fresh examples and observations of buyers are still needed.

1. **Before review** measures the free reader and checks that a new message cannot rank. Even a deliberately withheld amount counts as missing.
2. **Accepted as read** exercises the result if someone simply checks the review box. The original text stays attached. A missed higher price matters even if the right dealer still wins.
3. **Corrected** supplies the labeled numbers and marks cash and no extras. Written restrictions, a bad sum or a stale offer must still block the price.

The two primary amounts are scored by role. Fees are matched once each by amount and category. The citation check looks for a distinct occurrence of each amount in the original. A correct sum and printed total must match to the cent, including the direction of any difference. The scorecard exercises the API and portable decision adapters through pytest. It excludes delivery, OCR, model performance, recognition of the full meaning of every line and whether a human would actually review an offer correctly. The blank and deliberately wrong controls stay out of the totals.
