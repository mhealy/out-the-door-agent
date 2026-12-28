import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "../e2e/inspection";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const dialog = (page: Page) => page.getByRole("dialog");
const listing = (page: Page, dealer = "Summit") => page.getByRole("article", { name: new RegExp(dealer) });
const text = (page: Page) => dialog(page).getByRole("textbox", { name: "Unsent request", exact: true });
const offer = (page: Page) => page.getByRole("button", { name: /Review Summit/ });
const quote = [
  "Selling price $28,500.", "Doc fee $225.", "Tax, title and registration $2,245.",
  "No required add-ons.", "No financing or trade-in required.", "Your cash OTD is $30,970.",
].join("\n");

async function scenario(page: Page, state: string) {
  const response = await page.request.post("/api/__fixture/" + state, { maxRedirects: 0 });
  expect(await response.json()).toEqual({ synthetic: true });
}

async function search(page: Page, state = "listed") {
  await scenario(page, state);
  await page.goto("/search?plan=sample");
  await button(page, "Choose filters").click();
  await dialog(page).getByLabel("ZIP code").fill("77002");
  await dialog(page).getByLabel("Price limit").fill("31000");
  await button(page, "Search dealer feed").click();
  await expect(listing(page, state === "large" ? "Summit S-000" : "Summit")).toBeVisible();
}

async function review(page: Page, dealer?: string) {
  await listing(page, dealer).getByRole("button", { name: "Review car" }).click();
  await expect(dialog(page).getByText(/rechecking/i)).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== "http://127.0.0.1:5178") throw Error("Unexpected third-party request");
    return route.continue();
  });
});

test("save a listing and a private draft, add its written quote, keep the quote through a price rise and sale", async ({ page }) => {
  const posts: { inventory: boolean; body: string }[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") posts.push({ inventory: r.url().includes("/inventory/"), body: r.postData() ?? "" });
  });
  await search(page);
  await expect(listing(page)).toContainText("Ad fits");
  await expect(listing(page)).toContainText("$29,870");
  await review(page);
  await expect(text(page)).toHaveValue(/1TEST2345T0000001.*S-216/);
  expect(await text(page).inputValue()).not.toMatch(/77002|31,?000/);
  await text(page).fill("My local request for stock S-216.");
  await dialog(page).getByLabel("Purchase name").fill("Touring offers");
  await expectAccessible(page);
  await button(page, "Save to garage").click();
  await expect(dialog(page)).toContainText("Nothing was sent.");
  await dialog(page).getByRole("link", { name: "Open purchase" }).click();
  await expect(offer(page)).toContainText("Listing only");
  await offer(page).click();
  await expect(dialog(page)).toContainText("S-216");
  await button(page, "Add quote").click();
  await dialog(page).getByLabel("Dealer text (optional)").fill(quote);
  await button(page, "Find figures").click();
  await button(page, "Use these figures").click();
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await button(page, "Check figures").click();
  await expect(dialog(page)).toContainText("Ready to compare");
  await button(page, "Save changes").click();
  await expect(offer(page)).toContainText("$30,970");
  await page.getByRole("link", { name: "Find cars" }).click();
  await scenario(page, "raised");
  await button(page, "Choose filters").click();
  await dialog(page).getByLabel("ZIP code").fill("77002");
  await button(page, "Search dealer feed").click();
  await review(page);
  await expect(dialog(page)).toContainText("Already in this purchase");
  await expect(dialog(page)).toContainText(/Previous ad \$29,870.*Current ad \$30,400/);
  await expect(dialog(page)).toContainText("Saved written total $30,970");
  await expect(button(page, "Save to garage")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await scenario(page, "sold");
  await button(page, "Refresh results").click();
  await page.getByRole("button", { name: /Ruled out 1/ }).click();
  await expect(listing(page)).toContainText("Reported sold");
  await expect(button(page, "Review car")).toHaveCount(0);
  await page.getByRole("link", { name: "Overview" }).click();
  await page.reload();
  await expect(offer(page)).toContainText("Reviewed");
  await expect(offer(page)).toContainText("$30,970");
  await offer(page).click();
  await expect(dialog(page)).toContainText("$29,870");
  expect(posts.some(({ body }) => body.includes("claimed_otd"))).toBe(true);
  for (const { inventory, body } of posts) {
    expect(body).not.toContain("My local request");
    expect(body).not.toMatch(inventory ? /claimed_otd|28,500|Touring offers/ : /summit\.example\.test|listing_id/);
  }
});

