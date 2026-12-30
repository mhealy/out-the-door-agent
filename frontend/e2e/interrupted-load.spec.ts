import { readFile } from "node:fs/promises";
import { expect, test, type Page, type Route } from "@playwright/test";

import { expectAccessible } from "./inspection";

const b = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
const f = (p: Page, name: string) => p.getByRole("textbox", { name, exact: true });
const dialog = (p: Page) => p.getByRole("dialog");
const review = (p: Page) => p.getByRole("checkbox", { name: /I reviewed/ });
const saved = (p: Page) => p.getByRole("button", { name: /Review Alpine/ });
const quote = "Stock #PS415. Selling price $27,100. Doc fee $175 plus $2,225 for tax, title and registration. " +
  "No required add-ons. Cash out the door $29,500, no financing or trade required.";

// Match Vite's dev source and its production content-hashed JS.
// Fail the test if the screen stopped being deferred.
function asset(name: string) {
  return new RegExp("/(?:assets/" + name + "-[a-zA-Z0-9_-]+\\.js|src/garage/" + name + "\\.tsx)(?:\\?.*)?$");
}

async function block(page: Page, screen: string) {
  const module = asset(screen);
  let refused = 0;
  const abort = (route: Route) => { refused++; return route.abort("failed"); };
  await page.route(module, abort);
  return async () => {
    await expect.poll(() => refused).toBeGreaterThan(0);
    await page.unroute(module, abort);
  };
}

async function start(page: Page) {
  await page.goto("/");
  await b(page, "Check a quote").click();
  await f(page, "Dealer text").fill(quote);
  await b(page, "Check quote").click();
  await expect(b(page, "Check buyer’s order")).toBeVisible();
}

async function save(page: Page) {
  await start(page);
  await b(page, "Save to garage").click();
  await f(page, "Dealer name").fill("Alpine");
  await f(page, "Vehicle").fill("Civic");
  await review(page).check();
  await b(page, "Save offer").click();
  await expect(saved(page)).toBeVisible();
  await expect(page.getByText("1 of 1 comparable")).toBeVisible();
}

test("a lost order reader keeps the temporary total and original dealer quote", async ({ page }) => {
  const interrupted = await block(page, "OrderCapture");
  await start(page);
  await b(page, "Check buyer’s order").click();
  await review(page).check();
  await b(page, "Continue to order").click();
  const order = f(page, "Buyer’s order total");
  await order.fill("30455.55");
  const posted: string[] = [];
  page.on("request", (r) => { if (r.method() === "POST") posted.push(r.postData() ?? ""); });
  await b(page, "Read an order").click();
  await expect(dialog(page)).toContainText("Couldn’t open");
  await interrupted();
  await expect(b(page, "Back to order")).toBeVisible();
  await expect(b(page, "Reload")).toHaveCount(0);
  await expectAccessible(page);
  await page.keyboard.press("Escape");
  await expect(order).toHaveValue("30455.55");
  await expect(dialog(page)).toContainText("$955.55 above");
  expect(posted).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(b(page, "Resume order check")).toBeVisible();
  await b(page, "Resume order check").click();
  await expect(order).toHaveValue("30455.55");
});

test("an interrupted review returns to the same private inbox with no submission", async ({ page }) => {
  const interrupted = await block(page, "QuickCheck");
  await page.goto("/");
  await expect(b(page, "Use my quotes")).toBeVisible();
  const posts: string[] = [];
  page.on("request", (r) => { if (r.method() === "POST") posts.push(r.postData() ?? ""); });
  await b(page, "Inbox").click();
  await dialog(page).getByText("Use ChatGPT or another assistant", { exact: true }).click();
  await b(page, "Paste update").click();
  await f(page, "Assistant update").fill(JSON.stringify({
    format: "out-the-door-inbox", version: 1, messages: [quote, "Private note. Appointment on Friday."],
  }));
  await b(page, "Add to inbox").click();
  await b(page, "Review quote").first().click();
  await expect(dialog(page)).toContainText("Couldn’t open");
  await interrupted();
  await b(page, "Back to inbox").click();
  await expect(dialog(page)).toContainText("2 messages to review");
  await expect(dialog(page)).toContainText("Appointment on Friday");
  await expect(dialog(page)).toContainText("PS415");
  expect(posts).toEqual([]);
  await expectAccessible(page);
});

