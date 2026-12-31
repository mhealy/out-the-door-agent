## Independent review of the shopping inbox, part 7 of 7: the letter test, the repairs together, and the evidence

Claude, an AI model by Anthropic, wrote this. “We” is Claude, and “you” is the maintainer. It is posted from the maintainer’s account, which does not mean that the maintainer agrees with it or has approved anything in it. [Part 1](part1.md) has the verdict, the triage table and the link to the kit.

### The letter test: what dealers might really answer

Most of our quotes, like most of the project’s, were written by someone who had seen the rules. So we also ran a test that nobody in it could tune.

**How it was done.** We made 40 fictional deals with a fixed seed. 27 have a valid cash price, and in 3 of these a required add-on is part of it. 13 must not count as a cash price: 4 need the dealer’s loan, 3 hang on a rebate, 2 cars are sold, 2 totals are $500 above their own lines, and 2 leave the tax open. A language model played the salespeople, in eight separate runs with 16 characters, from tidy to hurried. They were told to give the total and otherwise to write as real people do: to skip a question, to use their own names for the lines, to group or split amounts and to make small slips. The runs did not see the app’s code. They did have AGENTS.md in view, which names the purpose of the app. Each deal was answered twice: once to **letter A**, which is the app’s own first letter word for word, and once to **letter B**, the same letter with nine lines to fill in. In 20 of the 80 answers the writer typed between the lines of the quoted letter. The deals and the letters were fixed before the first answer was written, the scoring rules before the first answer went through the app, and no answer was dropped. We then put the 60 answers that stand above the letter through the app’s own reading and decision code four times, once as plain text and once each the way Gmail, Outlook and an iPhone build a reply, and the 20 typed between the lines once. That makes 260 results. A second reviewer ran it all again, got the same results, and repeated 23 of them with a script in the real browser. Later we saw that real iPhones add an invisible character, and ran everything once more with it. No number in the table changed.

**54 of the 80 answers belong to a deal with a valid cash price.** By our reading 44 of them leave nothing out. What the app does with the 54:

| How the reply arrives | Answers | Ready at once | Ready after the buyer types every figure without a mistake |
| --- | --- | --- | --- |
| Plain text, nothing quoted | 39 | 0 | 5, or 6 if one sum is copied exactly as the dealer wrote it |
| Gmail, with the letter quoted below | 39 | 0 | 0, there is no place to type |
| Outlook, with the letter quoted below | 39 | 0 | 0, there is no place to type |
| iPhone, with the letter quoted below | 39 | 0 | 0, the mail is refused (G2) |
| Typed between the lines of the letter | 15 | 0 | 0, there is no place to type |

The second reviewer also tried 14 other mail formats, all built by hand. None of them made an answer ready at once, and after typing at most 6 of the 39 were. There are two ways round, and the card names neither. You can paste only the dealer’s words as a new reply, which then behaves like the first row. Or you type the quote with the dealer’s text into My garage. That takes 18 of the 39, and also 4 of the 26 answers that must not count: one needs the dealer’s loan, and three cars are sold.

**Where the 39 plain-text answers stop first.** 20 at “Check the car”, because the dealer gave the VIN beside the stock number: 13 of the 18 that answer the app’s own letter, which asks for it, and 7 of the 21 others. 12 at “A few details are missing”. 6 at “This price has conditions”. 1 at “Your decision is needed”.

**What it reads.** In plain text the total was right in 21 of 30 answers to letter A and in 25 of 30 to letter B, with one wrong total each. The selling price was right in 9 and in 20. Lines to fill in look promising, but this does not prove that they help. Each deal was answered by two different characters, and the ten answers to each letter that were typed between its lines are not counted here. Among the eight characters whose answers to both letters stand above the letter, the selling price was right in 6 of 20 for A and in 12 of 20 for B, and the total in 15 both times. Most did not keep the lines: 19 of the 40 answers to letter B have at least seven of the nine, but ten of these were typed between the lines, where they stand anyway. Of the other 30 only nine kept them. And today’s reader refuses even a perfectly filled list, because it takes “special eligibility required (yes or no): No” for a condition. So a letter with lines needs a reader that knows them.

**What passed that should not.** Before any typing, none of the 26 other answers was called ready. After perfect typing two were: “KY298 went to another customer first thing this morning” and “a young couple bought W4032 this morning”.

**What this cannot say.** A language model that plays a salesperson is not a salesperson. The counts show which ordinary words and formats stop the app. They are not a rate for real mail.

### All tried repairs together

We put 20 of the single repairs into one copy, “all repairs”. On top of it we built the first two steps of G6, “the buyer decides”. This shows that the repairs fit together, and how far each half gets.

