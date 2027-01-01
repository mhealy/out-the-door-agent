import { expect, test, type Page, type Request } from "@playwright/test";
import { expectAccessible, photographedQuote } from "./inspection";

const quote = [
  "Stock #SS-345",
  "Selling price $24,500. Doc fee $225.",
  "Tax, title and registration $2,400.",
  "No required add-ons. No financing or trade-in required.",
  "Your cash OTD is $27,125.",
].join("\n");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const field = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });
const dialog = (page: Page) => page.getByRole("dialog");

async function open(page: Page) {
  await page.goto("/");
  await button(page, "Use my quotes").click();
  await button(page, "Check a quote first").click();
  await expect(dialog(page)).toContainText("Nothing is saved");
  await expect(field(page, "Dealer name")).toHaveCount(0);
}

test("finish a saved review against the source without editing or repeating the dealer outreach", async ({ page }) => {
  await page.goto("/");
  await button(page, "Check a quote").click();
  await field(page, "Dealer text").fill(quote);
  await button(page, "Check quote").click();
  await button(page, "Save to garage").click();
  await field(page, "Dealer name").fill("Foundry Motors");
  await field(page, "Vehicle").fill("Civic Sport");
  const checkbox = page.getByRole("checkbox", { name: /I reviewed/ });
  await expect(checkbox).not.toBeChecked();
  await button(page, "Save offer").click();
  const row = page.getByRole("button", { name: /Review Foundry/ });
  await expect(row).toContainText("Needs review");
  await row.click();
  await button(page, "Review and confirm").click();
  await expect(dialog(page)).toContainText("SS-345");
  await expect(dialog(page)).toContainText("Written source");
  await expect(dialog(page)).toContainText("Your cash OTD is $27,125.");
  await expect(dialog(page).getByRole("region", { name: "Check the dealer’s terms" }))
    .toContainText("No financing or trade-in required.");
  const confirm = button(page, "Confirm review");
  await expect(checkbox).not.toBeChecked();
  await expect(confirm).toBeDisabled();
  await expectAccessible(page);
  await checkbox.check();
  await button(page, "Back to offer").click();
  await button(page, "Review and confirm").click();
  await expect(checkbox).not.toBeChecked();
  await checkbox.check();
  await confirm.click();
  await expect(row).toContainText("Reviewed");
  await page.reload();
  await row.click();
  await expect(dialog(page)).toContainText("Ready to compare");
  await expect(dialog(page)).not.toContainText("Previous quotes");
  await expect(button(page, "Review and confirm")).toHaveCount(0);
  await expect(button(page, "Edit offer")).toBeVisible();
});

test("a deposit request gets a protective reply without visiting a payment link", async ({ page }) => {
  await open(page);
  const external: string[] = [];
  page.on("request", (r) => { if (r.url().includes("dealer.invalid")) external.push(r.url()); });
  await field(page, "Dealer text").fill(
    "We still have PS415. Need a $500 deposit on a card to hold it until Saturday. " +
    "I can send a full breakdown after you put down the deposit. Pay at https://dealer.invalid/now");
  await button(page, "Check quote").click();
  const cue = page.getByRole("region", { name: "Before paying a deposit" });
  await expect(cue).toContainText("Need a $500 deposit");
  await expect(cue).toContainText("independently");
  const draft = field(page, "Reply to the dealer");
  await expect(draft).toHaveValue(/refundable/);
  await expect(draft).toHaveValue(/how long/);
  await expect(draft).toHaveValue(/credit/);
  await expect(draft).not.toHaveValue(/https|dealer.invalid|authorized/);
  await expect(button(page, "Check buyer’s order")).toHaveCount(0);
  expect(external).toEqual([]);
  await expectAccessible(page);
});

