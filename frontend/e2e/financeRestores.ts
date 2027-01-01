import { readFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";
import { printedText } from "./inspection";
import { pairedBackup } from "./pairedPrice";
import { approvedText, revisedPrice } from "./restoredPrice";

function helper(page: Page, offline: boolean) {
  const button = (name: string) => page.getByRole("button", { name, exact: true }).first();
  const field = (name: string) => page.getByRole("textbox", { name, exact: true });
  const modal = page.getByRole("dialog").last();
  async function finance() {
    await expect(modal).toHaveCount(0);
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Financing", exact: true }).click();
  }
  async function open(file: string) {
    await button("My garage").click();
    await modal.locator("input[type=file]").setInputFiles({
      name: "purchase.json", mimeType: "application/json", buffer: Buffer.from(file),
    });
    await expect(button("Restore a copy")).toBeVisible();
  }
  async function download() {
    if (!offline) await button("My garage").click();
    const pending = page.waitForEvent("download");
    if (offline) await button("Save copy").click();
    else await modal.getByRole("button", { name: /^Download backup for / }).first().click();
    const raw = await readFile(await (await pending).path(), "utf8");
    if (!offline) await modal.getByRole("button", { name: "Close", exact: true }).click();
    return raw;
  }
  return { button, field, modal, finance, open, download };
}

export async function budgetIsPrivate(page: Page, offline: boolean) {
  const { button, field, finance, open, download } = helper(page, offline);
  const backup = JSON.parse(revisedPrice(10));
  delete backup.plan.shopping;
  backup.plan.listings = [];
  backup.plan.budget = "33017";
  await open(JSON.stringify(backup));
  await button("Restore a copy").click();
  await finance();
  const price = field("Out-the-door price");
  await expect(price).toHaveValue("");
  await expect(button("Print estimate")).toBeDisabled();
  expect(await printedText(page)).not.toMatch(/33,017|33017|646\.02/);
  await price.fill("30500");
  await expect(button("Print estimate")).toBeEnabled();
  await button("Reset").click();
  await expect(price).toHaveValue("");
  await expect(button("Print estimate")).toBeDisabled();
  // The same digits typed by the buyer have a different origin.
  await price.fill("33017");
  await field("APR (%)").fill("0");
  await field("Cash down").fill("0");
  await field("Option name").fill("My estimate");
  await button("Save option").click();
  await expect(page.getByRole("article", { name: "My estimate" })).toContainText("33,017");
  expect(await printedText(page)).toContain("33,017");
  const file = await download();
  expect(JSON.parse(file).plan.scenarios[0]).toMatchObject({
    priceFrom: "entered", loan: { price: "33017", apr: "0", down: "0" },
  });
  await open(file);
  await button("Review active offers").click();
  await page.getByRole("checkbox", { name: /Include my budget/ }).uncheck();
  await button("Restore a copy").click();
  await finance();
  await expect(price).toHaveValue("");
  await expect(page.getByRole("article", { name: "My estimate" })).toContainText("33,017");
  const again = JSON.parse(await download());
  expect(again.plan.budget).toBeNull();
  expect(again.plan.scenarios).toEqual(JSON.parse(file).plan.scenarios);
}

export async function quotedEstimate(page: Page, offline: boolean) {
  const { button, field, modal, finance, open, download } = helper(page, offline);
  const backup = JSON.parse(revisedPrice(11));
  const later = backup.plan.shopping.threads[0].messages.shift();
  backup.plan.listings[0].offer.quote.source = approvedText(backup.plan.shopping.threads[0].messages[0]);
  backup.plan.budget = "33017";
  await open(JSON.stringify(backup));
  await button("Restore a copy").click();
  await finance();
  const selected = page.getByRole("combobox", { name: "Start with a price" });
  await expect(selected).toHaveValue("West");
  await field("Option name").fill("West private marker");
  await field("APR (%)").fill("0");
  await button("Save option").click();
  await expect(page.getByRole("article", { name: "West private marker" })).toContainText("30,500");
  const original = JSON.parse(await download());
  expect(original.plan.scenarios[0].priceFrom).toMatchObject({ listingId: "West" });
  original.plan.shopping.threads[0].messages.unshift(later);
  await open(JSON.stringify(original));
  await button("Restore a copy").click();
  await finance();
  await expect(selected).toHaveValue("East");
  await expect(selected).not.toContainText("West");
  await expect(page.getByRole("article", { name: "West private marker" })).toContainText("Earlier estimate");
  await expect(button("Use West private marker")).toHaveCount(0);
  await expect(button("Print estimate")).toBeEnabled();
  const before = await printedText(page);
  expect(before).toContain("31,000");
  expect(before).not.toMatch(/33,017|Lowest cost|West private marker|30,500/);
  await button("Reset").click();
  await expect(selected).toHaveValue("East");
  await page.getByRole("link", { name: "Check a loan contract" }).click();
  await expect(page.getByRole("combobox", { name: "Starting point" })).not.toContainText("West");
  // An older, unlinked estimate could have been copied from the private limit.
  original.plan.scenarios.push({ id: crypto.randomUUID(), name: "Legacy marker", saved: original.plan.updated,
    loan: { ...original.plan.scenarios[0].loan, price: "33017" } });
  await open(JSON.stringify(original));
  await button("Review active offers").click();
  await modal.getByRole("checkbox", { name: /Include my budget/ }).uncheck();
  await modal.getByRole("checkbox", { name: /Include West/ }).uncheck();
  const status = modal.getByRole("status").filter({ hasText: /2 saved estimates/ });
  await expect(status).toBeVisible();
  await expect(status).not.toContainText(/West|33,017|30,500|marker/);
  await modal.getByText(/Review saved estimates \(/).click();
  const older = modal.getByRole("checkbox", { name: /Include Legacy marker/ });
  await expect(older).not.toBeChecked();
  await expect(modal.getByText("West private marker", { exact: false })).toHaveCount(0);
  await older.check();
  await expect(modal.getByRole("status").filter({ hasText: /1 saved estimate left out/ })).toBeVisible();
  await older.uncheck();
  await button("Restore a copy").click();
  await finance();
  await expect(selected).toHaveValue("East");
  await expect(button("Print estimate")).toBeEnabled();
  const after = await printedText(page);
  expect(after).toContain("31,000");
  expect(after).not.toMatch(/West|33,017|30,500|marker/);
  const copy = await download();
  expect(copy).not.toMatch(/33017|West|30500|31,500|marker|QT-17/);
  expect(JSON.parse(copy).plan.scenarios).toEqual([]);
}

export async function differentTerms(page: Page, offline: boolean) {
  const { button, modal, finance, open, download } = helper(page, offline);
  const file = pairedBackup("Original $30,500 still stands with your bank.");
  await open(JSON.stringify(file));
  await button("Restore a copy").click();
  await expect(page.getByRole("heading", { name: /Price gap.*500/ })).toBeVisible();
  const current = JSON.parse(await download());
  // An equally numbered file omits a payment option. The active cash quote
  // alone looks usable, but cannot stand in for the complete evidence.
  delete current.plan.listings[0].dealerOption;
  await open(JSON.stringify(current));
  await expect(modal).toContainText("This file differs from the saved purchase");
  await expect(modal).toContainText("One car needs a new written quote");
  await expect(modal).not.toContainText("Original $30,500 still stands");
  await button("Review active offers").click();
  await expect(modal.getByRole("checkbox", { name: /Include West/ })).toHaveAccessibleName(/New written quote needed/);
  await expect(modal.getByRole("checkbox", { name: /Include East/ })).not.toHaveAccessibleName(/New written quote needed/);
  await button("Restore a copy").click();
  const west = page.getByRole("button", { name: /^Review West/ });
  await expect(west).toContainText("New quote needed");
  await expect(page.getByRole("button", { name: /^Review East/ })).toContainText("31,000");
  await west.click();
  await expect(modal).toContainText("New written quote needed");
  await expect(modal).not.toContainText(/Review and confirm|Dealer visit sheet|Compare both prices|Request quote/);
  await button("Close").click();
  await finance();
  const selected = page.getByRole("combobox", { name: "Start with a price" });
  await expect(selected).toHaveValue("East");
  await expect(selected).not.toContainText("West");
  await expect(button("Print estimate")).toBeEnabled();
  const pdf = await printedText(page);
  expect(pdf).toContain("31,000");
  expect(pdf).not.toMatch(/30,500|30,000|West|QT-17/);
  const copy = JSON.parse(await download()).plan;
  expect(copy.outreach).toBe("stopped");
  expect(copy.listings[0].needsNewQuote).toBe(true);
  expect(copy.listings[0].dealerOption).toBeUndefined();
  expect(copy.listings[1].needsNewQuote).toBeUndefined();
  expect(copy.id).not.toBe(current.plan.id);
}
