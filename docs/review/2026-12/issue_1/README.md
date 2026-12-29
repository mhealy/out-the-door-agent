# Head start for issue 1

`loan_form.diff` corrects finding F29: after a tap on “Add payment group”, the cursor lands in the wrong box, so a payment count can end up in the box above. It changes one line of the app and adds four waiting lines to the browser tests. Three of those tests fail now and then on today’s code: 99 of 980 runs on our machine, and once on GitHub. Two of them type faster than the cursor moves, and one reads the page before it has changed. A fourth passes today while it looks at the wrong page. With the patch, 400 of 400 runs of these four passed, half on #65 and half on #70.

Apply it from the top of the repo, on the head of #65 or #70. `gh pr checkout 65` brings you there (commit `7cf6293`). For #70 it is `gh pr checkout 70` (commit `1298575`).

```
git apply <this folder>/loan_form.diff
```

To see the tests fail by chance, run this in `frontend/` before you apply it. It may take a few tries, because it depends on how busy the computer is:

```
npx playwright test e2e/contract.spec.ts:63 e2e/contract.spec.ts:231 e2e/replies.spec.ts:251 --trace off --repeat-each=20
```

After the patch the second test starts at line 232. Write `e2e/contract.spec.ts:232` then, because Playwright leaves out a line that no longer fits without saying so.

The test papers and the scoring command for this issue are in `quote_test/` in the starter kit.