test("the payment illustration is grounded, separate from cash and preserved on a saved offer", async ({ page }) => {
  await open(page);
  await field(page, "Dealer text").fill("We can get you in the blue Civic for $399 a month with $2,000 down for 72 months at 7.49% through our finance arm.");
  await button(page, "Check quote").click();
  const schedule = page.getByRole("region", { name: "If all payments are equal" });
  await expect(schedule).toContainText("$399 × 72");
  await expect(schedule).toContainText("$28,728");
  await expect(schedule).toContainText("$30,728");
  await expect(schedule).toContainText("cash price");
  await expect(dialog(page)).toContainText("Missing");
  await expect(field(page, "Reply to the dealer")).toHaveValue(/APR/);
  await expectAccessible(page);
  await button(page, "Save to garage").click();
  await field(page, "Dealer name").fill("Clearwater");
  await field(page, "Vehicle").fill("2026 Civic Sport");
  await button(page, "Save offer").click();
  const row = page.getByRole("button", { name: /Review Clearwater/ });
  await expect(row).not.toContainText("30,728");
  await row.click();
  await expect(schedule).toContainText("$30,728");
  await button(page, "Draft message").click();
  await expect(field(page, "Your draft")).toHaveValue(/payment schedule/);
  await expect(field(page, "Your draft")).not.toHaveValue(/30,728|28,728/);
});

test("one tap leads to an editable dealer-safe reply before setup", async ({ page }) => {
  await page.goto("/");
  const start = button(page, "Check a quote");
  await expect(start).toBeInViewport();
  await expectAccessible(page);
  await start.click();
  const text = field(page, "Dealer text");
  await expect(text).toBeVisible();
  await expect(button(page, "Scan photo")).toBeVisible();
  await expect(button(page, "Import PDF or TXT")).toBeVisible();
  const first = "Stock #PS415. We can do $29,500 out the door. Can you come in at 6?";
  await text.fill(first);
  const posts: Request[] = [];
  page.on("request", (r) => { if (r.method() === "POST") posts.push(r); });
  await button(page, "Check quote").click();
  const reply = field(page, "Reply to the dealer");
  await expect(reply).toBeInViewport();
  const gaps = dialog(page).getByText("Before comparing", { exact: true });
  await expect(gaps).toBeVisible();
  await expect(button(page, "Copy reply")).toBeInViewport();
  await expect(dialog(page).getByText("Cash purchase terms are unclear.")).toBeHidden();
  await gaps.click();
  await expect(dialog(page).getByText("Cash purchase terms are unclear.")).toBeVisible();
  await gaps.click();
  await expect(reply).toHaveValue(/PS415/);
  await expect(reply).toHaveValue(/registration/);
  await expect(reply).toHaveValue(/expire/);
  await expect(reply).not.toHaveValue(/29,500|6\?|budget|Tucson/i);
  await expectAccessible(page);
  expect(posts).toHaveLength(2);
  const id = posts[1].postDataJSON().offers[0].id;
  expect(id).toMatch(/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/);
  await reply.fill("My own private reply");
  await button(page, "Save to garage").click();
  await expect(field(page, "Dealer name")).toBeEmpty();
  await button(page, "Back").click();
  await expect(reply).toHaveValue("My own private reply");
  await button(page, "Back to text").click();
  await text.fill(quote);
  await button(page, "Check quote").click();
  await expect(reply).toHaveValue(/SS-345/);
  await expect(reply).not.toHaveValue(/PS415|private reply/);
  // Only the pre-existing offer ID can coincidentally contain the sample budget.
  expect(posts).toHaveLength(4);
  function checkPair(read: Request, compare: Request, source: string, reference: string) {
    expect(read.url()).toBe(new URL("/api/buyer/read", page.url()).href);
    expect(read.postDataJSON()).toStrictEqual({ text: source, mode: "local" });
    expect(compare.url()).toBe(new URL("/api/buyer/compare", page.url()).href);
    const body = compare.postDataJSON();
    expect(body).toStrictEqual({
      offers: [{ id, reference, advertised_price: null, quote: expect.objectContaining({ source, reviewed: false }) }],
      budget: null,
    });
    expect(JSON.stringify(body.offers[0].quote)).not.toMatch(/private reply|Tucson|Houston|42000/);
  }
  checkPair(posts[0], posts[1], first, "PS415");
  checkPair(posts[2], posts[3], quote, "SS-345");
  page.once("dialog", (prompt) => void prompt.accept());
  await page.keyboard.press("Escape");
  await expect(text).toHaveValue(quote);
  await page.keyboard.press("Escape");
  await expect(start).toBeFocused();
  await button(page, "My garage").click();
  await expect(dialog(page).getByRole("button", { name: /Download backup for/ })).toHaveCount(0);
});

