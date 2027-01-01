import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { searchableSheet, worksheetPdf } from "./documentProof";
import { changedAnswer, legacyAttachment, missingWorksheet } from "./restoredPrice";
import { expectAccessible, photographedQuote } from "./inspection";

const click = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const dialog = (page: Page) => page.getByRole("dialog");
const quote = [
  "Stock AJ543. ZIP 85004.", "Selling price $30,000", "Doc fee $350", "Sales tax $1,875",
  "Title and registration $175", "Out the door $32,400", "No required add-ons.",
].join("\n");
const cash = quote + "\nNo dealer financing or trade-in required.";

async function start(page: Page) {
  await page.goto("/inbox");
  const enter = (field: string, value: string) => page.getByLabel(field, { exact: true }).fill(value);
  await enter("Purchase name", "Family SUV");
  await enter("Shopping email", "buyer@inbox.example");
  await enter("Registration ZIP", "85004");
  await click(page, "Start shopping inbox");
  await click(page, "Add dealer");
  await enter("Dealer name", "Porter Motors");
  await enter("Vehicle", "2027 Alder Cove");
  await enter("Stock number or VIN", "AJ543");
  await enter("Dealer email", "sales@dealer.example");
  await click(page, "Save contact");
}

async function receive(page: Page, body: string, file: Buffer, type = "text/plain", other: string[] = []) {
  const text = [
    "From: sales@dealer.example", "To: buyer@inbox.example", "Subject: Written price for AJ543",
    "Message-ID: <quote@dealer.example>", "MIME-Version: 1.0", 'Content-Type: multipart/mixed; boundary="parts"', "",
    ...(body ? ["--parts", "Content-Type: text/plain", "", body] : []),
    "--parts", "Content-Type: " + type, 'Content-Disposition: attachment; filename="do-not-share.pdf"',
    "Content-Transfer-Encoding: base64", "", file.toString("base64"),
    ...other.flatMap((value) => [
      "--parts", "Content-Type: text/plain", 'Content-Disposition: attachment; filename="other.txt"',
      "Content-Transfer-Encoding: base64", "", Buffer.from(value).toString("base64"),
    ]),
    "--parts--", "",
  ].join("\r\n");
  await click(page, "Add reply");
  await dialog(page).locator("input[type=file]").setInputFiles({
    name: "dealer.eml", mimeType: "message/rfc822", buffer: Buffer.from(text),
  });
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Review attachments", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Review price", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Review follow-up", exact: true })).toHaveCount(0);
}

test("a buyer can read a PDF from an email locally and checks it with the cover terms before using its price", async ({ page, context }) => {
  const makeFile = await context.newPage();
  await makeFile.setContent("<pre style='font:18px/1.5 Arial'>" + quote + "</pre>");
  const pdf = await makeFile.pdf();
  await makeFile.close();
  const bodies: string[] = [];
  page.on("request", (r) => { if (r.method() === "POST") bodies.push(r.postData() ?? ""); });
  const cover = "Thanks! This offer is only available with dealer financing.";
  await start(page);
  await receive(page, cover, pdf, "application/pdf");
  await click(page, "Review attachments");
  const modal = dialog(page);
  const save = modal.getByRole("button", { name: "Save checked text" });
  const transcript = modal.getByRole("textbox", { name: "Attachment text" });
  await expect(modal).toContainText(cover);
  await expect(transcript).toHaveValue("");
  await expect(save).toBeDisabled();
  await click(page, "Read attachment 1 · PDF");
  await expect(transcript).toHaveValue(/32,400/);
  await expect(save).toBeDisabled();
  expect(bodies.join(" ")).not.toContain("$32,400");
  await expectAccessible(page);
  const checked = modal.getByRole("checkbox", { name: /I checked every attachment/i });
  await checked.check();
  await transcript.fill(quote + "\nThank you.");
  await expect(checked).not.toBeChecked();
  await checked.check();
  await save.click();
  await expect(page.getByText("This price has conditions", { exact: true })).toBeVisible();
  expect(bodies.some((body) => body.includes(cover) && body.includes("$32,400"))).toBe(true);
  expect(bodies.join(" ")).not.toMatch(/do-not-share|JVBERi|%PDF|"mode":"openai"/);
  await page.reload();
  await expect(page.getByText("This price has conditions", { exact: true })).toBeVisible();
  await page.getByText("Read the original reply", { exact: true }).click();
  await expect(page.locator(".mail-focus")).toContainText("Attachment text checked by you");
  await expect(page.locator(".mail-focus")).toContainText(cover);
  await click(page, "Review follow-up");
  await modal.getByText("Read the reply behind this draft", { exact: true }).click();
  await expect(modal.locator(".mail-proof")).toContainText("Sales tax $1,875");
  await expect(modal.locator(".mail-proof")).toContainText(cover);
  await expect(modal.getByRole("textbox", { name: "Message", exact: true })).toHaveValue(/without dealer financing/i);
});

test("one worksheet, a terms page and a logo keep their own text and can be checked again after reload", async ({ page }) => {
  await start(page);
  const posts: string[] = [];
  page.on("request", (r) => { if (r.method() === "POST") posts.push(r.postData() ?? ""); });
  const terms = "Dealer financing required. Must qualify for loyalty.";
  await receive(page, "All the pages for stock AJ543.", Buffer.from(quote), "text/plain", [terms, "Company logo"]);
  await click(page, "Review attachments");
  const pane = dialog(page);
  const field = pane.getByRole("textbox", { name: "Attachment text" });
  const done = pane.getByRole("button", { name: "Save checked text" });
  await expect(done).toBeDisabled();
  await click(page, "Read attachment 1 · TXT");
  await expect(field).toHaveValue(quote);
  await click(page, "Keep text for file 1");
  await expect(field).toHaveValue("");
  await click(page, "Read attachment 2 · TXT");
  await expect(field).toHaveValue(terms);
  await click(page, "Keep text for file 2");
  await expect(done).toBeDisabled();
  await click(page, "No terms in file 3");
  await expect(pane).toContainText("3 of 3 checked");
  await expect(pane).toContainText(terms);
  await expect(pane).toContainText("$32,400");
  expect(posts.some((p) => p.includes("$32,400") || p.includes(terms))).toBe(false);
  await expectAccessible(page);
  const checked = pane.getByRole("checkbox", { name: /I checked every/ });
  await checked.check();
  await click(page, "Edit file 2");
  await expect(field).toHaveValue(terms);
  await expect(done).toBeDisabled();
  await click(page, "Keep text for file 2");
  await expect(checked).not.toBeChecked();
  await checked.check();
  await done.click();
  await expect(page.getByText("This price has conditions", { exact: true })).toBeVisible();
  expect(posts.some((p) => p.includes("$32,400") && p.includes(terms))).toBe(true);
  expect(posts.join(" ")).not.toMatch(/Company logo|other\.txt|do-not-share/);
  await page.reload();
  await click(page, "Recheck attachments");
  await expect(pane).toContainText("3 of 3 checked");
  await click(page, "Edit file 1");
  await expect(field).toHaveValue(quote);
});

