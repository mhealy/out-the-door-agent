import { test, expect, type Page } from "@playwright/test";
import { expectAccessible } from "./inspection";

import { ad, other, totalOnly, cash } from "./firstMessages";

const b = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
const f = (p: Page, name: string) => p.getByRole("textbox", { name, exact: true });
const panel = (p: Page) => p.getByRole("dialog");
const headline = (p: Page) => panel(p).locator(".check-headline");

async function start(p: Page, text: string) {
  await p.goto("/");
  await b(p, "Check a quote").click();
  await f(p, "Dealer text").fill(text);
  await b(p, "Check quote").click();
  await expect(headline(p)).toBeVisible();
}

async function store(p: Page, name: string, vehicle: string) {
  await f(p, "Dealer name").fill(name);
  await f(p, "Vehicle").fill(vehicle);
  await b(p, "Save offer").click();
  const row = p.getByRole("button", { name: new RegExp("Review " + name) });
  await expect(row).toBeVisible();
  return row;
}

test("two first ads show different prices and a lead never becomes a reviewed total", async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 700 });
  await start(page, ad);
  await expect(headline(page)).toContainText("Advertised price");
  await expect(headline(page)).toContainText("$24,490");
  const draft = f(page, "Reply to the dealer");
  await expect(draft).toHaveValue(/without.*loyalty.*dealer financing/i);
  await expect(draft).not.toHaveValue(/\$|1,250|750|799/);
  await expect(panel(page)).toContainText("Full price needed");
  await expect(panel(page).getByText(/Missing selling price/)).not.toBeVisible();
  await expect(panel(page).locator(".issues").getByText(/Includes .*loyalty .* when financed/)).toBeVisible();
  await expectAccessible(page);
  await b(page, "Save to garage").click();
  await expect(panel(page)).toContainText("Advertised price");
  await expect(panel(page)).not.toContainText("Written total —");
  const one = await store(page, "Birch", "Civic Sport");
  await expect(one).toContainText("$24,490");
  await expect(one).toContainText("Advertised");
  await expect(one).toContainText("Needs total");
  await b(page, "Check a quote").click();
  await f(page, "Dealer text").fill(other);
  await b(page, "Check quote").click();
  await expect(headline(page)).toContainText("$25,920");
  await expect(panel(page)).toContainText("$399");
  await expect(f(page, "Reply to the dealer")).toHaveValue(/film.*optional/i);
  await b(page, "Save to garage").click();
  await expect(panel(page)).not.toContainText("No new price found");
  const two = await store(page, "Pine", "Civic Sport");
  await page.reload();
  await expect(one).toContainText("$24,490");
  await expect(two).toContainText("$25,920");
  await expect(page.getByText("0 of 2 comparable")).toBeVisible();
  await expectAccessible(page);
  await expect(page.getByRole("heading", { name: "Get the full price" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Next steps" })).toHaveCount(0);
  await b(page, "Draft for Birch").click();
  const message = await f(page, "Your draft").inputValue();
  expect(message).toMatch(/without.*loyalty.*financing/i);
  expect(message.length).toBeLessThan(390);
  expect(message).not.toMatch(/742|1,250|Pine|clipboard|\$/i);
  await page.keyboard.press("Escape");
  await two.click();
  await expect(panel(page)).toContainText("$25,920");
  await expect(panel(page)).not.toContainText("Ready to compare");
  await b(page, "Edit offer").click();
  await expect(f(page, "Listed price (optional)")).toHaveValue("25920");
});

test("the dealer's bare total leads to a breakdown request and remains outside ranking", async ({ page }) => {
  await start(page, totalOnly);
  await expect(headline(page)).toContainText("$26,781.42");
  await expect(headline(page)).toContainText("Needs breakdown");
  const draft = f(page, "Reply to the dealer");
  await expect(draft).toHaveValue(/T610.*selling price.*tax.*registration/i);
  await expect(draft).not.toHaveValue(/26,781|budget/);
  await b(page, "Save to garage").click();
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  const row = await store(page, "Dover", "Corolla LE");
  await expect(row).toContainText("$26,781.42");
  await expect(row).toContainText("Dealer stated");
  await expect(page.getByText("0 of 1 comparable")).toBeVisible();
  await expectAccessible(page);
});

test("one missing cash confirmation is explicit and never overrides a math problem", async ({ page }) => {
  await start(page, cash.replace("$27,175", "$26,175"));
  const confirm = b(page, "I confirmed cash terms");
  await expect(headline(page)).toContainText("Totals differ");
  await expect(panel(page)).toContainText("$1,000");
  await expect(confirm).toHaveCount(0);
  await b(page, "Back to text").click();
  await f(page, "Dealer text").fill(cash);
  await b(page, "Check quote").click();
  await expect(headline(page)).toContainText("H64");
  await expect(b(page, "Check buyer’s order")).toHaveCount(0);
  await expect(panel(page)).toContainText("no trade");
  await confirm.click();
  await expect(headline(page)).toContainText("Figures add up");
  await expect(b(page, "Check buyer’s order")).toBeVisible();
  await b(page, "Save to garage").click();
  await expect(page.getByRole("checkbox", { name: /I reviewed/ })).not.toBeChecked();
});

test("edit, recheck and re-read keep prices attached to their own source", async ({ page }) => {
  await start(page, ad);
  await b(page, "Back to text").click();
  await f(page, "Dealer text").fill("Selling price $24,100. Transit $170. No dealer financing or trade required.");
  await b(page, "Check quote").click();
  await expect(headline(page)).toContainText("Selling price");
  await expect(panel(page)).not.toContainText("$24,490");
  await b(page, "Edit figures").click();
  await f(page, "Item 1 name").fill("Transit");
  await f(page, "Item 1 amount").fill("170");
  await b(page, "Check figures").click();
  await expect(panel(page)).not.toContainText("Left out amounts");
  await expect(panel(page)).not.toContainText(/worksheet leaves out|couldn’t match/i);
  await b(page, "Save to garage").click();
  const row = await store(page, "Hill", "Civic");
  await expect(row).toContainText("Selling");
  await expect(row).toContainText("$24,100");
  await expect(row).not.toContainText("24,490");
});

const shortEnd = "Stock P812. Selling price $25,920. Doc fee $699. Tax, title and registration $1,347. No required add-ons. No trade or financing required. Cash OTD $27,966.";

test("a weekday cutoff needs a confirmed date before the offer can rank", async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 700 });
  await start(page, shortEnd + " Through Friday at 5.");
  const date = page.getByLabel("Confirmed last day", { exact: true });
  const apply = b(page, "Use confirmed date");
  await expect(headline(page)).toContainText("Confirm date");
  await expect(panel(page)).toContainText("Through Friday at 5.");
  await expect(date).toBeEmpty();
  await expect(apply).toBeDisabled();
  await expect(b(page, "Check buyer’s order")).toHaveCount(0);
  const message = f(page, "Reply to the dealer");
  await expect(message).toHaveValue(/date.*time.*time zone/i);
  await expectAccessible(page);
  const friday = new Date();
  friday.setUTCDate(friday.getUTCDate() + (5 - friday.getUTCDay() + 7) % 7 + 7);
  const day = friday.toISOString().slice(0, 10);
  await date.fill(day);
  await message.fill("Keep my draft.");
  page.once("dialog", (dialog) => dialog.dismiss());
  await apply.click();
  await expect(message).toHaveValue("Keep my draft.");
  await expect(date).toHaveValue(day);
  await expect(b(page, "Check buyer’s order")).toHaveCount(0);
  page.once("dialog", (dialog) => dialog.accept());
  await apply.click();
  await expect(headline(page)).toContainText("Figures add up");
  await expect(date).toHaveCount(0);
  await expect(message).not.toHaveValue(/when does the price expire/);
  await expect(message).toHaveValue(/cutoff time/);
  await expect(panel(page)).not.toContainText("Confirm the expiration date");
  await expect(b(page, "Check buyer’s order")).toBeVisible();
  await expectAccessible(page);
  await b(page, "Save to garage").click();
  const review = page.getByRole("checkbox", { name: /I reviewed/ });
  await expect(review).not.toBeChecked();
  await f(page, "Dealer name").fill("Oak");
  await f(page, "Vehicle").fill("Civic Sport");
  await review.check();
  await b(page, "Save offer").click();
  const row = page.getByRole("button", { name: /Review Oak/ });
  await expect(page.getByText("1 of 1 comparable")).toBeVisible();
  await page.reload();
  await row.click();
  await expect(panel(page)).toContainText("Through Friday at 5.");
  await b(page, "Edit offer").click();
  await expect(page.getByLabel("Valid through (optional)", { exact: true })).toHaveValue(day);
});

