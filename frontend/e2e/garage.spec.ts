import { readFile } from "node:fs/promises";
import { expectAccessible, photographedQuote, printedText } from "./inspection";
import { expect, test, type Page } from "@playwright/test";

const quote = [
  "Selling price $24,500.",
  "Doc fee $225.",
  "Tax, title and registration $2,400.",
  "No required add-ons.",
  "No financing or trade-in required.",
  "Your cash OTD is $27,125.",
].join("\n");

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const field = (page: Page, name: string) =>
  page.getByRole("textbox", { name, exact: true }).or(page.getByRole("combobox", { name, exact: true }));
const dialog = (page: Page) => page.getByRole("dialog");

async function start(page: Page) {
  await page.goto("/");
  await button(page, "Use my quotes").click();
  await field(page, "Purchase name").fill("Honda Civic Sport");
  await field(page, "Location (optional)").fill("New York");
  await field(page, "Out-the-door budget (optional)").fill("30000");
  await button(page, "Create purchase").click();
  await field(page, "Dealer name").fill("Sunnyvale Honda");
  await field(page, "Listed price (optional)").fill("$23,999");
}

async function useQuote(page: Page) {
  await button(page, "Find figures").click();
  await expect(page.getByRole("region", { name: "Suggested figures" })).toContainText("27,125");
  await button(page, "Use these figures").click();
  await expect(field(page, "Selling price")).toHaveValue("24500");
  await expect(field(page, "Item 1 amount")).toHaveValue("225");
  await expect(field(page, "Item 2 amount")).toHaveValue("2400");
  await expect(page.getByRole("checkbox", { name: /I reviewed/ })).not.toBeChecked();
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await button(page, "Check figures").click();
  await expect(dialog(page)).toContainText("Ready to compare");
}

test("the help dialog explains data sharing before a buyer uses the garage or agent", async ({ page }) => {
  const assets: string[] = [];
  page.on("request", (r) => assets.push(r.url()));
  await page.goto("/");
  await expect(button(page, "Use my quotes")).toBeVisible();
  await button(page, "Help and privacy").click();
  await expect(dialog(page)).toContainText("Photos and PDFs");
  await expect(dialog(page)).toContainText("including attachments");
  await expect(dialog(page)).toContainText("your approval each time");
  await expect(dialog(page)).toContainText("plain text");
  await expect(dialog(page)).toContainText("Send text to OpenAI");
  await expect(dialog(page)).toContainText("Share this text with OpenAI");
  await expect(dialog(page)).toContainText("paid");
  expect(assets.filter((url) => /AgentDemo-|traineddata|tesseract-core|pdf\.worker/.test(url))).toEqual([]);
  await expectAccessible(page);
  await dialog(page).getByRole("link", { name: "agent demo" }).click();
  await expect(button(page, "Search inventory")).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  await page.goBack();
  await expect(button(page, "Use my quotes")).toBeVisible();
  await expectAccessible(page);
});

test("sample ranking, dealer evidence, two-way comparison and safe export", async ({ page, isMobile }) => {
  await page.goto("/");
  await expect(page.getByText("2 of 3 comparable")).toBeVisible();
  await expect(page.getByRole("heading", { name: /Price gap.*1,465/ })).toBeVisible();
  await expect(page.locator(".offer-list button").first()).toContainText("Baytown");
  await field(page, "Sort offers").selectOption("listed");
  await expect(page.locator(".offer-list button").first()).toContainText("Houston");
  await expectAccessible(page);
  await page.getByRole("button", { name: /Negotiate .* in add-ons/ }).click();
  await expect(field(page, "Your draft")).toHaveValue(/Ceramic Shield.*SecureTrack.*1,895\.00/);
  await expect(field(page, "Your draft")).not.toHaveValue(/42,000|Baytown|Katy/);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /Review Katy/ }).click();
  await expect(dialog(page)).toContainText("depends on a trade-in");
  await expect(dialog(page).locator("mark")).toHaveText(["$36,900", "$40,250"]);
  await expect(button(page, "Edit offer")).toHaveCount(0);
  await button(page, "Draft message").click();
  await expect(field(page, "Your draft")).toHaveValue(/without a trade-in/);
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Compare offers" }).click();
  await expect(page.getByRole("table")).toContainText("$1,895");
  const comparison = await printedText(page, 1);
  expect(comparison).toMatch(/\$1,465 less at Baytown Hyundai/);
  expect(comparison).toContain("Rankings use all reviewed");
  expect(comparison.includes("Katy Hyundai")).toBe(!isMobile);
  if (isMobile) {
    await field(page, "Offer 2").selectOption("katy-blue");
    await expect(page.getByRole("table")).not.toContainText("Houston");
  }
  await expect(page.getByRole("table")).toContainText("Trade-in required");
  const exporting = page.waitForEvent("download");
  await button(page, "Export CSV").click();
  const csv = await readFile(await (await exporting).path(), "utf8");
  expect(csv).toContain("Katy Hyundai");
  expect(csv).not.toContain("2015-or-newer");
  expect(csv.includes("Houston Hyundai")).toBe(!isMobile);
  await expectAccessible(page);
});

test("amount-first rows link to the exact source occurrence, including repeated dollar amounts", async ({ page }) => {
  const source = [
    "🔎 Other vehicle MSRP $30,100. Optional deposit $250.",
    "$28,000 selling price",
    "$250 doc fee",
    "$250 processing fee",
    "$1,600 sales tax",
    "No required add-ons. No trade or financing required.",
    "Cash OTD $30,100. Your payment might be $250/mo.",
  ].join("\n");
  await start(page);
  await button(page, "Written quote").click();
  await field(page, "Dealer text (optional)").fill("   " + source + "  ");
  await button(page, "Find figures").click();
  const preview = page.getByRole("region", { name: "Suggested figures" });
  await expect(preview).toContainText("$250 processing fee");
  await button(page, "Use these figures").click();
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await button(page, "Save offer").click();
  await page.getByRole("button", { name: /Review Sunnyvale/ }).click();
  const full = dialog(page).locator(".quote-text");
  await expect(full.locator("mark")).toHaveText(["$28,000", "$250", "$250", "$1,600", "$30,100"]);
  const fee = dialog(page).getByRole("button", { name: /Show source for processing fee/ });
  await fee.click();
  await expect(fee).toHaveAttribute("aria-expanded", "true");
  const proof = page.getByRole("region", { name: "Source for processing fee" });
  await expect(proof).toContainText("$250 processing fee");
  await expect(proof).not.toContainText("deposit");
  await button(page, "Show in full text").click();
  await expect(full.locator("mark").nth(2)).toBeFocused();
  await expect(full.locator("mark").nth(2)).toBeInViewport();
  await button(page, "Back to figure").click();
  await expect(fee).toBeFocused();
  await expectAccessible(page);
  await dialog(page).getByRole("button", { name: /Show source for Written out-the-door price/ }).click();
  await expect(fee).toHaveAttribute("aria-expanded", "false");
  await expect(proof).toHaveCount(0);
  await button(page, "Show in full text").click();
  await expect(full.locator("mark").last()).toBeFocused();
  await expect(full).toContainText(source);
});

test("editing a counteroffer cannot reverse the result of a dealer reply", async ({ page }) => {
  await start(page);
  await field(page, "Dealer name").fill("Hilltop");
  await button(page, "Written quote").click();
  await field(page, "Dealer text (optional)").fill(quote);
  await useQuote(page);
  await button(page, "Save offer").click();
  const row = page.getByRole("button", { name: /Review Hilltop/ });
  await row.click();
  await button(page, "Draft message").click();
  await field(page, "Message goal").selectOption("counter");
  await field(page, "My out-the-door offer").fill("26975");
  const draft = field(page, "Your draft");
  const body = "Hello Hilltop, can you do $26,500 out the door on this exact car?";
  await draft.fill(body);
  await expect(button(page, "Copy message")).toHaveCount(0);
  await expect(button(page, "Save draft")).toHaveCount(0);
  await expect(dialog(page)).toContainText("Check the amount");
  await button(page, "Track $26,500.00").click();
  await expect(draft).toHaveValue(body);
  await expect(field(page, "My out-the-door offer")).toHaveValue("26500");
  await expectAccessible(page);
  const sent = page.getByRole("checkbox", { name: /I sent this/ });
  await sent.check();
  await draft.fill(body + " Or maybe $26,000?");
  await expect(button(page, "Record as sent")).toHaveCount(0);
  await expect(button(page, "Track $26,000.00")).toHaveCount(0);
  await expect(button(page, "Keep text without tracking a price")).toBeVisible();
  await draft.fill(body);
  await expect(sent).not.toBeChecked();
  await sent.check();
  await button(page, "Record as sent").click();
  const queue = page.getByRole("region", { name: "Follow-ups" });
  await expect(queue).toContainText("Asked for $26,500.00");
  await queue.getByRole("button", { name: /Enter reply/ }).click();
  await page.getByRole("button", { name: /New or revised quote/ }).click();
  await field(page, "Dealer text (optional)").fill(quote.replace("24,500", "24,075").replace("27,125", "26,700"));
  await button(page, "Find figures").click();
  await button(page, "Use these figures").click();
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await button(page, "Save reply").click();
  await expect(row).toContainText("26,700");
  await page.reload();
  await row.click();
  await expect(dialog(page)).toContainText("$200.00 above your offer");
  await expect(dialog(page)).not.toContainText("below your offer");
});

