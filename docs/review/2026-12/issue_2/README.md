# Head start for issue 2

| File | What it is |
| --- | --- |
| `issue2.diff` | The tested part of the fix: 218 lines added and 18 removed in five backend files |
| `test_reader_limits.py` | 60 tests that go with it. Copy the file to `backend/tests/unit/`. Without the patch 17 of them fail. |
| `next_lines.json` | 17 lines that can follow a written total. The total must survive each one. |
| `without_financing.json` | 16 sentences with “without financing” or “without a trade-in”. Eight are real conditions and eight only look like one. Each must lead to a question that quotes the sentence. |

Apply the patch from the top of the repo, on the head of #65 or #70. `gh pr checkout 65` brings you there (commit `7cf6293`). For #70 it is `gh pr checkout 70` (commit `1298575`).

```
git apply <this folder>/issue2.diff
```

**What it does, by the score command from issue 1:**

- It finds 27 of 108 totals and 44 of 124 prices, with none wrong. Today it finds 26 and 33, with three wrong prices.
- With both questions answered, it no longer blames the dealer for a gap in a correct quote: 0 of the 83 sound practice quotes, against 10 today, and 0 of the 85 with real line names, against 27 today. The heading “Totals differ” still stands on 11 and 27 of them, until the label on the screen changes.
- All 17 next lines keep the total. Today 8 lose it.
- Every backend test that passes today still passes: 2,733 on #65 and 3,056 on #70, each with 2 skipped. With this patch and `issue_1/loan_form.diff`, all 436 browser test runs on #65 passed. Without the second patch, three of those tests fail now and then (finding F29).

**The patch leaves out:**

- “We couldn’t tell which amount is the total, or whether it is here”
- the question that quotes the sentence. Alone, each of the 16 sentences in `without_financing.json` already makes today’s app ask. When the message also rules out the other condition, today’s app asks about at most one of the eight real ones, and the patched app about all eight. After the answer “cash”, seven of them still rank, with the patch as without it.
- the “Not all counted” label on the screen
- the change to the drafted reply
- amounts written without a dollar sign or cents
