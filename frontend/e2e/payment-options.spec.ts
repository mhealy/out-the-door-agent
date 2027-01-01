import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";
import { pineReply, pineAlternative } from "./firstMessages";
import { expectAccessible, printedText } from "./inspection";

const b = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
const f = (p: Page, name: string) => p.getByRole("textbox", { name, exact: true });
const d = (p: Page) => p.getByRole("dialog");
const choose = (p: Page, name: RegExp) => d(p).getByRole("radio", { name });
const both = (p: Page) => choose(p, /Both prices still apply/);
const confirm = (p: Page) => d(p).getByRole("checkbox", { name: /I checked both prices/ });
const table = (p: Page) => p.getByRole("table", { name: "Loan costs" });
const pine = (p: Page) => p.getByRole("button", { name: /Review Pine Auto/ });
const link = (p: Page) => p.getByRole("link", { name: "Compare both prices", exact: true });
const over = (p: Page) => p.getByRole("link", { name: "Overview", exact: true });
const bank = "Stock P812. Selling price $25,920. Doc fee $699. Tax, title and registration $1,347. No required add-ons. No trade or financing required. Cash OTD $27,966.";
const credit = "Stock P812. Selling price $25,508. Doc fee $699. Tax, title and registration $1,347. No required add-ons. OTD $27,554. Dealer financing required.";

async function check(p: Page, text: string) {
  await b(p, "Check a quote").click();
  await f(p, "Dealer text").fill(text);
  await b(p, "Check quote").click();
  await expect(b(p, "Save to garage")).toBeVisible();
}

async function first(p: Page, text = pineReply, reviewed = false) {
  await p.goto("/");
  await check(p, text);
  if (text === pineReply) {
    await b(p, "Edit figures").click();
    await f(p, "VIN or stock number (optional)").fill("P812");
    await b(p, "Check figures").click();
  }
  await b(p, "Save to garage").click();
  await f(p, "Dealer name").fill("Pine Auto");
  await f(p, "Vehicle").fill("Civic Sport");
  if (reviewed) await p.getByRole("checkbox", { name: /I reviewed/ }).check();
  await b(p, "Save offer").click();
  await expect(pine(p)).toBeVisible();
}

async function another(p: Page, text = pineAlternative) {
  await check(p, text);
  await b(p, "Save to garage").click();
  const update = d(p).getByRole("button", { name: /Update Pine Auto/ });
  if (!await update.isVisible()) await d(p).getByText("Update an existing offer", { exact: true }).click();
  await update.click();
  await expect(d(p)).toContainText("Updating Pine Auto");
}

async function pair(p: Page, incoming = pineAlternative) {
  await another(p, incoming);
  await both(p).check();
  await choose(p, /Incoming.*dealer financing/).check();
  await confirm(p).check();
  await b(p, "Save both prices").click();
  await expect(d(p)).toHaveCount(0);
}

async function estimate(p: Page) {
  await link(p).click();
  await expect(f(p, "Dealer APR (%)")).toBeEmpty();
  await b(p, "Use 7.9% for 60 months").click();
  await expect(f(p, "Dealer APR (%)")).toHaveValue("7.9");
  await f(p, "My APR (%)").fill("5.9");
  await f(p, "Cash down").fill("6000");
  await expect(table(p)).toContainText("$32,160.38");
}