test("the draft action stays readable while switching between saving and recording", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await start(page);
  await button(page, "Save listing").click();
  await page.getByRole("button", { name: /Review Sunnyvale/ }).click();
  await button(page, "Request quote").click();
  const sent = page.getByRole("checkbox", { name: /I sent this message myself/ });
  const action = dialog(page).getByRole("button", { name: /^(Save draft|Record as sent)$/ });
  const draft = field(page, "Your draft");
  const body = await draft.inputValue();
  await expect(action).toHaveAccessibleName("Save draft");
  await expectAccessible(page);

  // Freeze any transition at half progress before a slow accessibility scan can miss it.
  await action.evaluate((element) => {
    element.style.transitionTimingFunction = "linear";
    new MutationObserver(() => {
      for (const change of element.getAnimations()) {
        change.pause();
        change.currentTime = Number(change.effect?.getComputedTiming().duration) / 2;
      }
    }).observe(element, { attributes: true, attributeFilter: ["class"] });
  });
  await sent.focus();
  for (const name of ["Record as sent", "Save draft"]) {
    await sent.press("Space");
    await expect(sent).toBeFocused();
    await expect(action).toHaveAccessibleName(name);
    await expect(draft).toHaveValue(body);
    await expectAccessible(page);
    await action.evaluate((element) => element.getAnimations().forEach((change) => change.finish()));
    await expectAccessible(page);
  }
  await expect(sent).not.toBeChecked();
});

test("buyers control their drafts, reminders, replies and counteroffers", async ({ page }) => {
  const transmitted: string[] = [];
  page.on("request", (r) => { if (r.method() === "POST") transmitted.push(r.postData() ?? ""); });
  await start(page);
  await button(page, "Save listing").click();
  const row = page.getByRole("button", { name: /Review Sunnyvale/ });
  const queue = page.getByRole("region", { name: "Follow-ups" });
  const sent = page.getByRole("checkbox", { name: /I sent this message myself/ });
  const draft = field(page, "Your draft");
  await row.click();
  await button(page, "Request quote").click();
  await draft.fill("My private message for Sunnyvale. Can you give me a written price?");
  await button(page, "Copy message").click();
  await expect(sent).not.toBeChecked();
  await button(page, "Save draft").click();
  await expect(queue).toContainText("Draft saved");
  await page.reload();
  await queue.getByRole("button", { name: /Resume draft/ }).click();
  await expect(draft).toHaveValue(/My private message/);
  await sent.check();
  await button(page, "Record as sent").click();
  await expect(queue).toContainText("Waiting");
  await row.click();
  const date = page.getByLabel("Follow-up date");
  await date.fill(await date.getAttribute("min") ?? "");
  await button(page, "Move reminder").click();
  await expect(queue).toContainText("Due today");
  const jump = button(page, "1 follow-up due");
  await expect(jump).toBeInViewport();
  await jump.click();
  await expect(queue.getByRole("heading", { name: "Follow-ups" })).toBeFocused();
  await expect(queue).toBeInViewport();
  await expectAccessible(page);
  await queue.getByRole("button", { name: /Enter reply/ }).click();
  await page.getByRole("button", { name: /New or revised quote/ }).click();
  await expect(field(page, "Dealer text (optional)")).toHaveValue("");
  await expect(button(page, "Save reply")).toBeDisabled();
  await field(page, "Dealer text (optional)").fill(quote);
  await useQuote(page);
  await button(page, "Save reply").click();
  await expect(row).toContainText("Reviewed");
  await expect(queue).toHaveCount(0);
  await row.click();
  await button(page, "Draft message").click();
  await field(page, "Message goal").selectOption("counter");
  await field(page, "My out-the-door offer").fill("27126");
  await expect(button(page, "Copy message")).toHaveCount(0);
  await field(page, "My out-the-door offer").fill("26,500.50");
  await expect(draft).toHaveValue(/\$26,500\.50/);
  await expect(draft).not.toHaveValue(/30,000|My private message|budget/);
  await sent.check();
  await expectAccessible(page);
  await button(page, "Record as sent").click();
  await expect(queue).toContainText("$26,500.50");
  await queue.getByRole("button", { name: /Enter reply/ }).click();
  await page.getByRole("button", { name: /New or revised quote/ }).click();
  await field(page, "Dealer text (optional)").fill(quote.replace("24,500", "24,000").replace("27,125", "26,625"));
  await button(page, "Find figures").click();
  await button(page, "Use these figures").click();
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await expect(page.getByRole("region", { name: "Changes before saving" })).toContainText("$500.00 lower");
  await field(page, "Vehicle").fill("A different vehicle");
  await button(page, "Save reply").click();
  await expect(dialog(page)).toContainText("same dealer and vehicle");
  await field(page, "Vehicle").fill("Honda Civic Sport");
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await button(page, "Save reply").click();
  await expect(row).toContainText("$26,625");
  await page.reload();
  await row.click();
  await expect(dialog(page)).toContainText("$500.00 lower");
  await expect(dialog(page)).toContainText("$124.50 above your offer");
  await expectAccessible(page);
  expect(transmitted.join(" ")).not.toMatch(/My private message|26500\.50|26,500|Sunnyvale/);
});

test.describe("live calendar", () => {
  test.use({ timezoneId: "America/New_York" });

  test("local midnight refreshes reminders across daylight saving without a page reload", async ({ page }) => {
    // 11:58pm Saturday. Sunday runs for 23 hours in New York.
    await page.clock.install({ time: new Date("2026-03-08T04:58:00Z") });
    await start(page);
    await button(page, "Save listing").click();
    const row = page.getByRole("button", { name: /Review Sunnyvale/ });
    await row.click();
    await button(page, "Request quote").click();
    await page.getByRole("checkbox", { name: /I sent this message myself/ }).check();
    const date = page.getByLabel("Follow-up date");
    await expect(date).toHaveAttribute("min", "2026-03-07");
    await date.fill("2026-03-08");
    await button(page, "Record as sent").click();
    const queue = page.getByRole("region", { name: "Follow-ups" });
    await expect(queue).toContainText("Waiting");
    // Let the toast and any pending work finish *before* advancing to midnight.
    await page.clock.fastForward(10_000);
    await expect(page.locator(".toast")).toHaveCount(0);
    await expect(queue).toContainText("Waiting");
    await page.clock.fastForward(130_000);
    await expect(queue).toContainText("Due today");
    await row.click();
    await expect(date).toHaveAttribute("min", "2026-03-08");
    await page.clock.fastForward(23 * 60 * 60 * 1000);
    await expect(date).toHaveAttribute("min", "2026-03-09");
    await page.keyboard.press("Escape");
    await expect(queue).toContainText("Overdue");
  });

  test("midnight rechecks in UTC protect open drafts before a delayed reply", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-04-09T23:58:00Z") });
    await start(page);
    await button(page, "Written quote").click();
    await field(page, "Dealer text (optional)").fill(quote);
    await useQuote(page);
    await button(page, "Save offer").click();
    await page.getByRole("button", { name: /Review Sunnyvale/ }).click();
    await button(page, "Draft message").click();
    await field(page, "Your draft").fill("Please confirm this price.");
    await expect(button(page, "Copy message")).toBeVisible();
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    const recheck = page.waitForRequest("**/api/buyer/compare", { timeout: 7_000 });
    await page.route("**/api/buyer/compare", async (route) => {
      const response = await route.fetch();
      const report = await response.json();
      report.as_of = "2026-04-10";
      report.best_ids = [];
      Object.assign(report.results[0], { valid_through: "2026-04-09", status: "expired", rank: null,
        budget_remaining: null, issues: [{ code: "expired", detail: "The written quote has expired.", request: null }] });
      await waiting;
      await route.fulfill({ response, json: report });
    });
    await page.clock.fastForward(130_000);
    await recheck;
    try {
      await expect(button(page, "Copy message")).toHaveCount(0);
      await expect(field(page, "Your draft")).toHaveValue("Please confirm this price.");
      await expect(page.locator("main")).not.toContainText("1 of 1 comparable");
    } finally { release(); }
    await expect(dialog(page)).toContainText("checks are out of date");
    await expect(field(page, "Your draft")).toHaveValue("Please confirm this price.");
    await expect(button(page, "Save draft")).toHaveCount(0);
    page.once("dialog", (d) => d.accept());
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: /Review Sunnyvale/ })).toContainText("Expired");
  });

  test("a resumed tab rechecks the order without losing numbers already typed", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-04-09T22:00:00Z") });
    await page.goto("/");
    await page.getByRole("link", { name: /Dealer visit sheet/ }).click();
    await field(page, "Buyer’s order total").fill("41214");
    await expect(page.getByText(/899\.00 above/)).toBeVisible();
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    await page.route("**/api/buyer/compare", async (route) => {
      await waiting;
      await route.continue();
    });
    await page.clock.setSystemTime(new Date("2026-04-10T12:00:00Z"));
    await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
    try {
      await expect(page.getByText("Rechecking current offers…")).toBeVisible();
      await expect(button(page, "Print sheet")).not.toBeVisible();
      await expect(page.getByText(/899\.00 above/)).not.toBeVisible();
    } finally { release(); }
    await expect(field(page, "Buyer’s order total")).toHaveValue("41214");
    await expect(page.getByText(/899\.00 above/)).toBeVisible();
    await expect(button(page, "Print sheet")).toBeVisible();
  });
});

test("private drafts survive restore and an out-of-date tab cannot record them as sent", async ({ page, context }) => {
  await start(page);
  await button(page, "Save listing").click();
  const row = page.getByRole("button", { name: /Review Sunnyvale/ });
  await row.click();
  await button(page, "Request quote").click();
  await field(page, "Your draft").fill("Any update on this Civic?");
  await button(page, "Save draft").click();
  await expect(page.getByText("Draft saved", { exact: true })).toBeVisible();
  const old = await context.newPage();
  await old.goto(page.url());
  await old.getByRole("button", { name: /Resume draft/ }).click();
  await old.getByRole("checkbox", { name: /I sent this message myself/ }).check();
  await row.click();
  await button(page, "Edit listing").click();
  await field(page, "Vehicle").fill("Honda CR-V");
  await button(page, "Save changes").click();
  await expect(row).toContainText("Honda CR-V");
  await expect(dialog(old)).toContainText("Reopen the offer");
  await expect(button(old, "Record as sent")).toHaveCount(0);
  await expect(field(old, "Your draft")).toHaveValue("Any update on this Civic?");
  await old.close();
  await button(page, "My garage").click();
  const downloading = page.waitForEvent("download");
  await button(page, "Download backup for Honda Civic Sport").click();
  const file = await (await downloading).path();
  expect(JSON.parse(await readFile(file, "utf8"))).toMatchObject({ version: 2 });
  await dialog(page).locator('input[type="file"]').setInputFiles(file);
  await button(page, "Restore a copy").click();
  await expect(page.getByText("Old draft")).toBeVisible();
  await row.click();
  await button(page, "Request quote").click();
  await expect(field(page, "Your draft")).toHaveValue(/Honda CR-V/);
  await expect(field(page, "Your draft")).not.toHaveValue(/Civic/);
  await button(page, "Offer").click();
  await dialog(page).locator("summary").filter({ hasText: "Earlier draft" }).click();
  await expect(dialog(page)).toContainText("Any update on this Civic?");
  page.once("dialog", (prompt) => void prompt.accept());
  await button(page, "Discard draft").click();
  await expect(page.getByText("Old draft")).toHaveCount(0);
});