test("prices in two attachments stay separate and do not become a dealer question or recommendation", async ({ page }) => {
  await start(page);
  const posts: string[] = [];
  page.on("request", (r) => { if (r.method() === "POST") posts.push(r.postData() ?? ""); });
  await receive(page, "See dealer offers.", Buffer.from(cash), "text/plain", ["New cash price $31,999."]);
  await click(page, "Review attachments");
  for (const n of [1, 2]) {
    await click(page, "Read attachment " + n + " · TXT");
    await click(page, "Keep text for file " + n);
  }
  await expect(dialog(page)).toContainText("Multiple files may contain prices");
  await dialog(page).getByRole("checkbox", { name: /I checked every/ }).check();
  await click(page, "Save checked text");
  await expect(page.locator(".mail-focus")).toContainText("Check separate prices");
  await page.reload();
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("Check separate prices");
  await expect(focus).toContainText("$32,400");
  await expect(focus).toContainText("$31,999");
  await expect(page.getByRole("button", { name: /Review price|Review follow-up|Correct figures/ })).toHaveCount(0);
  expect(posts.join(" ")).not.toMatch(/\$32,400|\$31,999/);
  await expect(page.locator(".mail-comparison")).toContainText("No current cash");
});


test("a tilted ruled quote keeps prices on the correct lines and the buyer can inspect a fee before saving", async ({ page, context }) => {
  const source = await context.newPage();
  await source.setViewportSize({ width: 1600, height: 2000 });
  const rows = [
    ["Selling price", "30,000.00"], ["Doc fee", "350.00"], ["Sales tax", "1,875.00"],
    ["Title and registration", "175.00"], ["Out the door", "32,400.00"],
  ];
  await source.setContent(
    '<main style="margin:180px 90px;font:32px Arial;transform:rotate(2deg)">Retail price for stock AJ543' +
    '<table style="border-collapse:collapse;margin:50px 0;width:100%;font:inherit">' +
    rows.map(([name, cost]) => '<tr><td style="border:3px solid;padding:18px;width:70%">' + name +
      '</td><td style="border:3px solid;padding:18px;text-align:right">' + cost + '</td></tr>').join("") +
    '</table>No trade required.</main>');
  const image = (await source.screenshot()).toString("base64");
  await source.setContent('<img style="width:100%" src="data:image/png;base64,' + image + '">');
  const pdf = await source.pdf({ format: "Letter" });
  await source.close();

  await start(page);
  await receive(page, "Price requires dealer financing.", pdf, "application/pdf");
  await click(page, "Review attachments");
  await click(page, "Read attachment 1 · PDF");
  await click(page, "Scan PDF on this device");
  const pane = dialog(page);
  await expect(pane).toContainText("Matched 5 price rows", { timeout: 25_000 });
  const transcript = await pane.getByRole("textbox", { name: "Attachment text" }).inputValue();
  for (const pair of rows) expect(transcript).toContain(pair.join(" "));
  expect(transcript).toContain("No trade required");
  await click(page, "Inspect 350.00");
  await expect(pane.locator(".scan-highlight")).toBeInViewport();
  await expect(pane.getByRole("textbox", { name: "Selected scan text" })).toHaveValue("350.00");
  await expect(pane.getByRole("button", { name: "Save checked text" })).toBeDisabled();
  await pane.getByRole("checkbox", { name: /I checked every attachment/i }).check();
  await click(page, "Save checked text");
  await expect(page.getByText("This price has conditions", { exact: true })).toBeVisible();
  await expect(page.locator(".mail-comparison")).toContainText("No current cash");
});


test("a separated price stays out of drafts and comparison until the buyer corrects the attachment text", async ({ page }) => {
  await start(page);
  const damaged = cash.replace("$32,400", "$32, 400.");
  await receive(page, "Here is our worksheet for stock AJ543.", Buffer.from(damaged));
  await click(page, "Review attachments");
  await click(page, "Read attachment 1 · TXT");
  const pane = dialog(page);
  const transcript = pane.getByRole("textbox", { name: "Attachment text" });
  await expect(transcript).toHaveValue(/\$32, 400\./);
  const confirm = pane.getByRole("checkbox", { name: /I checked every/ });
  await confirm.check();
  await click(page, "Save checked text");
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("Check the original amount");
  await expect(focus).toContainText("Some digits are separated");
  for (const name of ["Review price", "Review follow-up", "Correct figures"]) {
    await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
  }
  await expect(page.locator(".mail-comparison")).toContainText("No current cash");
  await page.reload();
  await click(page, "Recheck attachments");
  await expect(transcript).toHaveValue(damaged);
  await transcript.fill(cash);
  await expect(confirm).not.toBeChecked();
  await confirm.check();
  await click(page, "Save checked text");
  await click(page, "Review price");
  await expect(pane).toContainText("$32,400");
  await expect(pane.getByRole("checkbox")).not.toBeChecked();
  await pane.getByRole("checkbox").check();
  await click(page, "Add to Compare");
  await expect(page.locator(".mail-comparison")).toContainText("$32,400");
});