test("a failed purchase editor still allows a local backup and returns to the current offer", async ({ page }) => {
  const interrupted = await block(page, "PurchaseForm");
  await save(page);
  await b(page, "New purchase").click();
  await expect(dialog(page)).toContainText("Couldn’t open purchase details");
  await interrupted();
  await expectAccessible(page);
  await b(page, "Back to garage").click();
  await expect(saved(page)).toBeVisible();
  await page.context().setOffline(true);
  await b(page, "My garage").click();
  const download = page.waitForEvent("download");
  await b(page, "Download backup for Civic").click();
  const file = JSON.parse(await readFile(await (await download).path(), "utf8"));
  expect(file.plan.listings[0].offer.quote.source).toBe(quote);
  await page.context().setOffline(false);
});

test("a failed offer panel leaves the purchase, original terms and backup available", async ({ page }) => {
  const interrupted = await block(page, "OfferDetails");
  await save(page);
  await saved(page).focus();
  await page.keyboard.press("Enter");
  await expect(dialog(page)).toContainText("Couldn’t open");
  await interrupted();
  await b(page, "Back to garage").click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(saved(page)).toBeFocused();
  await page.context().setOffline(true);
  await b(page, "My garage").click();
  const download = page.waitForEvent("download");
  await b(page, "Download backup for Civic").click();
  const file = JSON.parse(await readFile(await (await download).path(), "utf8"));
  expect(file.plan.listings[0].offer.quote.source).toBe(quote);
  await page.context().setOffline(false);
});

test("a lost financing view keeps navigation and an inbox update in the same tab", async ({ page }) => {
  const interrupted = await block(page, "Financing");
  await save(page);
  await b(page, "Inbox").click();
  await b(page, "Paste reply").click();
  await f(page, "Dealer reply").fill("Do you want to visit on Saturday?");
  await b(page, "Add to inbox").click();
  await expect(dialog(page)).toContainText("1 message to review");
  await b(page, "Close").click();
  await page.getByRole("link", { name: "Financing", exact: true }).click();
  await expect(page.locator("main")).toContainText("Couldn’t open");
  await interrupted();
  await expect(b(page, "Reload")).toHaveCount(0);
  await expectAccessible(page);
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await expect(saved(page)).toBeVisible();
  await expect(page.getByText("1 of 1 comparable")).toBeVisible();
  await b(page, "Inbox").click();
  await expect(dialog(page)).toContainText("Do you want to visit on Saturday?");
});

test("a stalled order download can be cancelled and a late file never covers the reviewed quote", async ({ page }) => {
  let release!: () => void;
  const paused = new Promise<void>((resolve) => { release = resolve; });
  let requests = 0;
  await page.route(asset("TemporaryOrder"), async (route) => {
    requests++;
    await paused;
    await route.continue();
  });
  await start(page);
  await b(page, "Check buyer’s order").click();
  await review(page).check();
  await b(page, "Continue to order").click();
  try {
    await expect.poll(() => requests).toBeGreaterThan(0);
    await expect(dialog(page)).toContainText(/Opening/);
    await b(page, "Back to quote").click();
    await expect(b(page, "Resume order check")).toBeVisible();
    await f(page, "Reply to the dealer").fill("Confirm the title fee, please.");
  } finally { release(); }
  await page.waitForLoadState("networkidle");
  await expect(f(page, "Reply to the dealer")).toHaveValue("Confirm the title fee, please.");
  await expect(f(page, "Buyer’s order total")).toHaveCount(0);
  await b(page, "Resume order check").click();
  await expect(f(page, "Buyer’s order total")).toBeVisible();
});

test("losing all later assets and checks still allows reading saved evidence and downloading a backup", async ({ page }) => {
  await save(page);
  // Simulate an API failure coinciding with loss of every dynamic asset.
  // The initially requested script graph must be sufficient for recovery.
  let failed = false;
  await page.route("**/api/buyer/compare", (route) => {
    failed = true;
    return route.abort("failed");
  });
  await page.route(/\/assets\/.*\.(?:js|css)$/, (route) => failed ? route.abort("failed") : route.continue());
  await page.reload();
  await expect(page.getByRole("heading", { name: "Saved offers" })).toBeVisible();
  await expect(page.getByText(/cannot verify current prices/i)).toBeVisible();
  await expect(page.getByText(/comparable|lowest/i)).toHaveCount(0);
  await page.getByText("Alpine", { exact: true }).click();
  await expect(page.getByText(quote, { exact: true })).toBeVisible();
  const download = page.waitForEvent("download");
  await b(page, "Download backup").click();
  const file = JSON.parse(await readFile(await (await download).path(), "utf8"));
  expect(file.plan.listings[0].offer.quote.source).toBe(quote);
  await expectAccessible(page);
});