test("a slow or broken sample cannot block or erase a personal quote check", async ({ page }) => {
  let finish!: () => void;
  const held = new Promise<void>((done) => { finish = done; });
  await page.route("**/api/buyer/example", async (route) => {
    await held;
    await route.fulfill({ status: 500, body: "" });
  });
  await page.goto("/");
  const start = button(page, "Check a quote");
  try {
    await expect(start).toBeVisible();
    await start.click();
    await field(page, "Dealer text").fill(quote);
  } finally {
    finish();
  }
  await expect(page.getByText(/couldn’t load the sample/i)).toBeAttached();
  await expect(field(page, "Dealer text")).toHaveValue(quote);
  await button(page, "Check quote").click();
  await expect(dialog(page)).toContainText("Figures add up");
  await button(page, "Save to garage").click();
  await field(page, "Dealer name").fill("Silver Honda");
  await field(page, "Vehicle").fill("2026 Civic Sport");
  await button(page, "Save offer").click();
  await expect(page.getByRole("heading", { name: "2026 Civic Sport" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByText("Sample purchase")).toHaveCount(0);
});

test("the demo link opens a fresh personal check without reusing a simulated purchase", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Agent demo" }).click();
  await page.getByRole("link", { name: "Work with your own quotes" }).click();
  await expect(field(page, "Dealer text")).toBeEmpty();
  await expect(page).toHaveURL(/\/$/);
  await button(page, "Close").click();
  await expect(button(page, "Check a quote")).toBeVisible();
  await page.reload();
  await expect(button(page, "Check a quote")).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
});

test("isolate one current reply locally and never combine or send the quoted history", async ({ page }) => {
  await open(page);
  const messages: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") messages.push(request.postData() ?? "");
  });
  const text = field(page, "Dealer text");
  const older = quote.replace("24,500", "24,000").replace("27,125", "26,625");
  const thread = quote + "\n\nOn Monday, Sender wrote:\n> Private Buyer\n> " + older;
  await text.fill(thread);
  await expect(button(page, "Check quote")).toBeDisabled();
  await expect(dialog(page)).toContainText("Choose one dealer reply");
  await expectAccessible(page);
  await button(page, "Keep top reply").click();
  await expect(text).toHaveValue(quote);
  await expect(button(page, "Check quote")).toBeEnabled();
  await button(page, "Restore full thread").click();
  await expect(text).toHaveValue(thread);
  await button(page, "Keep top reply").click();
  expect(messages).toEqual([]);
  await button(page, "Check quote").click();
  await expect(dialog(page)).toContainText("Figures add up");
  await expect(dialog(page)).toContainText("$27,125");
  expect(messages).toHaveLength(2);
  expect(messages.join("")).not.toMatch(/Private Buyer|26,625|wrote:/);
  await button(page, "Back to text").click();
  await button(page, "Restore full thread").click();
  await text.fill("> " + older);
  await expect(button(page, "Check quote")).toBeDisabled();
  await expect(button(page, "Keep top reply")).toHaveCount(0);
  await text.fill(thread);
  await button(page, "Keep top reply").click();
  await text.fill("No longer available.");
  await expect(button(page, "Restore full thread")).toHaveCount(0);
});

