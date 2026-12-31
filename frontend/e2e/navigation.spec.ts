import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./inspection";

const b = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
const f = (p: Page, name: string) => p.getByRole("textbox", { name, exact: true });
const modal = (p: Page) => p.getByRole("dialog");
const evidence = "Private reply\nSelling price $24,500. Doc fee $225. Tax $2,400. No required add-ons. Cash OTD $27,125.";

async function start(page: Page) {
  await page.goto("/compare");
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await b(page, "Use my quotes").click();
  return page.url();
}
async function onPage(page: Page, original: string) {
  await expect(page).toHaveURL(original);
  const state = await page.evaluate(() => JSON.stringify(history.state));
  expect(state).not.toMatch(/Private|reply|24444|24,500|27,125|40,300|Dealer name|32111/);
}

test("keyboard focus stays visible above the fold at 400 percent zoom", async ({ page, isMobile }) => {
  // Short viewports represent a keyboard user at high zoom on both form factors.
  await page.setViewportSize({ width: 320, height: isMobile ? 256 : 180 });
  await page.goto("/");
  await b(page, "Check a quote").click();
  await f(page, "Dealer text").fill(evidence);
  await b(page, "Check quote").click();
  await b(page, "Save to garage").click();
  await f(page, "Dealer name").fill("Zoom Motors");
  await f(page, "Vehicle").fill("Civic");
  await b(page, "Save offer").click();
  await page.getByRole("button", { name: /Review Zoom Motors/ }).click();
  await b(page, "Draft message").click();
  const checkbox = page.getByRole("checkbox", { name: /I sent this message/ });
  await b(page, "Close").focus();
  for (let index = 0; index < 14; index++) {
    await page.keyboard.press("Tab");
    await page.evaluate(() => new Promise(requestAnimationFrame));
    if (await checkbox.evaluate((el) => document.activeElement === el)) break;
  }
  await expect(checkbox).toBeFocused();
  expect(await checkbox.evaluate((el) => {
    const bounds = el.getBoundingClientRect();
    return document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2) === el;
  })).toBe(true);
  await page.keyboard.press("Space");
  await expect(checkbox).toBeChecked();
});

