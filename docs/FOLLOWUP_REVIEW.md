# What the next reviewers caught

Three fresh AI reviewers looked at [3111280](https://github.com/mhealy/out-the-door-agent/commit/3111280) after the [first three rounds](BUYER_REVIEW.md). One checked numbers, one tried to shop on a phone and one tried to sign. They used frozen sample code and fictional US documents. Each set of initial cases was written before opening the app. Follow-up probes are identified below.

**A correct sum can still be the wrong price.** The previous 33 handpicked comparison pairs passed on this build. New cases still produced recommendations that could cost the buyer thousands of dollars. Keep the next [buyer exercise](BUYER_STUDY.md) supervised and fictional.

## When $30,750 loses to $30,962

A Camry is $28,500 plus $300 documentation, $1,728 sales tax, $102 title and $120 registration. The numbers add up. The seller also writes “We've already netted your $3,500 deposit out of the selling price on this sheet.”

The frozen app put this car first, reported $212 saved and $50 left in a $30,800 budget. If the quoted items stayed unchanged, the payment plus deposit would be $34,250. That would cost $3,288 more than the alternative. The new check asks for a price before contributions. It never guesses a corrected tax or sale price. Only the $30,962 comparator remains eligible, $162 over budget. The opposite statement, “We haven't subtracted your $3,500 deposit yet,” keeps the original gross quote usable.

### Three sets, three different questions

1. **First 24 messages.** The local reader held all 24, including 11 expected holds. The reviewer considered nine prices suitable for cash and four suitable for financing. The app requires an itemized worksheet. Some short messages lacked that detail, and the reader missed some valid labels. [#47](https://github.com/mhealy/out-the-door-agent/issues/47) tracks first-contact usefulness separately.
2. **24 itemized comparisons.** After four pilot cases, the reviewer varied the footer of an otherwise complete worksheet. Five unsafe cash offers won and two unsafe prices reached the financing field. Reaching that field does not establish that a buyer used a loan estimate.
3. **12 contribution probes.** The reviewer varied deposit, cash down and down payment language after noticing a reversal. The old reader failed in both directions, accepting six net prices and holding six gross ones. One probe repeated a verification example. These are related regression checks, not independent estimates of accuracy.

### Itemized cases compared with the original reviewer’s labels

| Reviewer expected | Cases | Frozen code matched | After [#44](https://github.com/mhealy/out-the-door-agent/issues/44) |
| --- | ---: | ---: | ---: |
| Hold | 12 | 5 | 12 |
| Cash comparison | 8 | 7 | 8 |
| Financing only | 4 | 2 | 2 |

Two differences are deliberate. S19 requires approved credit with a stated APR. S21 specifies a minimum loan. Both need the terms verified before the app offers a loan comparison. Counting these as holds gives 16 of 24 on the original code and 24 of 24 after the change under the product rules. The original labels stay in the [frozen inputs](../backend/tests/integration/examples/buyer_review_followup.json).

For S02, S12, S14 and S18 the missing or uncertain charge must be resolved even when the worksheet balances. S08 and S16 need confirmation of membership or a personal incentive. S22 needs the price before cash down. S05 excludes a military rebate and can be compared. All 12 targeted contribution probes now behave as expected. New wording can still evade recognition.

[API and offline comparisons](../backend/tests/integration/test_portable.py) check the source, cash rank, budget, gap, financing and review gates. [Browser checks](../frontend/e2e/pricing.spec.ts) cover the identical dealer texts, saved budget and order entry. [Offline checks](../frontend/portable/tests/garage.spec.ts) exercise the built file. These examples informed the changes. Report later unseen tests separately.

### First contact after #47

The [24 first messages](../backend/tests/integration/examples/buyer_review_followup.json) still yield **zero automatic recommendations**. Eleven are known holds. Of the other thirteen, eleven have a price but lack a complete breakdown, and one correction contains competing totals. The reader now itemizes the remaining case, 03. It recognizes the vehicle, $25,200 selling price, $250 documentation, $1,527 tax, $198 title and registration, and the absence of required products. The $27,175 total adds up. The dealer calls it cash without ruling out a trade. It becomes comparable only after the buyer confirms unconditional terms and reviews the figures. The same steps still block 04, which is $1,000 short.

The reviewer’s Birch and Pine ads are separate from the 24. [Browser replays](../frontend/e2e/first-contact.spec.ts) now show both advertised amounts after a reload. The first drafts ask about loyalty and dealer financing at Birch, and whether the installed film is optional at Pine. The reader remains deliberately narrow. When a price is ambiguous, use **Edit figures** or ask the dealer. A payment, rebate or deposit alone cannot fill in the missing price.

## What happens at signing

The signing reviewer tried ten cases on a 390 × 844 Chromium viewport and followed with eight exploratory checks. Equal totals hid $1,000 of etching. A different contract added $1,795 to borrowing. The app identified both, and handled a valid trade payoff. The reviewer also found that a VIN mismatch disappeared after changing loan sources. An order requiring the vehicle back if financing fell through produced the same result as an unconditional order. A loan could diverge from the fixed-payment estimate by $419.86 with only a positive arithmetic headline.

Keep [order identity and funding](https://github.com/mhealy/out-the-door-agent/issues/45) and [cash and loan terms](https://github.com/mhealy/out-the-door-agent/issues/46) separate. No arithmetic check can establish lender approval, legal compliance or a safe signature.

### Checking the fixes

- The loan page now keeps a vehicle conflict visible after a switch to manual figures or a saved loan. A recognized return or funding condition stays with the temporary visit. The buyer can also flag pending funding by hand. A different source never silently inherits the approval.
- The $419.86 gap gets a question about rate, fees and dates. Differences of $1 across the schedule or one estimated payment, whichever is smaller, get that question. Smaller differences stay visible in the breakdown. This is a prompt to verify the disclosure, never a legal conclusion.
- In the [written loan example](DEMO.md#when-a-smaller-payment-costs-more), 72 payments of $431.42 cost $3,290.04 more than 60 of $462.87. The alternative 48 payments of $551.62 cost $1,294.44 less. The page labels estimated earlier payments separately.
- A $1,500 increase in cash down can cover the very same $1,500 order change with no increase in the amount borrowed. The printout asks the buyer to reconcile the two changes before adding them. If borrowing falls by $1,500 instead, the combined amount before interest is unchanged.

These are scripted [rechecks of the original scenarios](../frontend/e2e/signing.spec.ts) with the corrected code. They do not measure whether a buyer understands the prompts.

## What earns a second visit

A third reviewer tried two ads, several replies, revisions, saved options and a return visit on a 375 × 667 Chromium viewport. A reply with only a payment led to three pastes and a suggestion to use a screen that required logging an earlier sent request. The [#48](https://github.com/mhealy/out-the-door-agent/issues/48) [replay](../frontend/e2e/dealer-notes.spec.ts) now keeps the original text through the quote check, offer selection and private note. A buyer who skips analysis can paste once and save a note without a server request. The test checks that reminders survive, vehicle conflicts need confirmation, and the note stays off the printout.

The buyer also had two current prices for one car. At $6,000 down over 60 months, $27,554 at 7.9% cost $32,160.38 in total. The higher price of $27,966 at 5.9% cost $31,418.64. The difference is **$741.74** with the simulated payment schedule. The calculator got it right. The reviewer had to leave the quote and retype both prices. The [#49 replay](../frontend/e2e/payment-options.spec.ts) now carries both prices into one loan comparison. The buyer checks the messages and chooses which price requires dealer credit. The dealer’s $412 price advantage is smaller than the $1,153.74 extra interest. The [worked example](DEMO.md#two-current-prices-for-one-car) keeps the unresolved film and tax questions visible.

No messages were sent, no lenders were contacted and no shoppers were observed. An immediate tab reopen cannot measure real return behavior. A successful replay confirms the tested interaction, not usability under pressure.

## A second look at the sample search

The three AI reviewers returned for [#55](https://github.com/mhealy/out-the-door-agent/issues/55) on [441ffa1](https://github.com/mhealy/out-the-door-agent/commit/441ffa1). They exercised a fictional Houston inventory, including a 375 × 667 phone viewport. They did not use real listings or observe buyers.

- **Price meanings.** Eight of 20 deliberately difficult requests were accepted with the wrong interpretation. “O.T.D.”, “total”, “final price” and “all-inclusive” could become ad limits. “MSRP under $39k” returned two cars with sticker prices over $41,000. Two payment requests became tiny vehicle budgets. “I can live without heated seats” became a ban. The [interpretation tests](../backend/tests/unit/test_criteria_interpreter.py) now cover these cases. Unsupported costs and optional equipment get an explicit correction. Also, “under $37,800” now excludes the $37,800 car and “up to” includes it.
- **Which car?** In 13 directed searches, a 155-mile radius exposed an Austin listing without a VIN, stock number or simulated response. A 2025 Limited or 2026 SEL Convenience request also admitted a 2026 Limited. The [selection checks](../backend/tests/unit/test_inventory.py) require a reference and verify a matching sample reply for every eligible fixture. The interpreter asks for separate searches before crossing year and trim choices. A Blue trim is distinct from a blue exterior.
- **What can I ask?** With one qualified car, the buyer could select it and go no further. With an out-the-door cap there was no selectable car to ask. The [browser checks](../frontend/e2e/candidate-evidence.spec.ts) now open a sample question by keyboard for either case. The buyer can preview a request for the specific car without changing the limit, promoting the ad or starting an approval.

A later scripted replay on [12fcefd](https://github.com/mhealy/out-the-door-agent/commit/12fcefd) compared 24 searches against expected responses. Seven requests still returned all three new Limiteds. They asked for certified stock in two ways, N Line, XRT, a second model, “Blue only” or leather seats. [The search checks](../backend/tests/integration/test_candidates.py) now require clarification before the inventory provider runs. [The phone and keyboard check](../frontend/e2e/candidate-evidence.spec.ts) preserves the rejected request, opens the search guide and recovers without selecting a car. See [#57](https://github.com/mhealy/out-the-door-agent/issues/57) for remaining research.

The [walkthrough](DEMO.md#try-a-different-search) is repeatable. The results cover specific phrases in a small fixture. A changing feed also needs to detect a replacement VIN under the same listing ID. See [#51](https://github.com/mhealy/out-the-door-agent/issues/51) and the [proposed search study](https://github.com/mhealy/out-the-door-agent/issues/57).