test("retrying a failed screen never reloads the tab and leaves a safe return path", async ({ page }) => {
  const interrupted = await block(page, "QuickCheck");
  let documents = 0;
  page.on("request", (request) => { if (request.isNavigationRequest()) documents++; });
  await page.goto("/");
  await b(page, "Check a quote").click();
  await expect(dialog(page)).toContainText("Couldn’t open");
  await b(page, "Try again").click();
  await expect(dialog(page)).toContainText("Couldn’t open");
  await interrupted();
  await b(page, "Back to garage").click();
  await expect(page.getByRole("heading", { name: /Price gap/ })).toBeVisible();
  expect(documents).toBe(1);
});

test("retry opens the requested screen after reconnecting without losing the inbox", async ({ page }) => {
  let documents = 0;
  page.on("request", (request) => { if (request.isNavigationRequest()) documents++; });
  const interrupted = await block(page, "QuickCheck");
  await page.goto("/");
  await b(page, "Inbox").click();
  await b(page, "Paste reply").click();
  await f(page, "Dealer reply").fill(quote);
  await b(page, "Add to inbox").click();
  await b(page, "Review quote").click();
  await expect(dialog(page)).toContainText("Couldn’t open");
  await interrupted();
  await b(page, "Try again").click();
  await expect(f(page, "Dealer text")).toHaveValue(quote);
  await b(page, "Check quote").click();
  await expect(dialog(page)).toContainText("$29,500");
  expect(documents).toBe(1);
});

test("a lost quote response keeps the text, warns about billing and lets the buyer choose local reading", async ({ page }) => {
  // Both the feature flag and the gateway failure are synthetic.
  await page.route("**/api/capabilities", (route) => route.fulfill({
    json: { demo_mode: "sample", ai_available: true },
  }));
  const attempts: string[] = [];
  await page.route("**/api/buyer/read", (route) => {
    const mode = route.request().postDataJSON().mode;
    attempts.push(mode);
    return mode === "local" ? route.continue() :
      route.fulfill({ status: 502, contentType: "text/html", body: "<h1>Bad Gateway</h1>" });
  });
  await page.goto("/");
  await b(page, "Check a quote").click();
  await f(page, "Dealer text").fill(quote);
  await b(page, "Read with OpenAI").click();
  await b(page, "Send text to OpenAI").click();
  await expect(dialog(page).getByRole("alert")).toContainText("may still be billed");
  await expect(dialog(page)).not.toContainText("Bad Gateway");
  await expect(b(page, "Send text to OpenAI")).toHaveCount(0);
  await expect(f(page, "Dealer text")).toHaveValue(quote);
  expect(attempts).toEqual(["openai"]);
  await b(page, "Check quote").click();
  await expect(dialog(page)).toContainText("$29,500");
  expect(attempts).toEqual(["openai", "local"]);
});

test("stopping a paid read does not promise cancellation or send a second request", async ({ page }) => {
  await page.route("**/api/capabilities", (route) => route.fulfill({
    json: { demo_mode: "sample", ai_available: true },
  }));
  const attempts: string[] = [];
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/buyer/read", async (route) => {
    attempts.push(route.request().postDataJSON().mode);
    await pending;
    await route.fulfill({ status: 502, body: "" });
  });
  try {
    await page.goto("/");
    await b(page, "Check a quote").click();
    await f(page, "Dealer text").fill(quote);
    await b(page, "Read with OpenAI").click();
    await b(page, "Send text to OpenAI").click();
    await expect.poll(() => attempts).toEqual(["openai"]);
    await b(page, "Stop waiting").click();
    await expect(dialog(page).getByRole("alert")).toContainText("may still be billed");
    await expect(f(page, "Dealer text")).toHaveValue(quote);
    await expect(b(page, "Send text to OpenAI")).toHaveCount(0);
    await expect(b(page, "Check quote")).toBeEnabled();
    expect(attempts).toEqual(["openai"]);
  } finally { release(); }
});
