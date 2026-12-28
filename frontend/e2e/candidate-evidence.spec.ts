import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./inspection";

const goal = (page: Page) => page.getByRole("textbox", { name: "Purchase goal" });
const run = (page: Page) => page.getByRole("button", { name: "Search inventory" });
const start = (page: Page) => page.getByRole("button", { name: "Start buying agent" });
const box = (page: Page, name: string) => page.getByRole("checkbox", { name: "Select " + name });

async function submit(page: Page, text: string) {
  await goal(page).fill("New Hyundai Tucson Hybrid near Houston. " + text);
  await run(page).focus();
  await page.keyboard.press("Enter");
}

test("a missing feature stays outside the buying agent and edited requirements need a fresh search", async ({ page }) => {
  const created: string[] = [];
  page.on("request", (r) => { if (r.url().endsWith("/purchase-runs")) created.push(r.method()); });
  await page.goto("/agent");
  await submit(page, "Must have heated seats.");
  await expect(page.getByRole("heading", { name: "2 qualified candidates" })).toBeVisible();
  const pending = page.getByRole("region", { name: "Needs confirmation" });
  await expect(pending).toContainText("Houston Hyundai");
  await expect(pending).toContainText("Confirm the car includes heated seats");
  await expect(pending.getByRole("checkbox")).toHaveCount(0);
  await expect(box(page, "Houston Hyundai")).toHaveCount(0);
  await box(page, "Baytown Hyundai").check();
  await box(page, "Katy Hyundai").check();
  await expect(start(page)).toBeEnabled();
  await expectAccessible(page);

  await goal(page).fill("New Hyundai Tucson Hybrid near Houston. No sunroof.");
  await expect(start(page)).toHaveCount(0);
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("Search again");
  await run(page).click();
  await expect(pending).toContainText("Confirm the car has no sunroof");
  await expect(pending).toContainText("Baytown Hyundai");
  await expect(pending).toContainText("Katy Hyundai");
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(start(page)).toHaveCount(0);
  expect(created).toEqual([]);
});

test("a final price cannot be confirmed by an ad and a color preference only changes order", async ({ page }) => {
  await page.goto("/agent");
  await submit(page, "Under $39,000 out the door.");
  await expect(page.getByRole("heading", { name: "No confirmed matches" })).toBeVisible();
  const pending = page.getByRole("region", { name: "Needs confirmation" });
  await expect(pending).toContainText("written out-the-door total under $39,000");
  await expect(pending).toContainText("$37,250");
  await expect(pending).toContainText("$39,500");
  await expect(pending).toContainText("advertised");
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expectAccessible(page);
  await page.getByRole("button", { name: "Edit search", exact: true }).click();
  await expect(goal(page)).toBeFocused();
  await submit(page, "Under $40k. Prefer a gray interior.");
  await expect(page.getByRole("heading", { name: "3 qualified candidates" })).toBeVisible();
  const cards = page.locator(".candidate-grid > article");
  await expect(cards.first()).toContainText("Baytown Hyundai");
  await expect(cards.first()).toContainText("Gray interior");
  await expect(cards.nth(1)).toContainText("Katy Hyundai");
  await expect(cards.last()).toContainText("Houston Hyundai");
  await expect(pending).toHaveCount(0);
});

test("the displayed shortlist explains the count without hiding more eligible matches", async ({ page }) => {
  await page.route("**/api/candidates/search", async (route) => {
    const response = await route.fetch();
    const result = await response.json();
    result.qualified_count = 11;
    result.candidates = Array.from({ length: 5 }, (_, i) => ({
      ...result.candidates[0], id: "car-" + i, dealer_name: "Sample " + i, dealer_id: "shop-" + i,
    }));
    await route.fulfill({ response, json: result });
  });
  await page.goto("/agent");
  await run(page).click();
  await expect(page.getByText(/Showing 5 of 11 qualified candidates/)).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(5);
  await expectAccessible(page);
});

test("a narrow phone explains a rejected limit and keeps it editable", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto("/agent");
  await submit(page, "Within 0 miles.");
  await expect(page.getByRole("alert")).toContainText("positive radius");
  await expect(goal(page)).toHaveValue(/Within 0 miles/);
  await expect(goal(page)).toBeFocused();
  await expect(page.getByRole("alert")).toBeInViewport({ ratio: 1 });
  await expect(goal(page)).toHaveAccessibleDescription(/positive radius/);
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await submit(page, "Must have heated seats.");
  await expect(page.getByRole("region", { name: "Needs confirmation" })).toContainText("Houston Hyundai");
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await expectAccessible(page);
});