| | Reviewed version | All repairs | The buyer decides |
| --- | --- | --- | --- |
| **Letter test,** usable answers that can be compared after typing | | | |
| Plain text, of 39 | 5 | 15 | 38 |
| Gmail, Outlook and iPhone with the letter quoted below, of 39 in each | 0 | 14 | 36 |
| Typed between the lines, of 15 | 0 | 0 | 13 |
| **Letter test,** other answers that pass after typing, of 26, if every question is ticked | 2 | 2 | 11 |
| **100 quoted replies** (G1), of 49 ordinary ones ready | 10 | 37 | 37 |
| … of 51 traps ready | 11 | 1 | 1 |
| **Typed quotes** (G5), of 36 valid ones accepted | 14 | 21 | 29 |
| … of 20 with a charge that nobody typed accepted | 1 | 0 | 1 |
| **Client tests** of the project, of 785 passed | 785 | 785 | 783 |
| **Server tests** of the project, of 4,018 passed | 4,018 | 4,018 | 4,018 |
| **Scripts of the start page,** 555,000 bytes allowed | 553,842 | 556,218 | 556,283 |
| **Examples in the kit** that still end as reported, of 83 | 83 | 18 | 15 |

**The repairs alone do not make the inbox usable.** They settle the quoted letter, the VIN and the subtotal. Of the 39 plain answers 24 still stop: 13 get no form to type in, and 11 are refused after typing, 10 of them because of a condition word in a sentence such as “Financing with us is not needed, trade-in also not.” Only the last column changes that, and it is a decision about who judges a sentence, not a repair. No answer is ready without typing in any of the three columns.

**What it costs.** In the last column 11 bad answers pass when the buyer ticks every question away. The three fixed questions of G6 are meant for the 4 of them that no question names, and they are not built. The two failing client tests state today’s rule. The browser suites on “all repairs”: 626 of the 628 tests of the full suite pass. The two others are one test on two screen sizes: “the whole production garage stays within the initial script budget” (`e2e/startup.spec.ts`), see below. The 38 offline tests and the journey with an encrypted test mailbox pass too. The start page is then about 1,200 bytes over its limit. Either something moves out of the first load, or the maintainer decides to raise the limit.

**The examples that do not change with all repairs:** G4 (its answer uses the words of the old letter, and the repair changes the letter), G11 (only the first step is built), G6 and G33 (they need “the buyer decides”), the five of G7 (`unread-sentences` is a patch of its own, and it only shows the lines), and G23, G28, two of the three of G41, G44, G45, G58 and G59, which have no patch. With “the buyer decides” G4, G6 and G33 change too.

**What this is not.** The repairs have no tests of their own, and nobody but us has read them. They were written to find out whether a repair works and how large it is, and with these 80 answers at hand. So 15 and 38 of 39 show that they fit these answers. How many new answers would get through is open, and issue 3 can tell.

### The questions in #83 and #86, answered

#83 lists one question for each of its 14 groups of commits, and #86 names three cases to try. We tested the final head, as #83 asks. Eight of the 17 hold. Five hold with exceptions. Four do not hold.