test("a stock-only reply can be a private note but cannot confirm a car or authorize a sale", async ({ page }) => {
  const posted: string[] = [];
  page.on("request", (r) => { if (r.method() === "POST") posted.push(r.postData() ?? ""); });
  await search(page);
  await review(page);
  await button(page, "Save to garage").click();
  await dialog(page).getByRole("link", { name: "Open purchase" }).click();
  await offer(page).click();
  await button(page, "Enter dealer reply").click();
  const identity = "VIN 1TEST2345T0000001 · Stock S-216";
  const note = dialog(page).getByRole("textbox", { name: /Private reply or note/ });
  const save = button(page, "Save private note");
  const check = dialog(page).getByRole("checkbox", { name: /I checked the dealer and car/ });
  await dialog(page).getByRole("button", { name: /Keep as private note/ }).click();
  await note.fill("Stock S-216 available by appointment. PRIVATE-216");
  await expect(save).toBeEnabled();
  await expect(check).toHaveCount(0);
  await expect(dialog(page)).toContainText(identity);
  await note.fill("VIN S-216");
  await expect(save).toBeDisabled();
  await check.check();
  await expect(save).toBeEnabled();
  await note.fill("Stock S-216, VIN 1TEST2345T0000002");
  await expect(check).not.toBeChecked();
  await expect(save).toBeDisabled();
  await note.fill("Stock S-216 available by appointment. PRIVATE-216");
  await save.click();
  await expect(offer(page)).toContainText("Listing only");
  await button(page, "Inbox").click();
  await button(page, "Paste reply").click();
  await dialog(page).getByRole("textbox", { name: "Dealer reply" }).fill("Stock S-216 sold. PRIVATE-SALE");
  await button(page, "Add to inbox").click();
  await button(page, "Keep with offer").click();
  await dialog(page).getByRole("button", { name: /Summit.*VIN 1TEST2345T0000001.*Stock S-216/ }).click();
  await expect(dialog(page)).toContainText(identity);
  await dialog(page).getByRole("button", { name: /Vehicle sold/ }).click();
  await expect(dialog(page)).not.toContainText("Vehicle ID differs");
  await expect(dialog(page)).toContainText("Check the dealer and VIN");
  await expect(button(page, "Archive sold vehicle")).toBeDisabled();
  await check.check();
  await expect(button(page, "Archive sold vehicle")).toBeEnabled();
  await expectAccessible(page);
  page.once("dialog", (event) => event.accept());
  await page.reload();
  const reminder = page.getByRole("region", { name: "Check recent replies" });
  await expect(reminder).toContainText("The unread text wasn’t saved");
  await expect(reminder).toContainText(identity);
  await expect(offer(page)).toContainText("Check reply");
  await expect(offer(page)).toContainText("Advertised price $29,870");
  await button(page, "I checked the latest reply").click();
  await expect(offer(page)).toContainText("Listing only");
  await offer(page).click();
  await dialog(page).getByText("Private replies (1)").click();
  await expect(dialog(page)).toContainText("PRIVATE-216");
  await expect(dialog(page)).not.toContainText("PRIVATE-SALE");
  expect(posted.join()).not.toContain("PRIVATE-");
});

