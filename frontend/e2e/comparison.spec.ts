import { readFile } from "node:fs/promises";
import { expectAccessible, printedText } from "./inspection";
import { expect, test, type Page } from "@playwright/test";

const region = (page: Page) => page.getByRole("region", { name: "Price difference" });
const comparable = (page: Page) => region(page).getByRole("checkbox", { name: /I checked/ });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const offer = (page: Page, number: number) => page.getByRole("combobox", { name: "Offer " + number, exact: true });

async function restore(page: Page, options: { budget?: string; trim?: string; last?: string; pending?: string } = {}) {
  const updated = "2026-01-01T00:00:00Z";
  const plan = { id: "57a92f3c-68d0-4c11-8cc6-1ba454b1fc69", revision: 1, location: "", updated,
    name: "Civic Sport", budget: options.budget ?? "28999", listings: [
    ["Elm", "24999.99"], ["Oak", "25100"], ["Cherry", options.last ?? "25200.09"],
  ].map(([dealer, price]) => ({
    url: "", color: "", history: [], updated, miles_away: null,
    ...(dealer === options.pending ? { checkLatest: true } : {}),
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
    buffer: Buffer.from(JSON.stringify({ format: "out-the-door", version: options.pending ? 6 : 1, plan })),
  });
  await button(page, "Restore a copy").click();
  await expect(page.getByText("3 of 3 comparable")).toBeVisible();
  await page.getByRole("link", { name: "Compare", exact: true }).click();
}

test("a reply reminder cannot identify a hidden seller on a printed comparison", async ({ page, isMobile }) => {
  await restore(page, { pending: "Cherry" });
  const reminder = page.getByRole("region", { name: "Check recent replies" });
  await expect(reminder).toContainText("Cherry");
  if (isMobile) await offer(page, 2).selectOption("Cherry");
  const table = page.getByRole("table");
  await expect(table).toContainText("Cherry");
  await expect(button(page, "Export CSV")).toHaveCount(0);
  const warning = await printedText(page);
  expect(warning).toContain("Check reply");
  if (isMobile) await offer(page, 2).selectOption("Oak");
  else await page.getByRole("checkbox", { name: "Cherry" }).uncheck();
  await expect(table).not.toContainText("Cherry");
  await expect(button(page, "Print")).toBeVisible();
  await expect(button(page, "Print")).toBeEnabled();
  await expect(reminder).toContainText("Cherry");
  const selected = await printedText(page);
  expect(selected).toContain("Elm");
  expect(selected).toContain("Oak");
  expect(selected).not.toContain("Cherry");
  expect(selected).not.toContain("25,200");
  expect(selected).toContain("Check recent replies");
});

test("a lower selling price loses to required extras, with an editable private counteroffer", async ({ page, isMobile }) => {
  await page.goto("/compare");
  const gap = region(page);
  await expect(gap.getByRole("heading", { name: "$1,465 less at Baytown Hyundai" })).toBeVisible();
  await expect(gap).toContainText("Houston Hyundai");
  await expect(gap).toContainText("−$450");
  await expect(gap).toContainText("+$1,895");
  await expect(gap).toContainText("+$20");
  await expect(gap).not.toContainText("Katy");
  await expectAccessible(page);
  await gap.getByRole("button", { name: /Required add-ons/ }).click();
  await expect(gap).toContainText("Ceramic Shield");
  await expect(gap).toContainText("SecureTrack");
  await expect(button(page, "Draft a $40,315 offer For Houston Hyundai")).toHaveCount(0);
  await comparable(page).check();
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
  await comparable(page).check();
  await offer(page, 1).selectOption("Cherry");
  await expect(comparable(page)).not.toBeChecked();
  await expect(gap).toContainText("$100.09 less at Oak");
  await expect(gap).not.toContainText("Elm");
  await expect(page.getByRole("table")).toContainText("Ranked #2");
  await gap.getByRole("link", { name: "Estimate payments" }).click();
  await expect(page.getByRole("combobox", { name: "Start with a price" })).toHaveValue("Oak");
  await page.getByRole("link", { name: "Compare", exact: true }).click();
  await expect(gap).toContainText("$100.09 less at Oak");
  await expect(comparable(page)).not.toBeChecked();
  await button(page, "Reset comparison").click();
  await expect(gap).toContainText("$100.01 less at Elm");
  await comparable(page).check();
  await button(page, "Draft a $24,999.99 offer For Oak").click();
  const draft = page.getByRole("textbox", { name: "Your draft" });
  await expect(draft).toHaveValue(/Hello Oak/);
  await expect(draft).not.toHaveValue(/Elm|Cherry|inspection|28,999/);
  await draft.fill("Buyer’s revised draft");
  await expect(button(page, "Save draft")).toHaveCount(0);
  await button(page, "Keep text without tracking a price").click();
  await expect(draft).toHaveValue("Buyer’s revised draft");
  await button(page, "Save draft").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(button(page, "Draft a $24,999.99 offer For Oak")).toHaveCount(0);
  await gap.getByRole("button", { name: "Resume draft For Oak" }).click();
  await expect(draft).toHaveValue("Buyer’s revised draft");
});

test("the chosen pair keeps its context if a quote loses eligibility", async ({ page }) => {
  await restore(page);
  await offer(page, 1).selectOption("Cherry");
  await expect(region(page)).toContainText("$100.09 less at Oak");
  await expect(page.getByRole("link", { name: /Single quote sheet/ })).toContainText("Oak");
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await page.getByRole("button", { name: /Review Cherry/ }).click();
  await button(page, "Edit offer").click();
  await page.getByRole("checkbox", { name: /I reviewed/ }).uncheck();
  await button(page, "Save changes").click();
  await expect(page.getByText("2 of 3 comparable")).toBeVisible();
  await page.getByRole("link", { name: "Compare", exact: true }).click();
  await expect(offer(page, 1)).toHaveValue("Cherry");
  await expect(offer(page, 2)).toHaveValue("Oak");
  await expect(region(page)).toHaveCount(0);
  await expect(button(page, "Review Cherry")).toBeVisible();
  await expect(page.getByRole("link", { name: /Single quote sheet/ })).toContainText("Oak");
  await button(page, "Reset comparison").click();
  await expect(region(page)).toContainText("$100.01 less at Elm");
});

test("a saved match asks the buyer what to do when the original competitor is gone", async ({ page }) => {
  await restore(page);
  await comparable(page).check();
  await button(page, "Draft a $24,999.99 offer For Oak").click();
  await button(page, "Save draft").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await button(page, "Resume draft For Oak").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("still matches");
  await expect(button(page, "Copy message")).toBeVisible();
  await button(page, "Close").click();
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await page.getByRole("button", { name: /Review Elm/ }).click();
  await button(page, "Archive offer").click();
  await page.getByRole("combobox", { name: "Reason" }).selectOption("sold");
  await button(page, "Move to archive").click();
  await page.getByRole("button", { name: /Review Oak/ }).click();
  await button(page, "Resume draft").click();
  await expect(dialog).toContainText("Recheck this price match");
  await expect(button(page, "Copy message")).toHaveCount(0);
  await expect(button(page, "Download email draft")).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: /I sent this/ })).toHaveCount(0);
  await expectAccessible(page);
  await button(page, "Use $24,999.99 as my own offer").click();
  await expect(button(page, "Copy message")).toBeVisible();
  await button(page, "Save draft").click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: /Review Oak/ }).click();
  await button(page, "Resume draft").click();
  await expect(dialog).not.toContainText("Recheck this price match");
  await expect(button(page, "Copy message")).toBeVisible();
  const draft = page.getByRole("textbox", { name: "Your draft" });
  await expect(draft).toHaveValue(/\$24,999.99/);
  await expect(draft).not.toHaveValue(/Elm|Cherry|budget|inspection/i);
});