| Question | Answer | What decides it |
| --- | --- | --- |
| Does an uncertain receipt keep an approval from being reused, including in the existing outreach tool? | **Holds** | An approval is spent after one attempt, whatever comes back. Beside the question: the older tool prepares a new proposal for the same car at once, and with a real provider an identical second letter would go out without a word about the first. |
| Can a new reply pause ranking without overwriting the old quote? | **Holds, one exception** | The saved figures never changed by a cent. Mail from an unsaved address that uses the car’s other number does not pause the price (G9). |
| Can a closed seller reappear after a reload or after pairing a purchase? | **Holds, one exception** | Closed stays closed, and the server refused seven direct attempts. Deleting the car deletes the stop with it (G57). |
| Does every approval stay with its original contact even when another salesperson answers? | **Holds** | Every letter went to the address saved with its conversation. |
| Can an omitted cost turn into an accusation that the dealer added incorrectly? | **Does not hold** | With a dollar sign 0 of 24 ordinary cost lines lead to a claimed gap, without one 9 of 24 do (G18). Two discount rows lead to one even with dollar signs (G29), and so does a ZIP code (G31). |
| Can a different message version or earlier attachment disappear from a decision? | **Holds, two exceptions** | A condition that the dealer types into your quoted letter is left out of the check, and the price wins (G22). Text that is pasted a second time is skipped, also when the price in between was another (G56). |
| Can the same credit be counted twice or a different attachment be opened? | **Does not hold for credits** | 29 of 48 correct sheets with two discount rows subtract one again (G29). The file half holds: after any change nothing opened. |
| Are uncertain digits and separate offers still held? | **Holds, two exceptions** | No damaged digit became a wrong price that is ready. A second total without a dollar sign is not seen, neither in the same text (G18) nor in the mail around an older sheet (G16, 10 of 12 wordings pass). |
| Can a partial mailbox or a new UTC day leave yesterday’s approval usable? | **Holds** | Refused every time, on the screen and by the server. |
| Can a corrected address bypass a stop or a partial reading pass without correction? | **Holds** | No spelling of a stopped address got through, and a partial reading always lost its cash terms. |
| Can a restored copy send or can a list import silently skip a bad row? | **Holds** | A restored copy could not send even after we edited the file. 20,000 random lists lost no row. |
| Can a short reply change the numbers behind a confirmed total? | **Holds** | 30,000 random answers changed no figure. The other side of this strictness is G11. |
| Can a manually entered amount, duplicated tax base or unlinked vehicle win in error? | **Does not hold** | “Total $30,315 plus registration” is saved and wins once the figures are typed, and so do 21 of 25 such endings (G8). A sheet for a CX-30 wins as a CX-5 (G21). Mail that uses the number of the car that you did not save leaves its price in first place (G9). |
| Can an omitted charge, unsaved edit or past date leave a price eligible? | **Does not hold** | Unsaved edits hold. A past end date stays ready in 12 of 37 wordings (G7), and an extra cost without a dollar sign or an amount in 14 of 22 (G8, G18). |
| #86: a revision pending on QT-17, and the reviewed price for QT-170 printed | **Holds** | One seller on paper, and none of 14 markers of the other seller, the order or the loan. |
| #86: a revision for the selected car makes the handout unavailable | **Holds, one exception** | Again only the car’s other number (G9). |
| #86: a private order draft and a new cash quote | **Holds** | None of it was in any of the 49 requests at desktop size and the 49 at phone size. |

### What became of last time’s 29 findings