test("a stock number shared by two stores keeps both offers pending and needs a deliberate choice", async ({ page }) => {
  await search(page, "reused_stock");
  await review(page);
  await button(page, "Save to garage").click();
  await button(page, "Keep looking").click();
  await review(page, "Brookside");
  await button(page, "Save to garage").click();
  await dialog(page).getByRole("link", { name: "Open purchase" }).click();
  await button(page, "Inbox").click();
  await button(page, "Paste reply").click();
  await dialog(page).getByRole("textbox", { name: "Dealer reply" }).fill("Stock #S-216 available Friday.");
  await button(page, "Add to inbox").click();
  await button(page, "Close").click();
  await expect(offer(page)).toContainText("Check reply");
  await expect(page.getByRole("button", { name: /Review Brookside/ })).toContainText("Check reply");
  await button(page, "Continue reviewing").click();
  await button(page, "Keep with offer").click();
  const pick = (name: RegExp) => dialog(page).getByRole("button", { name });
  await expect(pick(/Stock S-216/)).toHaveCount(2);
  await pick(/Brookside.*1TEST2345T0000002/).click();
  await expect(dialog(page)).toContainText("Another saved offer uses this stock number");
  await expect(pick(/Keep as private note/)).toBeDisabled();
  await dialog(page).getByRole("checkbox", { name: /I checked the dealer and car/ }).check();
  await button(page, "Choose another offer").click();
  await pick(/Summit.*1TEST2345T0000001/).click();
  await expect(pick(/Keep as private note/)).toBeDisabled();
  await dialog(page).getByRole("checkbox", { name: /I checked the dealer and car/ }).check();
  await pick(/Keep as private note/).click();
  await button(page, "Save private note").click();
  await expect(offer(page)).toContainText("Listing only");
  await page.getByRole("button", { name: /Review Brookside/ }).click();
  await expect(dialog(page)).not.toContainText("Private replies (1)");
});

test("a price change during editing stops the save, preserves edits and requires reviewing the new price", async ({ page }) => {
  await search(page);
  await review(page);
  await text(page).fill("Does the $29,870 ad require financing?");
  await scenario(page, "raised");
  await button(page, "Save to garage").click();
  await expect(dialog(page)).toContainText(/Ad price changed from \$29,870 to \$30,400/);
  await expect(button(page, "Save to garage")).toHaveCount(0);
  await expect(dialog(page)).toContainText("Earlier draft");
  await button(page, "Review updated car").click();
  await expect(text(page)).not.toHaveValue(/29,870/);
  await expect(dialog(page)).toContainText("Does the $29,870 ad require financing?");
  await expect(dialog(page)).toContainText("$30,400 advertised");
  await button(page, "Save to garage").click();
  await button(page, "Keep looking").click();
  await button(page, "Refresh results").click();
  await expect(listing(page)).toContainText("Saved");
  await review(page);
  await expect(dialog(page)).toContainText("Already in this purchase");
});

test("stop on a replacement VIN, sold, stale, incomplete or unreadable feed", async ({ page }) => {
  for (const [state, message] of [
    ["replaced", /different car/], ["sold", /sold or removed/],
    ["offline", /isn’t responding/], ["malformed", /only part of this inventory/i],
  ] as const) {
    await search(page);
    await scenario(page, state);
    await review(page);
    await expect(dialog(page)).toContainText(message);
    await expect(text(page)).toHaveCount(0);
    await expect(button(page, "Save to garage")).toHaveCount(0);
    await page.keyboard.press("Escape");
  }
  await search(page, "stale");
  await expect(listing(page)).toContainText("at least 48 hours");
  await expect(button(page, "Review car")).toHaveCount(0);
  await search(page, "malformed");
  await expect(page.getByText("Partial results")).toBeVisible();
  await expect(button(page, "Review car")).toHaveCount(0);
});