test("the overview warns about a different trim before calling the gap savings", async ({ page }) => {
  await restore(page, { trim: "2025 Civic LX", last: "24900" });
  await expect(region(page)).toContainText("Different vehicle descriptions");
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Save .99.99/ })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /Price gap.*99.99/ })).toBeVisible();
  await expect(page.getByText(/Different vehicle descriptions/)).toBeVisible();
});

test("personal budget stays visible on screen and out of both comparison exports", async ({ page }) => {
  await restore(page, { budget: "20499.99" });
  await expect(page.getByRole("table")).toContainText("Budget left");
  await expect(region(page)).toContainText("$4,500 over budget");
  const copy = await printedText(page, 1);
  expect(copy).toContain("Elm");
  expect(copy).not.toMatch(/budget|4,500|4,600|20,499|Private inspection/i);
  const download = page.waitForEvent("download");
  await button(page, "Export CSV").click();
  const csv = await readFile(await (await download).path(), "utf8");
  expect(csv).toContain("Elm");
  expect(csv).not.toMatch(/budget|4500|4600|20499|Private inspection/i);
  await expect(page.getByText(/Print and CSV leave out your budget/)).toBeVisible();
});

test("a budget shortfall leads to a private price request and suppresses the visit and price match shortcuts", async ({ page }) => {
  await restore(page, { budget: "20499.99" });
  const gap = region(page);
  await expect(gap).toContainText("$4,500 over budget");
  await expect(gap).toContainText("$100.01 less at Elm");
  await expect(comparable(page)).toHaveCount(0);
  await expect(gap.getByRole("link", { name: "Estimate payments" })).toHaveCount(0);
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  const heading = page.getByRole("heading", { name: "$4,500 over budget" });
  await expect(heading).toBeVisible();
  await expect(heading).toBeInViewport();
  await expect(page.getByRole("link", { name: /Dealer visit sheet|Estimate monthly payments/ })).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText("Save $");
  await expect(page.getByRole("button", { name: /Review Elm/ })).toContainText("Over budget");
  await button(page, "Ask for a lower price").click();
  const text = page.getByRole("textbox", { name: "Your draft" });
  await expect(text).toHaveValue(/Hello Elm/);
  await expect(text).toHaveValue(/reduce the selling price/);
  await expect(text).not.toHaveValue(/4,500|20,499|inspection|budget|Oak|Cherry/);
  await expectAccessible(page);
  await page.keyboard.press("Escape");
  await button(page, "Edit purchase").click();
  await page.getByRole("textbox", { name: "Out-the-door budget (optional)" }).fill("24999.99");
  await button(page, "Save changes").click();
  await expect(page.getByText(/Exactly at your budget/)).toBeVisible();
  await expect(page.getByRole("link", { name: /Dealer visit sheet/ })).toBeVisible();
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
  await expectAccessible(page);
});

