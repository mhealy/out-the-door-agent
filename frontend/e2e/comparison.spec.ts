import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const region = (page: Page) => page.getByRole("region", { name: "Price difference" });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const offer = (page: Page, number: number) => page.getByRole("combobox", { name: "Offer " + number, exact: true });

async function access(page: Page) {
  const report = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(report.violations.map(({ id, nodes }) => [id, nodes[0]?.target])).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

async function restore(page: Page, options: { budget?: string; trim?: string; last?: string } = {}) {
  const updated = "2026-01-01T00:00:00Z";
  const plan = { id: "57a92f3c-68d0-4c11-8cc6-1ba454b1fc69", revision: 1, location: "", updated,
    name: "Civic Sport", budget: options.budget ?? "28999", listings: [
    ["Elm", "24999.99"], ["Oak", "25100"], ["Cherry", options.last ?? "25200.09"],
  ].map(([dealer, price]) => ({
    url: "", color: "", history: [], updated, miles_away: null,
    dealer, vehicle: dealer === "Cherry" && options.trim ? options.trim : "2026 Civic Sport",
    notes: "Private inspection", offer: {
      id: dealer, reference: "STK-" + dealer, advertised_price: "25000",
      quote: { source: "", expires_on: null, selling_price: price, claimed_otd: price, reviewed: true, terms: "cash", addons: "none",
        charges: [{ name: "Reg", kind: "government", amount: "0" }, { name: "Doc", kind: "dealer", amount: "0" }] },
    },
  })) };
  await page.goto("/");
  await button(page, "My garage").click();
  await page.getByRole("dialog").locator("input[type=file]").setInputFiles({
    name: "practice.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ format: "out-the-door", version: 1, plan })),
  });
  await button(page, "Restore a copy").click();
  await expect(page.getByText("3 of 3 comparable")).toBeVisible();
  await page.getByRole("link", { name: "Compare", exact: true }).click();
}

test("a lower selling price loses to required extras, with an editable private counteroffer", async ({ page, isMobile }) => {
  await page.goto("/compare");
  const gap = region(page);
  await expect(gap.getByRole("heading", { name: "$1,465 less at Baytown Hyundai" })).toBeVisible();
  await expect(gap).toContainText("Houston Hyundai");
  await expect(gap).toContainText("−$450");
  await expect(gap).toContainText("+$1,895");
  await expect(gap).toContainText("+$20");
  await expect(gap).not.toContainText("Katy");
  await access(page);
  await gap.getByRole("button", { name: /Required add-ons/ }).click();
  await expect(gap).toContainText("Ceramic Shield");
  await expect(gap).toContainText("SecureTrack");
  await button(page, "Draft a $40,315 offer For Houston Hyundai").click();
  const draft = page.getByRole("textbox", { name: "Your draft" });
  await expect(page.getByRole("textbox", { name: "My out-the-door offer" })).toHaveValue("40315");
  await expect(draft).toHaveValue(/Hello Houston Hyundai/);
  await expect(draft).toHaveValue(/\$40,315\.00/);
  await expect(draft).not.toHaveValue(/Baytown|Katy|42,000|budget|1,465/);
  await expect(button(page, "Save draft")).toHaveCount(0);
  await page.keyboard.press("Escape");
  if (isMobile) await offer(page, 2).selectOption("katy-blue");
  else await page.getByRole("checkbox", { name: "Houston Hyundai" }).uncheck();
  await expect(gap).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText("$1,465");
  await expect(button(page, "Draft a $40,315 offer For Houston Hyundai")).toHaveCount(0);
  await expect(page.getByRole("table")).toContainText("Trade-in required");
});

test("a selected pair keeps the global ranking, dollar precision and financing source", async ({ page }) => {
  await restore(page);
  const gap = region(page);
  await expect(gap).toContainText("$100.01 less at Elm");
  await offer(page, 1).selectOption("Cherry");
  await expect(gap).toContainText("$100.09 less at Oak");
  await expect(gap).not.toContainText("Elm");
  await expect(page.getByRole("table")).toContainText("Ranked #2");
  await gap.getByRole("link", { name: "Estimate payments" }).click();
  await expect(page.getByRole("combobox", { name: "Start with a price" })).toHaveValue("Oak");
  await page.getByRole("link", { name: "Compare", exact: true }).click();
  await button(page, "Draft a $24,999.99 offer For Oak").click();
  const draft = page.getByRole("textbox", { name: "Your draft" });
  await expect(draft).toHaveValue(/Hello Oak/);
  await expect(draft).not.toHaveValue(/Elm|Cherry|inspection|28,999/);
  await draft.fill("Buyer’s revised draft");
  await button(page, "Save draft").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(button(page, "Draft a $24,999.99 offer For Oak")).toHaveCount(0);
  await gap.getByRole("button", { name: "Resume draft For Oak" }).click();
  await expect(draft).toHaveValue("Buyer’s revised draft");
});

test("the overview warns about a different trim before calling the gap savings", async ({ page }) => {
  await restore(page, { trim: "2025 Civic LX", last: "24900" });
  await expect(region(page)).toContainText("Different vehicle descriptions");
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Save .99.99/ })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /Price gap.*99.99/ })).toBeVisible();
  await expect(page.getByText(/Different vehicle descriptions/)).toBeVisible();
});

test("different descriptions, a tie or a price beyond budget do not suggest a matching target", async ({ page }) => {
  await restore(page, { trim: "2025 Civic LX", last: "25100", budget: "23500" });
  const gap = region(page);
  await expect(gap).toContainText("$100.01 less at Elm");
  await expect(gap).toContainText("Both prices exceed your budget");
  await expect(gap.getByRole("button", { name: /Draft a \$/ })).toHaveCount(0);
  await offer(page, 1).selectOption("Cherry");
  await expect(gap).toContainText("Tied at $25,100");
  await expect(gap).toContainText("Different vehicle descriptions");
  await expect(gap.getByRole("button", { name: /Draft a \$/ })).toHaveCount(0);
  await access(page);
});
