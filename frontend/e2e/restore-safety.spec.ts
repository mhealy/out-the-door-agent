import { test } from "@playwright/test";
import { losePair, lostPair } from "./lostPair";
import { loanExamples, restoredPair } from "./pairedPrice";
import { mismatchedVehicle, omittedPrice, priceExamples, restoredConfirmation, restoredEvidence, restoredExpiration, restoredPayment, restoredRecord, restoredSale, restoredTax, restoredZip, restoreStopped } from "./restoredPrice";

test("omitted revision allows a newly confirmed cash total for this stock", async ({ page }) => {
  await page.goto("/");
  await omittedPrice(page, "renewed", false);
});

test("omitted revision blocks the same old email without its subject", async ({ page }) => {
  await page.goto("/");
  await omittedPrice(page, "subject", false);
});

for (const version of [10, 11]) test("omitted v" + version + " revision requires fresh terms across two restores", async ({ page }) => {
  await page.goto("/");
  await omittedPrice(page, version, false);
});

for (const changed of [false, true]) test("restoring a linked cash answer" + (changed ? " with a new date" : ""), async ({ page }) => {
  await page.goto("/inbox");
  await restoredConfirmation(page, false, changed);
});

test("omitting a linked cash answer keeps the worksheet out of comparison", async ({ page }) => {
  await page.goto("/");
  await omittedPrice(page, "terms", false);
});

test("omitting the dealer confirmation takes the printed price out of comparison", async ({ page }) => {
  await page.goto("/");
  await omittedPrice(page, "answer", false);
});

test("a stopped email stays blocked on another car when restoring without the inbox", async ({ page }) => {
  await page.goto("/");
  await restoreStopped(page, false);
});

test("a different vehicle on a restored worksheet cannot supply a price or visit sheet", async ({ page }) => {
  await page.goto("/");
  await mismatchedVehicle(page, false);
});

for (const kind of ["same", "omit"] as const)
  test("a wrapped county tax still needs evidence — " + kind, async ({ page }) => {
    await page.goto("/");
    await restoredTax(page, false, kind, "wrapped");
  });

for (const kind of ["same", "different", "omit", "unavailable"] as const)
  test("a percentage and county need the registration area — " + kind, async ({ page }) => {
    await page.goto("/");
    await restoredTax(page, false, kind, "countyRate");
  });

for (const kind of ["same", "different", "omit", "unavailable"] as const)
  test("a local tax needs one matching county — " + kind, async ({ page }) => {
    await page.goto("/");
    await restoredTax(page, false, kind, "county");
  });

for (const kind of ["same", "different", "omit", "unavailable"] as const)
  test("a rate after the tax amount needs matching evidence — " + kind, async ({ page }) => {
    await page.goto("/");
    await restoredTax(page, false, kind, "rate");
  });

for (const kind of ["same", "different", "omit", "unavailable"] as const)
  test("a positive state tax needs registration evidence — " + kind, async ({ page }) => {
    await page.goto("/");
    await restoredTax(page, false, kind, "itemized");
  });

for (const kind of ["same", "different", "omit", "unavailable"] as const)
  test("a restored state exemption needs registration evidence — " + kind, async ({ page }) => {
    await page.goto("/");
    await restoredTax(page, false, kind);
  });

for (const form of ["lapsed", "heading"] as const)
  test("a restored review with a later date cannot revive expired figures — " + form, async ({ page }) => {
    await page.goto("/");
    await restoredExpiration(page, false, form);
  });

for (const step of losePair) test("filing or removing the financing message · " + step, async ({ page }) => {
  await page.goto("/");
  await lostPair(page, false, step);
});

for (const kind of loanExamples) test("restored linked prices · " + kind, async ({ page }) => {
  await page.goto("/");
  await restoredPair(page, false, kind);
});

for (const where of ["rate", "total"] as const) for (const omit of [false, true]) {
  test("restored wrong tax ZIP on " + where + (omit ? " without mail" : ""), async ({ page }) => {
    await page.goto("/");
    await restoredZip(page, false, omit, where);
  });
}

for (const kind of priceExamples) test("restored price evidence · " + kind, async ({ page }) => {
  await page.goto("/");
  await restoredEvidence(page, false, kind);
});

for (const fee of [true, false]) test("a restored VIN fragment " + (fee ? "beside a real fee" : "instead of a fee"), async ({ page }) => {
  await page.goto("/");
  await restoredRecord(page, false, fee);
});

for (const sold of [true, false]) test("a restored sale notice for " + (sold ? "this car" : "another car"), async ({ page }) => {
  await page.goto("/");
  await restoredSale(page, false, sold);
});

for (const kind of ["higher", "unspecified", "net", "included", "gross"] as const)
  test("a restored price depends on how the buyer can pay — " + kind, async ({ page }) => {
    await page.goto("/");
    await restoredPayment(page, false, kind);
  });