test("missing cells in an attachment prompt a transcript check instead of a price challenge", async ({ page }) => {
  await start(page);
  const lost = cash.replace("Doc fee $350", "DOC FEE\nWINDOW TINT").replace("$32,400", "$32,710");
  await receive(page, "Stock AJ543. Please check this quote.", Buffer.from(lost));
  await click(page, "Review attachments");
  await click(page, "Read attachment 1 · TXT");
  const pane = dialog(page);
  await expect(pane.getByRole("textbox", { name: "Attachment text" })).toHaveValue(/WINDOW TINT/);
  await pane.getByRole("checkbox", { name: /I checked every/ }).check();
  await click(page, "Save checked text");
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("Check for missing amounts");
  await expect(focus).not.toContainText("difference");
  await expect(page.getByRole("button", { name: "Review follow-up" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Recheck attachments" })).toBeVisible();
  await expect(page.locator(".mail-comparison")).toContainText("No current cash");
});


test("a partial scan cannot label a fragment as a dollar total in a one-off check", async ({ page }) => {
  await page.goto("/");
  await click(page, "Check a quote");
  const pane = dialog(page);
  await pane.getByRole("textbox", { name: "Dealer text", exact: true }).fill("Written OTD $40, 301.");
  await click(page, "Check quote");
  await expect(pane.locator(".check-headline")).not.toContainText("$40");
  await expect(pane).toContainText("Some digits are separated");
  await expect(pane.getByRole("textbox", { name: "Reply to the dealer" })).not.toHaveValue(/\$40|\$301|reconcile/);
});


test("after refresh only a buyer-selected local copy can complete a file-only email", async ({ page }) => {
  await start(page);
  await receive(page, "", Buffer.from(cash));
  await page.reload();
  await click(page, "Review attachments");
  const modal = dialog(page);
  await expect(modal.getByRole("button", { name: /^Read attachment/ })).toHaveCount(0);
  await expect(modal).toContainText("Choose a saved copy");
  await expect(modal.getByLabel(/No prices or terms/)).toHaveCount(0);
  await modal.locator("input[accept*='.txt']").setInputFiles({
    name: "price.txt", mimeType: "text/plain", buffer: Buffer.from(cash),
  });
  await expect(modal.getByRole("textbox", { name: "Attachment text" })).toHaveValue(cash);
  await modal.getByRole("checkbox", { name: /I checked every attachment/i }).check();
  await click(page, "Save checked text");
  await click(page, "Review price");
  await expect(modal).toContainText("Attachment text checked by you");
  await expect(modal.locator(".quote-text")).toContainText("Written price for AJ543");
  await expect(modal.locator(".quote-text")).toContainText("Sales tax $1,875");
  await modal.getByRole("checkbox").check();
  await click(page, "Add to Compare");
  await expect(page.locator(".mail-comparison")).toContainText("$32,400");
  await page.reload();
  await expect(page.locator(".mail-comparison")).toContainText("$32,400");
});

test("importing the same photo email again restores local scanning after reload without duplicate mail", async ({ page, context }) => {
  const jpeg = await photographedQuote(context, quote);
  const scans: string[] = [];
  const posts: string[] = [];
  page.on("request", (request) => {
    if (/traineddata|tesseract-core/.test(request.url())) scans.push(request.url());
    if (request.method() === "POST") posts.push(request.postData() ?? "");
  });
  await start(page);
  await receive(page, "", jpeg, "image/jpeg");
  await page.reload();
  await receive(page, "", jpeg, "image/jpeg");
  await expect(page.getByRole("status")).toContainText("1 duplicate skipped");
  await expect(page.locator(".mail-event")).toHaveCount(1);
  await click(page, "Review attachments");
  const modal = dialog(page);
  const scan = modal.getByRole("button", { name: "Scan attachment 1 · JPG" });
  await expect(scan).toBeVisible();
  expect(scans).toHaveLength(0);
  await scan.click();
  await expect(modal.getByRole("textbox", { name: "Attachment text" })).toHaveValue(/32,400/, { timeout: 25_000 });
  expect(scans.some((url) => url.includes("traineddata"))).toBe(true);
  await expect(modal.getByRole("img", { name: /original quote photo/i })).toBeVisible();
  expect(posts.join(" ")).not.toMatch(/32,400|data:image|do-not-share/);
  await expect(modal.getByRole("button", { name: "Save checked text" })).toBeDisabled();
});


async function versions(page: Page, text: string, html: string) {
  const email = [
    "From: sales@dealer.example", "To: buyer@inbox.example", "Subject: Stock AJ543",
    "Message-ID: <offer@dealer.example>", "MIME-Version: 1.0",
    'Content-Type: multipart/alternative; boundary="parts"', "",
    "--parts", "Content-Type: text/plain", "", text,
    "--parts", "Content-Type: text/html", "", html, "--parts--", "",
  ].join("\r\n");
  await click(page, "Add reply");
  await dialog(page).locator("input[type=file]").setInputFiles({
    name: "offer.eml", mimeType: "message/rfc822", buffer: Buffer.from(email),
  });
  await expect(page.locator(".mail-focus")).toContainText("Check both versions");
}

test("keep the extra terms in multipart email and never send a shorter version for pricing", async ({ page }) => {
  const bodies: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/buyer/read")) bodies.push(r.postData() ?? "");
  });
  await start(page);
  const term = "This price is only available with dealer financing.";
  await versions(page, quote, "<div>" + quote.split("\n").join("<br>") + "</div><p>" + term + "</p>");
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText(term);
  await expect(page.getByRole("button", { name: "Review price" })).toHaveCount(0);
  const use = focus.getByRole("button", { name: "Check complete text", exact: true });
  await expect(use).toBeDisabled();
  await expectAccessible(page);
  expect(bodies).toEqual([]);
  await focus.getByRole("checkbox", { name: /I checked both versions/ }).check();
  await use.click();
  await expect(focus).toContainText("This price has conditions");
  await page.reload();
  await expect(focus).toContainText("This price has conditions");
  await expect(focus).toContainText("Email versions checked by you");
  expect(bodies.length).toBeGreaterThan(0);
  expect(bodies.every((value) => value.includes(term) && !value.includes("openai"))).toBe(true);
  await click(page, "Review follow-up");
  await expect(dialog(page).locator(".mail-proof")).toContainText(term);
  await expect(dialog(page).getByRole("textbox", { name: "Message", exact: true })).toHaveValue(/without dealer financing/);
});

test("two incompatible prices stay visible and held with no choice to select a convenient total", async ({ page }) => {
  await start(page);
  await versions(page, cash, "<p>" + cash.replace("32,400", "32,100").split("\n").join("<br>") + "</p>");
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("$32,400");
  await expect(focus).toContainText("$32,100");
  await expect(focus).toContainText("one complete quote");
  await expect(focus.getByRole("checkbox")).toHaveCount(0);
  await expect(focus.getByRole("button", { name: /Review price|Review follow-up|Check complete text/ })).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).toContainText("No current cash");
  await page.reload();
  await expect(page.locator(".mail-focus")).toContainText("Check both versions");
});


