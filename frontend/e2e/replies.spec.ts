import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, garageModule, printedCashVisit, printedText, visitHeading } from "./inspection";

const b = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
const d = (p: Page) => p.getByRole("dialog");
const row = (p: Page) => p.getByRole("button", { name: /Review Juniper/ });
const queue = (p: Page) => p.getByRole("region", { name: "Follow-ups" });
const visit = (p: Page) => p.getByRole("link", { name: /Dealer visit sheet/ });
const response = (p: Page, name: RegExp) => d(p).getByRole("button", { name });
const note = (p: Page) => d(p).getByRole("textbox", { name: /Private reply or note/ });
const active = "Yes, the blue one is in stock and those exact terms still stand. See you at noon.";

async function setup(page: Page) {
  const updated = "2026-01-01T00:00:00Z";
  const vehicle = "2026 Honda Civic Sport";
  const entries = Array.from({ length: 12 }, (_, i) => {
    const id = "id-" + i, dealer = i ? "Other " + i : "Juniper", reference = i ? "HH-" + i : "JH-101";
    const price = String(i ? 27800 + i : 26975);
    return {
      dealer, vehicle, updated, notes: "Private", url: "", history: [], color: "Blue", miles_away: 5,
      offer: { id, reference, advertised_price: "24900", quote: {
        selling_price: price, claimed_otd: price, terms: "cash", addons: "none", source: "",
        reviewed: true, expires_on: "2099-04-01", charges: [
          { name: "Doc", kind: "dealer", amount: "0" }, { name: "TTL", kind: "government", amount: "0" },
        ],
      } },
      messages: i ? [] : [{
        id: "aaf7c5fe-18a9-40cf-9d05-cfbf7de49d33", at: updated, basis: updated,
        dealer, vehicle, reference, goal: "confirm", body: "Are we still on?", basePrice: price, target: null,
        sentAt: updated, due: "2026-01-01", outcome: null,
      }],
    };
  });
  const plan = { id: "aaf7c5fe-18a9-40cf-9d05-cfbf7de49d21", revision: 1, updated,
    name: "Civic", budget: "27000", location: "", listings: entries };
  await page.goto("/");
  await b(page, "My garage").click();
  await d(page).locator("input[type=file]").setInputFiles({
    name: "practice.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ format: "out-the-door", version: 2, plan })),
  });
  await b(page, "Restore a copy").click();
  await expect(row(page)).toContainText("26,975");
  await expect(b(page, "1 follow-up due")).toBeInViewport();
  await expect(visit(page)).toBeInViewport();
  await b(page, "1 follow-up due").click();
  await expect(queue(page)).toBeInViewport();
  await queue(page).getByRole("button", { name: /Enter reply/ }).click();
  await expect(d(page)).toContainText("What did the dealer say?");
}

async function inboxReply(page: Page, text: string, count = 1) {
  await b(page, "Inbox").click();
  await b(page, "Paste update").click();
  await page.getByRole("textbox", { name: "Assistant update" }).fill(JSON.stringify({
    format: "out-the-door-inbox", version: 1, messages: [text],
  }));
  await b(page, "Add to inbox").click();
  await expect(d(page)).toContainText(count === 1 ? "1 message to review" : count + " messages to review");
}

async function filterToJuniper(page: Page) {
  await page.getByRole("searchbox", { name: "Find an offer" }).fill("JH-101");
  await expect(page.getByText(/^1 shown ·/)).toBeVisible();
  await expect(row(page)).toContainText("JH-101");
}

async function checkVisitSheet(page: Page) {
  const print = await printedCashVisit(page, "JH-101");
  await expect(page.locator("main")).not.toContainText(active);
  expect(print).toContain("Juniper");
  expect(print).toContain("26,975");
  expect(print).toContain("2099");
  expect(print).not.toContain("27,000");
  expect(print).not.toContain("Private");
  expect(print).not.toContain("still stand");
  expect(print).not.toContain("noon");
  expect(print).not.toContain("still on");
  expect(print).not.toContain("Other ");
  expect(print).not.toContain("HH-");
}

test("keyboard order follows the brief above long offer lists on phones and tablets", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page);
  await b(page, "Keep waiting").click();
  const link = page.getByRole("link", { name: "See price breakdown" });
  for (const width of [390, 980, 1200, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(link).toBeVisible();
    await b(page, "1 follow-up due").focus();
    await page.keyboard.press("Tab");
    if (width <= 1010) {
      await expect(link).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(visit(page)).toBeFocused();
    } else await expect(page.getByRole("combobox", { name: "Sort offers" })).toBeFocused();
  }
});