test("quotes show verbatim restrictions despite a cash label and leave them out of the outbound draft", async ({ page }) => {
  const clauses = ["Dealer financing only.", "Buyers without a trade pay $1,500 more.", "Only valid today."];
  const dangerous = '<img src="https://invalid.example/test" alt="do not render">';
  await start(page);
  await button(page, "Written quote").click();
  await field(page, "Dealer text (optional)").fill(quote + "\n* " + clauses.join("\n* ") + "\n" + dangerous);
  await button(page, "Find figures").click();
  const preview = page.getByRole("region", { name: "Suggested figures" });
  for (const clause of clauses) await expect(preview).toContainText(clause);
  await button(page, "Use these figures").click();
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await button(page, "Check figures").click();
  for (const clause of clauses) await expect(dialog(page).locator(".issues")).toContainText(clause);
  await button(page, "Save offer").click();
  const row = page.getByRole("button", { name: /Review Sunnyvale/ });
  await expect(row).toContainText("Conditional");
  await row.click();
  await expect(dialog(page).locator(".issues blockquote")).toHaveCount(3);
  await expect(dialog(page)).toContainText("Trade-in required · Dealer financing required");
  await expect(dialog(page)).not.toContainText("$2,875");
  await expect(dialog(page).getByRole("img", { name: "do not render" })).toHaveCount(0);
  await expectAccessible(page);
  await button(page, "Draft message").click();
  await expect(field(page, "Your draft")).toHaveValue(/without a trade-in.*dealer financing/);
  await expect(field(page, "Your draft")).not.toHaveValue(/1,500|today|<img|invalid\.example|How long is/);
});

test("a cheaper conditional reply cannot claim a negotiation win", async ({ page }) => {
  await start(page);
  await button(page, "Written quote").click();
  await field(page, "Dealer text (optional)").fill(quote);
  await useQuote(page);
  await button(page, "Save offer").click();
  const row = page.getByRole("button", { name: /Review Sunnyvale/ });
  await row.click();
  await button(page, "Draft message").click();
  await field(page, "Message goal").selectOption("counter");
  await field(page, "My out-the-door offer").fill("26800");
  await page.getByRole("checkbox", { name: /I sent this/ }).check();
  await button(page, "Record as sent").click();
  await page.getByRole("button", { name: /Enter reply from/ }).click();
  await page.getByRole("button", { name: /New or revised quote/ }).click();
  await field(page, "Dealer text (optional)").fill(quote.replace("24,500", "24,000").replace("27,125", "26,625")
    .replace("No financing or trade-in required.", "Requires dealer financing."));
  await button(page, "Find figures").click();
  await button(page, "Use these figures").click();
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await button(page, "Save reply").click();
  await expect(row).toContainText("Conditional");
  await row.click();
  await expect(dialog(page)).toContainText("Resolve the quote checks before comparing");
  await expect(dialog(page)).not.toContainText("below your offer");
  await button(page, "Draft message").click();
  await expect(page.locator("option[value=counter]")).toHaveCount(0);
});

test("listing, dealer reply, review, revision, backup, deletion and restore", async ({ page }) => {
  const transmitted: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") transmitted.push(request.postData() ?? "");
  });
  await start(page);
  await page.locator("summary").filter({ hasText: "Color" }).click();
  await field(page, "Private notes").fill("Private-only note");
  await field(page, "Listing link").fill("https://listing.example.org/123");
  await button(page, "Save listing").click();
  await expect(page.getByText("Listing only")).toBeVisible();
  const row = page.getByRole("button", { name: /Review Sunnyvale/ });
  await row.click();
  await button(page, "Request quote").click();
  await expect(field(page, "Your draft")).toHaveValue(/itemized out-the-door/i);
  await button(page, "Offer").click();
  await button(page, "Add quote").click();
  await expect(button(page, "Read with OpenAI")).toHaveCount(0);
  await field(page, "Dealer text (optional)").fill(quote);
  await useQuote(page);
  await expectAccessible(page);
  await button(page, "Save changes").click();
  await expect(row).toContainText("Reviewed");
  await page.reload();
  await expect(row).toContainText("$27,125");
  await row.click();
  await expect(dialog(page)).toContainText("Private-only note");
  await expect(dialog(page)).toContainText("$2,875");
  await button(page, "Edit offer").click();
  await field(page, "Written out-the-door total").fill("27000");
  await expect(page.getByRole("checkbox", { name: /I reviewed/ })).not.toBeChecked();
  await button(page, "Check figures").click();
  await expect(dialog(page)).toContainText("$125.00 difference");
  await button(page, "Save changes").click();
  await expect(row).toContainText("Check figures");
  await row.click();
  await expect(dialog(page)).toContainText("Previous quotes");
  const history = dialog(page).locator("section").filter({ has: page.getByRole("heading", { name: "Previous quotes" }) });
  await expect(history.locator("summary")).toContainText("$27,125");
  await button(page, "Close").click();
  const url = page.url();
  await button(page, "My garage").click();
  const downloading = page.waitForEvent("download");
  await button(page, "Download backup for Honda Civic Sport").click();
  const file = await (await downloading).path();
  await button(page, "Edit Honda Civic Sport").click();
  await button(page, "Delete purchase").click();
  await button(page, "Delete purchase").click();
  await expect(page.getByRole("heading", { name: "Hyundai Tucson Hybrid" })).toBeVisible();
  await button(page, "My garage").click();
  await dialog(page).locator('input[type="file"]').setInputFiles(file);
  await button(page, "Restore a copy").click();
  await expect(row).toContainText("$27,000");
  await expect(page).not.toHaveURL(url);
  expect(transmitted.join("\n")).not.toMatch(/Private-only note|listing\.example|Sunnyvale|openai/i);
});

test("a worksheet stored as separate columns links each price to its printed row", async ({ page, context }) => {
  const source = await context.newPage();
  await source.setContent(
    '<style>body{font:16px Arial;margin:50px}p{margin:12px 0}</style>' +
    '<h1>Worksheet for a 2026 Civic Sport</h1><div style="display:grid;grid-template-columns:3fr 1fr">' +
    '<div><p>Selling price</p><p>Documentation fee</p><p>Tax, title and registration</p><p>Cash out the door</p></div>' +
    '<div style="text-align:right"><p>$24,500</p><p>$225</p><p>$2,400</p><p>$27,125</p></div></div>' +
    'No required add-ons. No financing or trade-in required.',
  );
  const pdf = await source.pdf({ format: "Letter" });
  await source.close();
  await start(page);
  await button(page, "Written quote").click();
  await dialog(page).locator('input[accept*=".pdf"]').setInputFiles({
    name: "dealer-worksheet.pdf", mimeType: "application/pdf", buffer: pdf,
  });
  await expect(field(page, "Dealer text (optional)")).toHaveValue(/Selling price \$24,500[\s\S]*Cash out the door \$27,125/);
  await expect(dialog(page)).toContainText("Matched 4 price rows");
  await useQuote(page);
  await expect(field(page, "Written out-the-door total")).toHaveValue("27125");
});

test("extracts selectable text from a PDF locally, with no silent model requests", async ({ page, context }) => {
  const source = await context.newPage();
  await source.setContent('<pre>' + quote + '</pre>');
  const pdf = await source.pdf();
  await source.close();
  const reads: string[] = [];
  page.on("request", (req) => {
    if (req.url().endsWith("/buyer/read")) reads.push(req.postDataJSON().mode);
  });
  await start(page);
  await button(page, "Written quote").click();
  await dialog(page).locator('input[accept*=".pdf"]').setInputFiles({ name: "dealer.pdf", mimeType: "application/pdf", buffer: pdf });
  await expect(field(page, "Dealer text (optional)")).toHaveValue(/OTD is \$27,125/, { timeout: 15_000 });
  expect(reads).toEqual([]);
  await useQuote(page);
  expect(reads).toEqual(["local"]);
});

test("redacts selected details on this device before reading, consent or storage", async ({ page }) => {
  const posts: string[] = [];
  await page.route("**/api/capabilities", route => route.fulfill({ json: { demo_mode: "sample", ai_available: true } }));
  await page.route("**/api/buyer/read", route => route.request().postDataJSON().mode === "local"
    ? route.continue() : route.abort());
  page.on("request", (request) => {
    if (request.method() === "POST") posts.push(request.postData() ?? "");
  });
  await start(page);
  await button(page, "Written quote").click();
  const text = field(page, "Dealer text (optional)");
  const raw = "For me@example.test. Phone (212) 555-0123.\nFrom sales@example.test.\n" + quote;
  await text.fill(raw);
  const baseline = posts.length;
  await button(page, "Read with OpenAI").click();
  await expect(button(page, "Send text to OpenAI")).toBeVisible();
  const privacy = dialog(page).getByRole("region", { name: "Personal details" });
  await privacy.locator("summary").click();
  await expect(privacy.getByRole("checkbox")).toHaveCount(3);
  await privacy.getByRole("checkbox").last().uncheck();
  await expect(text).toHaveValue(raw);
  await expectAccessible(page);
  await button(page, "Remove 2 selected").click();
  await expect(text).toHaveValue("For [email removed]. Phone [phone removed].\nFrom sales@example.test.\n" + quote);
  await expect(button(page, "Send text to OpenAI")).toHaveCount(0);
  expect(posts).toHaveLength(baseline);
  await useQuote(page);
  await button(page, "Save offer").click();
  await expect(page.getByText("1 of 1 comparable")).toBeVisible();
  await page.reload();
  await expect(page.getByText("1 of 1 comparable")).toBeVisible();
  const dl = page.waitForEvent("download");
  await button(page, "My garage").click();
  await button(page, "Download backup for Honda Civic Sport").click();
  const file = await readFile(await (await dl).path(), "utf8");
  expect(file).toContain("sales@example.test");
  expect(posts.join("\n")).toContain("sales@example.test");
  expect([file, ...posts].join("\n")).not.toMatch(/me@example|555-0123|openai/i);
});

