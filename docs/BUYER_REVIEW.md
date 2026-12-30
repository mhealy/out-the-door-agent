# What earns a place on a buyer’s phone?

**Recommendation from three rounds of adversarial review**

Read the [fourth round](FOLLOWUP_REVIEW.md) alongside this report. New synthetic messages exposed more pricing errors on a build that passed the earlier examples.

Test the quote-to-signing workflow with fictional paperwork and a facilitator. Hold off on an unsupervised trial that directs real purchases. The remaining question is whether buyers can make a better decision with this app than with their messages, notes and calculator.

## A job worth testing

The quote says $29,500. The order says $29,500. But $2,225 for tax, title and registration became $1,330, and a new $895 protection package appeared. The buyer should ask about both changes. A different order itemizes those same $2,225 as $1,950, $100 and $175. Calling those separate lines new charges could turn a correct calculation into a bad conversation.

That pair is the reason for the order check. **Try an example** on the sample home page demonstrates the distinction on a different vehicle. The [buyer exercise](BUYER_STUDY.md) keeps the original pair and a second vehicle for comparison.

## How the review worked

Three AI reviewers worked separately on the product case, buyer financial risk, and mobile and keyboard use. They used frozen builds, sample mode, synthetic US offers and Chromium. They tried ordinary buyer actions and deliberately misleading but plausible language. The first round challenged the garage and checked a baseline including [b857699](https://github.com/mhealy/out-the-door-agent/commit/b857699). In the second round they replayed earlier purchase sequences and changed the fine print. In the third, they compared almost identical documents and reversed email order on [a1824d7](https://github.com/mhealy/out-the-door-agent/commit/a1824d7).

This is adversarial software testing. No shoppers, real dealer responses, mailbox connections or paid model comparisons were part of those rounds. The reviewers can share blind spots. Touch emulation and automated accessibility tests leave physical devices, screen readers and real shopping pressure untested.

## What changed

| Failure observed on an earlier build | Buyer consequence | Current check |
| --- | --- | --- |
| Reviewing a superseded $29,500 offer last could put it ahead of a $30,100 competitor. Its replacement was $30,500. | The preferred dealer changed with processing order. | Ask which version is current. Keep earlier quotes as history. Hold pending corrections across reload. [Inbox checks](../frontend/e2e/inbox.spec.ts) |
| Replies with identical text could collapse. Saving a reply with an empty note could lose the message. | An unanswered request could look settled. | Keep each occurrence. Verify the vehicle. Preview the retained text and offer an explicit discard action. [Reply checks](../frontend/e2e/replies.spec.ts) |
| Two above-budget vehicles produced a celebratory price gap. A lower monthly bill concealed more dollars paid. | The buyer could confuse a gap with savings or an affordable loan. | Surface the shortfall. Show loan cost, cash outlay and trade effects separately. Keep the ceiling private. [Comparison checks](../frontend/e2e/comparison.spec.ts) and [loan checks](../frontend/e2e/lenders.spec.ts) |
| A buyer reduced a draft counter to $26,500. A $26,700 reply appeared to beat the old $26,975 target. | A $200 miss looked like a $275 win. | Reconcile the edited draft with the tracked amount. Let the buyer remove price tracking. [Garage tests](../frontend/e2e/garage.spec.ts) |
| A rejected bid, ambiguous discount or previously deducted trade equity could survive review. | A cheaper-looking price could rank even though cash buyers owed more. | Check the source and show the relevant clause. Withhold a recommendation where eligibility or remaining charges are disputed. [Decision tests](../backend/tests/integration/test_buyer_decisions.py) |
| A minimum loan of $25,000 could feed an estimate for $1,100. A simple financing-only quote lacked an order check. | Either a false discount or no useful comparison. | Require a single uncomplicated financing condition and explicit review. Keep it out of cash rankings. [Qualification tests](../backend/tests/integration/test_price_qualifications.py) |
| A split fee looked like additional charges. A different VIN could hide behind matching totals. | The buyer might challenge a legitimate split or sign for a different car. | Offer a grouped subtotal with the source rows and a separate vehicle check. [Order capture](../frontend/e2e/order-capture.spec.ts) and [one-quote checks](../frontend/e2e/quick-order.spec.ts) |
| With a $30,000 balance at 0.9%, changing the last of 60 payments from $650 to $648 could suppress an APR warning. | A balanced schedule masked an implausible rate. | Compare ordinary schedules with a fixed monthly estimate. Explain unsupported cases. Carry open order questions into contract review. [Contract checks](../frontend/e2e/contract.spec.ts) |

## What the numbers support

The third-round financial reviewer selected 33 comparison pairs, each with a specified expected outcome. In the frozen run 14 matched expectations. Twelve offers that should have been held reached cash ranking, four reached financing, and three valid cash offers were held. The follow-up checks use the same inputs and expectations.

| Expected treatment | Cases | Frozen build matched | Fixed regression run matched |
| --- | ---: | ---: | ---: |
| Hold pending clarification | 20 | 4 | 20 |
| Eligible for cash comparison | 12 | 9 | 12 |
| Dealer financing only | 1 | 1 | 1 |

The [case file](../backend/tests/integration/examples/buyer_decisions.json) and [API and offline parity tests](../backend/tests/integration/test_portable.py) make the current results repeatable. These handpicked cases informed the fixes. They cannot measure accuracy on unseen documents. More variants of dealer shorthand, attachments, OCR errors, fees due later and regional tax rules remain credible sources of error. Human confirmation cannot guarantee eligibility or dealer performance.

## Where the concept could fail

- **Evidence arrives too late.** Some dealers may decline to send an itemized order before a deposit. Measure whether buyers can get the necessary document in time. An early question about refundability or hold terms might matter more than another calculator.
- **The simpler method may win.** One reviewer needed 13 button presses for a direct sequence and 17 via an already prepared assistant file, excluding typing, checkboxes and file selection. That path demonstrates added work for a small batch. Test a single paste first. Evaluate inbox imports on corrections, time saved and missed replies.
- **Rare use weakens the case for a subscription.** Count purchases for which a buyer returns with the next document. Avoid using session length or price gaps as evidence of value. Pricing and willingness to pay are untested.
- **An attractive confirmation can amplify a mistake.** A matched total, confirmed vehicle ID and plausible APR are different claims. Verify that people can explain what each check leaves unresolved. Pause wider testing on confident unsafe decisions.
- **More automation brings a different obligation.** Receiving selected evidence differs from reading a mailbox or updating a shared account. Validate demand before expanding consent and retention. Follow [#35](https://github.com/mhealy/out-the-door-agent/issues/35) and [#36](https://github.com/mhealy/out-the-door-agent/issues/36) separately.

The next evidence should come from the [supervised study](BUYER_STUDY.md) and independent, previously unseen cases. Keep [#34](https://github.com/mhealy/out-the-door-agent/issues/34) open for approved human findings.