test("Pine keeps both messages on one car and the smaller price costs $741.74 more after interest", async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 700 });
  const loans: string[] = [];
  page.on("request", (r) => { if (r.url().endsWith("/buyer/finance")) loans.push(r.postData() ?? ""); });
  await first(page);
  await another(page);
  await expect(both(page)).not.toBeChecked();
  await both(page).check();
  await expect(d(page)).toContainText("$27,966");
  await expect(d(page)).toContainText("$27,554");
  await expect(choose(page, /Saved.*dealer financing/)).toBeDisabled();
  await expect(b(page, "Save both prices")).toBeDisabled();
  await choose(page, /Incoming.*dealer financing/).check();
  await expect(d(page)).toContainText("P812");
  await expect(b(page, "Save both prices")).toBeDisabled();
  await confirm(page).check();
  await expect(b(page, "Save both prices")).toBeEnabled();
  await expectAccessible(page);
  await choose(page, /Keep the saved quote/).check();
  await expect(b(page, "File in history")).toBeVisible();
  await both(page).check();
  await expect(b(page, "Save both prices")).toBeDisabled();
  await choose(page, /Incoming.*dealer financing/).check();
  await confirm(page).check();
  await b(page, "Save both prices").click();
  await expect(page.getByText("0 of 1 comparable")).toBeVisible();
  await expect(pine(page)).toHaveCount(1);
  await expect(pine(page)).toContainText("$27,966");
  await expect(pine(page)).toContainText("$27,554");
  await expect(page.getByRole("link", { name: /Dealer visit sheet/ })).toHaveCount(0);
  await expect(link(page)).toBeVisible();
  await page.reload();
  await pine(page).click();
  await expect(d(page)).toContainText("Two prices, one car");
  await expect(d(page)).toContainText(pineReply);
  await expect(d(page)).toContainText(pineAlternative);
  await expect(d(page)).not.toContainText("Previous quotes");
  await expectAccessible(page);
  await b(page, "Close").click();
  await estimate(page);
  await expect(page.getByRole("heading", { name: /Your lender.*741.74/ })).toBeVisible();
  const main = page.locator("main");
  await expect(main).toContainText("Estimate");
  await expect(main).toContainText("film");
  await expect(main).toContainText("tax");
  await expect(main).toContainText("$412.00 lower");
  await expect(main).toContainText("$1,153.74 in interest");
  await expect(main).toContainText("$12.37 higher");
  for (const value of ["$27,554", "$27,966", "$436.01", "$435.79", "$423.64", "$423.88", "$31,418.64"]) {
    await expect(table(page)).toContainText(value);
  }
  await expect(b(page, "Pay cash")).toHaveCount(0);
  const { pathname, searchParams, hash } = new URL(page.url());
  expect(pathname).toBe("/financing/discount");
  expect([...searchParams.keys()].sort()).toEqual(["pair", "plan"]);
  for (const id of searchParams.values()) {
    expect(id).toMatch(/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/);
  }
  expect(hash).toBe("");
  expect(loans.length).toBeGreaterThanOrEqual(2);
  expect(loans.join()).not.toMatch(/P812|Pine|Civic|window|stock|budget/);
  await expectAccessible(page);
  const paper = await printedText(page, 1);
  for (const text of ["P812", "Pine Auto", "$741.74", "Estimate", "$31,418.64", "$32,160.38"]) expect(paper).toContain(text);
  expect(paper).not.toMatch(/New manager|Through Friday|preview questions/i);
  await b(page, "Save both options").click();
  await expect(page.getByText("Both options saved")).toBeVisible();
  await page.getByRole("link", { name: "View saved options" }).click();
  const option = page.getByRole("article", { name: "Dealer loan · Pine Auto · P812" });
  await expect(option).toContainText("7.9%");
  await expect(page.getByRole("article", { name: "My lender · Pine Auto · P812" })).toContainText("5.9%");
  await over(page).click();
  await expect(page.getByText("0 of 1 comparable")).toBeVisible();
  await expectAccessible(page);
});

test("a dealer quote first requires a fresh review of a later bank price and can retire the financing price", async ({ page }) => {
  await first(page, credit, true);
  await another(page, bank);
  await both(page).check();
  await choose(page, /Saved.*dealer financing/).check();
  await confirm(page).check();
  await b(page, "Save both prices").click();
  await expect(page.getByText("0 of 1 comparable")).toBeVisible();
  await pine(page).click();
  await b(page, "Review and confirm").click();
  await expect(d(page)).toContainText("$27,966");
  await expect(d(page)).not.toContainText("$27,554");
  await b(page, "Back to offer").click();
  await b(page, "File financing price in history").click();
  await b(page, "Keep both prices").click();
  await expect(d(page)).toContainText("Two prices, one car");
  await b(page, "File financing price in history").click();
  await b(page, "Move to history").click();
  await expect(link(page)).toHaveCount(0);
  await page.reload();
  await pine(page).click();
  await expect(d(page)).toContainText("Earlier financing price");
  await expect(d(page)).toContainText(credit);
  await expect(d(page)).not.toContainText("Two prices, one car");
});

