import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { expectAccessible, printedText } from "../../e2e/inspection";
import { loadArtifact } from "./offline";

const filename = "OutTheDoor-Example.html";
test.use({ javaScriptEnabled: false });
test("the small phone example explains both orders without scripts, an account or a connection", async ({ page, isMobile }) => {
  const file = await readFile(new URL("../dist/" + filename, import.meta.url), "utf8");
  expect(Buffer.byteLength(file)).toBeLessThan(100_000);
  expect(file).not.toMatch(/<script|<iframe|<form|https?:\/\/localhost|<a\s|42,000|OTD_OPENAI|\/api\/|otd-engine/i);
  if (isMobile) await page.setViewportSize({ width: 320, height: 568 });
  const verify = await loadArtifact(page, filename);
  const a = page.getByRole("radio", { name: "Order A", exact: true });
  const b = page.getByRole("radio", { name: "Order B", exact: true });
  const table = page.getByRole("table");
  await expect(a).toBeChecked();
  await expect(table).toBeVisible();
  await expect(table).toContainText("Protection package");
  await expect(table).toContainText("$895");
  await expect(table).toContainText("$2,140");
  await expect(table).toContainText("$1,245");
  await expect(table).toContainText("$40,315");
  await expect(page.getByRole("heading", { name: /Same total, different charges/ })).toBeInViewport();
  await expect(page.getByText(/without the package/)).toBeVisible();
  const selected = page.getByRole("region", { name: "Order A", exact: true });
  await selected.getByText("Original documents", { exact: true }).click();
  await expect(selected.getByText(/For VIN KM8JCDD10SU000001/)).toBeVisible();
  await verify();
  if (isMobile) await page.locator('label[for="order-b"]').tap();
  else {
    await a.focus();
    await page.keyboard.press("ArrowRight");
  }
  await expect(b).toBeChecked();
  await expect(table).toContainText("$1,910");
  await expect(table).toContainText("$85");
  await expect(table).toContainText("$145");
  await expect(table).toContainText("$2,140");
  await expect(table).not.toContainText("Protection package");
  await expect(page.getByText("Same fees, separate lines", { exact: true })).toBeVisible();
  await expect(page.getByText(/registration address/)).toBeVisible();
  const print = await printedText(page, 1);
  expect(print).toMatch(/Protection package/);
  expect(print).toMatch(/Same fees, separate lines/);
  expect(print).toContain("$1,910");
  await verify();
});

// Axe needs JavaScript for the audit. The preceding workflow runs without it.
test.describe("running an accessibility audit", () => {
  test.use({ javaScriptEnabled: true });
  test("the sample and both printed sources remain readable", async ({ page }) => {
    const verify = await loadArtifact(page, filename);
    for (const key of ["order-a", "order-b"]) {
      await page.locator('label[for="' + key + '"]').click();
      await page.locator("summary:visible").click();
      await expectAccessible(page);
    }
    await verify();
  });
});
