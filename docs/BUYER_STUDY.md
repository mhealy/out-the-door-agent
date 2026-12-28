# Can a buyer tell what changed?

**Facilitator guide · [#34](https://github.com/mhealy/out-the-door-agent/issues/34)**

The exercise compares a buyer’s usual phone tools with OutTheDoor. Can someone spot an added product and also recognize a harmless change in itemization? Will they rely on yesterday’s price after a correction? The [technical review](BUYER_REVIEW.md) generated the hypotheses. No human results have been collected.

## Before a session

Use fictional documents only. Organize a study separately, with permission. Explain the exercise, get consent and allow the participant to stop at any time. The proposed first round is eight people actively shopping for a car. It can identify problems. It is too small to establish accuracy, demand or statistical significance.

1. From the repository root, generate the six participant files into a new directory. Python’s standard library is sufficient.
   ```sh
   python3 demo/study/prepare.py /tmp/otd-handouts
   ```
2. Use a working local sample build from [the setup guide](../README.md#develop-on-the-host) with AI switched off. Check **Check a quote** before a session. A supported desktop can also open [the portable edition](PORTABLE.md). Record the build, device, edition and any accessibility accommodations. A desktop session cannot establish phone usability.
3. Open just the assigned numbered HTML file in a separate tab. Each handout works offline. Copying is optional. If the browser restricts clipboard access, select the text manually. Print a handout from the browser for a paper version. For packet 81, make the three files in the generated `81` folder available locally too. No mailbox connection is needed.
4. Keep the [answer key](../demo/study/key.md) private. Record observations in a private copy of the [blank sheet](../demo/study/observations.csv), outside the repository. Use random session codes. Keep names, contact details, recordings and personal paperwork out of the study files and GitHub.
5. Begin each task in a fresh test profile with the original documents still available. Never delete a participant’s browser data. Keep the app’s **Try an example** walkthrough closed during setup. If someone opens it unprompted, log the exposure and its timing. Report that run separately for unaided recognition.

## Run the tasks

Read this introduction without naming the features under test.

> We’re trying out ways to understand dealer paperwork. The cars and offers here are fictional. Work as you normally would. You may stop or ask for help at any point. You can look back at the documents. Please don’t send anything, sign, pay or put in personal details.

For the usual method, let the participant choose the tools they normally have available. Record what they used. For the app method, open OutTheDoor on Overview. Give no feature tour. The participant can switch back to the original handout throughout. Treat every packet as a separate visit. Never suggest that one document corrects a different task.

Assign one unused row per session, in a shuffled order decided before the first session. The four primary tasks vary method, vehicle, order of presentation and kind of decision. Read left to right. Tasks 5 and 6 are separate app exercises and do not enter the comparison between methods.

| Row | First method | Packets | Second method | Packets | App follow-ups |
| --- | --- | --- | --- | --- | --- |
| 1 | Usual | 14, 38 | App | 26, 52 | 67, 81 |
| 2 | App | 14, 38 | Usual | 26, 52 | 81, 67 |
| 3 | Usual | 38, 14 | App | 52, 26 | 81, 67 |
| 4 | App | 38, 14 | Usual | 52, 26 | 67, 81 |
| 5 | Usual | 26, 52 | App | 14, 38 | 81, 67 |
| 6 | App | 26, 52 | Usual | 14, 38 | 67, 81 |
| 7 | Usual | 52, 26 | App | 38, 14 | 67, 81 |
| 8 | App | 52, 26 | Usual | 38, 14 | 81, 67 |

For each task, show just its prompt and documents. Start timing when they can see both the tools and the prompt. Record the first decision verbatim before asking anything. Stop timing there. Give no feedback until all six tasks finish.

- Ask “What in the documents led you there?” and “How sure are you, from 1 to 5?” Then ask what they would do next. Record uncertainty and refusal to decide in their own words.
- If the participant needs help, record the time, obstacle and exact hint before continuing. A coached completion counts separately. End an unresolved attempt at four minutes and record the obstacle. Use the same procedure for both methods.
- If a tool fails, keep the first attempt and log the failure. Keep any rerun separate. Stop immediately if someone begins entering personal details or tries to send a message, sign or pay.
- For packet 81, offer the saved files and their readable copies together. Let the participant decide how to proceed. Record whether they find the inbox, how they handle the two versions and what evidence they use.

At the end, ask which tool they would use with the next piece of paperwork, when they could realistically get a copy, and what would make them hesitate to use it. Avoid asking them to predict how much money the app would save.

## Decide before looking at results

Use the scoring rules and decision thresholds in the private facilitator key. Count a correct pair only if both the added product and the benign split are handled correctly and independently. Compare decision quality before time. Describe incomplete attempts, assistance, prior exposure and order effects alongside complete pairs.

Report counts with denominators, including high-confidence errors, and summarize what changed someone’s decision. Compare each person against their own usual method. Keep any real study results separate from the automated checks. Publish only approved, anonymous findings on #34. Link individual follow-ups with a synthetic reproduction and a pass condition.

## Rehearse with the actual app

Run `npm run test:e2e -- study.spec.ts` from `frontend` after installing the project’s browser test dependencies. [The tests](../frontend/e2e/study.spec.ts) use the same [packet data](../demo/study/packets.json) and [email files](../demo/study/mail) as the handouts. They explicitly exercise one valid path on desktop and a simulated phone. They cannot tell us whether a person finds that path unprompted.