test("a second reading previews exactly one scrubbed text and checks the result against the full original", async ({ page }) => {
  const shared: Record<string, unknown>[] = [];
  const checks: string[] = [];
  // Intercept every price reading. The synthetic 'AI' response is generated
  // with the same local reader, with a changed source checked at the boundary.
  await page.route("**/api/capabilities", (route) => route.fulfill({ json: { demo_mode: "sample", ai_available: true } }));
  await page.route("**/buyer/read", async (route) => {
    const body = route.request().postDataJSON();
    if (body.mode === "openai") shared.push(body);
    const response = await route.fetch({ postData: { text: body.text, mode: "local" } });
    await route.fulfill({ response });
  });
  page.on("request", (r) => {
    if (r.url().endsWith("/buyer/compare")) checks.push(r.postData() ?? "");
  });
  await start(page);
  const cover = "This price is only available with dealer financing.\nSigned by dealer@reply.example (602) 555-0108";
  await receive(page, cover.replace("\n", "\r\n"), Buffer.from(quote));
  await click(page, "Review attachments");
  await click(page, "Read attachment 1 · TXT");
  await dialog(page).getByRole("checkbox", { name: /I checked every attachment/i }).check();
  await click(page, "Save checked text");
  await page.getByText("Get a second reading with AI", { exact: true }).click();
  const preview = page.getByRole("region", { name: "Text to share with OpenAI" });
  await expect(preview).toBeVisible();
  const text = await preview.innerText();
  expect(text).toContain("Written price for AJ543");
  expect(text).toContain("$32,400");
  expect(text).toContain("only available with dealer financing");
  expect(text).toMatch(/\[email removed\].*\[phone removed\]/);
  expect(text).not.toMatch(/@|555-0108|do-not-share/);
  expect(shared).toEqual([]);
  checks.length = 0;
  await click(page, "Share this text with OpenAI");
  await expect(page.locator(".mail-focus")).toContainText("AI reading");
  expect(shared).toEqual([{ mode: "openai", text, keep_supported_fields: true }]);
  expect(checks.some((value) => value.includes("dealer@reply.example") && value.includes("$32,400"))).toBe(true);
  await expect(page.locator(".mail-focus")).toContainText("This price has conditions");
  await expect(page.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".mail-focus")).toContainText("This price has conditions");
  await expect(page.locator(".mail-focus")).not.toContainText("AI reading");
  expect(shared).toHaveLength(1);
});


test("a logo is never implicitly dismissed and opening the mailbox cannot load an attached web page", async ({ page }) => {
  const offsite: string[] = [];
  await page.route("https://tracking.example/**", async (route) => {
    offsite.push(route.request().url());
    await route.abort();
  });
  await start(page);
  await receive(page, cash, Buffer.from('<img src="https://tracking.example/logo" />'), "text/html");
  await click(page, "Review attachments");
  const modal = dialog(page);
  await expect(modal.getByRole("button", { name: /^Read attachment/ })).toHaveCount(0);
  await modal.getByLabel(/No prices or terms/).check();
  const confirm = modal.getByRole("button", { name: "Use email text only" });
  await expect(confirm).toBeDisabled();
  await modal.getByRole("checkbox", { name: /I checked every attachment/i }).check();
  await confirm.click();
  await expect(page.getByRole("button", { name: "Review price", exact: true })).toBeVisible();
  expect(offsite).toEqual([]);
});

test("an updated total in the email holds the attachment through cash edits and a reload", async ({ page }) => {
  await start(page);
  const note = "We're at 33,300 out the door on AJ543 now, sheet attached.";
  await receive(page, note, Buffer.from(cash));
  await click(page, "Review attachments");
  await click(page, "Read attachment 1 · TXT");
  const panel = dialog(page);
  await expect(panel.getByRole("textbox", { name: "Attachment text" })).toHaveValue(cash);
  await panel.getByRole("checkbox", { name: /I checked every/ }).check();
  await click(page, "Save checked text");
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("Confirm which total applies");
  await expect(focus).toContainText("$33,300.00");
  await expect(focus).toContainText("$900.00 difference");
  await expect(focus.locator("blockquote:visible")).toContainText([note]);
  await expect(focus.getByRole("button", { name: "Review price", exact: true })).toHaveCount(0);
  await click(page, "Correct figures");
  await panel.getByLabel("Purchase conditions").selectOption("cash");
  await click(page, "Check my figures");
  await expect(panel.locator(".issues")).toContainText(note);
  await expect(panel.getByRole("button", { name: "Add to Compare" })).toHaveCount(0);
  await page.reload();
  await expect(focus).toContainText("$900.00 difference");
  await expect(page.locator(".mail-comparison")).toContainText("No current cash");
  await page.getByText("Read the original reply", { exact: true }).click();
  await expect(focus.locator(".mail-proof").first()).toContainText("Out the door $32,400");
  await click(page, "Review follow-up");
  const draft = panel.getByRole("textbox", { name: "Message", exact: true });
  await expect(draft).toHaveValue(/Which total applies/);
  await expect(draft).not.toHaveValue(/32,400|33,300|900/);
});

for (const match of [false, true]) test("check the worksheet vehicle when only the email has the stock number — " +
    (match ? "same car" : "different car"), async ({ page }) => {
  await start(page);
  const vehicle = match ? "2027 Alder Cove Touring" : "2027 Alder Hill Touring";
  const worksheet = "Vehicle: " + vehicle + "\n" + cash.replace("Stock AJ543. ", "");
  await receive(page, "See attached for the numbers on AJ543.", Buffer.from(worksheet));
  await click(page, "Review attachments");
  await click(page, "Read attachment 1 · TXT");
  await expect(dialog(page).getByRole("textbox", { name: "Attachment text" })).toHaveValue(worksheet);
  await dialog(page).getByRole("checkbox", { name: /I checked every/ }).check();
  await click(page, "Save checked text");
  const focus = page.locator(".mail-focus");
  if (match) {
    await expect(focus.getByRole("button", { name: "Review price", exact: true })).toBeVisible();
    return;
  }
  await expect(focus).toContainText("Check the car");
  await page.reload();
  await expect(focus).toContainText("Check the car");
  await expect(focus.getByText(/The dealer wrote/)).toContainText(vehicle);
  await expect(focus.getByText(/The dealer wrote/)).toContainText("2027 Alder Cove");
  await expect(focus.getByRole("button", { name: /Review price|Review follow-up|Correct figures/ })).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).toContainText("No current cash");
  await expectAccessible(page);
});