test("one VIN across two sellers, save with no draft and distinguish a conditional ad", async ({ page }) => {
  await search(page, "second");
  await expect(listing(page)).toContainText("Another seller lists this same VIN");
  await expect(listing(page, "Brookside")).toContainText("Trade-in required");
  await review(page);
  await dialog(page).getByRole("checkbox", { name: /include an unsent request/i }).uncheck();
  await button(page, "Save to garage").click();
  await button(page, "Keep looking").click();
  await review(page, "Brookside");
  await expect(dialog(page)).toContainText("Same VIN, another seller");
  await expect(dialog(page)).toContainText("Trade-in required");
  await button(page, "Save to garage").click();
  await dialog(page).getByRole("link", { name: "Open purchase" }).click();
  await expect(offer(page)).toContainText("$29,870");
  const conditional = page.getByRole("button", { name: /Review Brookside/ });
  await expect(conditional).toContainText("Listing only");
  await conditional.click();
  await expect(dialog(page)).toContainText("Trade-in required");
  await expect(dialog(page)).toContainText("$27,050");
});

test("every dealer page uses the full file and keeps the same picks until the file changes", async ({ page }) => {
  const pages: string[] = [];
  page.on("request", (r) => { if (r.url().endsWith("/inventory/browse")) pages.push(r.postData() ?? ""); });
  await search(page, "large");
  const cards = page.getByRole("article");
  const pick = (stock: string) => listing(page, "Summit " + stock).getByRole("button", { name: /Compare/ });
  const jump = page.getByLabel("Results page", { exact: true });
  await expect(page.getByText("1–60 of 130", { exact: true })).toBeVisible();
  await expect(cards).toHaveCount(60);
  await expect(listing(page, "S-127")).toHaveCount(0);
  await expect(page.locator("#find-priority")).toContainText("All pages");
  await pick("S-000").click();
  await button(page, "Show the next 60 ads").press("Enter");
  const navigation = page.getByRole("group", { name: "Inventory pages" });
  await expect(navigation).toBeFocused();
  await expect(navigation).toBeInViewport({ ratio: 1 });
  await expect(cards.first()).toContainText("S-060");
  await expect(page.getByText("61–120 of 130", { exact: true })).toBeVisible();
  await expect(button(page, "Show the next 10 ads")).toBeVisible();
  await button(page, "Previous results page").click();
  await expect(cards.first()).toContainText("S-000");
  await expect(pick("S-000")).toHaveAttribute("aria-pressed", "true");
  expect(pages).toHaveLength(1);
  await jump.selectOption("3");
  await expect(cards).toHaveCount(10);
  await expect(button(page, "Next results page")).toBeDisabled();
  await expect(page.getByRole("button", { name: /^Show the next/ })).toHaveCount(0);
  await pick("S-127").click();
  await button(page, "Compare 2 cars").click();
  await expect(dialog(page)).toContainText("$26,700");
  await expect(dialog(page)).toContainText("S-000");
  await page.keyboard.press("Escape");
  await page.getByLabel("Sort across all pages").selectOption("price");
  await expect(jump).toHaveValue("1");
  await expect(cards.first()).toContainText("S-127");
  await expect(pick("S-127")).toHaveAttribute("aria-pressed", "true");
  await expect(pick("S-000")).toHaveAttribute("aria-pressed", "true");
  await expect(button(page, "Previous results page")).toBeDisabled();
  await page.getByRole("button", { name: /^Needs proof / }).click();
  await expect(cards).toHaveCount(2);
  await expect(jump).toHaveCount(0);
  await page.getByRole("button", { name: /^All leads / }).click();
  await expect(cards.first()).toContainText("S-127");
  await expect(button(page, "Compare 2 cars")).toBeVisible();
  await expectAccessible(page);
  await scenario(page, "raised");
  await button(page, "Next results page").click();
  await expect(page.getByRole("alert")).toContainText("Inventory changed");
  await expect(cards).toHaveCount(0);
  await expect(button(page, "Compare 2 cars")).toHaveCount(0);
  await button(page, "Reload these filters").click();
  await expect(listing(page)).toContainText("$30,400");
  expect(pages.length).toBeGreaterThan(3);
  expect(pages.join(" ")).not.toMatch(/allow_external|autodev|1TEST|S-127|example\.test/);
});