test("a directly pasted reply stays available when another tab completes that reminder first", async ({ page, context }) => {
  await setup(page);
  await b(page, "Keep waiting").click();
  const second = await context.newPage();
  await second.goto(page.url());
  await queue(second).getByRole("button", { name: /Enter reply/ }).click();
  await b(page, "Inbox").click();
  await b(page, "Paste reply").click();
  const text = d(page).getByRole("textbox", { name: "Dealer reply" });
  await expect(text).toBeFocused();
  await text.fill('{"format":"out-the-door","version":4}');
  await b(page, "Add to inbox").click();
  await expect(d(page).getByRole("alert")).toContainText("JSON");
  await text.fill(active);
  await b(page, "Add to inbox").click();
  await expect(d(page)).toContainText("Pasted reply");
  await b(page, "Log reply").click();
  await response(page, /Juniper.*JH-101/).click();
  await response(page, /Same terms/).click();
  await response(second, /Message only/).click();
  await b(second, "Close without saving text").click();
  await expect(d(second)).toHaveCount(0);
  await expect(d(page)).toContainText("request has changed");
  await expect(b(page, "Record confirmation")).toBeDisabled();
  await b(page, "Close").click();
  await expect(d(page)).toContainText(active);
  await expect(b(page, "Log reply")).toHaveCount(0);
  await second.close();
});

test("a private inbox reply can close one chosen reminder without rechecking the quote or retaining unselected text", async ({ page }) => {
  await setup(page);
  await b(page, "Keep waiting").click();
  const posts: string[] = [];
  page.on("request", (r) => { if (r.method() === "POST") posts.push(r.postData() ?? ""); });
  await inboxReply(page, active);
  await b(page, "Log reply").click();
  await expect(d(page)).toContainText(active);
  await expect(d(page)).toContainText("Choose a follow-up");
  await response(page, /Juniper.*JH-101/).click();
  await expect(d(page)).toContainText("Are we still on?");
  await expect(d(page)).toContainText(active);
  await expectAccessible(page);
  await response(page, /Same terms/).click();
  await expect(note(page)).toBeEmpty();
  await b(page, "Back").click();
  await b(page, "Back to inbox").click();
  await expect(d(page)).toContainText("1 message to review");
  await b(page, "Log reply").click();
  await response(page, /Juniper.*JH-101/).click();
  await response(page, /Same terms/).click();
  await b(page, "Use message as note").click();
  await expect(note(page)).toHaveValue(active);
  await expectAccessible(page);
  await b(page, "Record confirmation").click();
  await expect(d(page)).toHaveCount(0);
  await expect(row(page)).toContainText("26,975");
  await expect(queue(page)).toHaveCount(0);
  expect(posts).toEqual([]);
  await b(page, "Inbox").click();
  await expect(d(page)).not.toContainText(active);
  await b(page, "Done").click();
  await page.reload();
  await row(page).click();
  await expect(d(page)).toContainText("Terms confirmed");
  await expect(d(page)).toContainText("2099");
  await d(page).getByText("Message history (1)").click();
  await expect(d(page).getByText(active, { exact: false }).last()).toBeVisible();
  await b(page, "Close").click();
  await inboxReply(page, active);
  await expect(d(page)).toContainText("Already saved");
  await expect(b(page, "Log reply")).toHaveCount(0);
  expect(posts.join("")).not.toContain(active);
});