for (const [kind, value] of [
  ["FreeText", "+ $900.00 theft package, already on the car"],
  ["Text", "NEW TOTAL $33,300.00"],
  ["Widget", "Dealer installed options $900.00"],
] as const) test("a " + kind + " PDF entry stays visible through local review and blocks the old price", async ({ page }) => {
  await start(page);
  const posts: string[] = [];
  page.on("request", (r) => { if (r.method() === "POST") posts.push(r.postData() ?? ""); });
  const pdf = worksheetPdf({ text: cash }, { text: "Additional terms", note: { kind, value } });
  await receive(page, "Quote for AJ543", pdf, "application/pdf");
  await click(page, "Review attachments");
  await click(page, "Read attachment 1 · PDF");
  const panel = dialog(page);
  const field = panel.getByRole("textbox", { name: "Attachment text" });
  await expect(field).toHaveValue(/Additional terms/);
  const text = await field.inputValue();
  expect(text.split(value)).toHaveLength(2);
  expect(text).toContain("Out the door $32,400");
  await expect(panel).toContainText(/Page 2 has .*?(?:note|field)/);
  expect(posts.join(" ")).not.toContain(value);
  await panel.getByRole("checkbox", { name: /I checked every/ }).check();
  await click(page, "Save checked text");
  const focus = page.locator(".mail-focus");
  await expect(focus.locator("blockquote:visible")).toContainText([value]);
  await expect(focus.getByRole("button", { name: "Review price", exact: true })).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).toContainText("No current cash");
  await page.reload();
  await expect(focus.locator("blockquote:visible")).toContainText([value]);
  await page.getByText("Read the original reply", { exact: true }).click();
  await expect(focus.locator(".mail-proof").first()).toContainText(value);
  expect(posts.join(" ")).not.toMatch(/internal-identifier|do-not-share|JVBERi|%PDF/);
});

for (const [kind, value] of [["Widget", "900"], ["StrikeOut", ""]] as const) {
  test("a PDF with ambiguous " + kind + " changes cannot supply a partial transcript", async ({ page }) => {
    await start(page);
    const pdf = worksheetPdf({ text: cash }, { text: "Changes", note: { kind, value } });
    await receive(page, "See attached for AJ543.", pdf, "application/pdf");
    await click(page, "Review attachments");
    await click(page, "Read attachment 1 · PDF");
    const panel = dialog(page);
    await expect(panel.getByRole("alert")).toContainText("Page 2");
    await expect(panel.getByRole("alert")).toContainText(kind === "Widget" ? "form field" : "crossed out");
    await expect(panel.getByRole("textbox", { name: "Attachment text" })).toHaveValue("");
    await expect(panel.getByRole("checkbox", { name: /I checked every/ })).toBeDisabled();
    await expect(panel.getByRole("button", { name: "Save checked text" })).toBeDisabled();
  });
}

test("a plain PDF link is ignored without fetching it or losing the quote", async ({ page }) => {
  await start(page);
  const url = "https://outside.example/private-info";
  const outside: string[] = [];
  await page.route("https://outside.example/**", (r) => { outside.push(r.request().url()); return r.abort(); });
  await receive(page, "Offer for AJ543", worksheetPdf({ text: cash, note: { kind: "Link", value: url } }), "application/pdf");
  await click(page, "Review attachments");
  await click(page, "Read attachment 1 · PDF");
  const panel = dialog(page);
  await expect(panel.getByRole("textbox", { name: "Attachment text" })).toHaveValue(cash);
  await panel.getByRole("checkbox", { name: /I checked every/ }).check();
  await click(page, "Save checked text");
  await expect(page.getByRole("button", { name: "Review price", exact: true })).toBeVisible();
  expect(outside).toEqual([]);
});

const sheet = cash.replace("Stock AJ543. ZIP 85004.", "Cash purchase worksheet");
for (const same of [true, false]) {
  test("searchable scan and printed prices " + (same ? "match exactly" : "disagree"), async ({ page }) => {
    const pdf = await searchableSheet(page, sheet, same ? sheet : sheet.replace("32,400", "33,400"));
    await start(page);
    await receive(page, "Price for AJ543", pdf, "application/pdf");
    await click(page, "Review attachments");
    const panel = dialog(page);
    const posts: string[] = [];
    page.on("request", (req) => { if (req.method() === "POST") posts.push(req.url()); });
    await click(page, "Read attachment 1 · PDF");
    await click(page, "Scan PDF on this device");
    const field = panel.getByRole("textbox", { name: "Attachment text" });
    const proof = panel.getByRole("group", { name: "Check PDF page 1" });
    await expect(proof).toBeVisible({ timeout: 25_000 });
    await expect(proof).toContainText("5 dollar amounts found");
    await expect(proof).toContainText("image layer");
    await proof.getByText("Compare both readings", { exact: true }).click();
    await expect(proof.getByText("Selectable text", { exact: true })).toBeVisible();
    await expect(proof.getByText("Image scan", { exact: true })).toBeVisible();
    await expect(proof).toContainText("$32,400");
    expect(posts).toEqual([]);
    const check = panel.getByRole("checkbox", { name: /I checked every/ });
    if (!same) {
      await expect(proof).toContainText("$33,400");
      await expect(panel.getByRole("alert")).toContainText("Nothing was imported");
      await expect(field).toHaveValue("");
      await expect(check).toBeDisabled();
      await expect(panel.getByRole("button", { name: "Save checked text" })).toBeDisabled();
      await expect(proof.getByLabel("Detected numbers")).toHaveCount(0);
      await expect(page.locator(".mail-comparison")).toContainText("No current cash");
      await field.fill(sheet);
    } else {
      await expect(proof).toContainText("Included once");
      expect((await field.inputValue()).replace(/\n+/g, "\n")).toEqual(sheet);
      await proof.getByRole("button", { name: /Inspect \$350/ }).click();
      await proof.getByLabel("Selected scan text").fill("$355");
      await expect(field).toHaveValue(/Doc fee \$355/);
      await proof.getByLabel("Selected scan text").fill("$350");
    }
    await check.check();
    await click(page, "Save checked text");
    await expect(page.locator(".mail-focus")).toContainText("Ready for your review");
    await expect(page.locator(".mail-focus")).not.toContainText("The amounts differ");
    await click(page, "Review price");
    await panel.getByRole("checkbox").check();
    await click(page, "Add to Compare");
    await expect(page.locator(".mail-comparison")).toContainText("$32,400");
    await page.reload();
    await expect(page.locator(".mail-comparison")).toContainText("$32,400");
    await expect(page.getByRole("button", { name: "Review follow-up" })).toHaveCount(0);
  });
}