test("check a reply before setup, inspect a claim, and leave without saving", async ({ page }) => {
  await open(page);
  const messages: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") messages.push(request.postData() ?? "");
  });
  await expectAccessible(page);
  const text = field(page, "Dealer text");
  await text.fill("Buyer@buyer.example\n" + quote.replace("27,125", "27,124.99"));
  await dialog(page).getByText("Review 1 possible personal detail").click();
  await button(page, "Remove 1 selected").click();
  await expect(text).not.toHaveValue(/buyer\.example/);
  expect(messages).toHaveLength(0);
  await button(page, "Check quote").click();
  await expect(dialog(page)).toContainText("$0.01 difference");
  await expect(dialog(page)).not.toContainText("Ready to compare");
  expect(messages).toHaveLength(2);
  expect(messages[0]).toContain('"mode":"local"');
  expect(messages[1]).toContain('"reviewed":false');
  for (const body of messages) expect(body).not.toMatch(/buyer\.example|Tucson|Baytown|42000/i);
  await button(page, "Show source for Doc fee, $225").click();
  await button(page, "Show in full text").click();
  await expect(dialog(page).locator("mark.selected")).toHaveText("$225");
  await button(page, "Back to figure").click();
  await dialog(page).getByText("Questions for the dealer").click();
  await expect(dialog(page)).toContainText("Please reconcile");
  await expect(button(page, "Copy questions")).toBeVisible();
  await expectAccessible(page);
  await button(page, "Back to text").click();
  await expect(text).toHaveValue(/27,124.99/);
  await text.fill(quote.replace("No financing or trade-in required.", "Dealer financing required."));
  await button(page, "Check quote").click();
  await expect(dialog(page)).toContainText("Dealer financing required.");
  await expect(dialog(page)).not.toContainText("$0.01 difference");
  page.once("dialog", (prompt) => void prompt.accept());
  await button(page, "Close").click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(button(page, "Use my quotes")).toBeVisible();
  await button(page, "My garage").click();
  await expect(dialog(page).getByRole("button", { name: /Download backup for/ })).toHaveCount(0);
  await button(page, "Close").click();
  await button(page, "Use my quotes").click();
  await button(page, "Check a quote first").click();
  await expect(text).toHaveValue("");
});

test("a paid deposit and eligibility credit need separate checks even when they have the same amount", async ({ page }) => {
  await open(page);
  await field(page, "Dealer text").fill(quote +
    "\nPrice includes $500 first responder credit.\nWe've deducted your $500 hold deposit.");
  await button(page, "Check quote").click();
  await expect(dialog(page)).toContainText("Check the terms");
  await expect(dialog(page).getByText("The price may already subtract a down payment or deposit.")).toHaveCount(1);
  await expect(dialog(page)).toContainText("We've deducted your $500 hold deposit.");
  await expect(button(page, "Ask about a deposit")).toHaveCount(0);
  await expect(field(page, "Reply to the dealer")).toHaveValue(/before any deposit.*credit/);
  await expect(dialog(page)).toContainText("Price includes $500 first responder credit.");
  await expect(dialog(page)).not.toContainText("without a clear label");
  await dialog(page).getByText("Questions for the dealer").click();
  const questions = dialog(page).locator(".disclosure .notes");
  await expect(questions).toContainText("before any deposit or down payment");
  await expect(questions).toContainText("without special eligibility");
  await expect(questions).not.toContainText("$500");
  await expectAccessible(page);
});

test("a separate shipping charge has one citation and a specific editable reply", async ({ page }) => {
  await open(page);
  const clause = "Not included in this price: mandatory shipping - $1,495";
  await field(page, "Dealer text").fill(quote + "\n" + clause);
  await button(page, "Check quote").click();
  await expect(dialog(page).locator(".issues blockquote").filter({ hasText: clause })).toHaveCount(1);
  await expect(dialog(page)).toContainText("$1,495.00");
  await expect(dialog(page)).not.toContainText("Left out amounts");
  const reply = field(page, "Reply to the dealer");
  await expect(reply).toHaveValue(/delivery|shipping/);
  await expect(reply).not.toHaveValue(/1,495/);
  await expect(button(page, "Check buyer’s order")).toHaveCount(0);
  await reply.fill("Please hold the blue one.");
  await button(page, "Ask about a deposit").click();
  await expect(reply).toHaveValue(/^Please hold the blue one\.\n\n.*refund/i);
  await expect(button(page, "Ask about a deposit")).toHaveCount(0);
  await button(page, "Remove deposit question").click();
  await expect(reply).toHaveValue("Please hold the blue one.");
  await expectAccessible(page);
});