test("two different price limits remain visible through no results and a correction", async ({ page }) => {
  await page.goto("/agent");
  await submit(page, "Under $37,249.99 advertised, OTD under $40k.");
  const results = page.getByRole("region", { name: "Sample inventory results" });
  await expect(results).toBeFocused();
  await expect(results.getByText("No confirmed matches")).toBeVisible();
  await expect(results.getByText(/No cars in this sample/)).toBeVisible();
  await expect(results.getByText("$37,249.99 advertised · $40,000 out the door")).toBeVisible();
  await expect(results.getByRole("region", { name: "Needs confirmation" })).toHaveCount(0);
  await expect(results.getByRole("checkbox")).toHaveCount(0);
  const details = results.getByText("Search details and assumptions", { exact: true });
  await details.focus();
  await page.keyboard.press("Enter");
  await expect(results.getByText("No trim was specified", { exact: false })).toBeVisible();
  await expect(results.getByText("advertised price < $37,249.99", { exact: true })).toBeVisible();
  await expectAccessible(page);
  await results.getByRole("button", { name: "Edit search" }).click();
  await expect(goal(page)).toBeFocused();
  await submit(page, "Up to $37,250 advertised.");
  await expect(results.getByText("1 qualified candidate")).toBeVisible();
  await expect(results.locator(".candidate-grid")).toContainText("Houston Hyundai");
  await expect(results.getByText("Preview a question", { exact: true })).toBeVisible();
  await expect(box(page, "Houston Hyundai")).toHaveCount(0);
  await expect(start(page)).toHaveCount(0);
});

test("a changed listing asks for a fresh search before any purchase retry", async ({ page }) => {
  let creates = 0;
  await page.route("**/api/purchase-runs", async (route) => {
    creates += 1;
    await route.fulfill({ status: 422, json: {
      detail: { code: "invalid_purchase_selection", message: "The selection no longer matches. Search again." },
    } });
  });
  await page.goto("/agent");
  await submit(page, "Must have heated seats.");
  await box(page, "Baytown Hyundai").check();
  await box(page, "Katy Hyundai").check();
  await start(page).click();
  await expect(page.getByRole("alert")).toContainText("Search again");
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Retry buying agent" })).toHaveCount(0);
  await expect(goal(page)).toHaveValue(/Must have heated seats/);
  await run(page).click();
  await expect(box(page, "Katy Hyundai")).not.toBeChecked();
  await expect(start(page)).toBeDisabled();
  await box(page, "Baytown Hyundai").check();
  await box(page, "Katy Hyundai").check();
  await expect(start(page)).toBeEnabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(creates).toBe(1);
});

test("an identical selection after a lost response recovers the original purchase", async ({ page }) => {
  const ids: string[] = [];
  await page.route("**/api/purchase-runs", async (route) => {
    ids.push(route.request().postDataJSON().creation_id);
    const created = await route.fetch();
    expect(created.status()).toBe(201);
    if (ids.length === 1) return route.abort();
    await route.fulfill({ response: created });
  });
  await page.goto("/agent");
  const select = async () => {
    await run(page).click();
    await box(page, "Baytown Hyundai").check();
    await box(page, "Katy Hyundai").check();
  };
  await select();
  await start(page).click();
  const retry = page.getByRole("button", { name: "Retry buying agent" });
  await expect(retry).toBeVisible();
  await select();
  await retry.click({ timeout: 5000 });
  await expect(page.getByRole("heading", { name: "Buying agent", exact: true })).toBeVisible();
  expect(ids.length).toBe(2);
  expect(ids[1]).toEqual(ids[0]);
});


test("the example is a deliberate reset after an unsupported search", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  let searches = 0;
  page.on("request", (r) => { if (r.url().endsWith("/candidates/search")) searches += 1; });
  await page.goto("/agent");
  const original = await goal(page).inputValue();
  await submit(page, "Under $400/month.");
  await expect(page.getByRole("alert")).toContainText("total US dollar");
  await expectAccessible(page);
  await page.getByRole("button", { name: "Use sample goal" }).click({ timeout: 4000 });
  await expect(goal(page)).toBeFocused();
  await expect(goal(page)).toHaveValue(original);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  expect(searches).toBe(1);
  await run(page).click();
  await expect(page.getByRole("checkbox")).toHaveCount(3);
  expect(searches).toBe(2);
});