for (const revision of [true, false]) {
  test("distinct PDF entries retain " + (revision ? "the later total" : "two real fees"), async ({ page }) => {
    const pdf = revision ? worksheetPdf({ text: cash }, { text: "Updated price. New total $33,300.00" })
      : worksheetPdf({ text: cash.replace("Doc fee $350", "Doc fee $350\nProcessing fee $350").replace("32,400", "32,750") });
    await start(page);
    await receive(page, "Price for AJ543", pdf, "application/pdf");
    await click(page, "Review attachments");
    await click(page, "Read attachment 1 · PDF");
    const panel = dialog(page);
    const field = panel.getByRole("textbox", { name: "Attachment text" });
    await expect(field).toHaveValue(/Doc fee/);
    if (revision) await expect(field).toHaveValue(/32,400[\s\S]*33,300/);
    else expect((await field.inputValue()).match(/\$350/g)).toHaveLength(2);
    await panel.getByRole("checkbox", { name: /I checked every/ }).check();
    await click(page, "Save checked text");
    const focus = page.locator(".mail-focus");
    if (revision) {
      await expect(focus).toContainText("Confirm which total applies");
      await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
      await expect(page.locator(".mail-comparison")).toContainText("No current cash");
    } else {
      await expect(focus).toContainText("Ready for your review");
      await expect(focus).toContainText("$32,750");
    }
  });
}

test("a second copy of the same worksheet on a later page needs a check before arithmetic", async ({ page }) => {
  const pdf = worksheetPdf({ text: cash + "\nCustomer copy" }, { text: cash + "\nDealer copy" });
  await start(page);
  await receive(page, "Price for AJ543", pdf, "application/pdf");
  await click(page, "Review attachments");
  await click(page, "Read attachment 1 · PDF");
  const panel = dialog(page);
  await expect(panel.getByRole("alert")).toContainText("Pages 1 and 2");
  await expect(panel.getByRole("textbox", { name: "Attachment text" })).toHaveValue("");
  await expect(panel.getByRole("button", { name: "Save checked text" })).toBeDisabled();
  await expect(panel.getByRole("checkbox", { name: /I checked every/ })).toBeDisabled();
});

test("file labels identify an unreadable middle file without exposing names after review", async ({ page }) => {
  await start(page);
  const posts: string[] = [];
  page.on("request", (r) => { if (r.method() === "POST") posts.push(r.postData() ?? ""); });
  const files = [
    ["image/png", "brand.png", Buffer.from("synthetic empty image")],
    ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "folder/check-this.docx", Buffer.from("private-file-copy")],
    ["application/octet-stream", "copy.pdf", worksheetPdf({ text: cash })],
  ] as const;
  const email = [
    "From: sales@dealer.example", "To: buyer@inbox.example", "Subject: Price for AJ543",
    "MIME-Version: 1.0", 'Content-Type: multipart/mixed; boundary="files"', "",
    "--files", "Content-Type: text/plain", "", "See attached.",
    ...files.flatMap(([type, name, body]) => [
      "--files", "Content-Type: " + type, 'Content-Disposition: attachment; filename="' + name + '"',
      "Content-Transfer-Encoding: base64", "", body.toString("base64"),
    ]), "--files--", "",
  ].join("\r\n");
  await click(page, "Add reply");
  await dialog(page).locator("input[type=file]").setInputFiles({
    name: "sender.eml", mimeType: "message/rfc822", buffer: Buffer.from(email),
  });
  await click(page, "Review attachments");
  const panel = dialog(page);
  await expect(panel).toContainText("brand.png");
  await click(page, "No terms in file 1");
  await expect(panel).toContainText("File 2 of 3");
  await expect(panel).toContainText("check-this.docx");
  await expect(panel).toContainText("Word document");
  await expect(panel).toContainText("17 bytes");
  await expect(panel).toContainText(/can’t read.*original/i);
  await expect(panel).not.toContainText("folder");
  await expect(panel.getByRole("button", { name: /^(Scan|Read) attachment/ })).toHaveCount(0);
  await expectAccessible(page);
  await panel.getByRole("textbox", { name: "Attachment text" }).fill("Must finance with this dealer.");
  await click(page, "Keep text for file 2");
  await expect(panel).toContainText("copy.pdf");
  await click(page, "Read attachment 3 · PDF");
  await click(page, "Keep text for file 3");
  await expect(panel).toContainText("check-this.docx");
  await panel.getByRole("checkbox", { name: /I checked every/ }).check();
  await click(page, "Save checked text");
  await expect(page.locator(".mail-focus")).toContainText("This price has conditions");
  const leaked = /private-file-copy|check-this\.docx|brand\.png|copy\.pdf|JVBERi/;
  expect(posts.join(" ")).not.toMatch(leaked);
  await page.reload();
  await click(page, "Recheck attachments");
  await expect(panel).toContainText("Must finance with this dealer.");
  await expect(panel).toContainText("File 2");
  await expect(panel).toContainText("$32,400");
  await expect(panel).not.toContainText(leaked);
  await click(page, "Back");
  await click(page, "Back up purchase");
  const downloading = page.waitForEvent("download");
  await click(page, "Download private backup");
  const backup = await readFile(await (await downloading).path(), "utf8");
  expect(backup).toContain("Must finance with this dealer.");
  expect(backup).not.toMatch(leaked);
});

for (const extra of ["pdf", "none", "two"]) {
  test("check files with a pasted reply — " + extra, async ({ page }) => {
    await start(page);
    const posts: string[] = [];
    page.on("request", (r) => { if (r.method() === "POST") posts.push(r.postData() ?? ""); });
    await click(page, "Add reply");
    const panel = dialog(page);
    const body = extra === "none" ? cash + "\nWorksheet attached." : extra === "two"
      ? "Here you go for AJ543." : "See attached for the numbers on AJ543.";
    await panel.getByLabel("Dealer reply", { exact: true }).fill(body);
    if (extra === "two") await panel.getByLabel("Files to check").selectOption("2");
    await click(page, "Save reply");
    const focus = page.locator(".mail-focus");
    await expect(focus.getByRole("button", { name: "Review attachments", exact: true })).toBeVisible();
    await expect(focus).toContainText("Pasted");
    await expect(focus.getByRole("button", { name: /Review follow-up|Review price|Correct figures/ })).toHaveCount(0);
    await page.reload();
    await click(page, "Review attachments");
    await expect(panel).toContainText("No file came with the pasted text.");
    await expect(panel.getByRole("button", { name: /^(Scan|Read) attachment/ })).toHaveCount(0);
    if (extra === "none") {
      await panel.getByLabel(/No prices or terms|No file adds/).check();
      await expect(panel.getByRole("button", { name: "Use email text only" })).toBeDisabled();
    } else {
      const sheet = worksheetPdf({ text: cash });
      await panel.locator('input[accept*=".pdf"]').setInputFiles({
        name: "only-on-this-phone.pdf", mimeType: "application/pdf", buffer: sheet,
      });
      const field = panel.getByRole("textbox", { name: "Attachment text" });
      await expect(field).toHaveValue(cash);
      if (extra === "two") {
        await click(page, "Keep text for file 1");
        await field.fill("Requires dealer financing.");
        await click(page, "Keep text for file 2");
      }
    }
    expect(posts.join(" ")).not.toContain("AJ543.");
    await panel.getByRole("checkbox", { name: /I checked/ }).last().check();
    await click(page, extra === "none" ? "Use email text only" : "Save checked text");
    if (extra === "two") {
      await expect(focus).toContainText("This price has conditions");
      await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
    } else {
      await click(page, "Review price");
      await panel.getByRole("checkbox").check();
      await click(page, "Add to Compare");
      await expect(page.locator(".mail-toast")).toContainText("Price saved.");
      await expect(page.locator(".mail-comparison")).toContainText("$32,400");
      await page.reload();
      await expect(page.locator(".mail-comparison")).toContainText("$32,400");
    }
    expect(posts.join(" ")).not.toMatch(/only-on-this-phone|JVBERi|%PDF/);
  });
}