test("a $500 discrepancy is a clue, and an explicit extra discount has its own source", async ({ page }) => {
  await open(page);
  const text = field(page, "Dealer text");
  const withDiscount = quote.replace("27,125", "26,625");
  await text.fill(withDiscount + "\nDealer discount -$500.");
  await button(page, "Check quote").click();
  await expect(dialog(page)).toContainText("That matches a discount in the text");
  await expect(dialog(page)).toContainText("Totals differ");
  await button(page, "Back to text").click();
  await text.fill(withDiscount + "\nDealer discount $500 already included in selling price.\nAdditional dealer credit: -$500.");
  await button(page, "Check quote").click();
  await expect(dialog(page)).toContainText("The worksheet subtracts it separately");
  await expect(dialog(page)).not.toContainText("Totals differ");
  await dialog(page).getByRole("button", { name: /Show source for Additional dealer discount/ }).click();
  await button(page, "Show in full text").click();
  const selected = dialog(page).locator("mark.selected");
  await expect(selected).toHaveText("$500");
  expect(await selected.evaluate((mark) => mark.previousSibling?.textContent)).toContain("Additional dealer credit");
  await expectAccessible(page);
  await button(page, "Back to text").click();
  await text.fill(quote.replace("27,125", "27,625") + "\nOptional wheel locks $500.");
  await button(page, "Check quote").click();
  await expect(dialog(page)).toContainText("The gap matches an item marked optional.");
  await dialog(page).getByText("Questions for the dealer").click();
  await expect(dialog(page).locator(".disclosure .notes")).toContainText("What is the total without optional products?");
});

test("quick check can save to a new purchase and deliberately add a separate second offer", async ({ page }) => {
  await open(page);
  await field(page, "Dealer text").fill(quote);
  await button(page, "Check quote").click();
  await expect(dialog(page)).toContainText("Figures add up");
  await expect(dialog(page)).toContainText("$27,125");
  await expect(dialog(page)).not.toContainText("Ready to compare");
  await button(page, "Edit figures").click();
  await field(page, "Written out-the-door total").fill("27126");
  await button(page, "Check figures").click();
  await expect(dialog(page)).toContainText("$1.00 difference");
  await button(page, "Edit figures").click();
  await field(page, "Written out-the-door total").fill("27125");
  await button(page, "Check figures").click();
  await expect(dialog(page)).toContainText("Figures add up");
  await button(page, "Save to garage").click();
  await expect(dialog(page)).toContainText("SS-345");
  await expect(page.getByRole("checkbox", { name: /I reviewed/ })).not.toBeChecked();
  await field(page, "Dealer name").fill("Silver Honda");
  await field(page, "Vehicle").fill("2026 Civic Sport");
  await expectAccessible(page);
  await button(page, "Save offer").click();
  await expect(page.getByRole("heading", { name: "2026 Civic Sport" })).toBeVisible();
  await expect(page.getByText("0 of 1 comparable")).toBeVisible();
  const row = page.getByRole("button", { name: /Review Silver Honda/ });
  await row.click();
  await expect(dialog(page)).toContainText("SS-345");
  await expect(dialog(page)).toContainText("No required add-ons.");
  await button(page, "Close").click();
  await button(page, "Check a quote").click();
  await field(page, "Dealer text").fill(quote);
  await button(page, "Check quote").click();
  await button(page, "Save to garage").click();
  await expect(dialog(page)).toContainText("Silver Honda already has this vehicle ID");
  await field(page, "Dealer name").fill("Hilltop Honda");
  await expect(field(page, "Vehicle")).toHaveValue("2026 Civic Sport");
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await button(page, "Save separate offer").click();
  await expect(page.getByText("1 of 2 comparable")).toBeVisible();
  await expect(row).toBeVisible();
  await page.reload();
  await expect(page.getByText("1 of 2 comparable")).toBeVisible();
});

test("unavailable quote checks preserve the draft and manual entry works without a dealer", async ({ page }) => {
  await open(page);
  await button(page, "Enter figures manually").click();
  await field(page, "Selling price").fill("23000");
  await field(page, "Written out-the-door total").fill("25000");
  await page.route("**/api/buyer/compare", (route) => route.fulfill({ status: 503, body: "" }), { times: 1 });
  await button(page, "Check figures").click();
  await expect(dialog(page).getByRole("alert")).toBeVisible();
  await button(page, "Try again").click();
  await expect(dialog(page)).toContainText("Before comparing");
  await expect(dialog(page)).toContainText("$25,000");
  await button(page, "Edit figures").click();
  await expect(field(page, "Selling price")).toHaveValue("23000");
});