test("a delayed or failed page cannot displace a newer choice or lose picks", async ({ page }) => {
  await search(page, "large");
  await listing(page, "S-000").getByRole("button", { name: /Compare/ }).click();
  let fail = true;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/inventory/browse", async (route) => {
    if (fail) { fail = false; return route.abort(); }
    if (route.request().postDataJSON().page === 2) {
      const response = await route.fetch();
      await gate;
      await route.fulfill({ response }).catch(() => {});
    } else await route.continue();
  });
  await button(page, "Next results page").click();
  await expect(button(page, "Retry this page")).toBeVisible();
  await expect(listing(page, "S-000")).toHaveCount(0);
  const request = page.waitForRequest("**/inventory/browse");
  await button(page, "Retry this page").click();
  await request;
  await page.getByLabel("Sort across all pages").selectOption("price");
  await expect(page.getByRole("article").first()).toContainText("S-127");
  release();
  await expect(page.getByLabel("Results page", { exact: true })).toHaveValue("1");
  await expect(listing(page, "S-000").getByRole("button", { name: /Compare/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("article").first()).toContainText("S-127");
});

test("review an earlier page from a comparison without losing the last page or the other car", async ({ page }) => {
  const checks: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/inventory/recheck")) checks.push(r.postDataJSON().previous.stock);
  });
  await search(page, "large");
  await listing(page, "S-000").getByRole("button", { name: /Compare/ }).click();
  const jump = page.getByLabel("Results page", { exact: true });
  await jump.selectOption("3");
  await listing(page, "S-127").getByRole("button", { name: /Compare/ }).click();
  const compare = button(page, "Compare 2 cars");
  await compare.click();
  const choice = dialog(page).getByRole("button", { name: "Review Summit S-000" });
  await expect(choice).toBeVisible();
  expect(checks).toEqual([]);
  await choice.click();
  await expect(text(page)).toHaveValue(/1TEST2345T0000000.*S-000/);
  await expect(text(page)).not.toHaveValue(/S-127|31000|77002/);
  await expect(dialog(page)).toHaveCount(1);
  await button(page, "Back to results").click();
  await expect(jump).toHaveValue("3");
  await expect(compare).toBeFocused();
  await compare.click();
  await button(page, "Review Summit S-127").click();
  await expect(text(page)).toHaveValue(/1TEST2345T0000127.*S-127/);
  await expect(dialog(page)).toContainText("$26,700");
  await button(page, "Save to garage").click();
  await expect(dialog(page)).toContainText("Nothing was sent.");
  expect(checks).toEqual(["S-000", "S-127", "S-127"]);
  await button(page, "Keep looking").click();
  await expect(jump).toHaveValue("3");
  await expect(listing(page, "S-127")).toContainText("Saved");
});

test("comparison honors display restrictions and rechecks a sale by seller even for a shared VIN", async ({ page }) => {
  const pair = async () => {
    for (const dealer of ["Summit", "Brookside"]) {
      await listing(page, dealer).getByRole("button", { name: /Compare/ }).click();
    }
    await button(page, "Compare 2 cars").click();
  };
  await search(page, "incomplete_pair");
  await pair();
  await expect(dialog(page)).toContainText("Partial results");
  await expect(dialog(page)).toContainText("Viewing only");
  await expect(dialog(page).getByRole("button", { name: /^Review/ })).toHaveCount(0);
  const link = dialog(page).getByRole("link", { name: /View ad.*Brookside B-114/ });
  await expect(link).toHaveAttribute("rel", /noreferrer/);
  await expect(link).toHaveAttribute("href", "https://brookside.example.test/b-114");
  await page.keyboard.press("Escape");
  await search(page, "second");
  await pair();
  await expect(dialog(page)).toContainText("same vehicle");
  await scenario(page, "sold");
  await button(page, "Review Summit S-216").click();
  await expect(dialog(page)).toContainText("sold or removed");
  await expect(text(page)).toHaveCount(0);
  await expect(button(page, "Save to garage")).toHaveCount(0);
});