test("clears dealer text from earlier copies while leaving the numbers and current evidence intact", async ({ page }) => {
  await start(page);
  await button(page, "Written quote").click();
  await field(page, "Dealer text (optional)").fill(quote + "\nFirst private line.");
  await useQuote(page);
  await button(page, "Save offer").click();
  const review = page.getByRole("button", { name: /Review Sunnyvale/ });
  await review.click();
  await button(page, "Edit offer").click();
  await field(page, "Dealer text (optional)").fill(quote + "\nRevised copy.");
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  const erase = page.getByRole("checkbox", { name: "Clear text from earlier quotes on save" });
  await expect(erase).not.toBeChecked();
  await erase.check();
  await button(page, "Save changes").click();
  await review.click();
  await expect(dialog(page)).not.toContainText("First private line.");
  await expect(dialog(page)).toContainText("Revised copy.");
  await button(page, "Edit offer").click();
  await field(page, "Dealer text (optional)").fill(quote + "\nCurrent copy.");
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await expect(erase).not.toBeChecked();
  await button(page, "Save changes").click();
  await review.click();
  const clear = button(page, "Clear earlier dealer text");
  page.once("dialog", confirm => confirm.dismiss());
  await clear.click();
  await expect(dialog(page)).toContainText("Revised copy.");
  page.once("dialog", confirm => confirm.accept());
  await clear.click();
  await expect(dialog(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("1 of 1 comparable")).toBeVisible();
  await review.click();
  await expect(clear).toHaveCount(0);
  await expect(dialog(page)).toContainText("Current copy.");
  await expect(dialog(page)).not.toContainText("Revised copy.");
  await expectAccessible(page);
  await page.keyboard.press("Escape");
  const dl = page.waitForEvent("download");
  await button(page, "My garage").click();
  await button(page, "Download backup for Honda Civic Sport").click();
  const file = await readFile(await (await dl).path(), "utf8");
  expect(file).not.toMatch(/First private line|Revised copy/);
  expect(file).toContain("Current copy.");
  expect(JSON.parse(file).plan.listings[0].history).toMatchObject([
    { quote: { source: "", claimed_otd: "27125" } }, { quote: { source: "", claimed_otd: "27125" } },
  ]);
});

test("makes AI an explicit, cancellable choice and preserves the worksheet on validation failure", async ({ page }) => {
  // Never use an external service. Both the capability and the failure are synthetic.
  await page.route("**/api/capabilities", (route) => route.fulfill({
    json: { demo_mode: "sample", ai_available: true },
  }));
  const calls: string[] = [];
  await page.route("**/api/buyer/read", (route) => {
    calls.push(route.request().postDataJSON().mode);
    return route.fulfill({ status: 502, json: { detail: { message: "Unable to verify evidence" } } });
  });
  await start(page);
  await button(page, "Written quote").click();
  await field(page, "Dealer text (optional)").fill(quote);
  await field(page, "Selling price").fill("24500");
  await button(page, "Read with OpenAI").click();
  await expect(dialog(page)).toContainText("paid API account");
  await dialog(page).locator(".quote-source").getByRole("button", { name: "Cancel" }).click();
  expect(calls).toEqual([]);
  await button(page, "Read with OpenAI").click();
  await button(page, "Send text to OpenAI").click();
  await expect(page.getByRole("alert")).toContainText("Unable to verify evidence");
  await expect(field(page, "Selling price")).toHaveValue("24500");
  expect(calls).toEqual(["openai"]);
});

test("a finance-only discount shows how much it costs to keep the loan or settle it early", async ({ page }) => {
  const checks: string[] = [];
  page.on("request", (r) => { if (r.url().endsWith("/buyer/finance/discount")) checks.push(r.postData() ?? ""); });
  await page.goto("/financing");
  await page.getByRole("link", { name: "Check a dealer discount" }).click();
  await expect(page.getByRole("heading", { name: "Cash or dealer financing?" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Cash costs $3,269.40 less" })).toBeVisible();
  await expect(page.locator(".discount-plot")).toContainText("month 14");
  await expect(page.getByRole("slider")).toHaveCount(0);
  await expectAccessible(page);
  const early = page.getByRole("checkbox", { name: /I confirmed the payoff terms/ });
  await early.check();
  await expect(page.getByRole("slider")).toHaveCount(0);
  await field(page, "Flat early payoff fee").fill("100");
  await page.getByRole("spinbutton", { name: "Required payments" }).fill("6");
  const slider = page.getByRole("slider", { name: "Pay off after payment" });
  await expect(slider).toHaveAttribute("min", "6");
  await slider.press("Home");
  const payoff = page.getByRole("region", { name: "Early payoff" });
  await expect(payoff).toContainText("$31,044.52");
  await expect(payoff).toContainText("$955.48 less than cash");
  await expect(payoff).toContainText("month 12");
  const print = await printedText(page, 1);
  expect(print).toContain("Practice figures");
  expect(print).toContain("7.25% APR");
  expect(print).toContain("$31,044.52");
  expect(print).toContain("6 of 60");
  expect(print).toContain("$100.00");
  expect(print).not.toContain("Copy dealer questions");
  const before = checks.length;
  await slider.press("End");
  await expect(payoff).toContainText("$35,269.40");
  await expect(payoff).toContainText("$3,269.40 more than cash");
  expect(checks).toHaveLength(before);
  await expectAccessible(page);
  await early.uncheck();
  await expect(slider).toHaveCount(0);
  await early.check();
  await expect(slider).toHaveCount(1);
  await field(page, "Dealer APR (%)").fill("0");
  await expect(early).not.toBeChecked();
  await expect(slider).toHaveCount(0);
  await early.check();
  await expect(field(page, "Flat early payoff fee")).toHaveValue("");
  await expect(page.getByRole("spinbutton", { name: "Required payments" })).toHaveValue("");
  await early.uncheck();
  await expect(page.getByRole("heading", { name: "Financing costs $2,000.00 less" })).toBeVisible();
  await field(page, "Cash total").fill("30000");
  await expect(page.getByRole("heading", { name: "Both cost the same" })).toBeVisible();
  await field(page, "Cash down").fill("30000");
  await expect(page.getByText(/leave a positive loan/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Both cost the same" })).toHaveCount(0);
  expect(checks.join(" ")).not.toMatch(/dealer_name|Baytown|Katy|Houston|Hyundai|budget/);
});

test("a reviewed financing price is a separate scenario and never becomes a cash recommendation", async ({ page }) => {
  await start(page);
  await button(page, "Written quote").click();
  await field(page, "Dealer text (optional)").fill(quote.replace("No financing or trade-in required.", "Dealer financing only."));
  await button(page, "Find figures").click();
  await button(page, "Use these figures").click();
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await button(page, "Save offer").click();
  const row = page.getByRole("button", { name: /Review Sunnyvale/ });
  await expect(row).toContainText("Conditional");
  await row.click();
  await page.getByRole("link", { name: "Check the financing discount" }).click();
  await expect(page.getByText("Sunnyvale Honda", { exact: true })).toBeVisible();
  await expect(page.getByText("$27,125.00", { exact: true })).toBeVisible();
  await expect(field(page, "Cash total")).toHaveValue("");
  await expect(field(page, "Dealer APR (%)")).toHaveValue("");
  await field(page, "Cash total").fill("28125");
  await field(page, "Dealer APR (%)").fill("0");
  await expect(page.getByRole("heading", { name: "Financing costs $1,000.00 less" })).toBeVisible();
  const print = await printedText(page);
  expect(print).toContain("Sunnyvale Honda");
  expect(print).toContain("Honda Civic Sport");
  expect(print).toContain("Requires dealer financing");
  expect(print).not.toMatch(/30,000|Practice figures|Selling price/);
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await expect(row).toContainText("Conditional");
  await expect(page.getByText("0 of 1 comparable")).toBeVisible();
  await expect(page.getByText(/best price/i)).toHaveCount(0);
});

test("a monthly limit covers the last payment, shows eligible quotes and transfers the price", async ({ page }) => {
  const inputs: unknown[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/buyer/finance/limit")) inputs.push(request.postDataJSON());
  });
  await page.goto("/financing");
  await button(page, "Find my price limit").click();
  await field(page, "Monthly payment limit").fill("500");
  await field(page, "Cash down").fill("3000");
  await expect(page.getByRole("heading", { name: "$28,554.36" })).toBeVisible();
  await expect(page.locator(".loan-output")).toContainText("$4,445.64");
  await expect(page.locator(".terms-comparison")).toContainText("$36,671.31");
  expect(inputs.at(-1)).toEqual({ monthly: "500", down: "3000", months: 60, apr: "6.5", trade_value: "0", trade_payoff: "0" });
  const offers = page.getByRole("region", { name: "Reviewed quotes against the limit" });
  await expect(offers).toContainText("Baytown Hyundai");
  await expect(offers).toContainText("$11,760.64 over");
  await expect(offers).not.toContainText("Katy Hyundai");
  await expectAccessible(page);
  await field(page, "Trade loan payoff").fill("30000");
  await expect(page.locator(".loan-output")).toContainText("No room for a vehicle");
  await expect(button(page, "Use in payment estimate")).toHaveCount(0);
  await field(page, "Trade loan payoff").fill("");
  await field(page, "APR (%)").fill("6");
  await field(page, "Cash down").fill("");
  await field(page, "Monthly payment limit").fill("579.98");
  await expect(page.getByRole("heading", { name: "$29,999.78" })).toBeVisible();
  await button(page, "Use in payment estimate").click();
  await expect(field(page, "Out-the-door price")).toHaveValue("29999.78");
  await expect(page.getByRole("heading", { name: /579\.98/ })).toBeVisible();
  await page.getByText("Payment schedule", { exact: true }).click();
  const schedule = page.getByRole("region", { name: "Amortization schedule" });
  await expect(schedule.getByRole("row").last()).toContainText("$579.98");
  await field(page, "Out-the-door price").fill("30000");
  await expect(page.locator(".loan-figures")).toContainText("Final payment");
  await expect(page.locator(".loan-figures")).toContainText("$580.27");
  await button(page, "Find my price limit").click();
  await offers.getByRole("button", { name: /Houston Hyundai/ }).click();
  await page.getByRole("link", { name: "Estimate payments for this quote" }).click();
  await expect(field(page, "Start with a price")).toHaveValue("houston-white");
  await expect(field(page, "APR (%)")).toHaveValue("6");
  await expect(page.locator(".loan-figures")).toContainText("$41,780");
  await page.goto("/financing?plan=sample&offer=katy-blue");
  await expect(page.getByText(/quote is unavailable for financing/)).toBeVisible();
  await expect(field(page, "Out-the-door price")).toHaveValue("");
  await expect(page.locator(".loan-figures")).toHaveCount(0);
});

test("a buyer can choose a new garage budget without losing the previous scenario", async ({ page }) => {
  await start(page);
  await button(page, "Save listing").click();
  await page.getByRole("link", { name: "Financing", exact: true }).click();
  await button(page, "Find my price limit").click();
  await field(page, "Monthly payment limit").fill("500");
  await field(page, "APR (%)").fill("0");
  await field(page, "Trade-in value").fill("4000");
  await field(page, "Trade loan payoff").fill("7000");
  await expect(page.getByRole("heading", { name: "$27,000.00" })).toBeVisible();
  await button(page, "Set purchase budget").click();
  await expect(field(page, "Out-the-door budget (optional)")).toHaveValue("27000.00");
  await button(page, "Close").click();
  await button(page, "Set purchase budget").click();
  await button(page, "Save changes").click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "$27,000.00" })).toBeVisible();
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await expect(page.getByText("$27,000 budget")).toBeVisible();
  await page.reload();
  await expect(page.getByText("$27,000 budget")).toBeVisible();
});

test("uses only comparable quotes for financing and handles payments, payoff and invalid input", async ({ page }) => {
  await page.goto("/financing");
  await expect(page.getByRole("heading", { name: /788\.81/ })).toBeVisible();
  await expect(field(page, "Start with a price")).not.toContainText("Katy Hyundai");
  await expectAccessible(page);
  await field(page, "Start with a price").selectOption("");
  await field(page, "Out-the-door price").fill("24000");
  await field(page, "APR (%)").fill("0");
  await field(page, "Cash down").fill("1000");
  await field(page, "Trade-in value").fill("5000");
  await field(page, "Trade loan payoff").fill("6000");
  await expect(page.getByRole("heading", { name: /400\.00/ })).toBeVisible();
  await field(page, "Extra principal per month").fill("100");
  await expect(page.getByRole("heading", { name: /500\.00/ })).toBeVisible();
  await expect(page.getByText(/saves.*12 months/)).toBeVisible();
  await page.getByText("Payment schedule", { exact: true }).click();
  const exporting = page.waitForEvent("download");
  await button(page, "Download CSV").click();
  const csv = await readFile(await (await exporting).path(), "utf8");
  expect(csv.trim().split("\r\n")).toHaveLength(49);
  expect(csv.trim().split("\r\n").at(-1)).toMatch(/^"48".*"0\.00"$/);
  await field(page, "Cash down").fill("26000");
  await expect(page.getByRole("alert")).toContainText("exceed");
  await expect(page.getByRole("heading", { name: /500\.00/ })).toHaveCount(0);
  await button(page, "Reset").click();
  await expect(page.getByRole("heading", { name: /788\.81/ })).toBeVisible();
});

test("changing trade allowances can flip cash paid without changing the price plus interest leader", async ({ page }) => {
  await page.goto("/financing");
  await page.getByRole("combobox", { name: "Start with a price" }).selectOption("");
  await field(page, "Cash down").fill("0");
  await field(page, "APR (%)").fill("6");
  await field(page, "Trade loan payoff").fill("6000");
  await button(page, "60").click();
  for (const [name, price, allowance] of [["Lake", "30000", "10000"], ["Ridge", "31000", "13000"]]) {
    await field(page, "Out-the-door price").fill(price);
    await field(page, "Trade-in value").fill(allowance);
    await field(page, "Option name").fill(name);
    await button(page, "Add option").click();
    await expect(page.getByRole("article", { name })).toBeVisible();
  }
  const saved = page.getByRole("region", { name: "Saved financing options" });
  await expect(saved).toContainText("Trade figures differ");
  await expect(saved).not.toContainText("Lowest cost");
  const lake = saved.getByRole("article", { name: "Lake" });
  const ridge = saved.getByRole("article", { name: "Ridge" });
  await expect(lake).toContainText("$2,319.94 more cash");
  await expect(ridge).toContainText("$680.06 more in price + interest");
  await expect(lake).toContainText("$30,159.17");
  await expect(ridge).toContainText("$27,839.23");
  await expectAccessible(page);
  await button(page, "Remove Lake").click();
  await button(page, "Remove option").click();
  await expect(lake).toHaveCount(0);
  await expect(saved).not.toContainText("Trade figures differ");
});

test("compares saved financing choices and reopens the original numbers after a reload", async ({ page }) => {
  const data: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") data.push(request.postData() ?? "");
  });
  await start(page);
  await button(page, "Save listing").click();
  await expect(page.getByText("Listing only")).toBeVisible();
  await page.getByRole("link", { name: "Financing" }).click();
  await field(page, "Out-the-door price").fill("32000");
  await field(page, "Cash down").fill("2000");
  await field(page, "APR (%)").fill("0");
  await button(page, "48").click();
  await expect(page.getByRole("heading", { name: /625\.00/ })).toBeVisible();
  await field(page, "Option name").fill("Dealer promo");
  await button(page, "Save option").click();
  const promo = page.getByRole("article", { name: "Dealer promo" });
  await expect(promo).toContainText("$32,000.00");
  await expect(field(page, "Cash down")).toHaveValue("2000");
  await field(page, "Out-the-door price").fill("30000");
  await field(page, "APR (%)").fill("7.25");
  await button(page, "72").click();
  await field(page, "Option name").fill("My credit union");
  await button(page, "Save option").click();
  const bank = page.getByRole("article", { name: "My credit union" });
  await expect(bank).toContainText("more");
  await expect(promo).toContainText("Lowest cost");
  await page.reload();
  await expect(bank).toContainText("7.25% APR");
  await expectAccessible(page);
  await button(page, "Use Dealer promo").click();
  await expect(page.getByRole("heading", { name: /625\.00/ })).toBeVisible();
  await expect(field(page, "Out-the-door price")).toHaveValue("32000");
  await button(page, "Remove Dealer promo").click();
  await button(page, "Keep option").click();
  await button(page, "Remove Dealer promo").click();
  await button(page, "Remove option").click();
  await expect(promo).toHaveCount(0);
  await expect(bank).toBeVisible();
  await page.reload();
  await expect(bank).toBeVisible();
  await expect(promo).toHaveCount(0);
  expect(data.join("\n")).not.toMatch(/My credit union|Dealer promo|Sunnyvale/i);
});

