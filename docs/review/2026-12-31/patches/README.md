# 26 patches with 24 tried repairs

**These are head starts, not finished changes.** Claude, an AI model by Anthropic, wrote them to see whether a repair works and how large it is. Nobody has reviewed them, none is approved, and none brings tests of its own. Write the failing test first, then take what you need.

Each patch is made for commit `b36b7f0` and applies to it alone. Only `buyer-decides` goes on top of `all-repairs`.

```bash
git checkout -b try-a-repair b36b7f06ebfad9b7237be4fe9073655f2c947521
git apply ../docs/review/2026-12-31/patches/holds.diff
```

The numbers G1 to G74 are the findings in the [report](../report). Lines are counted without blank ones.

| Patch | Lines and files | What it changes | Findings |
| --- | --- | --- | --- |
| [first-pull-request](first-pull-request.diff) | +9 −3 in 3 | The three smallest changes: characters that show nothing no longer refuse a mail, the browser database gets number 10, and “Add payment group” puts the cursor into the new row. *Its lines are also in `ordinary-replies` and `screens-and-stored-data`.* | G2 (the reading), G53, G70 |
| [holds](holds.diff) | +76 −15 in 7 | A price pauses on news about its car from another address. The other car that the dealer called sold needs a new review when you accept or retire this one. A retired conversation with an open reply can be finished. When you keep the current price, both totals stand there with a button “Review the last reply again”. A stop is remembered when the car is deleted. | G9 (all but the third case), G14, G24, G26, G57 |
| [same-car-twice](same-car-twice.diff) | +3 −0 in 1 | No second contact for the same dealer and stock number. | G25 (the refusal only) |
| [rows-and-extra-costs](rows-and-extra-costs.diff) | +175 −16 in 6 | Costs that are extra, amounts due that are higher than the total, and more ways to print a row. | G8 (all but the $0 tax row), G17, G31 (the first, second and fourth form), G32 (all but the date) |
| [conditions-and-bare-amounts](conditions-and-bare-amounts.diff) | +65 −3 in 5 | “Without …” counts only when the price stands, a row without a dollar sign is an amount, a $0 tax row settles nothing when the text says more about tax, and a reply that is ready gets “Ask the dealer first”. | G8 (the $0 tax row), G12 (a reply that is ready), G18 (the rows), G19 |
| [corrected-total](corrected-total.diff) | +23 −1 in 2 | A second number the size of the total becomes a question. | G18 (a corrected total) |
| [attachments](attachments.diff) | +83 −14 in 8 | A newer total in the mail, notes and form fields in a PDF, another model, pictures and scans, “see attached”. | G16, G20, G21, G40, G42 |
| [gaps-and-short-answers](gaps-and-short-answers.diff) | +102 −14 in 9 | Names a real gap to the buyer and drafts no letter about a false one, asks only what is open, understands a short answer that repeats the total, no longer stops at ordinary phrases and automatic receipts, holds a price that the dealer refuses, keeps an AI total whose own line says out the door, and keeps the tax notice with a third offer and the lower-price line with an open end date. | G10 (the letter), G11 (the first step), G15, G27, G30, G34, G43, G54 (lines that say out the door), G60 |
| [zip-month-and-plates](zip-month-and-plates.diff) | +39 −0 in 2 | A ZIP or a date such as “January 8” beside a price is not money, and “title and plates” no longer takes the amount on the next line. | G31 (the first and third form), G32 (the date, and “title and plates”) |
| [two-discounts](two-discounts.diff) | +34 −0 in 1 | Two discounts above the selling price are already in it. | G29 |
| [sold-with](sold-with.diff) | +14 −4 in 2 | “Sold with a warranty” is not “sold”. | G35 |
| [listings-and-copies](listings-and-copies.diff) | +38 −5 in 5 | An unused contact follows a corrected listing, an earlier price can be pasted again, the brief lists every ranked offer, and the restore window names what is left out. | G38 (the first part), G47, G56, G63 |
| [ordinary-replies](ordinary-replies.diff) | +211 −60 in 13 | A quoted letter, the car’s own VIN, invisible characters, a stock number in the subject. Where it is not clear that a VIN belongs to the saved car, it asks you once. It changes the question about financing in the first letter, and it understands the “no” that answers the new question. | G1, G2, G3, G4 (all but the rebate rows), G22, G37 |
| [write-to-the-dealer](write-to-the-dealer.diff) | +23 −13 in 5 | A letter of your own while a reply is held. | G12 (a question from the dealer, another ZIP) |
| [mailbox](mailbox.diff) | +118 −36 in 13 | One unreadable mail no longer blocks the others, mail errors and a missing pairing record get their own sentences, the waiting card mentions Spam, the computer’s name stays at home, erased rows are overwritten, and padded lines are read at once. | G49, G50, G51, G52, G66, G67, G68 |
| [full-inbox](full-inbox.diff) | +8 −2 in 1 | Mails you put aside make room for new ones, the oldest first. Once a dealer has more than 60 messages, old replies that you set aside go too, even one with a condition. | G13 (all but the message) |
| [stop-lock](stop-lock.diff) | +9 −2 in 1 | A stop request closes the contact that holds the address, even after its car was deleted, so that it no longer locks the mailbox. | G48 |
| [screens-and-stored-data](screens-and-stored-data.diff) | +68 −20 in 14 | The browser database gets number 10, Overview leaves out dealers you have asked, “Add payment group” puts the cursor into the new row, Financing starts with an empty price, more file types get a Read button, and eight of the ten small things. | G46, G53, G64 (the file type), G69, G70, G71 |
| [until-monday](until-monday.diff) | +6 −1 in 1 | “Do not contact me until Monday” is not a stop. | G36 |
| [dealer-address](dealer-address.diff) | +11 −2 in 1 | A ZIP behind a state on an address line is not another registration. | G39 (the second part) |
| [repeated-sums](repeated-sums.diff) | +92 −2 in 2 | A subtotal, an amount due, or a sum printed before its parts is not a left-out amount. An estimated day is not an estimated price. | G5 (all but the two answers for a leftover row) |
| [form-for-any-price](form-for-any-price.diff) | +4 −1 in 1 | The form also opens for a reply with an amount the size of a car price, if it has a comma, a dollar sign or cents. *Not in `all-repairs`, because `buyer-decides` replaces it.* | G33 |
| [unread-sentences](unread-sentences.diff) | +90 −4 in 7 | The lines that the price check did not use, above the tick box. *Not in `all-repairs`, because it changes what every buyer sees.* | G7 (the list) |
| [check-before-sending](check-before-sending.diff) | +16 −3 in 1 | The app looks for new mail before an approval, so that the approval is not lost to it. *Not in `all-repairs`, because one browser journey expects today’s order.* | G65 |
| [all-repairs](all-repairs.diff) | +1198 −209 in 56 | The twenty patches above that are not marked, together. | the findings of these twenty |
| [buyer-decides](buyer-decides.diff) | +151 −31 in 9 | The buyer’s answer settles what a sentence means, and amounts stay strict. Apply it after `all-repairs`. | G6 (steps 1 and 2), G33 |