test("rechecking a later date cannot revive a written expiration", async ({ page }) => {
  await start(page, shortEnd + " Thru 01/01/01.");
  await expect(headline(page)).toContainText("Expired");
  await expect(b(page, "Use confirmed date")).toHaveCount(0);
  await expect(f(page, "Reply to the dealer")).toHaveValue(/current.*price/i);
  await b(page, "Edit figures").click();
  const day = page.getByLabel("Valid through (optional)", { exact: true });
  await expect(day).toHaveValue("2001-01-01");
  await day.fill("2099-01-02");
  await b(page, "Check figures").click();
  await expect(headline(page)).toContainText("Expired");
  await expect(panel(page)).toContainText("Thru 01/01/01");
  await expect(b(page, "Check buyer’s order")).toHaveCount(0);
  await b(page, "Save to garage").click();
  await f(page, "Dealer name").fill("Oak");
  await f(page, "Vehicle").fill("Civic Sport");
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await b(page, "Save offer").click();
  const row = page.getByRole("button", { name: /Review Oak/ });
  await expect(row).toContainText("Expired");
  await expect(page.getByText("0 of 1 comparable")).toBeVisible();
  await expectAccessible(page);
});

test("a conflicting calendar day stays editable without advancing to an order", async ({ page }) => {
  await start(page, shortEnd + " Through Sunday.");
  const field = page.getByLabel("Confirmed last day", { exact: true });
  const apply = b(page, "Use confirmed date");
  const next = new Date();
  next.setUTCDate(next.getUTCDate() + 14 - next.getUTCDay());
  const sunday = next.toISOString().slice(0, 10);
  next.setUTCDate(next.getUTCDate() + 1);
  const monday = next.toISOString().slice(0, 10);
  await field.fill(monday);
  await apply.click();
  await expect(headline(page)).toContainText("Confirm date");
  await expect(panel(page)).toContainText("does not match");
  await expect(field).toHaveValue(monday);
  await expect(b(page, "Check buyer’s order")).toHaveCount(0);
  await expectAccessible(page);
  await field.fill(sunday);
  await apply.click();
  await expect(headline(page)).toContainText("Figures add up");
  await expect(b(page, "Check buyer’s order")).toBeVisible();
});

test("an explicit expiration without a calendar day needs fresh evidence", async ({ page }) => {
  const expired = "The dealer price has expired.";
  await start(page, shortEnd + " " + expired);
  await expect(headline(page)).toContainText("Expired");
  await expect(panel(page).locator(".issues")).toContainText(expired);
  await expect(b(page, "Use confirmed date")).toHaveCount(0);
  await expect(b(page, "Check buyer’s order")).toHaveCount(0);
  await b(page, "Save to garage").click();
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  const row = await store(page, "Evergreen", "Civic");
  await page.reload();
  await row.click();
  await expect(panel(page).locator(".issues")).toContainText(expired);
  await expect(panel(page).getByRole("link", { name: "Dealer visit sheet" })).toHaveCount(0);
});