test("one confirmed car or an unanswered requirement has a useful private question", async ({ page }) => {
  const calls: string[] = [];
  page.on("request", r => {
    if (r.method() === "POST" && !r.url().endsWith("/candidates/search")) calls.push(r.url());
  });
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/agent");
  const ask = async (query: string, pending: boolean) => {
    await goal(page).fill(query);
    await run(page).click();
    const results = page.getByRole("region", { name: "Sample inventory results" });
    await expect(results).toBeVisible();
    await expect(results.getByRole("checkbox")).toHaveCount(0);
    await expect(start(page)).toHaveCount(0);
    const group = pending
      ? results.getByRole("region", { name: "Needs confirmation" }) : results.locator(".candidate-grid");
    await expect(group).toContainText("K3003");
    const preview = group.getByText("Preview a question", { exact: true });
    await preview.focus();
    await page.keyboard.press("Enter");
    const text = group.getByRole("region", { name: "Sample question for Katy Hyundai" });
    await expect(text).toContainText("Katy Hyundai");
    await expect(text).toContainText("K3003");
    await expect(text).toContainText("KM8JCDD12TU000003");
    await expect(text).toContainText("heated seats");
    await expect(text).toContainText("itemized out-the-door");
    await expect(text).not.toContainText(/41,?000|41k|39,?500|budget|miles/i);
    await expect(goal(page)).toHaveValue(query);
    await expectAccessible(page);
    await preview.focus();
    await page.keyboard.press("Space");
    await expect(text).toBeHidden();
    expect(calls).toEqual([]);
  };
  const base = "New 2026 Hyundai Tucson Hybrid Limited within 40 miles of Houston. Must have heated seats. ";
  await ask(base + "Under $41,000 O.T.D.", true);
  await ask(base + "Under $41,000 advertised.", false);
});

test("two different cars retain their references and hard limits in a wider search", async ({ page }) => {
  await page.goto("/agent");
  await goal(page).fill("New 2025 Hyundai Tucson Hybrid Limited within 155 miles of Houston. Under $37,500 advertised.");
  await run(page).click();
  const results = page.getByRole("region", { name: "Sample inventory results" });
  await expect(results.getByText("Under", { exact: true })).toBeVisible();
  await expect(results.locator(".candidate-grid")).toContainText("H2002");
  const pending = results.getByRole("region", { name: "Needs confirmation" });
  await expect(pending).toContainText("Austin Hyundai");
  await expect(pending).toContainText("VIN or stock number");
  await expect(box(page, "Austin Hyundai")).toHaveCount(0);
  await pending.getByText("Preview a question", { exact: true }).click();
  const question = pending.getByRole("region", { name: "Sample question for Austin Hyundai" });
  await expect(question).toContainText("VIN or stock number");
  await expect(question).not.toContainText(/H2002|undefined|null|37,?500/);
  await expectAccessible(page);
});

test("strict and inclusive limits remain visible on the same search", async ({ page }) => {
  await page.goto("/agent");
  await submit(page, "Under 34 miles. Up to $37,250 advertised, below $41k out the door.");
  const results = page.getByRole("region", { name: "Sample inventory results" });
  await expect(results).toContainText("Less than 34 mi from Houston");
  const limit = (label: string) => results.locator(".search-limits > div").filter({ hasText: label });
  await expect(limit("Up to")).toContainText("$37,250 advertised");
  await expect(limit("Under")).toContainText("$41,000 out the door");
  await expect(results.getByRole("region", { name: "Needs confirmation" })).toContainText("1 car");
});

test("unsupported terms leave the goal editable and the search guide never runs a search", async ({ page }) => {
  const goals: string[] = [];
  const purchases: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/candidates/search")) goals.push(request.postDataJSON().goal);
    if (request.url().endsWith("/purchase-runs")) purchases.push(request.method());
  });
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/agent");
  await run(page).click();
  await box(page, "Houston Hyundai").check();
  const unsupported = "Certified pre-owned Hyundai Tucson Hybrid.";
  await goal(page).fill(unsupported);
  await run(page).click();
  await expect(page.getByRole("alert")).toContainText("certified pre-owned");
  await expect(goal(page)).toBeFocused();
  await expect(goal(page)).toHaveValue(unsupported);
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(start(page)).toHaveCount(0);
  const guide = page.getByText("What can I search for?", { exact: true });
  await expect(guide).toBeVisible();
  await guide.press("Enter");
  await expect(page.getByText(/under \$39k advertised/i)).toBeVisible();
  await expect(page.getByText(/Blue trim/)).toBeVisible();
  await expectAccessible(page);
  await guide.press("Space");
  await expect(goal(page)).toHaveValue(unsupported);
  await expect(guide).toBeFocused();
  expect(goals).toHaveLength(2);
  await submit(page, "With leather seats.");
  await expect(page.getByRole("alert")).toContainText("leather seats");
  await expect(start(page)).toHaveCount(0);
  await submit(page, "Must have heated seats.");
  await expect(box(page, "Katy Hyundai")).not.toBeChecked();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(start(page)).toBeDisabled();
  expect(goals).toHaveLength(4);
  expect(purchases).toEqual([]);
});