test("oversized pasted text cannot silently drop the last conditions of a quote", async ({ page }) => {
  const reads: string[] = [];
  page.on("request", (req) => {
    if (req.url().endsWith("/buyer/read")) reads.push(req.url());
  });
  await start(page);
  await button(page, "Written quote").click();
  const source = field(page, "Dealer text (optional)");
  await source.fill("First quote");
  await source.fill(quote + "\n" + "z".repeat(20000) + "\nRequires dealer financing.");
  await expect(page.getByRole("alert")).toContainText("20,000");
  await expect(source).toHaveValue("First quote");
  await expect(button(page, "Find figures")).toBeDisabled();
  await source.fill(quote);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(reads).toEqual([]);
  await useQuote(page);
});


test("a visit sheet catches last-minute changes and keeps the buyer's ceiling private", async ({ page }) => {
  const writes: string[] = [];
  page.on("request", (req) => { if (req.method() === "POST") writes.push(req.postData() ?? ""); });
  await start(page);
  await field(page, "VIN or stock number (optional)").fill("SS-345");
  await page.locator("summary").filter({ hasText: "Color" }).click();
  await field(page, "Private notes").fill("Do not share my ceiling");
  await button(page, "Written quote").click();
  await field(page, "Dealer text (optional)").fill("Confidential email.\n" + quote);
  await useQuote(page);
  await button(page, "Save offer").click();
  await page.getByRole("link", { name: /Dealer visit sheet/ }).click();
  await expect(page.getByRole("heading", { name: "Dealer visit" })).toBeVisible();
  const visitUrl = page.url();
  await page.reload();
  const content = page.locator("main");
  await expect(content).toContainText("SS-345");
  await expect(content).not.toContainText("30,000");
  await expect(content).not.toContainText("Confidential email");
  await expect(content).not.toContainText("Do not share");
  await expect(content).not.toContainText("2,875");
  await field(page, "VIN or stock number on order").fill("OTHER-123");
  await expect(content).toContainText("Vehicle ID differs");
  await field(page, "Buyer’s order total").fill("27125.01");
  await expect(content).toContainText("$0.01 above the quote");
  await field(page, "Buyer’s order total").fill("27125");
  await expect(content).toContainText("Totals match");
  await expect(content).toContainText("Vehicle ID differs");
  await field(page, "VIN or stock number on order").fill("ss-345");
  await expect(content).toContainText("Vehicle ID matches");
  await page.getByRole("checkbox", { name: /Selling price/ }).check();
  await expect(content).toContainText("1 of 3 checked");
  await expectAccessible(page);
  await page.emulateMedia({ media: "print" });
  await expect(content).toContainText("Sunnyvale Honda");
  await expect(field(page, "Buyer’s order total")).not.toBeVisible();
  await page.emulateMedia({ media: null });
  const pdf = await printedText(page);
  expect(pdf).toContain("Sunnyvale Honda");
  expect(pdf).toContain("$27,125.00");
  expect(pdf).not.toMatch(/Do not share|Confidential email|30,000|Buyer’s order total/);
  expect(writes.join("\n")).not.toMatch(/OTHER-123|27125\.01|Do not share/);
  await page.goto(visitUrl.replace(/offer=[^&]+/, "offer=unknown"));
  await expect(page.getByText("No current visit sheet")).toBeVisible();
  await expect(content).not.toContainText("SS-345");
});