test("a linked price change needs fresh review, an explicit follow-up decision and successful save", async ({ page }) => {
  await setup(page);
  await b(page, "Keep waiting").click();
  const changed = "Stock #JH-101. Selling price $24,500. Doc fee $225. Tax and registration $2,400. No required extras. Cash OTD $27,125. No financing or trade required.";
  await inboxReply(page, changed);
  await b(page, "Log reply").click();
  await response(page, /Juniper.*JH-101/).click();
  await response(page, /New or revised quote/).click();
  await expect(d(page).getByRole("textbox", { name: "Dealer text", exact: true })).toHaveValue(changed);
  await b(page, "Check quote").click();
  await b(page, "Save to garage").click();
  await expect(d(page)).toContainText("Updating Juniper");
  await expect(d(page)).toContainText("$150.00 higher");
  await page.getByRole("radio", { name: /Use the incoming quote/ }).check();
  const reviewer = page.getByRole("checkbox", { name: /I reviewed/ });
  const answer = page.getByRole("checkbox", { name: /This answers/ });
  await expect(reviewer).not.toBeChecked();
  await expect(answer).not.toBeChecked();
  await expect(b(page, "Save and keep waiting")).toBeVisible();
  await reviewer.check();
  await answer.check();
  await b(page, "Save and close follow-up").click();
  await expect(row(page)).toContainText("27,125");
  await expect(queue(page)).toHaveCount(0);
  await b(page, "Inbox").click();
  await expect(d(page)).not.toContainText("27,125");
  await b(page, "Done").click();
  await row(page).click();
  await expect(d(page)).toContainText("$26,975");
});

test("a different stock number requires a decision and an empty note cannot pose as a saved message", async ({ page }) => {
  await setup(page);
  await b(page, "Keep waiting").click();
  const text = "Stock #HH-202. We can hold until noon. Ask for confirmation R742 at the front desk.";
  await inboxReply(page, text);
  await b(page, "Log reply").click();
  await response(page, /Juniper.*JH-101/).click();
  await expect(d(page)).toContainText("Vehicle ID differs");
  for (const name of [/Same terms/, /Message only/, /Price withdrawn/, /Vehicle sold/]) {
    await expect(response(page, name)).toBeDisabled();
  }
  await expectAccessible(page);
  await d(page).getByRole("checkbox", { name: /checked the dealer and car/ }).check();
  await response(page, /Message only/).click();
  await expect(note(page)).toBeEmpty();
  await expect(b(page, "Save message")).toHaveCount(0);
  await expect(b(page, "Close without saving text")).toBeVisible();
  await note(page).fill("  ");
  await expect(b(page, "Save message")).toHaveCount(0);
  await note(page).clear();
  await b(page, "Use message as note").click();
  await b(page, "Save message").click();
  await expect(d(page)).toHaveCount(0);
  await page.reload();
  await row(page).click();
  await d(page).getByText("Message history (1)").click();
  await expect(d(page)).toContainText("confirmation R742");
});

test("the buyer can deliberately close a reminder without retaining a sensitive message", async ({ page }) => {
  await setup(page);
  await b(page, "Keep waiting").click();
  await inboxReply(page, "For JH-101. My personal number is private.");
  await b(page, "Log reply").click();
  await response(page, /Juniper.*JH-101/).click();
  await response(page, /Message only/).click();
  await expect(d(page)).toContainText("without keeping the reply");
  await b(page, "Close without saving text").click();
  await expect(d(page)).toHaveCount(0);
  await expect(queue(page)).toHaveCount(0);
  await row(page).click();
  await d(page).getByText("Message history (1)").click();
  await expect(d(page)).not.toContainText("personal number");
});

test("long dealer replies stay optional and complete until the buyer records their own note", async ({ page }) => {
  await setup(page);
  await b(page, "Keep waiting").click();
  const message = "Yes, still the same. ".repeat(31) + "Actually this car was sold.";
  await inboxReply(page, message);
  await b(page, "Log reply").click();
  await response(page, /Juniper.*JH-101/).click();
  await response(page, /Vehicle sold/).click();
  await expect(d(page)).toContainText("Actually this car was sold.");
  await expect(d(page)).toContainText("longer than 500");
  await expect(b(page, "Use message as note")).toHaveCount(0);
  await expect(note(page)).toBeEmpty();
  await note(page).fill("Sold this morning.");
  await b(page, "Archive sold vehicle").click();
  await expect(d(page)).toHaveCount(0);
  await expect(row(page)).toHaveCount(0);
  await b(page, "Inbox").click();
  await expect(d(page)).not.toContainText("Actually this car was sold.");
});