test("Escape restores keyboard focus across rows and chained garage dialogs", async ({ page }) => {
  await page.goto("/");
  const houston = page.getByRole("button", { name: /Review Houston Hyundai/ });
  const next = page.getByRole("button", { name: /Review Katy Hyundai/ });
  const garage = b(page, "My garage");
  for (const opener of [houston, garage, b(page, "Help and privacy"), b(page, "Use my quotes")]) {
    await opener.focus();
    await page.keyboard.press("Enter");
    await expect(modal(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(modal(page)).toHaveCount(0);
    await expect(opener).toBeFocused();
    if (opener === houston) {
      await page.keyboard.press("Tab");
      await expect(next).toBeFocused();
    }
  }
  await garage.focus();
  await page.keyboard.press("Enter");
  await modal(page).getByRole("button", { name: "New purchase" }).click();
  await f(page, "Purchase name").fill("Keyboard test");
  await b(page, "Check a quote first").click();
  await expect(f(page, "Dealer text")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(f(page, "Purchase name")).toHaveValue("Keyboard test");
  page.once("dialog", (prompt) => void prompt.accept());
  await page.keyboard.press("Escape");
  await expect(garage).toBeFocused();
});

test("Back follows a temporary quote from saving through review to the untouched reply", async ({ page }) => {
  const original = await start(page);
  await b(page, "Check a quote first").click();
  await f(page, "Dealer text").fill(evidence);
  await b(page, "Check quote").click();
  await b(page, "Save to garage").click();
  await f(page, "Dealer name").fill("Private dealer");
  await page.goBack();
  await expect(b(page, "Save to garage")).toBeVisible();
  await onPage(page, original);
  await b(page, "Save to garage").click();
  await expect(f(page, "Dealer name")).toHaveValue("Private dealer");
  await b(page, "Back").click();
  await page.goBack();
  await expect(f(page, "Dealer text")).toHaveValue(evidence);
  await onPage(page, original);

  const prompts: string[] = [];
  page.once("dialog", async (d) => { prompts.push(d.message()); await d.dismiss(); });
  await page.goBack();
  await expect.poll(() => prompts.length).toBe(1);
  await expect(f(page, "Dealer text")).toHaveValue(evidence);
  await onPage(page, original);
  page.once("dialog", async (d) => { prompts.push(d.message()); await d.accept(); });
  await page.goBack();
  await expect(modal(page)).toHaveCount(0);
  expect(prompts).toHaveLength(2);
  expect(prompts.join()).not.toMatch(/Private|24,500/);
  await onPage(page, original);
  await page.goBack();
  await expect(page).toHaveURL(/\/compare$/);
  await expectAccessible(page);
});

test("Back while scanning an order preserves choices, the previous manual entry and the visit URL", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: /Dealer visit sheet/ }).click();
  await f(page, "Buyer’s order total").fill("32111");
  const original = page.url();
  await b(page, "Read an order").click();
  await f(page, "Order text").fill("Private order\nOTD $40,300");
  await b(page, "Find amounts").click();
  await b(page, "Use as Order total").click();
  await b(page, "Review choices").click();
  await modal(page).getByRole("checkbox", { name: /I checked each/ }).check();
  await page.goBack();
  await expect(modal(page).getByRole("combobox")).toHaveValue("total");
  await onPage(page, original);
  await b(page, "Review choices").click();
  await expect(b(page, "Replace order check")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(modal(page).getByRole("combobox")).toHaveValue("total");
  await page.goBack();
  await expect(f(page, "Order text")).toHaveValue("Private order\nOTD $40,300");
  await onPage(page, original);
  page.once("dialog", (d) => void d.accept());
  await page.goBack();
  await expect(modal(page)).toHaveCount(0);
  await expect(f(page, "Buyer’s order total")).toHaveValue("32111");
  await onPage(page, original);
});

test("a slow quote request cannot be stranded by Back and still has a Stop action", async ({ page }) => {
  const original = await start(page);
  await b(page, "Check a quote first").click();
  await f(page, "Dealer text").fill(evidence);
  let resume!: () => void;
  const gate = new Promise<void>((resolve) => { resume = resolve; });
  await page.route("**/buyer/read", async (route) => { await gate; await route.continue(); });
  try {
    const waiting = page.waitForRequest("**/buyer/read");
    await b(page, "Check quote").click();
    await waiting;
    await page.goBack();
    await onPage(page, original);
    await b(page, "Stop").click();
    await expect(b(page, "Check quote")).toBeEnabled();
    await expect(f(page, "Dealer text")).toHaveValue(evidence);
  } finally { resume(); }
});

test("returning from a quick check preserves the new purchase details without saving them", async ({ page }) => {
  const original = await start(page);
  await f(page, "Purchase name").fill("Private plan");
  await f(page, "Location (optional)").fill("Portland");
  await f(page, "Out-the-door budget (optional)").fill("24444");
  await b(page, "Check a quote first").click();
  await expect(f(page, "Dealer text")).toBeVisible();
  await page.goBack();
  await expect(f(page, "Purchase name")).toHaveValue("Private plan");
  await expect(f(page, "Location (optional)")).toHaveValue("Portland");
  await expect(f(page, "Out-the-door budget (optional)")).toHaveValue("24444");
  await onPage(page, original);
  const prompts: string[] = [];
  page.once("dialog", async (d) => { prompts.push(d.message()); await d.dismiss(); });
  await page.goBack();
  await expect.poll(() => prompts.length).toBe(1);
  await expect(f(page, "Purchase name")).toHaveValue("Private plan");
  page.once("dialog", (d) => void d.accept());
  await b(page, "Close").click();
  await expect(modal(page)).toHaveCount(0);
  await b(page, "My garage").click();
  await expect(modal(page)).not.toContainText("Private plan");
  await onPage(page, original);
});

test("Back closes a clean dialog and lets the buyer stay in a dirty editor", async ({ page }) => {
  const first = await start(page);
  await page.goBack();
  await expect(modal(page)).toHaveCount(0);
  await onPage(page, first);
  await b(page, "Use my quotes").click();
  await f(page, "Purchase name").fill("Civic");
  await b(page, "Create purchase").click();
  await f(page, "Dealer name").fill("Private dealer");
  await f(page, "Listed price (optional)").fill("24444");
  const purchase = page.url();
  const prompts: string[] = [];
  page.once("dialog", async (d) => { prompts.push(d.message()); await d.dismiss(); });
  await page.goBack();
  await expect.poll(() => prompts.length).toBe(1);
  await onPage(page, purchase);
  await expect(f(page, "Listed price (optional)")).toHaveValue("24444");
  await b(page, "Save listing").click();
  await expect(page.getByRole("button", { name: /Review Private dealer/ })).toBeVisible();
  await expect(modal(page)).toHaveCount(0);
  await onPage(page, purchase);
});

test("Back belongs to the open dialog and returns to the visit once temporary review closes", async ({ page }) => {
  const warnings: string[] = [];
  page.on("console", event => { if (/one blocker at a time/i.test(event.text())) warnings.push(event.text()); });
  const original = await start(page);
  await b(page, "Check a quote first").click();
  await f(page, "Dealer text").fill(evidence + " No trade or financing required.");
  await b(page, "Check quote").click();
  await b(page, "Check buyer’s order").click();
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await b(page, "Continue to order").click();
  const order = f(page, "Buyer’s order total");
  await order.fill("32111");
  await page.goBack();
  await expect(b(page, "Resume order check")).toBeVisible();
  await onPage(page, original);
  await b(page, "Resume order check").click();
  await expect(order).toHaveValue("32111");
  await b(page, "Save quote").click();
  await f(page, "Dealer name").fill("Private dealer");
  await f(page, "Vehicle").fill("Private car");
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await b(page, "Save offer").click();
  await page.getByRole("link", { name: /Dealer visit sheet/ }).click();
  await expect(order).toHaveValue("32111");
  const visit = page.url();
  await b(page, "Check a loan contract").click();
  await expect(b(page, "Back to visit")).toBeVisible();
  await onPage(page, visit + "&step=loan");
  await page.goBack();
  await expect(order).toHaveValue("32111");
  await onPage(page, visit);
  await b(page, "Check a loan contract").click();
  await b(page, "Back to visit").click();
  await expect(order).toHaveValue("32111");
  await onPage(page, visit);
  expect(warnings).toEqual([]);
});