test("checks the vehicle in a written quote and highlights a one-character switch at signing", async ({ page }) => {
  await start(page);
  const label = "VIN or stock number (optional)";
  await field(page, "Vehicle").fill("2026 Honda Accord");
  await field(page, label).fill("1HGCM82633A004352");
  await expect(dialog(page)).toContainText(/model year.*2026/);
  await field(page, "Vehicle").fill("2003 Honda Accord");
  await field(page, label).fill("1HGCM82633A004353");
  await expect(dialog(page)).toContainText("check digit");
  await field(page, label).fill("Stock #NY-024");
  await button(page, "Written quote").click();
  await field(page, "Dealer text (optional)").fill("VIN: 1HG CM8263 3A004352. Stock: #NY-024.\n" + quote);
  await button(page, "Find figures").click();
  const preview = page.getByRole("region", { name: "Suggested figures" });
  await expect(preview).toContainText("1HGCM82633A004352");
  await expect(preview).toContainText("NY-024");
  await expect(preview).not.toContainText("differs from your listing");
  await button(page, "Use these figures").click();
  await expect(field(page, label)).toHaveValue("Stock #NY-024");
  await field(page, label).fill("1HGCM82633A004353");
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await button(page, "Check figures").click();
  await expect(dialog(page)).toContainText("different VIN");
  await expect(dialog(page).getByRole("blockquote").first()).toContainText("VIN: 1HG CM8263 3A004352");
  await expectAccessible(page);
  await field(page, label).fill("1HGCM82633A004352");
  await expect(page.getByRole("checkbox", { name: /I reviewed/ })).not.toBeChecked();
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await button(page, "Save offer").click();
  await page.getByRole("link", { name: /Dealer visit sheet/ }).click();
  const id = field(page, "VIN or stock number on order");
  await id.fill("VIN: 1HG CM8263 3A004353");
  const mismatch = page.getByRole("group", { name: "Vehicle ID comparison" });
  await expect(mismatch).toContainText("Position 17");
  await expect(mismatch.locator("mark")).toHaveText(["2", "3"]);
  await expectAccessible(page);
  const pdf = await printedText(page, 1);
  expect(pdf).toContain("1HGCM82633A004352");
  expect(pdf).not.toMatch(/1HGCM82633A004353|Position 17|check digit/);
  await id.fill("VIN # 1HG CM8263 3A004352");
  await expect(page.getByText("Vehicle ID matches.")).toBeVisible();
  await expect(mismatch).toHaveCount(0);
});

test("a lower selling price can hide a new product even when the order matches", async ({ page }) => {
  const writes: string[] = [];
  page.on("request", req => { if (req.method() === "POST") writes.push(req.postData() ?? ""); });
  await page.goto("/");
  await page.getByRole("link", { name: /Dealer visit sheet/ }).click();
  await field(page, "Buyer’s order total").fill("40315");
  await expect(page.getByText(/Totals match/)).toBeVisible();
  await button(page, "Change Selling price on order").click();
  await field(page, "Selling price on order").fill("37450");
  await page.getByRole("checkbox", { name: /Documentation fee/ }).check();
  await page.getByRole("checkbox", { name: /Tax, title/ }).check();
  await expect(page.getByText(/unexplained/i)).toContainText("$500.00");
  await button(page, "Add order item").click();
  await field(page, "New item 1 name").fill("Seat coating");
  await expect(page.getByText(/unexplained/i)).toHaveCount(0);
  await field(page, "New item 1 amount").fill("500");
  await expect(page.getByText("Same total, different charges")).toBeVisible();
  await expect(page.getByText(/Totals match/)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Order breakdown" })).toContainText("Seat coating");
  await page.getByText("Questions for the dealer").click();
  const questions = page.getByRole("region", { name: "Order breakdown" }).locator("blockquote");
  await expect(questions).toContainText("Seat coating");
  await expect(questions).not.toContainText("42,000");
  await expectAccessible(page);
  const print = await printedText(page);
  expect(print).toMatch(/written cash total/i);
  expect(print).toContain("37,950.00");
  expect(print).not.toMatch(/Seat coating|37,450|Questions for the dealer|unexplained|500\.00/);
  await field(page, "New item 1 amount").fill("499.99");
  await expect(page.getByText(/unexplained/i)).toContainText("$0.01");
  await field(page, "New item 1 amount").fill("500.01");
  await expect(page.getByText(/higher than the order total/)).toContainText("$0.01");
  await button(page, "Remove new item 1").click();
  await expect(page.getByText(/unexplained/i)).toContainText("$500.00");
  expect(writes.join("")).not.toMatch(/Seat coating|37450/);
  await page.reload();
  await expect(field(page, "Buyer’s order total")).toHaveValue("");
  await expect(page.getByText("0 of 3 checked")).toBeVisible();
});

test("a required product after a balanced cash total stays visible until the dealer clarifies", async ({ page }) => {
  await start(page);
  await button(page, "Written quote").click();
  const text = field(page, "Dealer text (optional)");
  await text.fill(quote);
  await useQuote(page);
  await text.fill(quote + "\nGPS $899 (required).");
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await button(page, "Check figures").click();
  await expect(dialog(page)).toContainText("$899.00");
  await expect(dialog(page).getByRole("blockquote")).toContainText("GPS $899 (required).");
  await button(page, "Save offer").click();
  await expect(page.getByText("1 of 1 comparable")).toHaveCount(0);
  const review = page.getByRole("button", { name: /Review Sunnyvale/ });
  await review.click();
  await expect(dialog(page)).toContainText("GPS $899 (required).");
  await expect(dialog(page)).toContainText("$899.00");
  await expect(dialog(page)).not.toContainText("Dealer visit sheet");
  await expectAccessible(page);
  await button(page, "Enter revised quote").click();
  await text.fill(quote.replace("No required add-ons.", "GPS $899 (required).").replace("27,125", "28,024"));
  await button(page, "Find figures").click();
  const preview = page.getByRole("region", { name: "Suggested figures" });
  await expect(preview).toContainText("GPS · Required add-on");
  await expect(preview).toContainText("GPS $899 (required)");
  await button(page, "Use these figures").click();
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await button(page, "Save revision").click();
  await expect(page.getByText("1 of 1 comparable")).toBeVisible();
  await review.click();
  await expect(dialog(page)).toContainText("$899.00 higher");
  await expect(dialog(page)).toContainText("Dealer visit sheet");
});

test("a lower revised price cannot hide new conditions or inherit the first review", async ({ page }) => {
  await start(page);
  await button(page, "Written quote").click();
  await field(page, "Dealer text (optional)").fill(quote);
  await useQuote(page);
  await button(page, "Save offer").click();
  const offer = page.getByRole("button", { name: /Review Sunnyvale/ });
  await offer.click();
  await button(page, "Enter revised quote").click();
  await expect(field(page, "Dealer text (optional)")).toHaveValue("");
  await expect(field(page, "Selling price")).toHaveValue("");
  await expect(field(page, "Dealer name")).toHaveValue("Sunnyvale Honda");
  await expect(button(page, "Save revision")).toBeDisabled();
  const revised = quote.replace("24,500", "23,500").replace("27,125", "26,125")
    .replace("No financing or trade-in required.", "Requires dealer financing.");
  await field(page, "Dealer text (optional)").fill(revised);
  await button(page, "Find figures").click();
  await button(page, "Use these figures").click();
  const confirmation = page.getByRole("checkbox", { name: /I reviewed/ });
  await expect(confirmation).not.toBeChecked();
  await confirmation.check();
  await button(page, "Save revision").click();
  await expect(offer).toContainText("Conditional");
  await page.reload();
  await offer.click();
  await expect(dialog(page)).toContainText("Since the previous quote");
  await expect(dialog(page)).toContainText("$1,000.00 lower");
  await expect(dialog(page)).toContainText("Dealer financing required");
  await expect(dialog(page).getByRole("link", { name: "Dealer visit sheet" })).toHaveCount(0);
  await dialog(page).locator("summary").filter({ hasText: "27,125" }).click();
  await expect(dialog(page)).toContainText("No financing or trade-in required.");
  await expectAccessible(page);
});

test("one damaged purchase leaves the garage usable and intact quotes can be recovered privately", async ({ page }) => {
  await start(page);
  await button(page, "Written quote").click();
  await field(page, "Dealer text (optional)").fill(quote);
  await useQuote(page);
  await button(page, "Save offer").click();
  await expect(page.getByText("1 of 1 comparable")).toBeVisible();
  const original = page.url();
  const id = new URL(original).searchParams.get("plan")!;
  const contacts: string[] = [];
  page.on("request", req => { if (req.postData()) contacts.push(req.postData()!); });
  await page.evaluate((id) => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open("out-the-door");
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction("purchases", "readwrite");
      const store = tx.objectStore("purchases");
      const get = store.get(id);
      get.onsuccess = () => {
        const intact = get.result.listings[0];
        store.put({ ...get.result, id: crypto.randomUUID(), name: "Should not render",
          listings: [intact, { ...intact, notes: "private corrupted data", url: "javascript:alert(1)" }] });
      };
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
    };
    request.onerror = () => reject(request.error);
  }), id);
  await page.reload();
  await expect(page.getByText("1 of 1 comparable")).toBeVisible();
  await expect(page.getByText(/1 purchase needs recovery/)).toBeVisible();
  await button(page, "My garage").click();
  await button(page, "Review recovery options").click();
  await expect(dialog(page)).toContainText("1 intact offer");
  await expect(dialog(page)).not.toContainText("Should not render");
  await expectAccessible(page);
  const download = page.waitForEvent("download");
  await button(page, "Save recovery file").click();
  const raw = await readFile(await (await download).path(), "utf8");
  expect(raw).toContain("private corrupted data");
  expect(raw).not.toContain(id);
  await button(page, "Recover a copy").click();
  await expect(page.getByRole("heading", { name: "Recovered purchase" })).toBeVisible();
  await expect(page.getByText("0 of 1 comparable")).toBeVisible();
  await expect(page.getByRole("button", { name: /Review Sunnyvale/ })).toBeVisible();
  expect(contacts.join(" ")).not.toMatch(/private corrupted|Should not render|javascript:/);
  await page.goto(original);
  await expect(page.getByText("1 of 1 comparable")).toBeVisible();
  await expect(page.getByText(/1 purchase needs recovery/)).toBeVisible();
});