test("a sold car cannot keep winning, reach a visit sheet, appear on a printout or go back to the API", async ({ page, context }) => {
  await restore(page);
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  const review = page.getByRole("button", { name: /Review Elm/ });
  await review.click();
  const visit = (await page.getByRole("link", { name: "Dealer visit sheet", exact: true }).last().getAttribute("href"))!;
  const sheet = await context.newPage();
  await sheet.goto(visit);
  await expect(button(sheet, "Print sheet")).toBeVisible();

  const checks: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/buyer/compare")) checks.push(request.postData()!);
  });
  await button(page, "Archive offer").click();
  await page.getByRole("combobox", { name: "Reason" }).selectOption("sold");
  await expectAccessible(page);
  await button(page, "Move to archive").click();
  await expect(page.getByText("2 of 2 comparable")).toBeVisible();
  await expect(page.locator(".offer-list button").first()).toContainText("Oak");
  await expect(page.getByRole("heading", { name: "Price gap $100.09" })).toBeVisible();
  await expect(sheet.getByRole("heading", { name: "No current visit sheet" })).toBeVisible();
  await sheet.close();
  await page.reload();
  await expect(review).toHaveCount(0);
  await page.getByRole("link", { name: "Compare", exact: true }).click();
  await expect(region(page)).toContainText("Oak");
  await expect(page.getByRole("main")).not.toContainText("Elm");
  const text = await printedText(page);
  expect(text).toContain("Oak");
  expect(text).not.toContain("Elm");
  expect(checks.length).toBeGreaterThanOrEqual(2);
  for (const body of checks) {
    expect(body).not.toContain("Elm");
    expect(body).not.toContain("sold");
    expect(JSON.parse(body).offers.map((offer: { id: string }) => offer.id)).toEqual(["Oak", "Cherry"]);
  }
  await button(page, "Archived offers (1)").click();
  const archive = page.getByRole("dialog");
  await expect(archive).toContainText("Vehicle sold");
  await archive.getByText("Elm", { exact: true }).click();
  await expect(archive).toContainText("Private inspection");
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 720 });
  const total = archive.locator(".figure-list .total dd");
  await expect(total).toHaveText("$24,999.99");
  expect(await total.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return range.getClientRects().length;
  })).toBe(1);
  await expectAccessible(page);
  await page.setViewportSize(viewport);
  await button(page, "Restore offer").click();
  await expect(region(page)).toContainText("Elm");
  await expect(button(page, "Archived offers (1)")).toHaveCount(0);
});