test("a deposit or a duplicate blocks transfer and cannot take the independently reviewed cash price", async ({ page }) => {
  await first(page, bank, true);
  await pair(page, credit + " This price is after a $500 deposit.");
  await expect(page.getByText("1 of 1 comparable")).toBeVisible();
  await expect(pine(page)).toContainText("27,966");
  await expect(link(page)).toHaveCount(0);
  await pine(page).click();
  await expect(d(page)).toContainText(/deposit.*trade/);
  await expect(d(page).getByRole("link", { name: "Compare both prices" })).toHaveCount(0);
  await b(page, "Close").click();
  await pair(page, credit);
  await expect(link(page)).toBeVisible();
  await check(page, bank);
  await b(page, "Save to garage").click();
  await f(page, "Dealer name").fill("Pine Auto");
  await f(page, "Vehicle").fill("Civic Sport");
  await b(page, "Save separate offer").click();
  await expect(page.getByText("0 of 2 comparable")).toBeVisible();
  await expect(link(page)).toHaveCount(0);
});

for (const oldBankPrice of [true, false]) test(
  "a revised offer in a second tab invalidates the link, the active results and the old saved loan · " +
    (oldBankPrice ? "conflicting bank reference" : "independent price"),
  async ({ page, context }) => {
  await first(page);
  await pair(page, oldBankPrice ? pineAlternative : pineAlternative.split(" Original")[0]);
  await estimate(page);
  await b(page, "Save both options").click();
  await expect(page.getByText("Both options saved")).toBeVisible();
  const url = page.url();
  const other = await context.newPage();
  await other.goto("/");
  await expect(pine(other)).toBeVisible();
  await another(other, bank.replace("25,920", "26,020").replace("27,966", "28,066"));
  await choose(other, /Use the incoming quote/).check();
  await expect(d(other)).toContainText("pause");
  await b(other, "Save revision").click();
  await expect(pine(other)).toContainText("28,066");
  await expect(page.locator("main")).toContainText("These two prices are no longer linked");
  await expect(table(page)).toHaveCount(0);
  await expect(b(page, "Print comparison")).toHaveCount(0);
  await page.reload();
  await expect(page.locator("main")).toContainText("These two prices are no longer linked");
  await over(page).click();
  await expect(link(page)).toHaveCount(0);
  await page.getByRole("link", { name: "Financing", exact: true }).click();
  const option = page.getByRole("article", { name: "My lender · Pine Auto · P812" });
  await expect(option).toContainText("Earlier estimate");
  await expect(option).not.toContainText(/Lowest|more in price/);
  await expect(option.getByRole("button", { name: /Use/ })).toHaveCount(0);
  await pine(other).click();
  await b(other, "Review both prices").click();
  await expect(d(other)).toContainText("28,066");
  await expect(d(other)).toContainText("27,554");
  await confirm(other).check();
  await b(other, "Link these prices").click();
  if (oldBankPrice) {
    // The second message reaffirms $27,966, not the revised $28,066.
    // A new checkbox cannot reconcile two different bank amounts.
    await expect(pine(other)).toContainText("Both prices on hold");
    await expect(link(other)).toHaveCount(0);
    await pine(other).click();
    const panel = d(other).getByRole("region", { name: "Lender prices" });
    await expect(panel.getByText("Original $27,966 still stands with your bank.", { exact: true })).toBeVisible();
    await expect(panel.getByRole("link", { name: "Compare both prices" })).toHaveCount(0);
    await b(other, "Close").click();
    await page.goto(url);
    await expect(page.locator("main")).toContainText("These two prices are no longer linked");
    await expect(table(page)).toHaveCount(0);
    await other.close();
    return;
  }
  await expect(link(other)).toBeVisible();
  await link(other).click();
  await expect(f(other, "My APR (%)")).toBeEmpty();
  await expect(other.locator("main")).toContainText("$28,066");
  expect(other.url()).not.toBe(url);
  await page.goto(url);
  await expect(page.locator("main")).toContainText("These two prices are no longer linked");
  await other.close();
});

test("restore can redact financing text before rechecking and keeps the altered option out of server checks", async ({ page }) => {
  await first(page);
  await pair(page, pineAlternative + " Private: loan@example.test");
  await expect(link(page)).toBeVisible();
  await b(page, "My garage").click();
  const download = page.waitForEvent("download");
  await b(page, "Download backup for Civic Sport").click();
  const path = await (await download).path();
  const file = JSON.parse(await readFile(path, "utf8"));
  expect(file.version).toBe(8);
  expect(file.plan.listings).toHaveLength(1);
  expect(file.plan.listings[0].dealerOption.quote.source).toContain("loan@example.test");
  await d(page).locator('input[type="file"]').setInputFiles(path);
  await expect(d(page)).toContainText("1 possible personal detail");
  await b(page, "Review active offers").click();
  await f(page, "Financing text for Pine Auto").fill(pineAlternative);
  const posts: string[] = [];
  page.on("request", (r) => { if (r.method() === "POST") posts.push(r.postData()!); });
  await b(page, "Restore a copy").click();
  await expect(pine(page)).toBeVisible();
  await expect(link(page)).toHaveCount(0);
  await pine(page).click();
  await expect(d(page)).toContainText("Earlier financing price");
  await expect(d(page)).not.toContainText("loan@example.test");
  expect(posts.length).toBeGreaterThan(0);
  expect(posts.join()).not.toMatch(/manager|loan@example|Pine Auto/);
});