test("returning to a quick scan preserves the photo and rechecks a corrected number", async ({ page, context }) => {
  const jpeg = await photographedQuote(context, quote.replace("Stock #SS-345\n", ""));
  await open(page);
  const posts: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") posts.push(request.postData() ?? "");
  });
  const choosing = page.waitForEvent("filechooser");
  await button(page, "Scan photo").click();
  await (await choosing).setFiles({ name: "test-dealer.jpg", mimeType: "image/jpeg", buffer: jpeg });
  await expect(field(page, "Dealer text")).toHaveValue(/27,125/, { timeout: 25_000 });
  const preview = dialog(page).getByRole("group", { name: "Check the scan" });
  await expect(preview).toContainText("4 dollar amounts found");
  await expect(preview).toContainText("Count the amounts on the original");
  await expect(preview).not.toContainText("fragment");
  expect(posts).toEqual([]);
  await button(page, "Check quote").click();
  await expect(dialog(page)).toContainText("Figures add up");
  expect(posts).toHaveLength(2);
  await button(page, "Back to text").click();
  await button(page, "Inspect $225").click();
  await expect(dialog(page).locator(".scan-highlight")).toBeInViewport();
  await field(page, "Selected scan text").fill("$255");
  await expect(field(page, "Dealer text")).toHaveValue(/Doc fee \$255/);
  await button(page, "Check quote").click();
  await expect(dialog(page)).toContainText("$30.00 difference");
  await expect(dialog(page)).not.toContainText("Figures add up");
  expect(posts).toHaveLength(4);
  expect(posts.slice(2).join(" ")).not.toContain("$225");
  for (const post of posts) {
    expect(post.length).toBeLessThan(2000);
    expect(post).not.toMatch(/test-dealer|image\/jpeg|base64/);
  }
});

test("an unchecked save keeps the withdrawal in view at confirmation and when editing an offer", async ({ page }) => {
  const line = "The car was put on hold for another customer this morning.";
  await open(page);
  await field(page, "Dealer text").fill(quote + "\n" + line);
  await button(page, "Check quote").click();
  await button(page, "Save to garage").click();
  const warning = dialog(page).getByRole("region", { name: "Check the dealer’s terms" });
  await expect(warning.locator("blockquote")).toContainText([line]);
  await expect(warning).not.toContainText("$27,125");
  await field(page, "Dealer name").fill("Foundry Motors");
  await field(page, "Vehicle").fill("Civic Sport");
  await button(page, "Save offer").click();
  const row = page.getByRole("button", { name: /Review Foundry/ });
  await row.click();
  await expect(button(page, "Review and confirm")).toHaveCount(0);
  await button(page, "Edit offer").click();
  await expect(warning.locator("blockquote")).toContainText([line]);
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await button(page, "Save changes").click();
  await expect(dialog(page)).toHaveCount(0);
  await page.reload();
  await row.click();
  await expect(dialog(page).locator(".issues")).toContainText(line);
  await expect(page.getByRole("link", { name: "Dealer visit sheet" })).toHaveCount(0);
});