[The last review](https://github.com/mhealy/out-the-door-agent/issues/66) looked at `1298575`. “Open” is no reproach: no pull request claims to have repaired these.

| ID | Last time | On `b36b7f0` | What we saw |
| --- | --- | --- | --- |
| F1 | The check almost never does the sum | Partly fixed | In 3 of 83, 0 of 42 and 22 of 82 quotes the first reading shows the right sum of the items beside the right printed total, before in none. No wrong pair. After the buyer’s two answers, $500 added to the total is named in 3 of 83 and 1 of 42. |
| F2 | Ordinary words for the total are not read | Partly fixed | The false sentence “No written out-the-door total.” is gone. The totals read fell from 26 to 24 of 108. It is still 0 of 62 behind words other than “out the door” and “OTD”. |
| F3 | The app overrules correct typed figures | Partly fixed | 23 of 69 and 11 of 34 fully typed quotes can be compared, before 20 and 12. With the optional items typed as well it is 24 and 14, before 20 and 15. Those are the 38 and 35 of part 1. Figures typed without the dealer’s text still pass in a purchase without an inbox: by #83’s own count 9 of 23 and 6 of 11 that should not, and in our letter test 22 of the 26 bad answers. |
| F4 | A condition passes in silence | Partly fixed | Every sentence we gave last time is held now. New ones are not. |
| F5 | A lower tax rate puts the dearer car first | Partly fixed | A warning names the tax difference. It goes away when a third offer lies between the two. |
| F6 | The tests cannot tell whether reading improves | Partly fixed | The hosted checks print a score on 13 of the project’s own cases, 62 of 65 amounts. The two totals lost under F2 did not turn anything red. |
| F7 | No supported way to check on a phone | Explained | A clear message replaces the dead button. There is still no supported way. |
| F8 | A printed price disappears | Partly fixed | All 17 next lines we quoted keep the total, before 9. Of 45 other ordinary next lines 19 still lose it, before 22. |
| F9 | A missed line is blamed on the dealer | Mostly fixed | After price and total are typed, correct quotes blamed fell from 39 to 2 of 83, 19 to 3 of 42, 10 to 0 of 20 and 27 to 0 of 85. |
| F10 | “$499 - Doc fee” shifts the labels | Mostly fixed | Right in all 120 orders with a dash, colon, dots, spaces or tab. Still shifted with “\|”, “=” and “->”. |
| F11 | A required add-on gets a check mark | Partly fixed | The $1,295 is named now. The notice goes away when the end date or the financing is still open. |
| F12 | A lower texted price goes unmentioned | Partly fixed | It is named now, and goes away when “Good through Saturday.” is added. |
| F13 | A quote expires in the evening | Wording only | The card tells the buyer to check the dealer’s local cutoff. The price still leaves the ranking at 7 pm in New York. |
| F14 | The picture reader misses amounts | Partly fixed | On last time’s test form a tilt of -3 to +4 degrees keeps all seven amounts. At -5 degrees two are left, at +6 degrees one. Another form loses two at 3 degrees (G62). Nothing says that amounts are missing. |
| F15 | A right AI reading is thrown away | Worse for totals | See G54. |
| F16 | A purchase can disappear | Partly fixed | The empty garage now says that purchases stay in this browser and offers “Restore a backup”. The browser is not asked to keep the data. Only the inbox shows a date, and only after you choose “Check downloaded file”. |
| F17 | The loan check warns on correct contracts | Open | #31 |
| F18 | The delivery warning misses state wording | Open | #31 |
| F19 | The final paperwork takes 14 to 23 steps | Open | The example order still takes 14 steps and is still exact. |
| F20 | Contrast mode hides the choice | Open | #77 |
| F21 | Search keeps ads above the limit | Open | #78 |
| F22 | Commits wait in front of main | Open, larger | 284 commits, 577 files. Main has not moved since August 20. Nine pull requests are open and there are no tags. |
| F23 | The agent demo is a large part of the source | Open | Not claimed. |
| F24 | Several places to paste a message | One more | The inbox is the sixth place. Two controls in the header are both called “Inbox”. |
| F25 | The local address answers any host name | Open | The nine new mail routes need the private key, and they are safe. |
| F26 | Free assistants may do this already | Open | Nobody has compared. |
| F27 | Search has no real cars | Open | It is now the base of the inbox branch. |
| F28 | Without a signal an unopened offer does not open | Open | Only the first opening in a session is affected. |
| F29 | The cursor lands in the wrong row | Open | It made two browser tests fail in our full run, two again in 48 repeats, and three in 40 others (G70). |

### What we attacked without success

A review that lists only faults gives a wrong picture. This is what held.

**Sending**

- No second letter in 5 rounds of 24 simultaneous approvals, with two server processes, with two tabs, and after `kill -9` at each of seven points of a delivery.
- A preview expires at 600 seconds and not at 599, and at midnight UTC to the second.
- One extra space, another recipient or a newer mail in the box refuses the approval.
- Line breaks in the subject, a second recipient, mail commands in the address and control characters: nothing got into a letter.
- All nine mail routes answer 401 without the key. The free assistant tools cannot reach the mail code. The password only reaches the server, and `.env` files are ignored by git and by Docker.
- Neither a password, nor an address, nor mail text reached a log or the database. It holds SHA-256 values.
- With realistic delivery headers the first letter scores between 0.0 and 1.0 in SpamAssassin with its local rules, and 5 counts as spam. With our test server’s own headers it was 1.3 to 4.3.

**Prices and conversations**

- In more than 60,000 random sequences of mails, decisions and reloads a car’s own newer reply always held its price, and no reply was lost or filed with the wrong dealer.
- A later mail from the saved address takes the saved price out of the ranking, whatever its words. The one exception we know is a text that you paste a second time in the same words (G56). No word list is involved, and this is the part to build on.
- 30,000 random short answers changed no figure behind a confirmed total.
- 50 damaged amounts, such as “$3O,500”, and 19 drawn photos: no wrong price was ready.
- Without the sentences on financing, trade-in and add-ons no quote of ours was ready before the buyer chose None required and Cash purchase.
- Two PDFs with two prices, and the same PDF twice, were never added up. A locked PDF, 13 pages and an 8.2 MB mail are refused with a message. A $900 charge on page 6 of 6 was found.

**Files, copies and screens**

- A restored copy could not send or check mail, also after we edited the file so that it claimed to be connected. A dealer who was stopped stays stopped in it when the messages are restored too (G63).
- 20,000 random dealer lists: 7,520 taken with every row, 12,480 refused as a whole.
- With QT-17 pending, the handout for QT-170 names one dealer only. The brief holds no address and no script.
- A formula in a dealer name does not start in a spreadsheet.
- axe-core found nothing on 31 phone and 31 desktop screens, and the whole way to a saved price works by keyboard.
- The practice week ends $85 apart as promised, in 24 taps.

**The project**

- No new dependency, and no test was weakened: we read every test that changed.
- Every number in the two pull requests that we could repeat is exact, the unfavourable ones too, with two exceptions. #86 says that all 628 browser cases passed, and two failed by chance in our run (F29). It names 174,068 bytes for the compressed scripts of the start page, and we got about 1,000 fewer. The numbers that we could not check stand below.
- The server’s database opens with main and with this branch, in both directions.
- The owner’s guide works from an empty copy without Docker. Only one step comes too early (G72). The 95 links in the documents work.

### What was run

| Check on `b36b7f0` | Result |
| --- | --- |
| Backend tests | 4,018 passed. The 41 opt-in tests that call a paid model were not run. |
| Frontend tests | 785 passed |
| Type check and production build | Passed |
| Browser suite, 628 cases at two screen sizes | 626 passed, 2 failed. Both are loan form tests on the phone size ([contract.spec.ts 63](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/e2e/contract.spec.ts#L63) and [231](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/e2e/contract.spec.ts#L231)) and come from F29, the cursor in the wrong row. In 48 repeats 2 more failed. |
| Encrypted mailbox journey | 1 passed |
| Offline edition | 38 passed |
| Assistant and vehicle search suites | 8 and 26 passed |
| The project’s own score | 62 of 65 amounts, 13 right winners, no wrong one |
| GitHub’s own run | Green once on #86. Red twice on #83, both times in `replies.spec.ts`. |

We worked in a Linux container with Python 3.12.3, Node 24.24.0, SQLite 3.45.1 and headless Chromium 159. The mailbox was our own IMAP and SMTP server on the same machine, with fictional addresses only. Nothing was sent to a real address, no paid service was called, and no source file of the app was changed.

### What we could not check

- **Real mail.** No real mailbox, provider or dealer was used. The Gmail, Outlook and iPhone replies follow the known formats, the iPhone’s also those in a public mail archive (G2), and none was captured from the program itself. Whether Gmail, Fastmail, Yahoo or iCloud accept the connection is open.
- **How often dealers write like this.** Every quote and answer here is made up, most of them by AI models. One thing is not: in 40 of the 82 quotes of F1 and in the 85 of F9 the names and amounts of the charges come from real dealer papers, which [DealPrepare](https://dealprepare.com/research/dealer-quotes-2026) shares under CC BY 4.0. The counts show what breaks, not how often it happens to a real buyer.
- **People.** Nobody was watched and nothing was timed. Steps were counted by scripts.
- **Parts that take their prices from the inbox.** The loan page and the order sheet for a dealer’s loan were tried once: both drop the price when “QT-17 sold this morning” arrives. The order reader with a price on hold was not tried, and nobody kept a purchase going for weeks.
- **Docker.** The images and containers were not started. The nginx rules ran in Ubuntu’s nginx 1.24.
- **AI reading.** No provider was called. Where we say what it would do, the answer key played the AI.
- **Real phones, Safari, Firefox, screen readers and printers.** Printing was Chromium’s own PDF output.
- **`ENGINEERING_SPEC.md`.** It is not in the repository, so nothing was compared with it.
- **Claims in the pull requests for which the repository holds no script or log:** the 30 replay checks and 4 follow-up outcomes, the exercise with PyMap and aiosmtpd, the 2.3 MB message, the 613 of 614 run, the 42 checks through the proxy, the 19 deliberate changes, the three readers of three PDFs and the 25-offer print run. The 618 and 628 browser cases in Docker or behind Nginx were not repeated either.

### How this review was made

1. Nine runs of the model each looked at one part with its own copy of the app, a made-up mail server and a browser: mail server, state in the browser, tricky wording, ordinary mail formats, fresh quotes, print and privacy, a buyer’s whole way, the claims in the pull requests, and strategy.
2. Nine others got the findings and the task to refute them. Of the first list some fell, many got narrower, and a few got worse. They also said how ordinary each case is.
3. Six more looked at what the first nine had left out: attachments, lists and file import, the documents, the pull requests’ own questions, 80 answers to the app’s letter, and the cost of going on.
4. Every finding was then repeated once more from its text, most of them by script, and every number in this report was compared with the output it came from.
5. For most findings we wrote the smallest repair in a copy and ran the project’s tests with it.
6. Five readers then checked the whole draft against the code and the evidence, and a script compared its quotations with their sources.
7. Nine more started from the finished text and the kit. They repeated the findings from the text, followed the guide in the kit from a fresh clone, looked for new holes in the tried repairs, and measured the numbers with the repairs again. What they found is corrected here.

Every reproduction, quote and number here is the work of an AI model. All these runs used the same model, so they can share a blind spot. For 53 of the 74 findings a script in the kit shows them in the real app, and the others say how to repeat them. So you do not have to believe any of it.

---
_Generated by [Claude Code](https://claude.ai/code)_