test("an interrupted attachment price save keeps both the old and proposed prices out until a successful retry", async ({ page }) => {
  await start(page);
  await click(page, "Add reply");
  const panel = dialog(page);
  await panel.getByLabel("Dealer reply", { exact: true }).fill(cash.replace("30,000", "29,500").replace("32,400", "31,900"));
  await click(page, "Save reply");
  await click(page, "Review price");
  await panel.getByRole("checkbox").check();
  await click(page, "Add to Compare");
  await expect(page.locator(".mail-comparison")).toContainText("$31,900");
  await click(page, "Add reply");
  await panel.getByLabel("Dealer reply", { exact: true }).fill("See attached for AJ543.");
  await click(page, "Save reply");
  await click(page, "Review attachments");
  await panel.getByLabel("Attachment text", { exact: true }).fill(cash);
  await panel.getByRole("checkbox", { name: /I checked/ }).check();
  await click(page, "Save checked text");
  await click(page, "Review price");
  await panel.getByRole("checkbox").check();
  // A successful put is not a committed transaction. Interrupt the commit.
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (this.name === "purchases") {
        IDBObjectStore.prototype.put = put;
        request.addEventListener("success", () => this.transaction.abort(), { once: true });
      }
      return request;
    };
  });
  await click(page, "Add to Compare");
  await expect(panel.getByRole("alert")).toContainText("couldn’t save");
  await expect(page.locator(".mail-toast")).not.toContainText("Price saved.");
  await page.reload();
  await expect(page.locator(".mail-comparison")).toContainText("No current cash");
  await expect(page.locator(".mail-focus")).toContainText("$32,400");
  await click(page, "Review price");
  await panel.getByRole("checkbox").check();
  await click(page, "Add to Compare");
  await expect(page.locator(".mail-toast")).toContainText("Price saved.");
  await expect(page.locator(".mail-comparison")).toContainText("$32,400");
  await page.reload();
  await expect(page.locator(".mail-comparison")).toContainText("$32,400");
});

for (const extra of [true, false]) test("a price saved by an older PDF reader needs one original recheck — " +
  (extra ? "missed addendum" : "clean control"), async ({ page }) => {
  const { backup, mail } = legacyAttachment();
  await page.goto("/inbox");
  await click(page, "Restore a backup");
  const panel = dialog(page);
  await panel.locator("input[type=file]").setInputFiles({
    name: "legacy.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)),
  });
  await click(page, "Restore a copy");
  const focus = page.locator(".mail-focus");
  const summary = page.locator(".mail-comparison");
  await expect(summary).toContainText("$31,000");
  await expect(summary).not.toContainText("$30,500");
  await expect(focus).toContainText("Recheck the original");
  await expect(focus.getByRole("button", { name: /Review price|Review before setting aside|Review follow-up/ })).toHaveCount(0);
  await page.reload();
  await click(page, "Recheck attachments");
  await expect(panel).toContainText("earlier reader");
  const field = panel.getByRole("textbox", { name: "Attachment text" });
  await expect(field).toHaveValue(mail.fileReview.text);
  if (extra) await field.fill(mail.fileReview.text + "\n+ $900 theft package, already on the car");
  await panel.getByRole("checkbox", { name: /I checked every/ }).check();
  await click(page, "Save checked text");
  await expect(focus.getByRole("button", { name: "Review before setting aside" })).toHaveCount(0);
  if (extra) {
    await expect(focus).toContainText("theft package");
    await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
    await page.reload();
    await expect(summary).toContainText("$31,000");
    await expect(focus.getByRole("button", { name: "Review before setting aside" })).toHaveCount(0);
  } else {
    await click(page, "Review price");
    await panel.getByRole("checkbox").check();
    await click(page, "Add to Compare");
    await expect(page.locator(".mail-toast")).toContainText("Price saved.");
    await expect(summary).toContainText("$30,500");
    await page.reload();
    await expect(summary).toContainText("$30,500");
    await expect(focus).not.toContainText("Recheck the original");
  }
});

for (const charge of [false, true]) test("a separate " + (charge ? "bare package price" : "weight on a flyer") +
    " is checked before arithmetic", async ({ page }) => {
  await start(page);
  const text = charge ? "Dealer addendum\nTheft package 900" : "2027 Alder Cove\nTowing capacity 2,000 lb";
  await receive(page, "Worksheet for AJ543.", Buffer.from(cash), "text/plain", [text]);
  await click(page, "Review attachments");
  for (const n of [1, 2]) {
    await click(page, "Read attachment " + n + " · TXT");
    await click(page, "Keep text for file " + n);
  }
  const panel = dialog(page);
  if (charge) await expect(panel).toContainText("Multiple files may contain prices");
  else await expect(panel).not.toContainText("Multiple files may contain prices");
  await panel.getByRole("checkbox", { name: /I checked every/ }).check();
  await click(page, "Save checked text");
  const focus = page.locator(".mail-focus");
  if (charge) {
    await expect(focus).toContainText("Check separate prices");
    await page.reload();
    await expect(focus).toContainText("Theft package 900");
    await expect(focus.getByRole("button", { name: /Review price|Correct figures|Review follow-up/ })).toHaveCount(0);
    await expect(page.locator(".mail-comparison")).toContainText("No current cash");
  } else {
    await click(page, "Review price");
    await expect(panel).toContainText("$32,400");
    await expect(panel).toContainText("Towing capacity");
  }
});