test("two tabs show current data and a stale edit can be rescued without overwriting", async ({ page, context }) => {
  await start(page);
  await button(page, "Save listing").click();
  const row = (tab: Page) => tab.getByRole("button", { name: /Review Sunnyvale/ });
  await expect(row(page)).toContainText("23,999");
  const other = await context.newPage();
  await other.goto(page.url());
  await row(other).click();

  // The read-only view must follow this edit and keep the right identity.
  await row(page).click();
  await button(page, "Edit listing").click();
  await field(page, "Listed price (optional)").fill("22100");
  await button(page, "Save changes").click();
  await expect(row(page)).toContainText("22,100");
  await expect(dialog(other)).toContainText("22,100");

  // Both editors start from the same version. Keep both people's work.
  await button(other, "Edit listing").click();
  await field(other, "Listed price (optional)").fill("20200");
  await row(page).click();
  await button(page, "Edit listing").click();
  await field(page, "Listed price (optional)").fill("21100");
  await button(page, "Save changes").click();
  await expect(row(page)).toContainText("21,100");
  await button(other, "Save changes").click();
  await expect(other.getByRole("alert")).toContainText("newer version");
  await expect(field(other, "Listed price (optional)")).toHaveValue("20200");
  const saving = other.waitForEvent("download");
  await button(other, "Download unsaved copy").click();
  const file = await (await saving).path();
  await page.reload();
  await expect(row(page)).toContainText("21,100");
  const original = page.url();
  await button(page, "My garage").click();
  await dialog(page).locator('input[type="file"]').setInputFiles(file);
  await button(page, "Restore a copy").click();
  await expect(row(page)).toContainText("20,200");
  await expect(page).not.toHaveURL(original);
  await page.goto(original);
  await expect(row(page)).toContainText("21,100");
});

test("a reordered dealer response cannot move a price and a stale report preserves only the buyer’s records", async ({ page }) => {
  await page.route("**/api/buyer/compare", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.results.reverse();
    await route.fulfill({ response, json: data });
  });
  await page.goto("/");
  await expect(page.locator(".offer-list button").first()).toContainText("Baytown");
  await page.getByRole("button", { name: /Review Katy/ }).click();
  await expect(dialog(page)).toContainText("trade-in");
  await page.keyboard.press("Escape");
  await start(page);
  await button(page, "Written quote").click();
  await field(page, "Dealer text (optional)").fill(quote);
  await useQuote(page);
  await button(page, "Save offer").click();
  const open = page.getByRole("button", { name: /Review Sunnyvale/ });
  await open.click();
  await button(page, "Draft message").click();
  await field(page, "Your draft").fill("Private record of what I sent.");
  await page.getByRole("checkbox", { name: /I sent this message myself/ }).check();
  await button(page, "Record as sent").click();
  await open.click();
  await button(page, "Follow up").click();
  await field(page, "Your draft").fill("Private unsent draft.");
  await button(page, "Save draft").click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Follow-ups" })).toContainText("Draft saved");
  await expect(page.getByText("1 of 1 comparable")).toBeVisible();
  await page.route("**/api/buyer/compare", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.results[0].calculated_total = "18000";
    await route.fulfill({ response, json: data });
  });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Saved offers" })).toBeVisible();
  await page.getByText("Sunnyvale Honda", { exact: true }).click();
  await expect(page.locator("main")).toContainText("27,125");
  await expect(page.locator("main")).not.toContainText("18,000");
  await page.getByText("Saved correspondence", { exact: true }).click();
  await expect(page.getByText("Private unsent draft.")).toBeVisible();
  await expect(page.getByText("Private record of what I sent.")).toBeVisible();
  await expect(button(page, "Copy message")).toHaveCount(0);
  await expectAccessible(page);
  await page.unroute("**/api/buyer/compare");
  await button(page, "Try again").click();
  await expect(page.getByText("1 of 1 comparable")).toBeVisible();
});

test("saved quotes stay readable during an API outage without showing outdated rankings", async ({ page }) => {
  await start(page);
  await button(page, "Written quote").click();
  await field(page, "Dealer text (optional)").fill(quote);
  await useQuote(page);
  await button(page, "Save offer").click();
  await expect(page.getByText("1 of 1 comparable")).toBeVisible();
  const home = page.url();
  await page.getByRole("link", { name: /Dealer visit sheet/ }).click();
  await expect(page.getByRole("heading", { name: "Dealer visit" })).toBeVisible();
  const visit = page.url();
  await page.route("**/api/buyer/compare", (route) => route.abort("failed"));
  await page.goto(home);
  await expect(page.getByRole("heading", { name: "Saved offers" })).toBeVisible();
  await expect(page.getByText(/cannot verify current prices/i)).toBeVisible();
  await expect(page.getByText(/comparable|best price|lowest/i)).toHaveCount(0);
  await page.getByText("Sunnyvale Honda", { exact: true }).click();
  await expect(page.getByText(/Your cash OTD is/)).toBeVisible();
  await expectAccessible(page);
  await page.goto(visit);
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(page.locator("main")).not.toContainText("Sunnyvale Honda");
  await expect(page.locator("main")).not.toContainText("Your cash OTD is");
  await page.unroute("**/api/buyer/compare");
  await button(page, "Try again").click();
  await expect(page.getByRole("heading", { name: "Dealer visit" })).toBeVisible();
});


test("filtered print and CSV never disclose a hidden dealer or its price in the summary", async ({ page, isMobile }) => {
  await page.goto("/compare");
  if (isMobile) await field(page, "Offer 1").selectOption("katy-blue");
  else await page.getByRole("checkbox", { name: "Baytown Hyundai" }).uncheck();
  await expect(page.getByRole("table")).not.toContainText("Baytown");
  await expect(page.getByRole("table")).toContainText("Houston Hyundai");
  await expect(page.getByRole("table")).toContainText("Katy Hyundai");
  const download = page.waitForEvent("download");
  await button(page, "Export CSV").click();
  const csv = await readFile(await (await download).path(), "utf8");
  expect(csv).toContain("Houston Hyundai");
  expect(csv).not.toMatch(/Baytown|40315|1465/);

  const printed = await printedText(page);
  expect(printed).toContain("Houston Hyundai");
  expect(printed).toContain("Katy Hyundai");
  expect(printed).not.toMatch(/Baytown|40,315|1,465/);
});


test("scans a dealer photo on this device, with an editable transcription and no automatic upload", async ({ page, context }) => {
  const jpeg = await photographedQuote(context, quote);
  const files: string[] = [];
  const writes: string[] = [];
  const remote: string[] = [];
  page.on("request", (req) => {
    if (/traineddata|tesseract-core/.test(req.url())) files.push(req.url());
    if (req.method() === "POST") writes.push(req.url());
    if (/^https?:/.test(req.url()) && new URL(req.url()).hostname !== "127.0.0.1") remote.push(req.url());
  });
  await start(page);
  await button(page, "Written quote").click();
  await expect(button(page, "Scan photo")).toBeVisible();
  await expect(field(page, "Dealer text (optional)")).toBeVisible();
  expect(files).toHaveLength(0);
  const before = writes.length;
  const choose = page.waitForEvent("filechooser");
  await button(page, "Scan photo").click();
  await (await choose).setFiles({ name: "quote.jpg", mimeType: "image/jpeg", buffer: jpeg });
  const text = field(page, "Dealer text (optional)");
  await expect(text).toHaveValue(/27,125/, { timeout: 25_000 });
  await expect(text).toHaveValue(/24,500/);
  await expect(dialog(page).getByRole("img", { name: /original quote photo/i })).toBeVisible();
  expect(files.some((f) => f.includes("traineddata"))).toBe(true);
  expect(files.some((f) => f.includes("tesseract-core"))).toBe(true);
  expect(remote).toEqual([]);
  expect(writes).toHaveLength(before);
  await expect(field(page, "Selling price")).toBeEmpty();
  await expect(page.getByRole("checkbox", { name: /I reviewed/ })).not.toBeChecked();
  await expectAccessible(page);
  const inspect = button(page, "Inspect $225");
  await inspect.click();
  await expect(inspect).toHaveAttribute("aria-pressed", "true");
  await expect(dialog(page).locator(".scan-highlight")).toBeInViewport();
  const correction = field(page, "Selected scan text");
  await expect(correction).toHaveValue("$225");
  await correction.fill("9".repeat(65));
  await expect(dialog(page).getByRole("alert")).toContainText("dealer text below");
  await expect(correction).toHaveValue("$225");
  await correction.fill("$1,100.50");
  await expect(text).toHaveValue(/Doc fee \$1,100\.50\./);
  await button(page, "Next number").click();
  await expect(correction).toHaveValue("$2,400");
  await button(page, "Previous number").click();
  await correction.fill("$225");
  await expect(text).toHaveValue(/Doc fee \$225\./);
  await correction.press("Enter");
  await expect(dialog(page)).toBeVisible();
  await expect(field(page, "Selling price")).toBeEmpty();
  expect(writes).toHaveLength(before);
  await expectAccessible(page);
  await button(page, "Remove photo preview").click();
  await expect(dialog(page).getByRole("img")).toHaveCount(0);
  await expect(text).toHaveValue(/27,125/);
  await useQuote(page);
  await button(page, "Save offer").click();
  await expect(page.getByText("1 of 1 comparable")).toBeVisible();
  const download = page.waitForEvent("download");
  await button(page, "My garage").click();
  await button(page, "Download backup for Honda Civic Sport").click();
  const archive = await readFile(await (await download).path(), "utf8");
  expect(archive).toContain("27,125");
  expect(archive).not.toMatch(/data:image|blob:|quote\.jpg|1,100|confidence|uncertain|rect\b/);
  expect(archive.length).toBeLessThan(8000);
});