test("comparison handles three practice cars and cannot ask for an excluded car", async ({ page }) => {
  await page.goto("/search");
  await button(page, "Change source").click();
  await dialog(page).getByRole("button", { name: /^Practice market/ }).click();
  await button(page, "Search practice cars").click();
  for (const dealer of ["Brookside", "Summit", "Copper Hill"]) {
    await listing(page, dealer).getByRole("button", { name: /Compare/ }).click();
  }
  await button(page, "Out the door").click();
  await button(page, "Compare 3 cars").click();
  await dialog(page).getByLabel("Show differences only").check();
  await expect(dialog(page).getByRole("button", { name: /^Review Brookside/ })).toHaveCount(0);
  await expect(dialog(page).getByRole("button", { name: /^Review / })).toHaveCount(2);
  await expect(dialog(page)).toContainText("Trade-in required");
  await expectAccessible(page);
  await button(page, "Review Summit S-216").click();
  await expect(dialog(page)).toContainText("Nothing was sent.");
  await expect(dialog(page)).toContainText("S-216");
  await expect(button(page, "Save to garage")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(button(page, "Compare 3 cars")).toBeFocused();
});

test("the consent preview shows supported common names and resets when a choice changes", async ({ page }) => {
  let searches = 0;
  page.on("request", (request) => { if (request.url().endsWith("/inventory/search")) searches++; });
  await page.goto("/search");
  await button(page, "Change source").click();
  await dialog(page).getByRole("button", { name: /^Auto\.dev/ }).click();
  await dialog(page).getByLabel("ZIP code").fill("77002");
  await button(page, "Choose year, make, model or trim").click();
  await button(page, "Add alternative").click();
  const choice = (n: number, field: string) => dialog(page).getByRole("group", { name: "Vehicle choice " + n })
    .getByLabel(field, { exact: true });
  for (const n of [1, 2]) await choice(n, "Make").fill("Hyundai");
  await choice(1, "Model").fill("Santa   Fe");
  await choice(2, "Model").fill(" Santa Fe");
  const consent = dialog(page).getByRole("checkbox", { name: /Allow this Auto.dev search/ });
  await expect(consent).toHaveAccessibleName(/Hyundai · Santa Fe/);
  await consent.check();
  for (const n of [1, 2]) await choice(n, "Model").fill("RX*");
  await expect(consent).not.toBeChecked();
  await expect(consent).toHaveAccessibleName(/Hyundai\./);
  await expect(consent).not.toHaveAccessibleName(/RX|Santa Fe/);
  expect(searches).toBe(0);
});

test("a capped third-party search needs fresh consent, opens no photos and stores no results", async ({ page }) => {
  const queries: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/inventory/search")) queries.push(request.postData() ?? "");
  });
  await page.goto("/search");
  await button(page, "Change source").click();
  await dialog(page).getByRole("button", { name: /^Auto\.dev/ }).click();
  await dialog(page).getByLabel("ZIP code").fill("77002");
  await dialog(page).getByLabel("Price limit").fill("31500");
  const left = async () => Number((await dialog(page).getByText(/of 100 requests left/).innerText()).match(/(\d+) of 100/)![1]);
  const start = await left();
  expect(start).toBeGreaterThan(2);
  await button(page, "Search Auto.dev").click();
  await expect(dialog(page).getByRole("alert")).toContainText("confirm this search");
  const consent = dialog(page).getByRole("checkbox", { name: /Allow this Auto.dev search/ });
  await consent.check();
  await dialog(page).getByLabel("Pages to check").selectOption("2");
  await expect(consent).not.toBeChecked();
  expect(queries).toHaveLength(0);
  await consent.check();
  await button(page, "Search Auto.dev").click();
  await expect(page.getByText("Partial results")).toBeVisible();
  await expect(page.getByText(/1 ad.*200.*needs a pause/)).toBeVisible();
  const ad = listing(page, "Bay Park");
  await expect(ad).toContainText("Needs proof");
  await expect(ad).toContainText("Update time unknown");
  await button(page, "Out the door").click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByText(/same ads.*no new lookup/i)).toBeVisible();
  await expect(page.getByText(/1 ad.*200.*needs a pause/)).toBeVisible();
  await expect(ad).toContainText("out-the-door total");
  await button(page, "Ad price").click();
  await expect(ad).toContainText("without a trade");
  expect(queries).toHaveLength(1);
  await button(page, "Check equipment").click();
  await expect(dialog(page)).toContainText("Partial results");
  await dialog(page).getByLabel("Filter equipment").fill("roof rails");
  await expect(dialog(page)).toContainText("0 listed · 1 unknown · 0 absent");
  await dialog(page).getByLabel("Roof rails priority").selectOption("required");
  await button(page, "Review 1 change").click();
  await expect(consent).not.toBeChecked();
  expect(await left()).toBe(start - 2);
  await expect(dialog(page).getByLabel("Roof rails priority")).toHaveValue("required");
  await page.keyboard.press("Escape");
  expect(queries).toHaveLength(1);
  await button(page, "Browse 1 model").click();
  await expect(dialog(page)).toContainText("Alder Cove");
  await expect(dialog(page)).toContainText("Only part of the inventory");
  await dialog(page).getByRole("checkbox", { name: /Any year and trim/ }).check();
  await button(page, "Review 1 choice").click();
  await expect(consent).not.toBeChecked();
  expect(await left()).toBe(start - 2);
  await expect(dialog(page).getByLabel("Model", { exact: true })).toHaveValue("Cove");
  await page.keyboard.press("Escape");
  expect(queries).toHaveLength(1);
  await expect(ad.getByRole("link", { name: "Open listing" })).toHaveAttribute("rel", /noreferrer/);
  await expect(button(page, "Review car")).toHaveCount(0);
  await expectAccessible(page);
  await button(page, "Refresh results").click();
  await expect(consent).not.toBeChecked();
  expect(await left()).toBe(start - 2);
  await page.keyboard.press("Escape");
  await button(page, "Save search").click();
  await button(page, "Save filters").click();
  await expect(dialog(page)).toHaveCount(0);
  await page.reload();
  await button(page, "Saved searches").click();
  await dialog(page).getByRole("button", { name: /All vehicles/ }).first().click();
  await expect(consent).not.toBeChecked();
  expect(queries).toHaveLength(1);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(/Bay Park|1TEST|P-032|allow_external/);
  await page.keyboard.press("Escape");
  for (const [budget, warning] of [
    [{ remaining: 1, limit: 100 }, "Reduce the pages"],
    [{ remaining: 0, limit: 100 }, "monthly search limit"],
    [undefined, "check the remaining requests"],
  ] as const) {
    await page.route("**/inventory/sources", (route) => route.fulfill({ json: {
      autodev: true, practice_zip: "77002", dealer: true, dealer_save: true, autodev_budget: budget,
    } }));
    await button(page, "Saved searches").click();
    await dialog(page).getByRole("button", { name: /All vehicles/ }).first().click();
    await expect(dialog(page)).toContainText(warning);
    await expect(button(page, "Search Auto.dev")).toBeDisabled();
    await expect(consent).toBeDisabled();
    if (budget?.remaining === 1) {
      await dialog(page).getByLabel("Pages to check").selectOption("1");
      await expect(consent).toBeEnabled();
      await expect(consent).not.toBeChecked();
    }
    await page.keyboard.press("Escape");
    await page.unroute("**/inventory/sources");
  }
  await page.route("**/inventory/sources", (route) => route.fulfill({ json: {
    autodev: false, practice_zip: "77002", dealer: true, dealer_save: true,
  } }));
  await button(page, "Saved searches").click();
  await dialog(page).getByRole("button", { name: /All vehicles/ }).first().click();
  await expect(dialog(page)).toContainText("Auto.dev is off");
  await button(page, "Use dealer feed").click();
  await expect(dialog(page).getByLabel("ZIP code")).toHaveValue("77002");
  await expect(dialog(page).getByLabel("Price limit")).toHaveValue("31500");
  await expect(consent).toHaveCount(0);
  await expect(button(page, "Search dealer feed")).toBeEnabled();
  expect(queries).toHaveLength(1);
});