test("a photo at six degrees keeps the discount, the separate title fee and the financing condition", async ({ page, context }) => {
  const source = await context.newPage();
  const size = { width: 1440, height: 1660 };
  await source.setViewportSize(size);
  const rows = [
    ["MSRP", "29,500.00"], ["Dealer discount", "-500.00"], ["Selling price", "29,000.00"],
    ["Doc fee", "246.00"], ["Title", "40.00"], ["Sales tax", "1,670.75"],
    ["Registration", "115.25"], ["Out the door", "31,072.00"],
  ];
  const condition = "Requires dealer financing and a trade-in.";
  await source.setContent('<style>body{margin:0}main{font:30px Arial;margin:252px 94px;transform:rotate(6deg)}' +
    'table{border-collapse:collapse;width:100%;font:inherit;margin:40px 0}td{border:3px solid black;padding:20px}' +
    'td:nth-child(2){text-align:right}</style><main>Retail price for stock TB7201 &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; 2026 Alder Canyon' +
    '<table>' + rows.map(([label, value]) =>
      '<tr><td style="width:68%">' + label + '</td><td><span>' + value + '</span></td></tr>').join("") +
    '</table>' + condition + '</main>');
  const printed = (await source.getByText("40.00", { exact: true }).boundingBox())!;
  const image = await source.screenshot();
  await source.close();
  await open(page);
  await dialog(page).locator("input[accept*=jpeg]").setInputFiles({
    name: "tilted.png", mimeType: "image/png", buffer: image,
  });
  await expect(dialog(page)).toContainText("Matched 8 price rows", { timeout: 25_000 });
  await expect(dialog(page)).toContainText("8 dollar amounts found");
  const text = await field(page, "Dealer text").inputValue();
  for (const row of rows) expect(text).toContain(row.join(" "));
  expect(text).toContain(condition);
  await button(page, "Inspect 40.00").click();
  const proof = dialog(page).locator(".scan-highlight");
  await expect(proof).toBeInViewport();
  const box = (await proof.boundingBox())!;
  const sheet = (await dialog(page).getByRole("img", { name: "Original quote photo" }).boundingBox())!;
  const x = (box.x + box.width / 2 - sheet.x) * size.width / sheet.width;
  const y = (box.y + box.height / 2 - sheet.y) * size.height / sheet.height;
  expect(Math.abs(x - printed.x - printed.width / 2)).toBeLessThan(printed.width / 2);
  expect(Math.abs(y - printed.y - printed.height / 2)).toBeLessThan(printed.height / 2);
  await button(page, "Check quote").click();
  await expect(dialog(page)).toContainText("$31,072");
  await expect(dialog(page)).toContainText(condition);
});

test("a failed replacement keeps the old price out of both quick check paths until corrected", async ({ page }) => {
  await open(page);
  const text = field(page, "Dealer text");
  const check = button(page, "Check quote");
  const reads: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/buyer/read")) reads.push(request.postData() ?? "");
  });
  await text.fill(quote);
  page.on("dialog", (choice) => choice.accept());
  const upload = dialog(page).locator('input[accept*=".txt"]');
  for (const file of [
    { name: "bad.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-") },
    { name: "empty.txt", mimeType: "text/plain", buffer: Buffer.alloc(0) },
  ]) {
    await upload.setInputFiles(file);
    await expect(dialog(page).getByRole("alert")).toContainText("previous text");
    await expect(text).toHaveValue(quote);
    await expect(check).toBeDisabled();
    await button(page, "Enter figures manually").click();
    await expect(text).toBeFocused();
    await expect(field(page, "Selling price")).toHaveCount(0);
  }
  expect(reads).toEqual([]);
  const next = quote.replace("24,500", "25,500").replace("27,125", "28,125");
  await upload.setInputFiles({ name: "new.txt", mimeType: "text/plain", buffer: Buffer.from(next) });
  await expect(text).toHaveValue(next);
  await expect(button(page, "Keep previous text")).toHaveCount(0);
  await check.click();
  await expect(dialog(page)).toContainText("$28,125");
  expect(reads).toHaveLength(1);
  expect(reads[0]).not.toContain("27,125");
});

test("stopping a replacement scan never silently falls back to a previous price", async ({ page, context }) => {
  const photo = await photographedQuote(context, "Amended total $31,000");
  await open(page);
  const text = field(page, "Dealer text");
  await text.fill(quote);
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/traineddata/, async (route) => {
    await waiting;
    await route.abort();
  });
  try {
    page.once("dialog", (choice) => choice.accept());
    await dialog(page).locator("input[accept*=jpeg]").setInputFiles({ name: "new.jpg", mimeType: "image/jpeg", buffer: photo });
    await button(page, "Stop").click();
  } finally { release(); }
  await expect(dialog(page).getByRole("alert")).toContainText("stopped");
  await expect(button(page, "Check quote")).toBeDisabled();
  await expect(text).toHaveValue(quote);
  await button(page, "Keep previous text").click();
  await expect(dialog(page).getByRole("alert")).toHaveCount(0);
  await button(page, "Check quote").click();
  await expect(dialog(page)).toContainText("$27,125");
});
