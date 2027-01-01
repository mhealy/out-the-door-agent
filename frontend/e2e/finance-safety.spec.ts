import { test } from "@playwright/test";
import { budgetIsPrivate, differentTerms, quotedEstimate } from "./financeRestores";

test("a private budget never fills a price or prints without an explicit estimate", async ({ page }) => {
  await page.goto("/");
  await budgetIsPrivate(page, false);
});

test("a revised or excluded offer cannot win through saved financing", async ({ page }) => {
  await page.goto("/");
  await quotedEstimate(page, false);
});

test("conflicting backup holds only the affected payment pair", async ({ page }) => {
  await page.goto("/");
  await differentTerms(page, false);
});