test("two scanned pages keep repeated amounts separate, and free edits retire every link", async ({ page, context }) => {
  const source = await context.newPage();
  await source.setViewportSize({ width: 1060, height: 540 });
  await source.setContent('<div style="font:44px/1.5 Arial;padding:48px">Dealer processing fee $225.</div>');
  const image = (await source.locator("div").screenshot()).toString("base64");
  const scan = '<img style="width:100%" alt="" src="data:image/png;base64,' + image + '">';
  await source.setContent('<section style="break-after:page">First worksheet $225.' + scan + '</section>' +
    '<section>Revised worksheet $225.' + scan + '</section>');
  const pdf = await source.pdf({ format: "Letter" });
  await source.close();
  await start(page);
  await button(page, "Written quote").click();
  const text = field(page, "Dealer text (optional)");
  await dialog(page).locator('input[accept*=".pdf"]').setInputFiles({
    name: "worksheets.pdf", mimeType: "application/pdf", buffer: pdf,
  });
  await button(page, "Scan PDF on this device").click();
  await expect(text).toHaveValue(/Revised worksheet/, { timeout: 40_000 });
  const checks = (n: number) => page.getByRole("group", { name: "Check PDF page " + n });
  for (const [index, replacement] of ["$1,015.99", "$29"].entries()) {
    const sheet = checks(index + 1);
    await sheet.getByRole("button", { name: "Inspect $225" }).click();
    await sheet.getByRole("textbox", { name: "Selected scan text" }).fill(replacement);
  }
  const corrected = (await text.inputValue()).replace(/\s+/g, " ");
  expect(corrected).toMatch(/First worksheet \$225. Dealer processing fee \$1,015\.99. Revised worksheet \$225. Dealer processing fee \$29/);
  await text.fill("Redacted offer $225.");
  await expect(page.getByRole("group", { name: "Detected numbers" })).toHaveCount(0);
  await expect(field(page, "Selected scan text")).toHaveCount(0);
  await checks(2).getByRole("button", { name: "Remove photo preview" }).click();
  await expect(text).toHaveValue("Redacted offer $225.");
  await expectAccessible(page);
});

test("an unreadable photo leaves the existing quote and figures untouched", async ({ page }) => {
  await start(page);
  await button(page, "Written quote").click();
  await field(page, "Dealer text (optional)").fill("Original offer");
  await field(page, "Selling price").fill("24500");
  page.on("dialog", (d) => d.accept());
  const choose = page.waitForEvent("filechooser");
  await button(page, "Scan photo").click();
  await (await choose).setFiles({
    name: "quote.png", mimeType: "image/png", buffer: Buffer.from("Invalid image data"),
  });
  await expect(page.getByRole("alert")).toContainText(/photo|image/i);
  await expect(field(page, "Dealer text (optional)")).toHaveValue("Original offer");
  await expect(field(page, "Selling price")).toHaveValue("24500");
  await expect(button(page, "Save offer")).toBeEnabled();
  await expect(button(page, "Find figures")).toBeDisabled();
  const original = field(page, "Dealer text (optional)");
  expect(await original.evaluate((node: HTMLTextAreaElement) => node.checkValidity())).toBe(false);
  await button(page, "Keep previous text").click();
  await expect(button(page, "Find figures")).toBeEnabled();
  expect(await original.evaluate((node: HTMLTextAreaElement) => node.checkValidity())).toBe(true);
  await expect(original).toHaveValue("Original offer");
  await expect(field(page, "Selling price")).toHaveValue("24500");
});


test("a scanned PDF page with financing terms cannot silently disappear from a cash quote", async ({ page }) => {
  await checkScannedTerms(page, "");
});

test("a full page of text cannot hide a dealer financing condition inside an image", async ({ page }) => {
  await checkScannedTerms(page, "Conditions provided by the sales manager", true);
});

test("wrapped terms are kept once alongside a scanned financing requirement", async ({ page }) => {
  await checkScannedTerms(page, "Payment terms for this quotation are subject to written confirmation by the sales manager. Please keep these terms with your itemized copy of the purchase agreement.");
});

test("a selectable page header cannot conceal scanned financing terms", async ({ page }) => {
  await checkScannedTerms(page, "Offer terms - Page 2 of 2");
});

async function checkScannedTerms(page: Page, header: string, samePage = false) {
  const number = samePage ? 1 : 2;
  const source = await page.context().newPage();
  await source.setViewportSize({ width: 1200, height: 650 });
  await source.setContent('<div style="font:42px/1.5 Arial,sans-serif;padding:70px">This price requires dealer financing.</div>');
  const pageTwo = (await source.locator("div").screenshot()).toString("base64");
  await source.setContent(
    '<pre style="break-after:' + (samePage ? "auto" : "page") + '">' + quote + '</pre>' +
    (header ? '<p>' + header + '</p>' : '') +
    '<img style="width:100%" alt="" src="data:image/png;base64,' + pageTwo + '">',
  );
  const pdf = await source.pdf({ format: "Letter" });
  await source.close();
  const writes: string[] = [];
  const language: string[] = [];
  page.on("request", (req) => {
    if (req.method() === "POST") writes.push(req.url());
    if (req.url().includes("traineddata")) language.push(req.url());
  });
  await start(page);
  await button(page, "Written quote").click();
  const text = field(page, "Dealer text (optional)");
  await text.fill("My previous quote");
  page.on("dialog", (d) => d.accept());
  const before = writes.length;
  await dialog(page).locator('input[accept*=".pdf"]').setInputFiles({
    name: "quote.pdf", mimeType: "application/pdf", buffer: pdf,
  });
  await expect(page.getByRole("alert")).toContainText("Page " + number, { timeout: 10_000 });
  await expect(text).toHaveValue("My previous quote");
  expect(language).toHaveLength(0);
  await button(page, "Scan PDF on this device").click();
  await expect(text).toHaveValue(/requires dealer financing/i, { timeout: 22_000 });
  await expect(text).toHaveValue(/27,125/);
  // The printed heading may wrap to a second line. Its full wording must occur exactly once.
  if (header) expect((await text.inputValue()).replace(/\s+/g, " ").split(header)).toHaveLength(2);
  expect((await text.inputValue()).split("$24,500")).toHaveLength(2);
  expect((await text.inputValue()).split("$27,125")).toHaveLength(2);
  await expect(page.getByRole("img", { name: "Scanned PDF page " + number })).toBeVisible();
  expect(writes).toHaveLength(before);
  await button(page, "Find figures").click();
  await expect(page.getByRole("region", { name: "Suggested figures" })).toContainText("Dealer financing required");
  await button(page, "Use these figures").click();
  await field(page, "Purchase conditions").selectOption("cash");
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await button(page, "Save offer").click();
  await expect(page.getByRole("button", { name: /Review Sunnyvale/ })).toContainText("Conditional");
  await expect(page.getByText("Dealer visit sheet")).toHaveCount(0);
}

test("an archived seller pauses follow-ups across backup and restore, with a separate permanent delete", async ({ page }) => {
  await start(page);
  await button(page, "Save listing").click();
  const row = page.getByRole("button", { name: /Review Sunnyvale/ });
  await row.click();
  await button(page, "Request quote").click();
  await field(page, "Your draft").fill("Can I see it today?");
  await button(page, "Save draft").click();
  await expect(page.getByText("Draft saved", { exact: true })).toBeVisible();
  await row.click();
  await button(page, "Archive offer").click();
  await expect(dialog(page)).toContainText("follow-ups");
  await button(page, "Move to archive").click();
  await expect(page.getByText("No active offers")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Follow-ups" })).toHaveCount(0);
  await button(page, "My garage").click();
  const downloading = page.waitForEvent("download");
  await button(page, "Download backup for Honda Civic Sport").click();
  const file = await (await downloading).path();
  expect(JSON.parse(await readFile(file, "utf8"))).toMatchObject({ version: 3 });
  await dialog(page).locator('input[type="file"]').setInputFiles(file);
  await expect(dialog(page).getByText(/new copy with .*1 archived/)).toBeVisible();
  await button(page, "Restore a copy").click();
  await button(page, "Archived offers (1)").click();
  const summary = dialog(page).getByText("Sunnyvale Honda", { exact: true }).first();
  await summary.click();
  await dialog(page).getByText("Saved correspondence").click();
  await expect(dialog(page).getByText("Can I see it today?")).toBeVisible();
  await button(page, "Restore offer").click();
  await expect(page.getByText("Draft saved", { exact: true })).toBeVisible();
  await row.click();
  await button(page, "Archive offer").click();
  await button(page, "Move to archive").click();
  await button(page, "Archived offers (1)").click();
  await summary.click();
  await button(page, "Delete permanently").click();
  await button(page, "Keep in archive").click();
  await summary.click();
  await button(page, "Delete permanently").click();
  await button(page, "Delete offer").click();
  await expect(page.getByText("Add your first dealer offer")).toBeVisible();
  await expect(button(page, "Archived offers (1)")).toHaveCount(0);
});