test("a worksheet missing from a saved email needs the full file before this price can be used", async ({ page }) => {
  await start(page);
  const posted: string[] = [];
  page.on("request", (r) => { if (r.method() === "POST") posted.push(r.postData() ?? ""); });
  const body = "See attached for conditions.\n" + cash;
  await click(page, "Add reply");
  await dialog(page).locator("input[type=file]").setInputFiles({
    name: "offer.eml", mimeType: "message/rfc822",
    buffer: Buffer.from(["From: sales@dealer.example", "To: buyer@inbox.example", "Subject: Price for AJ543",
      "Content-Type: text/plain", "", body].join("\r\n")),
  });
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("Check the missing attachment");
  await page.reload();
  await expect(focus).toContainText("No file arrived");
  await expect(focus).not.toContainText(/Attachments to check|Ready for your review/);
  await expect(focus.getByRole("button", { name: /Review price|Review follow-up|Review before setting aside/ })).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).not.toContainText("$32,400");
  expect(posted.join(" ")).not.toContain("$32,400");
  await click(page, "Review attachments");
  await expect(dialog(page)).toContainText("No file arrived");
  await expect(dialog(page)).not.toContainText(/No prices or terms|No file adds|One attachment|0 attachments/);
  await expectAccessible(page);
  const save = dialog(page).getByRole("button", { name: "Save checked text" });
  await expect(save).toBeDisabled();
  const note = "This price requires dealer financing. A $900 package is mandatory.";
  await dialog(page).getByRole("textbox", { name: "Attachment text" }).fill(note);
  await expect(save).toBeDisabled();
  await dialog(page).getByRole("checkbox", { name: /I checked every attachment/ }).check();
  await save.click();
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(() => posted.some((entry) => entry.includes("See attached") && entry.includes(note))).toBe(true);
  await page.reload();
  await expect(page.getByRole("button", { name: "Recheck attachments" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).not.toContainText("$32,400");
  await click(page, "Recheck attachments");
  await expect(dialog(page).getByRole("textbox", { name: "Attachment text" })).toHaveValue(note);
});

test("an older approval cannot revive a price from a missing worksheet", async ({ page }) => {
  await page.goto("/inbox");
  await missingWorksheet(page, false);
});

for (const changed of [true, false]) {
  test("the saved price and the dealer answer " + (changed ? "disagree" : "still agree"), async ({ page }) => {
    await page.goto("/inbox");
    await changedAnswer(page, false, changed);
    await expectAccessible(page);
  });
}

for (const mismatch of [false, true]) {
  test("a formatted list and signature need both versions " + (mismatch ? "with a changed link" : "before review"), async ({ page }) => {
    const calls: string[] = [];
    const external: string[] = [];
    await start(page);
    page.on("request", (req) => {
      if (req.url().includes("west.example")) external.push(req.url());
      if (req.url().endsWith("/buyer/read")) calls.push(JSON.parse(req.postData() ?? "{}").text);
    });
    const rows = cash.split("\n");
    const site = "https://west.example/";
    const plain = [rows[0], ...rows.slice(1, 6).map((line) => "  - " + line), ...rows.slice(6), "West <" + site + ">"].join("\n");
    const html = "<div>" + rows[0] + "</div><ul>" + rows.slice(1, 6).map((line) => "<li>" + line + "</li>").join("") +
      "</ul>" + rows.slice(6).map((line) => "<div>" + line + "</div>").join("") +
      '<div><a href="' + site + (mismatch ? "plus-fees" : "") + '">West</a></div>';
    await versions(page, plain, html);
    const focus = page.locator(".mail-focus");
    await expect(focus).toContainText("West <" + site + ">");
    await expect(focus.locator("a[href]")).toHaveCount(0);
    await expect(focus).not.toContainText("plus-fees");
    await expect(focus).toContainText("- Out the door $32,400");
    expect(calls).toEqual([]);
    const use = focus.getByRole("button", { name: "Check complete text" });
    if (mismatch) {
      await expect(use).toHaveCount(0);
      await page.reload();
      await expect(focus).toContainText("Check both versions");
      await expect(use).toHaveCount(0);
      expect(calls).toEqual([]);
    } else {
      await expect(focus).toContainText("We’ll keep the full plain text");
      await expect(use).toBeDisabled();
      await expectAccessible(page);
      await focus.getByRole("checkbox", { name: /I checked both versions/ }).check();
      await use.click();
      await expect(focus).toContainText("Ready for your review");
      expect(calls).toEqual(["Stock AJ543\n\n" + plain]);
      await click(page, "Review price");
      await expect(dialog(page)).toContainText("$32,400");
      await dialog(page).getByRole("checkbox").check();
      await click(page, "Add to Compare");
      // The browser warns before losing an in-flight save. Confirm it
      // committed before testing how the approved versions survive reload.
      await expect(page.locator(".mail-toast")).toContainText("Price saved.");
      await expect(page.locator(".mail-comparison")).toContainText("$32,400");
      await page.reload();
      await expect(page.locator(".mail-comparison")).toContainText("$32,400");
      await expect(focus).not.toContainText("Check saved price");
    }
    expect(external).toEqual([]);
  });
}

test("a failed replacement attachment cannot carry a previous confirmation into the new file", async ({ page }) => {
  await start(page);
  await receive(page, "Price for AJ543", Buffer.from("Unreadable image"), "image/jpeg");
  await click(page, "Review attachments");
  const modal = dialog(page);
  const source = modal.getByRole("textbox", { name: "Attachment text" });
  const checked = modal.getByRole("checkbox", { name: /I checked every/ });
  const save = modal.getByRole("button", { name: "Save checked text" });
  await source.fill(cash);
  await checked.check();
  await expect(save).toBeEnabled();
  page.once("dialog", (dialog) => dialog.accept());
  await click(page, "Scan attachment 1 · JPG");
  await expect(modal.getByRole("alert")).toContainText("previous text");
  await expect(checked).not.toBeChecked();
  await expect(checked).toBeDisabled();
  await expect(save).toBeDisabled();
  await expect(source).toHaveValue(cash);
  await expect(page.locator(".mail-comparison")).toContainText("No current cash");
  await click(page, "Keep previous text");
  await expect(checked).toBeEnabled();
  await expect(save).toBeDisabled();
  await checked.check();
  await expect(save).toBeEnabled();
});
