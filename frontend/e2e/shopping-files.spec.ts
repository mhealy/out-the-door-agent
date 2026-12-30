import { expect, test, type Page } from "@playwright/test";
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

async function receive(page: Page, body: string, file: Buffer, type = "text/plain") {
  const text = [
    "From: sales@dealer.example", "To: buyer@inbox.example", "Subject: Written price for AJ543",
    "Message-ID: <quote@dealer.example>", "MIME-Version: 1.0", 'Content-Type: multipart/mixed; boundary="parts"', "",
    ...(body ? ["--parts", "Content-Type: text/plain", "", body] : []),
    "--parts", "Content-Type: " + type, 'Content-Disposition: attachment; filename="do-not-share.pdf"',
    "Content-Transfer-Encoding: base64", "", file.toString("base64"), "--parts--", "",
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
  await expect(modal.getByRole("textbox", { name: "Message", exact: true })).toHaveValue(/without dealer financing/i);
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
