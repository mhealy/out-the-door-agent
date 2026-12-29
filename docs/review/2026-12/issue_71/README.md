# A check of #71, and of the new examples in #44 and #52

`sentences.json` holds the 25 example sentences that came into #71, #44 and #52 on December 29, 2026. They come from those issues, not from this review. `unused_sentences.py` puts each one under the made-up quote of #71, ticks the review box and asks the app’s backend whether the quote may win. For each wrong answer it also says whether the app used the sentence: it reads the message again without it, and compares the whole answer. It changes nothing in the app.

Run it in the `backend` folder of a checkout of #65 or #70. `gh pr checkout 65` brings you to commit `7cf6293`, and `gh pr checkout 70` to `1298575`. Keep a copy of this folder outside the repo first, because those checkouts do not hold it. On `main` the script stops with an import error until #65 is merged, and so it does on the branch of this review. The practice quotes are optional, and stand in the starter kit:

```
.venv/bin/python <this folder>/unused_sentences.py .. <starter kit>/quote_test/practice.json
```

The third line of its result needs `without_financing.json` in a folder `issue_2` that stands beside the folder with the script, as on the branch. That file is also in the attached patch for issue 2. On `7cf6293` and on `1298575`, with or without that patch, it ends with:

```
25 sentences of #71, #44 and #52: 13 right, 12 wrong
Of these 12, the app did not use 11
8 real conditions of F4, after the answer “cash”: 7 rank, and the app did not use 7 of these
144 practice quotes: a median of 8 sentences or lines not used, 47 words
```

**What it is for:** a step in the app that shows the buyer every sentence it did not use, beside the review box. The note under the triage table in the report says why we prefer that to a longer word list.
