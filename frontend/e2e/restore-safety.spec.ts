import { test } from "@playwright/test";
import { mismatchedVehicle, omittedPrice, restoreStopped } from "./restoredPrice";

for (const version of [10, 11]) test("omitted v" + version + " revision requires fresh terms across two restores", async ({ page }) => {
  await page.goto("/");
  await omittedPrice(page, version, false);
});

test("a stopped email stays blocked on another car when restoring without the inbox", async ({ page }) => {
  await page.goto("/");
  await restoreStopped(page, false);
});

test("a different vehicle on a restored worksheet cannot supply a price or visit sheet", async ({ page }) => {
  await page.goto("/");
  await mismatchedVehicle(page, false);
});
