import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { expectAccessible } from "../../e2e/inspection";
import { loadArtifact } from "./offline";

const filename = "OutTheDoor-Search.html";
const sellers = ["Brookside", "Summit", "Copper Hill", "Willow"];
test.use({ javaScriptEnabled: false });

test("explore the eight search outcomes offline with real screen reader labels and no scripts", async ({ page, isMobile }) => {
  const file = await readFile(new URL("../dist/" + filename, import.meta.url), "utf8");
  expect(Buffer.byteLength(file)).toBeLessThan(100_000);
  expect(file).not.toMatch(/<script|<iframe|<form|localhost|<a\s|OTD_OPENAI|AUTODEV_API|\/api\/|otd-engine/i);
  if (isMobile) await page.setViewportSize({ width: 320, height: 568 });
  const verify = await loadArtifact(page, filename);
  await expect(page.getByRole("radio", { name: "Ad price" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Required" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "25 miles" })).toBeChecked();
  const car = (name: string) => page.getByRole("article", { name });
  await expect(car("Brookside")).toContainText("$32,040");
  await expect(car("Brookside").getByText("Written total is $1,040 over the limit.", { exact: true })).toBeVisible();
  await expect(car("Copper Hill")).toContainText(/trade-in required/i);
  for (const [basis, seats, radius, result] of [
    ["ad", "required", "near", "MCCX"], ["ad", "required", "far", "MCCM"],
    ["ad", "preferred", "near", "MMCX"], ["ad", "preferred", "far", "MMCM"],
    ["otd", "required", "near", "XCCX"], ["otd", "required", "far", "XCCM"],
    ["otd", "preferred", "near", "XMCX"], ["otd", "preferred", "far", "XMCM"],
  ]) {
    for (const key of [basis, seats, radius]) {
      const target = page.locator('label[for="' + key + '"]');
      if (isMobile) await target.tap();
      else await target.click();
    }
    for (const [i, seller] of sellers.entries()) {
      const outcome = result[i] === "M" ? "Match" : result[i] === "C" ? "Needs proof" : "Ruled out";
      await expect(car(seller).getByText(outcome, { exact: true })).toBeVisible();
    }
    await verify();
  }
  await car("Summit").locator("summary:visible").click();
  const message = car("Summit").locator("blockquote:visible");
  await expect(message).toContainText("stock S-216");
  await expect(message).not.toContainText("31,000");
  await verify();
});

test.describe("accessibility audit with JavaScript for axe", () => {
  test.use({ javaScriptEnabled: true });
  test("search controls, status, evidence and unsent request are accessible", async ({ page }) => {
    const verify = await loadArtifact(page, filename);
    await expectAccessible(page);
    await page.getByRole("radio", { name: "Ad price" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("radio", { name: "Out the door" })).toBeChecked();
    await page.getByRole("article", { name: "Summit" }).locator("summary:visible").click();
    await expectAccessible(page);
    await verify();
  });
});