test("entering a revised quote directly can keep both prices after an explicit check", async ({ page }) => {
  await first(page, bank, true);
  await pine(page).click();
  await b(page, "Enter revised quote").click();
  const toggle = page.getByRole("checkbox", { name: /Both prices still apply/ });
  await expect(toggle).toHaveCount(0);
  await f(page, "Dealer text (optional)").fill(pineAlternative);
  await b(page, "Find figures").click();
  await b(page, "Use these figures").click();
  await expect(toggle).not.toBeChecked();
  await expect(b(page, "Save revision")).toBeEnabled();
  const clear = page.getByRole("checkbox", { name: /Clear text/ });
  await clear.check();
  await expect(toggle).toBeDisabled();
  await clear.uncheck();
  await toggle.check();
  await expect(clear).toBeDisabled();
  await expect(b(page, "Save both prices")).toBeDisabled();
  await choose(page, /Incoming.*dealer financing/).check();
  await confirm(page).check();
  await expect(b(page, "Save both prices")).toBeEnabled();
  await f(page, "VIN or stock number (optional)").fill("P923");
  await expect(toggle).toHaveCount(0);
  await f(page, "VIN or stock number (optional)").fill("P812");
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(confirm(page)).not.toBeChecked();
  await choose(page, /Incoming.*dealer financing/).check();
  await confirm(page).check();
  await expectAccessible(page);
  await b(page, "Save both prices").click();
  await expect(pine(page)).toContainText("$27,554");
  await expect(page.getByText("1 of 1 comparable")).toBeVisible();
  await pine(page).click();
  await expect(d(page)).not.toContainText("Previous quotes");
  await expect(d(page)).toContainText(bank);
  await expect(d(page)).toContainText(pineAlternative);
  await d(page).getByRole("link", { name: "Compare both prices" }).click();
  await expect(b(page, "Use 7.9% for 60 months")).toBeVisible();
});

test("moving between two cars at one dealer never carries forward prices, rates or comparisons", async ({ page }) => {
  await first(page);
  await pair(page);
  await estimate(page);
  const firstURL = page.url();
  await over(page).click();
  const second = bank.replace("P812", "P923").replace("25,920", "26,920").replace("27,966", "28,966");
  await check(page, second);
  await b(page, "Save to garage").click();
  await f(page, "Dealer name").fill("Pine Auto");
  await f(page, "Vehicle").fill("Civic Sport");
  await b(page, "Save offer").click();
  await expect(pine(page)).toHaveCount(2);
  const next = credit.replace("P812", "P923").replace("25,508", "26,508").replace("27,554", "28,554");
  await pair(page, next);
  await page.getByRole("link", { name: "Financing", exact: true }).click();
  const secondLink = page.getByRole("link", { name: /Pine Auto.*P923/ });
  const firstLink = page.getByRole("link", { name: /Pine Auto.*P812/ });
  await expect(firstLink).toContainText("$27,554");
  await expect(secondLink).toContainText("$28,966");
  await secondLink.click();
  await expect(page.locator("main")).toContainText("P923");
  await expect(page.locator("main")).not.toContainText("P812");
  await expect(b(page, "Use 7.9% for 60 months")).toHaveCount(0);
  await expect(f(page, "Dealer APR (%)")).toBeEmpty();
  await expect(f(page, "My APR (%)")).toBeEmpty();
  await expect(f(page, "Cash down")).not.toHaveValue("6000");
  await expect(table(page)).toHaveCount(0);
  await f(page, "My APR (%)").fill("5");
  await f(page, "Dealer APR (%)").fill("5");
  await expect(table(page)).toContainText("$28,554");
  await expect(table(page)).toContainText("$28,966");
  await expect(table(page)).not.toContainText("$27,554");
  await page.goBack();
  await firstLink.click();
  expect(page.url()).toBe(firstURL);
  await expect(f(page, "My APR (%)")).toBeEmpty();
  await expect(table(page)).toHaveCount(0);
});