test("a confirmation keeps the original quote, expiry and visit with no disclosure of the response", async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (r) => { if (r.method() === "POST") sent.push(r.postData() ?? ""); });
  await setup(page);
  await expectAccessible(page);
  await response(page, /Same terms/).click();
  await expect(d(page)).toContainText("$26,975");
  await expect(d(page)).toContainText(/expiry/);
  await note(page).fill(active);
  await expectAccessible(page);
  const before = sent.length;
  await b(page, "Record confirmation").click();
  await expect(queue(page)).toHaveCount(0);
  await expect(row(page)).toContainText("26,975");
  await expect(visit(page)).toContainText("Juniper");
  expect(sent).toHaveLength(before);
  await page.reload();
  await row(page).click();
  await expect(d(page)).toContainText("Terms confirmed");
  await expect(d(page)).toContainText("2099");
  await expect(d(page).getByText("Previous quotes")).toHaveCount(0);
  await d(page).getByText("Message history (1)").click();
  await expect(d(page).getByText(active, { exact: false }).last()).toBeVisible();
  await b(page, "Close").click();
  await visit(page).click();
  await checkVisitSheet(page);
  expect(sent.join("")).not.toContain("noon");
  expect(sent.join("")).not.toContain("still stand");
  expect(sent.join("")).not.toContain("Private");
  expect(sent.join("")).not.toContain("still on");
});

test("printing the offer overview keeps the budget and follow-ups off paper", async ({ page }) => {
  await setup(page);
  await b(page, "Keep waiting").click();
  await expect(page.locator("main")).toContainText("$27,000 budget");
  await expect(page.locator("main")).toContainText("$25 under budget");
  await expect(queue(page)).toBeVisible();
  const print = await printedText(page);
  expect(print).toContain("For your records");
  expect(print).toContain("12 of 12 offers shown");
  expect(print).toContain("dealer visit sheet");
  expect(print).toContain("Juniper");
  expect(print).toContain("2026 Honda Civic Sport");
  expect(print).toContain("JH-101");
  expect(print).toContain("26,975");
  expect(print).toContain("Other 11");
  expect(print).toContain("Reviewed");
  expect(print).not.toContain("27,000");
  expect(print).not.toMatch(/budget/i);
  expect(print).not.toContain("Follow-ups");
  expect(print).not.toContain("Before you sign");

  await filterToJuniper(page);
  const filtered = await printedText(page, 1);
  expect(filtered).toContain("1 of 12 offers shown");
  expect(filtered).not.toContain("Dealer offers 12");
  expect(filtered).toContain("JH-101");
  expect(filtered).not.toContain("Other ");
  expect(filtered).not.toContain("HH-");
  expect(filtered).not.toContain("27,000");
});

test("browser printing during a slow visit and the finished Print sheet action are distinct", async ({ page }) => {
  await setup(page);
  await b(page, "Keep waiting").click();
  // The overview already contains the same vehicle and price as the destination.
  await expect(page.locator("main")).toContainText("JH-101");
  await expect(visitHeading(page)).toHaveCount(0);
  await expect(b(page, "Print sheet")).toHaveCount(0);

  const module = garageModule("DealerVisit");
  let release!: () => void;
  const paused = new Promise<void>((resolve) => { release = resolve; });
  await page.route(module, async (route) => { await paused; await route.continue(); }, { times: 1 });
  try {
    await Promise.all([page.waitForRequest(module), visit(page).click()]);
    await expect(page.getByText("Opening dealer visit…")).toBeVisible();
    await expect(visitHeading(page)).toHaveCount(0);
    await expect(b(page, "Print sheet")).toHaveCount(0);
    const pending = await printedText(page);
    expect(pending).toContain("Opening dealer visit");
    expect(pending).not.toContain("JH-101");
    expect(pending).not.toContain("26,975");
    expect(pending).not.toContain("27,000");
    expect(pending).not.toContain("Private");
  } finally { release(); }

  await checkVisitSheet(page);
  // The real PDF was checked above. Observe the native dialog request separately.
  await page.evaluate(() => { window.print = () => { performance.mark("print-sheet"); }; });
  await b(page, "Print sheet").click();
  expect(await page.evaluate(() => performance.getEntriesByName("print-sheet").length)).toBe(1);
});

