import { test } from "@playwright/test";
import { budgetIsPrivate, quotedEstimate } from "./financeRestores";

test("a private budget never fills a price or prints without an explicit estimate", async ({ page }) => {
  await page.goto("/");
  await budgetIsPrivate(page, false);
});

test("a revised or excluded offer cannot win through saved financing", async ({ page }) => {
  await page.goto("/");
  await quotedEstimate(page, false);
});