## What was run

- **Each patch alone, and `all-repairs`:** the type check, the 785 client tests and the 4,018 server tests pass.
- **`buyer-decides`:** the 4,018 server tests and 783 of the 785 client tests pass. The two others state today’s rule and fail: “a partial AI reply cannot suggest a follow-up or enter Compare even if the other numbers check out” and “keeps manual corrections for a specific current vehicle with a written price”.
- **The browser suites on `all-repairs`:** 626 of the 628 tests of the full suite pass. The two others are one test on two screen sizes: “the whole production garage stays within the initial script budget” (`e2e/startup.spec.ts`), see below. The 38 offline tests and the journey with an encrypted test mailbox pass too.
- **`check-before-sending`:** the type check, 785 client tests and 4,018 server tests pass. The journey with an encrypted test mailbox fails where it expects “cancelled the last approval before submission” (`frontend/mailbox/journey.spec.ts` 144). With the patch the app reads the other dealer’s waiting reply first, and the letter goes out. The rest of that journey did not run.
- **The examples in this kit:** with `all-repairs` 18 of the 83 still end as reported, with `buyer-decides` 15. Part 7 of the report says which and why. The five examples of G7 also end as reported with `unread-sentences`, because that patch shows the lines and does not hold the price.

**The start page grows past its limit.** The project allows 555,000 bytes of scripts. The reviewed version has 553,842, so there is room for 1,158 more. Each patch alone fits. The twenty together need 556,218, and one browser test fails for that reason, at both screen sizes.

## Findings without a patch

- G23: Crossed-out text and pictures are lost
- G28: States without sales tax
- G41: Two files in one mail
- G44: No reminder for a silent dealer
- G45: A salesperson’s own address
- G55: Safety rules without a test
- G58: An undated price never gets old
- G59: Saved offers does not mention a hold
- G61: Practice avoids the real problems
- G62: Photos lose amounts
- G72: Nine sentences to correct
- G73: Rules or a model for reading
- G74: Clicks compared with My garage

G55 has its four tests in [tests](../tests). Parts of G4, G5, G6, G7, G9, G10, G11, G12, G13, G18, G25, G27, G32, G35, G36, G37, G38, G39, G46, G48, G50, G51, G54, G57, G60, G64, G68, G69, G71 are open too. “Smallest fix” in a finding names the whole repair, and the patch holds only what the table says.