test("another seller’s outstanding reply stays on screen and off the visit printout", async ({ page }) => {
  await setup(page);
  await b(page, "Keep waiting").click();
  await inboxReply(page, "Stock #HH-10. Revised figures are coming.");
  await b(page, "Close").click();
  const reminder = page.getByRole("region", { name: "Check recent replies" });
  await expect(reminder).toContainText("Other 10");
  expect(await printedText(page)).toContain("Check reply");
  await filterToJuniper(page);
  await expect(reminder).toContainText("HH-10");
  const filtered = await printedText(page);
  expect(filtered).toContain("JH-101");
  expect(filtered).not.toContain("HH-10");
  expect(filtered).not.toContain("Other 10");
  expect(filtered).toContain("Check recent replies");
  await row(page).click();
  await visit(page).click();
  await expect(visitHeading(page)).toBeVisible();
  await expect(reminder).toContainText("HH-10");
  await checkVisitSheet(page);
  await expect(reminder).toBeVisible();
  await inboxReply(page, "Stock #JH-101. The quoted price has changed.", 2);
  await b(page, "Close").click();
  await expect(page.getByRole("heading", { name: "Check the latest price before your visit" })).toBeVisible();
  await expect(b(page, "Print sheet")).toHaveCount(0);
  const blocked = await printedText(page);
  expect(blocked).toContain("Check the latest price");
  expect(blocked).not.toContain("26,975");
  expect(blocked).not.toContain("HH-10");
});

test("marking the vehicle sold archives it with the message and pauses recommendations until restored", async ({ page }) => {
  await setup(page);
  await response(page, /Vehicle sold/).click();
  await note(page).fill("Sold at noon.");
  await b(page, "Archive sold vehicle").click();
  await expect(row(page)).toHaveCount(0);
  await expect(visit(page)).toHaveCount(0);
  await expect(queue(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /over budget/ })).toBeVisible();
  await page.reload();
  await b(page, "Archived offers (1)").click();
  await d(page).locator("summary").first().click();
  await expect(d(page)).toContainText("Sold at noon.");
  await b(page, "Restore offer").click();
  await expect(row(page)).toContainText("$26,975");
  await expect(queue(page)).toHaveCount(0);
});

test("a correction without figures retires a price and keeps the car and quote history", async ({ page }) => {
  await setup(page);
  await response(page, /Price withdrawn/).click();
  await b(page, "Withdraw price").click();
  await expect(row(page)).toContainText("Listing only");
  await expect(row(page)).not.toContainText("26,975");
  await expect(visit(page)).toHaveCount(0);
  await row(page).click();
  await expect(d(page)).toContainText("Previous quotes");
  await expect(d(page)).toContainText("26,975");
  await expect(b(page, "Request quote")).toBeVisible();
});

test("a message without a new price never silently replaces a quote", async ({ page }) => {
  await setup(page);
  await response(page, /New or revised quote/).click();
  await page.getByRole("textbox", { name: "Dealer text (optional)" }).fill(active);
  await expect(b(page, "Save reply")).toBeDisabled();
  await expect(d(page)).toContainText("No new price");
  page.once("dialog", (prompt) => void prompt.accept());
  await page.keyboard.press("Escape");
  await response(page, /Message only/).click();
  await note(page).fill("Sold signs go up at noon. See you later.");
  await b(page, "Save message").click();
  await expect(queue(page)).toHaveCount(0);
  await expect(row(page)).toContainText("26,975");
  await expect(visit(page)).toContainText("Juniper");
});

test("keeping an inbox reply privately leaves the sent request and its due date open", async ({ page }) => {
  await setup(page);
  await b(page, "Keep waiting").click();
  const posts: string[] = [];
  page.on("request", (r) => { if (r.method() === "POST") posts.push(r.postData() ?? ""); });
  await inboxReply(page, active);
  await b(page, "Log reply").click();
  await response(page, /Juniper.*JH-101/).click();
  await response(page, /Keep as private note/).click();
  await expect(note(page)).toHaveValue(active);
  await expect(d(page)).toContainText("Keep waiting");
  await b(page, "Save private note").click();
  await expect(d(page)).toHaveCount(0);
  await expect(b(page, "1 follow-up due")).toBeVisible();
  await expect(queue(page)).toContainText("Juniper");
  await expect(row(page)).toContainText("26,975");
  expect(posts).toEqual([]);
  await page.reload();
  await row(page).click();
  await expect(d(page).getByLabel("Follow-up date")).toHaveValue("2026-01-01");
  await d(page).getByText("Private replies (1)").click();
  await expect(d(page).getByText(active)).toBeVisible();
  await d(page).getByText("Message history (1)").click();
  await expect(d(page)).toContainText("Waiting for reply");
  await expect(d(page)).toContainText("Are we still on?");
  await b(page, "Close").click();
  await visit(page).click();
  await checkVisitSheet(page);
  expect(posts.join("")).not.toContain("See you at noon");
});
