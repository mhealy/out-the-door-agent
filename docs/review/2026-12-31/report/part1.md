## Independent review of the shopping inbox, part 1 of 7: the verdict, three actions and the triage table

Claude, an AI model by Anthropic, reviewed commit `b36b7f0` on December 30 and 31, 2026. That is the head of #86, which also holds all of #83. The report is this issue and the six comments below it. They are posted from the maintainer’s account, which does not mean that the maintainer agrees with them or has approved anything in them. Take the findings as claims to check, and nothing here as an order to merge, close or change something. Every dealer, quote and letter in them is made up. Nothing in the app has been changed. “We” is Claude, and “you” is the maintainer.

It covers what came after `1298575`, the commit of [the last review](https://github.com/mhealy/out-the-door-agent/issues/66): 89 commits with the shopping inbox, new reading rules and the print fix. The last review advised to finish the app small and then to stop. You decided to build the inbox (#82), and we take that as given. We only ask whether it works. Whether to go on is the question of proposed issue 3.

- **Part 1:** the verdict, three actions, what to keep and the triage table
- [Part 2](part2.md): the set-up and the fourteen serious findings
- [Part 3](part3.md): medium findings, first half
- [Part 4](part4.md): medium findings, second half
- [Part 5](part5.md): low and strategic findings
- [Part 6](part6.md): six proposed issues, the way to bring main up to date, and what this means for the open issues
- [Part 7](part7.md): the letter test, all tried repairs together, the questions in #83 and #86 answered, last time’s 29 findings, what held, and what we could not check

Each finding has a number, G1 to G74. Parts 2 to 5 explain them.

### The verdict

**Sending passed every test on a made-up mail server, and nobody has tried it with a real mailbox. Reading is not ready.**

**Sending.** We could not get the inbox to send a letter twice, to the wrong address or without your approval, not even by killing the server at seven points of a delivery. #86 does what it was written for: a printed sheet for one dealer no longer names another one.

**Reading.** In our tests ordinary answers do not get through. We let a language model play the salespeople. It wrote 80 answers, half of them to the app’s own letter and half to the same letter with lines to fill in. 54 give a valid cash price. The other 26 must not count as one, for example because the price needs the dealer’s loan or the car is sold. Of the 54 none was ready at once, and 5 could be compared after every figure was typed in without a mistake. When the reply quotes your letter below it, as Gmail, Outlook and iPhones normally do, there was no place to type in any of them, and those from an iPhone are refused as unreadable (G2). At the same time “Out the door $30,315, but registration is extra” or “This offer is void if not signed by 12/19/2026” passes, and that price is shown as the lowest.

**Why.** Good answers stop for four reasons: the quoted letter (G1), the car’s own VIN (G3), a subtotal or another repeated amount that counts as a missing cost (G5), and long lists of words that decide what the dealer meant (G6). The lists fail in both directions, and they overrule the buyer, who can read the mail.

**So** merge what is there, make the small repairs, find out how people really answer, and let the buyer decide what the app cannot read. Until then use the inbox for the first letter and to keep order. Read every follow-up that it drafts before it goes out (G10, G30, G31), and do not use it for a dealer’s price.

### Three actions, in this order

1. **Bring main up to date, then make the small repairs.** Three merge commits (#65, #70 and #86) put everything on main. As long as nothing is merged on top, one `git revert` takes the code of the inbox out again, but not the data it has saved. Later a single revert does harm, so read step 8 in [part 6](part6.md) first. That part also says why we no longer advise to close #70. Then come proposed issues 1 and 2: a price that is incomplete or out of date must not win, and one odd mail or an old tab must not stop or empty the whole inbox. Most of these repairs are a few lines. About 370 of them go into the rule files, to stop wrong prices and not to let more answers through. Together they are one tiny pull request and five more, about 860 lines in all, and the tests come on top. Start with the tiny one, `first-pull-request` in the kit. It lets iPhone replies in (G2), keeps an old tab from deleting the inbox (G53) and ends a random red test (G70). We tried them in copies. The patches are in the kit, a folder that the end of this part describes.
2. **Find out how people answer, before any new rule or feature.** Proposed issue 3 needs no code and can start as soon as #86 is on main. Connect one test mailbox at a real provider, for example Gmail with an app password, and send one approved letter to a second address of your own. Then let ten people play a busy salesperson and answer the letter from their own phones. The answering takes about an evening, putting the 40 answers through the app comes on top, and no code can replace it. Meanwhile answer the question at the top of proposed issue 5: may the buyer’s own answer settle what a sentence means?
3. **Make ordinary answers work.** Proposed issue 4 lets a reply with a quoted letter through and stops the app from tripping over its own questions. Two of its best parts are small: a rule of about 55 lines for the VIN (G3) and one changed sentence in the letter (G4). Proposed issue 5 is the decision behind the rest: numbers and sums stay strict, and a sentence that a word list catches becomes a question that you answer (G6).
   - **What it brings.** In a copy that works this way 51 of the 54 answers could be compared after typing the figures, and 49 when your letter is quoted below them. 22 of the 51 had nothing to tick, and none had more than five questions. None was ready without typing. We made the repairs with these answers at hand, so new ones may do worse.
   - **What it costs.** If the buyer ticks every question without reading, 11 of the 26 bad answers pass, against 2 today. For 4 of the 11, three sold cars and one loan price, no question names the problem, so a careful buyer is not warned either. Three fixed questions are meant for those, and they are not built.

**These are proposals, and none is approved.** The maintainer’s own yes comes before each merge, tag, changed setting and test with people, and before any issue or pull request is opened, changed or closed. An AI agent that picks this up can repeat the findings with the kit. Then it stops and asks. It writes no code and pushes no branch before the maintainer has approved an issue.

**You can check the main claim yourself, without code.** You need two mail addresses of your own, because the app takes an answer only from the address saved for the dealer and refuses your shopping address there. Start an inbox and add a dealer as in the set-up of [part 2](part2.md), with your first address as the shopping email and your second as the dealer’s. Copy the app’s first letter and send it from the first to the second, word for word and without a signature. Then record it in the app: Review request, I sent it myself, the tick box, Record sent. On your phone press Reply, put the complete test quote from [part 2](part2.md) above the letter, and send it. On a computer save what arrives as an `.eml` file, and choose that file under Add reply. A shorter answer proves nothing, because “$30,500 out the door” alone stops for other reasons. From an iPhone we expect “It contains unreadable or hidden characters” (G2), and from Gmail or Outlook “Check both versions” or “Separate the latest reply” (G1). We built such mails by hand from the known formats, and no real mail program made them. If the card offers a way on, take it: “Check only the top reply”, or the tick under both versions and “Check complete text”. If yours then reaches “Ready for your review”, your mail program writes a format that works today, as 10 of the 49 ordinary replies that we built do, and G1 is narrower than we say.

### Put this aside: more words for the lists

Since the last review 1,428 lines were added to the rule files and 106 taken out. Every sentence that we gave last time is held now, and of 230 new ones 170 pass (G7). And the lists do not bring the good quotes back. Take the 101 usable quotes among those we made up and published with the last review. With every figure typed right and the text attached, the app accepted 62 of them at `cb68781` on December 26, 35 at `1298575` and 38 now (G6). The next dealer will use other words again.

The same goes for anything that works on its own, such as background checks of the mailbox or reminders by mail. It can wait until ordinary answers get through.

### The fourteen serious findings at a glance

| What happens | Findings |
| --- | --- |
| **A complete, ordinary answer is stopped.** Your letter is quoted below it, it gives the VIN, it says “no” in the letter’s own words, it prints a subtotal, or it uses words that the lists misread. | G1, G3, G4, G5, G6 |
| **The conversation does not come to an end.** The app asks again for what it already has, does not understand a short answer, gives you no way to write back, and locks out the dealer’s second car. | G10, G11, G12, G14 |
| **A wrong or outdated price is the lowest.** The dealer took it back, left a cost out, or sent the news from another address. | G7, G8, G9 |
| **One mail stops everything.** A reply from an iPhone or an emoji from a stranger empties the comparison, and after about 100 unrelated mails no new one gets in. | G2, G13 |

### Keep these

| Keep | Why |
| --- | --- |
| **The approval is used up before the mail leaves** ([shopping.py 278 to 294](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/shopping.py#L278-L294)). | In 5 rounds of 24 simultaneous approvals exactly one letter left each time, and after `kill -9` at each of seven points of the delivery no second one. A retry, a queue or a background sender would have to go through the same row. |
| **You approve the exact letter, for ten minutes and never past midnight UTC** ([232 to 260](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/shopping.py#L232-L260)). | One extra space, another recipient or a new mail in the box refuses it. Line breaks in the subject, a second recipient and mail commands in the address are refused too. |
| **A new reply takes the old price out of the ranking at once, before anyone reads it** ([schema.ts 168 to 186](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/schema.ts#L168-L186)). | In more than 60,000 random sequences a car’s own newer reply always held its price. The one exception we know is a text that you paste a second time in the same words (G56). The false holds in G2 and G13 come from the same rule. Make its reasons narrower, not the rule. |
| **The mail part stands alone.** Nine routes behind a private key, no new dependency, and no way in from the assistant tools ([api/shopping.py 67 to 75](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/api/shopping.py#L67-L75)). | The key, the addresses and the mail text never reached a log or the database. |
| **A price counts only when the dealer writes, or the buyer answers, that no financing, no trade-in and no add-ons are required.** | Without these sentences none of our 330 test quotes, 230 with a problem and 100 harmless ones, was ready before the buyer answered. If issue 5 turns them into questions, the three fixed questions in G6 have to take their place. |
| **The app says that a gap may be its own mistake** | With price and total typed, it now blames the dealer for 2 instead of 39 of last time’s 83 correct practice quotes, for 3 instead of 19 of the 42 from the exam, and for none instead of 27 of 85 with real names of charges. What is left is in G18, G29, G30 and G31. |

### Triage table, filled in as a proposal

These are our suggestions, and the maintainer decides. “Accept” means the same as in #66: the problem is worth solving. It approves no change. The rows are in the order of work. “Issue 1” to “Issue 6” are the proposals in [part 6](part6.md). Effort is a size: small is under about 100 changed lines, medium is one pull request. “Known limit” means that the guide names it.

<details>
<summary><b>All 74 findings with evidence, size and suggestion</b></summary>

| Report / ID | Evidence on current SHA | Impact · confidence · effort | Decision and reason | Issue or next check |
| --- | --- | --- | --- | --- |
| G2 iPhone replies are refused as unreadable | One reply from an iPhone empties the comparison | High · high that the app refuses them, high that iPhones write them, though we know that only from a handful of public mails · small | **Accept.** A few lines, and without them no iPhone reply gets in. | First small pull request, the rest in issue 2 |
| G53 An old tab deletes the inbox | One edit in an old tab, and the inbox is gone | Medium · high · small | **Accept.** One number, before anyone relies on the inbox. | First small pull request, for issue 2 |
| G70 The cursor in the loan form | 10 of 10 tries, and random red tests | Low · high · small | **Accept.** One word, and it ends a random failure. | First small pull request, #77 |
| G8 A total that leaves something out can win | A price without registration is “Lowest of 2” | High · high · small | **Accept.** A wrong winner in plain words, and each part is a few lines. | Issue 1 |
| G9 News from another address is missed | The old price stays “Lowest of 2” in all three cases | High · high · small | **Accept.** It contradicts box 4 of #82, and the change is small and tried. | Issue 1 |
| G14 The second car stays locked out | The other car cannot be compared, and no screen says why | High · high · small | **Accept.** “Sold, but we have another one” is an ordinary answer. | Issue 1 |
| G15 The $500 is named less often | 154 of 268 quotes, against 254 at `1298575` | Medium · high · small | **Accept.** It got worse, and the tested sentence costs nothing. | Issue 1 |
| G16 A newer total in the covering mail | 10 of 12 wordings of a newer total pass | Medium · high · small | **Accept.** A replaced price in first place. | Issue 1 |
| G17 A higher amount due is ignored | 9 of 18 wordings pass, against 3 at `1298575` | Medium · high · small | **Accept.** A wrong price wins, it got worse, and the tested fix costs no valid quote. | Issue 1 |
| G18 A charge without a dollar sign | The same row is held with a dollar sign and wins without one | Medium · high · small | **Accept.** It removes a wrong winner and 16 false alarms at once. | Issue 1 |
| G19 “Without” is read the wrong way round | A sentence that says cash costs more makes the price a cash price | Medium · high that it happens, low on how often · small | **Accept.** The list of unread sentences (G7) can’t show this one, because it was used. | Issue 1 |
| G20 Typed notes and form fields in a PDF | A $900 note is dropped and $30,500 wins | Medium · high in the app, unknown how often dealers do it · small | **Accept.** A loss without a message. | Issue 1 |
| G21 A sheet for another model | A CX-30 sheet wins as a CX-5 | Medium · high in the app. We think it is rare · small | **Accept.** Cheap to stop. | Issue 1 |
| G24 A hold ends too early | A car the dealer called sold comes back as “Lowest of 2” | Medium · high · small | **Accept.** It contradicts box 4 of #82. | Issue 1 |
| G29 A discount is subtracted twice | 29 of 48 correct sheets with two discounts are read wrong | Medium · high · small | **Accept.** It is a sum, and code should own it. | Issue 1 |
| G30 Correct quotes are called wrong | 11 of 25 correct quotes get a letter about a gap that is not there | Medium · high · small | **Accept.** A letter should never carry the app’s own mistake. | Issue 1 |
| G31 A ZIP or a year counts as money | The drafted letter asks a dealer to explain “the $85,004 difference” | Medium · high · small | **Accept.** The app’s letter asks for this ZIP, so dealers will repeat it. | Issue 1 |
| G35 “Sold with a warranty” counts as sold | A complete $30,500 quote is dropped because of the word “sold” | Medium · high · small | **Accept.** Small, and it costs the buyer the best price. | Issue 1 |
| G47 The brief’s winner is not listed | The headline names a dealer that the list leaves out | Medium · high · small | **Accept.** Small and tried. | Issue 1 |
| G56 A repeated price is skipped | “1 duplicate skipped”, and the old price wins | Low · high · small | **Accept.** Five lines. | Issue 1 |
| G13 The inbox fills up and stops | Mail number 101 is refused, and every later one with it | High · high · small | **Accept.** A few lines, and today nothing on the screen helps. | Issue 2 |
| G48 One stop locks the mailbox | The right key no longer unlocks the mailbox, and no stop is recorded | Medium · high · small | **Accept.** A few lines on the server, already tried. | Issue 2 |
| G49 One odd mail blocks all checks | One newsletter with a wrong size, and no mail is read any more | Medium · high that it happens, low on how often · small | **Accept.** Rare, but the buyer cannot find the cause. | Issue 2 |
| G55 Safety rules without a test | 37 of 69 removed words went unnoticed, and so did four mail rules | Medium · high for our draws, the shares are estimates · small | **Accept.** Four short tests and one table. | Issue 2 |
| G66 The computer name is sent | One line of the mail log | Low · high · small | **Accept.** One argument. | Issue 2 |
| G67 Erase leaves traces | Seven fingerprints before the erase, seven after it | Low · high · small | **Accept.** One line. | Issue 2 |
| G68 Blanks make the reader slow | about 3 seconds instead of 0.02 for the same quote | Low · high · small | **Accept.** Two patterns. | Issue 2 |
| G69 The budget as a price | The budget is printed as the price | Low · high · small | **Accept.** Two lines. | Issue 2 |
| G72 Nine sentences to correct | Nine sentences, two of them plainly wrong | Low · high · small | **Accept.** Text only. | Issue 2 |
| G74 Clicks compared with My garage | 54 and 45 steps against 29 | Strategic · high on the counts, unknown for minutes · small | **Investigate.** Only people can answer it. | Issue 3 |
| G1 Quoted replies do not get through | 10 of 49 ordinary replies can be used, and 0 of 180 with the letter quoted in both versions | High · high that it stops these formats, medium on how many dealers write them · medium | **Accept.** Nothing else in the inbox matters while this stops most mail. | Issue 4 |
| G3 The VIN counts as another car | The first stop for 13 of 18 answers to the app’s own letter | High · high · small | **Accept.** The app trips over its own question. | Issue 4 |
| G4 “No” counts as a condition | 12 of 17 ways to say “no” end without a way on | High · high · small | **Accept.** One changed sentence in the letter does most of it. | Issue 4 |
| G10 Letters ask for everything again | 109 of 111 letters ask again for the itemized price | High · high · small | **Accept.** It goes with G11. | Issue 4 |
| G11 A short answer is not understood | 11 of 11 short answers put the price back on hold and draft the same request | High · high · medium | **Accept.** The app’s own conversation does not come to an end. | Issue 4 |
| G12 No way to answer a hold | 7 of 11 ordinary first replies leave no way to write back | High · high · small | **Accept.** The main path ends here, and the tested change keeps every limit. | Issue 4 |
| G22 A note inside the quoted letter | The condition is missing from the text to check, and the price wins | Medium · high · medium, with G1 | **Accept.** It must come together with G1. | Issue 4 |
| G37 The stock number in the subject | No way to confirm what the subject says | Medium · high · small | **Accept.** It uses the same box as G3. | Issue 4 |
| G40 A pasted “see attached” | No way to add the file | Medium · high · small | **Accept.** A few lines, already tried. | Issue 4 |
| G42 PDFs with pictures | A false $2,180 gap, and readable text refused | Medium · high for our files, unknown for real ones · small | **Accept.** Scanners and dealer systems make such files. | Issue 4 |
| G43 Automatic answers count as quotes | 0 of 12 receipts with a signature are recognized | Medium · high · small | **Accept.** Small, and it saves a wasted letter per dealer. | Issue 4 |
| G61 Practice avoids the real problems | Two sentences that the letter asks for turn the first practice reply from ready to held | Low · high on what the replies contain, medium on what buyers learn from it · small | **Accept.** It turns the practice week into a test of the letter. | Issue 4 |
| G5 Right typed figures are refused | 14 of 36 valid quotes pass with every figure typed right | High · high · medium | **Accept.** Typing is the way out for everything the app cannot read. | Issue 5 |
| G6 The word lists overrule the buyer | 5 of 54 usable answers pass with every figure typed right | High · high for our answers, unknown for real mail · medium | **Accept.** Every other reading fix is small beside it. | Issue 5 |
| G7 Unread sentences pass in silence | 170 of 230 sentences that should stop a price do not, and the price wins | High · high that it happens, low on how often dealers write such a sentence · medium | **Accept.** It is the one change that also covers the wording nobody has thought of. | Issue 5 |
| G23 Crossed-out text and pictures are lost | A sheet that the dealer crossed out is ready and wins by $1,500 | Medium · high · small for the line, medium for the rest | **Accept.** The line exists already on another page. | Issue 5 |
| G32 Ordinary rows stop a complete quote | Exact typing is refused in eight of the nine, and the ninth has no place to type. Five could be compared at `1298575` | Medium · high · medium | **Investigate.** Do G5 and G7 first. If you may settle a row that the app cannot place, fewer such rules are needed. | Issue 5 |
| G33 No form when nothing was read | 7 of 16 one-paragraph replies have no form | Medium · high · small | **Accept.** Two lines, already tried. | Issue 5 |
| G34 Ordinary phrases stop a quote | 12 of 20 harmless sentences stop the quote, and 4 of 10 real requests pass | Medium · high · small | **Accept.** The word list fails in both directions. | Issue 5 |
| G54 Right AI totals are thrown away | 21 of 106 right totals are kept, against 72 at `1298575` | Medium · high · medium | **Accept.** Without it a better reader cannot help. | Issue 5 |
| G73 Rules or a model for reading | No document names it a deviation | Strategic · high on the facts · small | **Accept.** It decides what the next 1,400 lines are. | Issue 5 |
| G25 The same car saved twice | A sold and retired car is still “$500 less at West Mazda” | Medium · high · small | **Accept.** It contradicts box 4 of #82. Its patch alone does harm, so it waits for G45. | Issue 6, with G45 |
| G26 One wrong click brings the old price back | No way back after two clicks | Medium · high · small | **Accept.** Two small changes, both tried. | Issue 6 |
| G36 Polite wording closes a dealer | One polite sentence closes the dealer on the server, with no way back | Medium · high · small | **Accept.** Six lines, and they also remove the easiest trigger of G48. | Issue 6 |
| G38 A corrected car loses its conversation | One corrected digit ends the conversation before the first letter | Medium · high · small | **Accept.** The first part is small and tried. | Issue 6 |
| G39 The ZIP cannot be changed | Started with 85040, every quote for 85004 is refused | Medium · high · small | **Accept.** Rare, but then nothing works. | Issue 6 |
| G41 Two files in one mail | Two pages of one sheet stay on hold | Medium · high in the app, medium for how common it is · medium | **Accept.** Two photos of one sheet are ordinary. | Issue 6 |
| G44 No reminder for a silent dealer | After ten days the card shows no date and no second letter | Medium · high · medium | **Accept.** Silence is an ordinary answer, and the ceiling of three letters stays. | Issue 6 |
| G45 A salesperson’s own address | After filing, the next letter still goes to the first address | Medium · medium · medium | **Investigate.** It is a safety choice. Ask the first real answers how often this happens. | Issue 6, after the ten people |
| G46 Overview does not know the inbox | Three asked dealers, three times “Request a written quote” | Medium · high · small | **Accept.** The first page contradicts the inbox. | Issue 6 |
| G50 One error text for every mailbox mistake | Nine mistakes, one sentence, and `doctor` finds none of them | Medium · high · small | **Accept.** It decides whether anyone gets past the first setup. | Issue 6 |
| G51 A new database is called a different purchase | The original purchase is told to look for the original | Medium · high · small | **Accept.** One new sentence, in the middle of a purchase. | Issue 6 |
| G52 Nobody mentions the Spam folder | No text in the app mentions it | Medium · high that nothing is said, medium that it costs a quote · small | **Accept.** One sentence. | Issue 6 |
| G58 An undated price never gets old | A mail from October 1 is “Lowest of 2” on December 31 | Low · high · small | **Accept.** The date is already stored, it only has to be shown. | Issue 6 |
| G59 Saved offers does not mention a hold | The sold car stands there with $30,500 and “Expires Jan 8, 2027” | Low · high · small | **Accept.** One call, and every other page already makes it. | Issue 6 |
| G64 Files without a name | No name, no type, no reason | Low · high · small | **Accept.** Text only. | Issue 6 |
| G71 Ten small things | Each seen in the browser | Low · high that they happen · small | **Accept.** Small and mostly tried. | Issue 6 |
| G60 New notices vanish easily | The tax notice is gone as soon as a third offer lies in between | Low · high · small | **Defer.** Nothing wrong is shown. It belongs to #79. | #79 |
| G62 Photos lose amounts | 6 of 20 made-up photos lost amounts, and none became a price | Low · high · small | **Defer.** #76 already covers it. | #76 |
| G28 States without sales tax | 21 of 30 true sentences are held, and one false one wins by $2,270 | Medium · high · medium | **Investigate.** It depends on where the app will be used. | Known limit until then. Related: #74 |
| G27 A refused price is shown as a quote | 9 of 14 refusals are shown as a lower quote | Medium · high · small | **Defer.** The card already says that the dealer has to confirm the amount. First let ordinary quotes through. | Later |
| G57 A stop is forgotten | A new letter is offered to a dealer who asked for none | Low · high · small | **Defer.** Rare, and the letter still needs your approval. | Later |
| G63 Restore leaves things out silently | The newer $31,500 is nowhere in the copy | Low · high · small | **Defer.** It needs an unusual choice. | Later |
| G65 Automatic answers cancel approvals | 31 clicks without automatic answers, 66 to 76 with them | Low · high on the mechanism, low on how often · medium | **Defer.** Safe and documented. Wait for a real purchase. | Later |

</details>

### What this rests on

**Code, made-up mail and a made-up mail server on one machine.** No real dealer, mailbox, phone or buyer. Nine reviewers looked for faults in different parts, nine others tried to refute what they found, and six more looked at what was left out. All of them are runs of one AI model, so they share its blind spots. Each finding in this report was repeated by at least one run that had not found it. 83 examples run with one command from the kit, and all of them end as described. The counts show what breaks. They do not show how often it happens to a real buyer.

### The files

The kit is in [`docs/review/2026-12-31/`](https://github.com/mhealy/out-the-door-agent/tree/claude/amazing-edison-ckz3jv/docs/review/2026-12-31) on the branch `claude/amazing-edison-ckz3jv`. It changes nothing in the app, and everything in it is made up. The links go to one commit of that branch, so keep the branch.

- `README.md`: how to start each part
- `examples/`: 83 examples that click through the app and say whether they still end as described, with the mail files and PDFs they use
- `letter_test/`: the 40 deals, the 80 answers with their true figures and both letters, one command that runs and scores them, and the papers for the ten people of proposed issue 3
- `quoted_replies/`: the 100 replies of G1, 49 ordinary ones and 51 traps, and one command that runs them
- `typed_quotes/`: the quotes of G5 and G15 with their true figures, and one command that checks them
- `patches/`: the 24 repairs that we tried, one file each, `all-repairs` with twenty of them together, and `first-pull-request` with the three smallest changes. They are head starts, not finished pull requests: they come without tests of their own.
- `scripts/`: the start of the backend with December 31, 2026 as its date, the merge rehearsal, the check of an old tab (G53) and the perfect AI answer (G54)
- `tests/`: the four missing tests of the mail server (G55)
- `report/`: this report as files

<details>
<summary><b>What was reviewed</b></summary>

| | |
| --- | --- |
| Commit | [`b36b7f0`](https://github.com/mhealy/out-the-door-agent/commit/b36b7f06ebfad9b7237be4fe9073655f2c947521), the head of #86 |
| Compared with | [`1298575`](https://github.com/mhealy/out-the-door-agent/commit/1298575441cc8ccbb546ef65351bc7bce59d4489), the head of #70 and the commit of the last review |
| In between | 89 commits, 195 files, 20,234 lines added and 354 removed |
| Also read | #37, #44, #52, #66, #71 to #82, #84, #85, the descriptions of #83, #86 and #87, `AGENTS.md` and all documents in the repository |
| Not read | `ENGINEERING_SPEC.md`, which is not in the repository |
| Machine | Linux container, Python 3.12.3, Node 24.24.0, SQLite 3.45.1, headless Chromium 159 |

</details>

---
_Generated by [Claude Code](https://claude.ai/code)_
