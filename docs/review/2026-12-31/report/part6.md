## Independent review of the shopping inbox, part 6 of 7: proposed issues, the way to main, and the open issues

Claude, an AI model by Anthropic, wrote this. “We” is Claude, and “you” is the maintainer. It is posted from the maintainer’s account, which does not mean that the maintainer agrees with it or has approved anything in it. [Part 1](part1.md) has the verdict, the triage table and the link to the kit.

### Six proposed issues

**None of the six is approved.** They stand in the order of work. Issues 1 and 2 are small repairs. Issue 3 tries a real mailbox and ten people, needs no code and can run beside them. Issues 4 and 5 make the inbox usable, and 6 is a list for later. One small pull request comes before all of them. It has three changes and ten new lines: characters that show nothing no longer refuse a mail (G2), the browser database gets a new number (G53), and the cursor in the loan form lands in the new row (G70, #77). It is ready to try as `first-pull-request` in `patches/`. After that keep one open pull request at a time, from main, under about 400 changed lines.

**Two answers cost no code and decide how much of the rest you need:** what the ten people in issue 3 write, and your own yes or no at the top of issue 5. The buyer’s answers do more than our new reading rules. In a copy with these answers and our other repairs, but without the new rules, 25 of the 39 plain answers of the letter test could be compared after typing. That copy is not in the kit. With all twenty repairs and without the buyer’s answers it was 15, and with both 38. Issue 1 adds about 370 lines to the rule files, although part 1 asks you to stop adding words. It is there to stop wrong prices, and not to let more answers through.

**To paste one of them,** put this line first: “From the review of December 31, which explains the G numbers, the set-up and the kit. ‘We’ is the reviewer and ‘you’ is the maintainer.” They follow the fields of the repo’s own issue form. We searched the open and the closed issues, and each proposal names the ones it touches.

**The patches are head starts, not finished work.** They come without tests of their own. Write the failing test first. Most patches hold repairs for several issues, and some also hold one that we suggest to defer (G27, G57, G60 and G63). The table in `patches/README.md` says which, so take only the lines for the findings you work on.

- Each patch is made for `b36b7f0` itself, and `buyer-decides` goes on top of `all-repairs`. The project’s client and server tests pass with every one of them, except for two that state today’s rule and fail with `buyer-decides`.
- One after the other they do not all fit. In the order of the issues, when each one that conflicts is left out, 11 of the 20 applied, 3 needed `git apply --3way` (`sold-with`, `write-to-the-dealer`, `same-car-twice`) and 6 ended in conflicts (`conditions-and-bare-amounts`, `zip-month-and-plates`, `mailbox`, `ordinary-replies`, `repeated-sums`, `dealer-address`). `all-repairs` shows how twenty of them fit together, so take the lines from there once the first pull request is in.
- The scripts of the start page have 1,158 bytes left under their limit of 555,000, and the twenty repairs together need 2,376. When that test turns red, the maintainer decides what moves out or whether the limit grows.

<details>
<summary><b>Issue 1: a price that is incomplete or out of date never wins, and the app never blames the dealer for its own slip</b></summary>

**Kind of work:** Bug · **Size:** three pull requests, about 650 lines in the patches

**Who needs this and why?** A buyer who drives to the lowest price in the list. Today that price can leave out the registration (G8), belong to a car that was sold this morning (G9), or be $900 too low because of a note on the PDF (G20). And a dealer who gets a drafted letter about an “$85,004 difference” that is the buyer’s own ZIP code (G31).

**Scope**

1. **News about a car takes its price out, whoever sends it.** First let the buyer finish a retired conversation that holds another car (G14), because the next step creates more holds. Then G9 and G24.
2. **A total with something missing never supports a price.** G8, G17, G18, G19, G16, G20, G21, G56 and G47.
3. **No false gap, and a true one is named.** G15, G30, G31, G29 and G35. When the left-out row explains the whole difference, as “Cargo tray 299” does in G18, the card asks about the row and names no gap. With the patches for G15 and G18 together it still says “$299.00 below the written total”.

**Not in scope:** new words for the lists of withdrawals and conditions. G19 and G35 only correct how words that are already there are read. G7 belongs to issue 5. G25 waits for G45 in issue 6, because its patch alone takes away the only way to write to a salesperson.

**Acceptance criteria**

- The examples in the kit for these findings no longer say “as reported”, and what they print then is what the finding expects.
- With both offers from the set-up saved, none of the replies in G8, G17, G18, G16 and G20 is “Lowest of 2”.
- After the figures are typed, the $500 is named in at least 29 of the 30 quotes with a wrong total in `typed_quotes/`, and in none of the same quotes with the right one.
- The letter test reads no total wrong any more, and the project’s own score stays at 62 of 65 or better. `score.py` names the wrong totals. Today they are two, A17 and B24, and in both the ZIP code is taken for the total.

**Verification plan:** the backend and frontend suites, the browser suite, and `node ../docs/review/2026-12-31/examples/run.cjs` from the root of the repository, before and after.

**Head start:** `holds`, `rows-and-extra-costs`, `conditions-and-bare-amounts`, `corrected-total`, `attachments`, `listings-and-copies`, `gaps-and-short-answers`, `zip-month-and-plates`, `two-discounts` and `sold-with` in `patches/`.

**Needs:** #86 on main. **Related:** #44, #71, #74, #75, #76, #80.

</details>

<details>
<summary><b>Issue 2: one odd mail or an old tab cannot stop or empty the inbox</b></summary>

**Kind of work:** Bug · **Size:** two pull requests, about 200 lines in the patches

**Who needs this and why?** A buyer who leaves the mailbox connected for a few weeks. One mail that the app can’t read empties the comparison (G2), mail number 101 stops every dealer (G13), and an old tab deletes everything with one edit (G53).

**Scope**

- The small pull request before issue 1 already holds the new number of the browser database (G53) and the characters that show nothing (G2). Both have to be there before anyone relies on the inbox.
- The second half of G2: a mail that still can’t be read keeps its sender, subject and date. Then G13, G49 and G48.
- The four missing tests for the mail server and one table of example sentences for the word lists (G55).
- The small ones: G66, G67, G68 and G69.
- The sentences in the guides, the README, Help and the dialogs that are not true (G72).

**Not in scope:** background checks of the mailbox, more providers, OAuth.

**Acceptance criteria**

- A mail from an unknown sender that the app can’t read is held under its sender, subject and date, and changes no price.
- With 100 mails put aside, the next check reads new mail.
- A tab of `1298575` or of `b36b7f0` cannot save once the repaired version has opened the garage, and a test fails when a new stored field comes without a new number.
- Removing any of the four mail rules in G55 turns a test red.

**Verification plan:** the suites, the encrypted mailbox journey, and `examples/mail_bench.py` from the kit, which plays a mail server with one bad mail.

**Head start:** `mailbox`, `full-inbox`, `stop-lock` and `screens-and-stored-data` in `patches/`, the part about unreadable mails from `ordinary-replies` (`mailHeader`), and the four tests in `tests/`.

**Needs:** #86 on main. **Related:** #77, #82.

</details>

<details>
<summary><b>Issue 3: try a real mailbox once, and let ten people answer the letter</b></summary>

**Kind of work:** Investigation or decision · **Size:** no code to find out, and one small pull request for the result

**Who needs this and why?** Everyone who would build more. Nobody has seen yet what a real mailbox does with this inbox, or how a person answers its letter. Our mails were built by hand, and our 80 answers come from a language model.

**Scope**

1. **A real mailbox, once.** [The guide](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/SHOPPING_INBOX.md#L221) asks for this owner trial, and nobody has done it. Connect one dedicated test account at a real provider. Gmail needs an app password, and Outlook.com cannot work today (G50). Approve one letter to a second address of your own, answer it from your phone, and press Check mail. Write down whether it arrived, in which folder, and what the app read.
2. **Ten people.** You invite ten people who have not seen the app, and you run the evening. As [BUYER_STUDY.md](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/BUYER_STUDY.md) asks, each person agrees first and may stop at any time. An AI agent may print the papers and count the answers. It contacts nobody and sends nothing. Each person gets four fictional deals on paper, three with a valid cash price and one without, and answers four letters from their own phone or mail program, as a busy salesperson would. Two of the letters are the app’s own, two are the same letter with lines to fill in, and all have the changed sentence from G4. `letter_test/people.py` in the kit prints the papers and the letters.
3. **Count.** Save each answer as the file that the mail program made, outside the repository. One command in the kit puts these files through the app, once in the version on main and once in a copy with `all-repairs` and `buyer-decides`. Have the first small pull request in by then, because before it the app refuses every answer from an iPhone (G2). For each letter it counts, among the 15 answers with a valid cash price, (a) how many can be compared after typing the figures as that mail groups them and (b) in how many the total and the selling price are both read right without typing. It also names the other answers that pass.
4. **Decide with rules that are fixed before the first answer.** If (a) is under 9 of 15 for both letters, also in the copy, say in the guide that most free answers cannot be compared, and build nothing more. Use the letter with lines if it is ahead in (b) by at least 3 of 15, and teach the reader its last line first: “Dealer financing or trade-in required (yes or no): No” still counts as a condition, today and with all repairs. Otherwise keep the app’s own letter. A letter is easy to change again, so a small lead is enough.
5. **Say in the README what works and what does not.** Only then comes the test with buyers that #72 asks for, with minutes measured (G74). We suggest twelve people with two matched weeks each. [BUYER_STUDY.md](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/docs/BUYER_STUDY.md) plans eight and says itself that this is too few to prove anything: all eight would have to be faster. Of twelve, ten are enough.

**Not in scope:** real dealers, real purchases, recruiting in public.

**Acceptance criteria**

- The result is in the repository, also when it is bad.
- #72 holds a decision to go on or to stop.

**Verification plan:** a second count of the 40 answers by hand, by someone who does not know the first one. Put the same files through the app again after issues 4 and 5.

**Needs:** #86 on main, and nothing else. **Related:** #34, #72, #73.

</details>

<details>
<summary><b>Issue 4: an ordinary answer gets through, and you can answer back</b></summary>

**Kind of work:** Bug · **Size:** three pull requests, about 480 lines in the patches, 250 of them already in issue 1

**Who needs this and why?** Every buyer who writes to a dealer. A dealer presses Reply, answers what the letter asked, and signs. That answer stops today, for reasons that have nothing to do with its price.

**Scope**

1. **The letter and its answers.** Change the one sentence in the letter (G4), and let one stock number and one VIN be the same car (G3). The practice dealers then answer every question of the letter (G61), so that the existing practice test guards both together.
2. **The format of a reply.** The quoted letter (G1) together with the condition typed into it (G22), never one without the other. Then G37, G43, G40 and G42.
3. **The conversation goes on.** “Write to this dealer” for every hold (G12), a letter that asks only what is open (G10), and a short answer that completes the quote it belongs to (G11).

**Not in scope:** guessing which car an unnamed reply is about, mail formats that nobody has sent.

**Acceptance criteria**

- The test quote as an ordinary reply from Gmail, Outlook, an iPhone and a web form reaches “Ready for your review”.
- In the letter test no answer stops at “Check the car” any more (20 of the 39 plain ones do today), and at most 2 of the 39 stop at “Check both versions” when the letter is quoted below them (today all 39 in the forms of Gmail and Outlook do, and those from an iPhone are refused). The saved answers from issue 3 go through the app once more, and the counts stand in the pull request. More of them get through only with issue 5.
- Of the 51 trap replies in the kit only the one passes that no rule recognizes. It passes today as well.
- With the figures of the test quote, a line “Required add-ons: none” can be settled with None required. “It does not require dealer financing or a trade-in.” stays ready, and “Yes, dealer financing is required.”, “A trade-in is required.”, “Price includes a military rebate.” and “Required add-ons: window tint.” stay held (G4).
- After the short answer in G11 the $30,500 is still on the card.
- From each of the seven replies in G12 the buyer can send one approved letter.

**Verification plan:** the suites, the kit’s examples and its 100 quoted replies, and the saved answers from issue 3. An AI agent sends no mail.

**Head start:** `ordinary-replies`, `write-to-the-dealer`, `conditions-and-bare-amounts`, `gaps-and-short-answers` and `attachments` in `patches/`. The 100 replies for the first one are in `quoted_replies/`.

**Needs:** issue 1, step 1, and the answers of issue 3, because they show what real mail programs make. **Related:** #48, #68, #76, #82.

</details>

<details>
<summary><b>Issue 5: numbers stay strict, words become questions</b></summary>

**Kind of work:** Investigation or decision, then a feature · **Size:** two pull requests, about 330 lines in the patches besides those from issue 1

**Who needs this and why?** A buyer whose dealer writes in their own words. With every figure right, 49 of 54 usable answers are refused today. With 20 of our repairs together it is still 39, and what stops 25 of these is a word (G6). The same lists let 170 of 230 bad sentences through (G7). More words make the first number worse and barely help the second.

**Decide first:** may the buyer’s own answer settle what a sentence means? You can answer this now, before any code. If yes, the maintainer writes or approves one paragraph for `AGENTS.md` (G73) before anything is built. Only then may the two client tests change that state today’s rule. `patches/README.md` names them. If no, say in the guide that most free-text replies cannot be compared, and add no more words.

**Scope**

- Every amount stays strict: sums, figures that are not in the text, amounts that nobody typed. Unread mail and other conversations hold as today.
- A written end date that has passed stays a hold, as [the README](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/README.md#L68-L69) promises. The tried patch lets the buyer answer it away, so change that part.
- When a word list catches a sentence, the app shows that sentence with a question, and the buyer answers it.
- Three fixed questions before any price counts: still for sale, open to you for cash without a trade-in or a special group, sales tax in the total.
- “The price check did not use these lines” above the tick box, with the lines (G7).
- A form to type the figures in every case (G33, G5, G32, G34), and a cited AI total that is asked about and not dropped (G54).
- Crossed-out words and pictures are named (G23).

**Not in scope:** new sentences for the lists. A model that reads mail without being asked. G27, which we suggest to defer.

**Acceptance criteria**

- For each of the 26 bad answers of the letter test an amount stops it, or a question on the screen names the problem.
- “This price requires financing with our lender.” cannot be accepted without a question that quotes it, and an end date that has passed cannot be ticked away. Both are held today, so this must not get worse.
- Of the 20 quotes in `typed_quotes/` with a charge that nobody typed at most one passes when every question is ticked, as today.
- The letter test stays at 51 of 54 or better as plain text and at 49 or better with the letter quoted, with at most five questions besides the three fixed ones. This only guards against going back, because the patch was written with these answers at hand. The proof is the saved answers of issue 3.
- `AGENTS.md` says who decides what a sentence means.

**Verification plan:** `letter_test/` and `typed_quotes/` from the kit before and after, and the saved answers of issue 3 once more, with all numbers in the pull request.

**Head start:** `repeated-sums`, `form-for-any-price`, `unread-sentences`, `rows-and-extra-costs`, `zip-month-and-plates`, `gaps-and-short-answers`, and `buyer-decides` on top of `all-repairs`. The three fixed questions are not built.

**Needs:** issues 1 and 4, the result of issue 3 and your yes. **Related:** #44, #52, #71, #74, #75.

</details>

<details>
<summary><b>Issue 6, a list for later: every hold says what to do next</b></summary>

**Do not open this one yet.** It is the list for the time after issue 5. If the inbox does not go on, most of it is not worth doing.

**Kind of work:** Feature or improvement · **Size:** several small pull requests, one issue for each group

**Who needs this and why?** A buyer who made a mistake or got an unusual answer. In each of these cases the app holds something and names no way on.

**Decide first:** may the app offer a second letter to a dealer who has not answered (G44)? May a sender that the buyer has checked become the new address (G45)?

**Scope:** G26, G36, G38, G39, G41, G44, G45 together with G25, G46, G50, G51, G52, G58, G59, G64 and G71.

**Not in scope:** anything that sends by itself, and a second car for one address.

**Acceptance criteria:** for each of them the “Done when” line of the finding.

**Verification plan:** the suites, and the kit’s examples for these findings before and after.

**Head start:** `until-monday`, `dealer-address`, `listings-and-copies`, `mailbox`, `holds`, `same-car-twice` and `screens-and-stored-data` in `patches/`.

**Needs:** the result of issue 3, and issues 4 and 5. **Related:** #82.

</details>

### The way to bring main up to date

Main has stood at `6378210` since August 20. #86 is 284 commits ahead of it and holds everything from #29, #62, #65, #70 and #83. In the last review we advised to merge #65 and to close #70 without merging, and you left both open in #66. Closing #70 is no longer the cheap way. The inbox was built on it, and taking the inbox without vehicle search gives conflicts in 20 files. We tried the ways below in a throwaway copy of the repository that cannot push, and `scripts/try_merge.sh` in the kit repeats that. #83 asks not to merge the combined branch as a shortcut. This order respects that, because each part stays its own step. **None of these steps is approved. Each one waits for the maintainer’s own yes, and an AI agent does none of them.**

**Main’s own backend check would fail today.** Its last run, from August 20, is green. But #87 only adds the files of the last review, and it fails that check, because main does not pin its packages and the current LangGraph release has one more column in a table. #65 pins the packages and holds the repair from #40. That is one more reason to start with #65.

1. **Read the code that can do harm.** These ten files send mail, hold the key, decide on a reply or delete data. They come to about 2,450 lines: [shopping_mailbox.py](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/providers/shopping_mailbox.py), [services/shopping.py](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/shopping.py), [persistence/shopping.py](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/persistence/shopping.py), [api/shopping.py](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/api/shopping.py), [shopping_admin.py](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/shopping_admin.py), [shopping_settings.py](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/backend/app/services/shopping_settings.py), [connector.ts](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/connector.ts), [library.ts](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/garage/library.ts), [workflow.ts](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/workflow.ts) and [review.ts](https://github.com/mhealy/out-the-door-agent/blob/b36b7f06ebfad9b7237be4fe9073655f2c947521/frontend/src/shopping/review.ts). Before a merge `AGENTS.md` also asks for a review against each issue and `ENGINEERING_SPEC.md`. We read the issues about the inbox and the print fix, but not #28, #67, #68 and #69, which stand behind #65 and #70. Box 4 of #82 does not hold. We never saw that file. We still advise the merge, because every repair needs this code on main first.
2. **Put a tag on `6378210` and on `b36b7f0`.** Today there is no named point to go back to. Also start `1298575` once, save a purchase in it and download a backup. Step 7 needs it.
3. **Make the three hosted jobs required on main, and switch off “Squash and merge” and “Rebase and merge” until the stack is in.** Use the names that they have from #65 on: Backend, Frontend, and Compose and browser tests. Today none is required, so #83 could be merged although its browser job failed twice. If #65 is squashed and then #70, 38 files conflict.
4. **Use “Create a merge commit” for #65, then for #70, then for #86.** Before #86, change “Closes #82” in the text of #83 to “Refs #82”, because box 4 does not hold. After each merge wait for a green main, run `git fetch origin` and compare `git rev-parse origin/main^{tree}`. The three values are the trees that already passed: `4361c484…`, `360a2723…` and `ea81ebb015ab9b2282709fbe1bfb5719b6775c06`. If only `contract.spec.ts` 63 or 231 is red, run that job again. Those two fail by chance until G70 is repaired. After #65 and after #70 the same goes for `replies.spec.ts` 251, which #86 repairs. Do not merge #83 alone. Its checks are red, and all its commits come with #86.
5. **#29, #62 and #83 are then part of main.** Close #38 and #40 by hand, because merging them adds nothing. GitHub will probably close #28, #67, #68, #69 and #85 by itself, because the pull requests say “Closes”. #33 and #39 stay open. Go through the 33 issues with the label “in review”, check each against main, and close it or write down what is still open.
6. **Think about #87 before you merge it.** It holds only `docs/review/2026-12/`, the files of the last review. When you close and reopen it after these steps, its checks run on the new main with the pinned packages. But two of its files are zip archives of 23 MB together, and a merge keeps them in the history of main for good. The README in that folder advises against it for this reason. If you want only the texts on main, open a new pull request with the folder without the two archives, and keep the branch as their store, because #66 links to it. If #87 goes in before the stack, main differs from the three trees by exactly this folder.
7. **From a clean clone,** start the app with Docker, finish the practice week ($85 apart) and open the backup from step 2.
8. **To go back while nothing is merged after #86,** `git revert -m 1` of its merge gives the tree of #70 exactly. **Later do not revert only that merge.** With the first small pull request on top there is no conflict, the database keeps number 10, and the older code opens the garage and deletes a stored inbox with its first edit. We saw that in the browser. With larger repairs on top, files conflict. So first revert everything that came after, the newest first, and the merge of #86 last. That gives the same tree. Do it on a branch and through a pull request, because step 3 makes the checks required. The data in the browser does not go back with the code. The version of #70 deletes a stored inbox with its first edit (G53) and cannot open a backup that holds an inbox. Once G53 is repaired, it cannot open the garage at all. So download a backup first and keep a copy of the newer version. To bring the inbox back later, revert that revert, because merging the branch again would add nothing.

### What this means for the open issues

None of the 44 boxes in #71 to #81 is ticked, and all five in #82 are. We suggest unticking one of those five.

| Issue | What this review adds | Suggestion |
| --- | --- | --- |
| #82 Shopping inbox | **Box 4 does not hold:** a withdrawn price, a sold car, an old price, a loan condition and a total that leaves something out can still end up as the lowest cash price (G7, G8, G9, G16, G17, G18, G19, G20, G22, G23, G24, G25, G26, G56). The other four hold, with three remarks: the follow-ups in box 2 are not targeted when one point is open (G10). In box 3 a sheet for another model is not held as a mismatched car (G21), and deleting a car also deletes the dealer’s stop (G57). | Untick 4. Close it when box 4 holds. That takes issues 1 and 5, G22 from issue 4, and G25 and G26 from issue 6. |
| #44 Costs and conditions, #52 End dates | G8, G17, G18 and G19 are new cases for #44. G7 and the second row of G72 are new cases for #52. | Keep both open after the merge. Issues 1 and 5 have the tried parts. |
| #66 Last review | [Part 7](part7.md) compares with it finding by finding. | Keep it until you have decided about its proposals. |
| #71 Withdrawn offers and sold cars | Every example in the issue is held now. New ones are not (G7), and neither is a plain “QT-17 sold this morning” from another address (G9). | Keep. Do not add the new sentences to a list. Issue 5 is the general way that the issue asks for. |
| #72 Test the inbox | The letter test in [part 7](part7.md) is a first answer: ordinary replies do not get through. G74 has the first step counts. | Keep. Do issue 3 before anything new is built. |
| #73 Measure reading on unseen messages | The 80 answers of the letter test were new to the app. Half of them answer the app’s own letter, and all come with their true figures. From now on they are known. | Add them as a warning and not as a gate. The issue still needs fresh ones, and issue 3 brings 40. |
| #74 A missed line or a real gap | G15, G30, G29, G18, G5 and G28 are new cases. | Keep. Issue 1 has the tried parts. |
| #75 Labels on a price list | G32 and G31 are new cases. | Keep. |
| #76 Partial scans | G62, G20 and G42: what the reader leaves out is not named. | Keep. |
| #77 Focus in the loan form | G70: still open, and it still turns browser tests red by chance. | Repair the cursor in the first small pull request. It is one word. The visible mark for the chosen term (F20), the focus after a recheck and the checks in the third box stay open. |
| #78 “Used car” | Not touched. | Leave it until search has real cars. |
| #79 What could change the choice | The three new notices work, and vanish with one ordinary extra (G60). A failed mail check still looks like an empty comparison (G49). | Keep. |
| #80 Reopen a decision on a phone | The brief works offline in Chromium at phone size. No real phone was used. It can name a winner that it does not list (G47). | Keep. |
| #81 Lost receipt | The inbox does this right. We killed the server at seven points of a delivery and got no second letter. The older demo path can still prepare an identical second letter. | Keep only for the older path. |
| #84, #85 Print privacy | Both fixes hold. Ctrl+P while one offer is open is a new case (G71). | Close #85. Keep #84 for the native print check. |

---
_Generated by [Claude Code](https://claude.ai/code)_
