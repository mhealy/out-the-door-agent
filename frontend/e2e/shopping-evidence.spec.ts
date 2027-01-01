import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./inspection";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const field = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });
const dialog = (page: Page) => page.getByRole("dialog");

const written = [
  "Selling price $24,500.",
  "Doc fee $225.",
  "Tax, title and registration $2,400.",
  "No required add-ons.",
  "No financing or trade-in required.",
  "Your cash OTD is $27,125.",
].join("\n");

async function garagePrice(page: Page, keepSource = false) {
  await page.goto("/");
  await button(page, "Use my quotes").click();
  await field(page, "Purchase name").fill("Shopping for a Civic");
  await button(page, "Create purchase").click();
  await field(page, "Dealer name").fill("Sunrise Motors");
  await field(page, "VIN or stock number (optional)").fill("CS423");
  await button(page, "Written quote").click();
  await field(page, "Dealer text (optional)").fill(written);
  await button(page, "Find figures").click();
  await button(page, "Use these figures").click();
  if (!keepSource) await field(page, "Dealer text (optional)").clear();
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await button(page, "Save offer").click();
  await expect(page.getByText("1 of 1 comparable")).toBeVisible();
}

test("a held stock reference pauses a garage car without a contact and opens the actual mail", async ({ page }) => {
  await garagePrice(page, true);
  await page.goto("/inbox");
  await field(page, "Shopping email").fill("buyer@shopping.example");
  await field(page, "Registration ZIP").fill("85004");
  await button(page, "Start shopping inbox").click();
  await button(page, "Add dealer").click();
  await page.getByLabel("Choose a car").selectOption("");
  await field(page, "Dealer name").fill("Pine Motors");
  await field(page, "Vehicle").fill("Civic");
  await field(page, "Stock number or VIN").fill("CS4237");
  await field(page, "Dealer email").fill("pine@dealer.example");
  await button(page, "Save contact").click();
  const summary = page.locator(".mail-comparison");
  await expect(summary).toContainText("Sunrise Motors");
  await button(page, "Add reply").click();
  const message = "From: unknown@dealer.example\r\nTo: buyer@shopping.example\r\nSubject: Stock CS423\r\n" +
    "Message-ID: <one@dealer.example>\r\n\r\nCheck the new terms.";
  await dialog(page).locator("input[type=file]").setInputFiles({
    name: "saved.eml", mimeType: "message/rfc822", buffer: Buffer.from(message),
  });
  await expect(button(page, "Review held mail")).toBeVisible();
  await expect(summary).toContainText("No current cash offers");
  await summary.getByRole("link", { name: "Compare offers" }).click();
  const update = page.getByRole("region", { name: "Shopping inbox update" });
  await expect(update).toContainText("Sunrise Motors");
  await update.getByRole("link", { name: "Open shopping inbox" }).click();
  await expect(button(page, "Review held mail")).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  await button(page, "Review held mail").click();
  await expect(dialog(page)).toContainText("Sunrise Motors");
  await expect(button(page, "File for review")).toHaveCount(0);
  await button(page, "Decide later").click();
  await page.reload();
  await expect(summary).toContainText("No current cash offers");
  await button(page, "Review held mail").click();
  await button(page, "Keep aside").click();
  await expect(summary).toContainText("$27,125");
  await expect(page.getByRole("button", { name: /Open Sunrise/ })).toHaveCount(0);

  // A known contact can also mention the unlinked price. Keep the reply
  // with its sender and name the held car before releasing the price.
  await button(page, "Add reply").click();
  await field(page, "Dealer reply").fill("Stock CS423 sold. Can we talk about another car?");
  await button(page, "Save reply").click();
  await expect(page.locator(".mail-focus")).toContainText("Check the car");
  await expect(summary).toContainText("No current cash offers");
  await expect(page.locator(".mail-thread")).toContainText("Sunrise Motors · CS423");
  await button(page, "Review before setting aside").click();
  await expect(dialog(page)).toContainText("Sunrise Motors · CS423");
  await expect(button(page, "No changes to these offers")).toBeDisabled();
  await expect(button(page, "Set aside for CS4237 only")).toBeEnabled();
  await button(page, "Back").click();
  await expect(summary).toContainText("No current cash offers");
  await button(page, "Review before setting aside").click();
  await button(page, "Set aside for CS4237 only").click();
  await expect(dialog(page)).toHaveCount(0);
  await page.reload();
  await expect(summary).toContainText("No current cash offers");
  await expect(page.locator(".mail-thread")).toContainText("Sunrise Motors · CS423");
});

test("a manually confirmed price needs its written terms before it can lead a shopping purchase", async ({ page }) => {
  await garagePrice(page);
  await page.goto("/inbox");
  await expect(page.getByRole("heading", { name: "Start with Shopping for a Civic" })).toBeVisible();
  await expect(page.locator(".mail-start")).toContainText("Sunrise Motors");
  await expect(page.locator(".mail-start")).toContainText("dealer text");
  await field(page, "Shopping email").fill("buyer@shopping.example");
  await field(page, "Registration ZIP").fill("85004");
  await button(page, "Start shopping inbox").click();
  await button(page, "Add dealer").click();
  await field(page, "Dealer email").fill("sales@sunrise.example");
  await button(page, "Save contact").click();
  const summary = page.locator(".mail-comparison");
  await expect(summary).toContainText("No current cash offers");
  await expect(summary).not.toContainText("27,125");
  await expect(summary).toContainText("Sunrise Motors");
  await expectAccessible(page);
  await button(page, "View brief").click();
  await expect(dialog(page)).toContainText("Get written terms");
  await expect(dialog(page)).not.toContainText("27,125");
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(summary).toContainText("No current cash offers");
  await summary.getByRole("button", { name: /Add dealer text.*Sunrise Motors/ }).click();
  const source = field(page, "Dealer text");
  await expect(source).toBeFocused();
  await expect(field(page, "Selling price")).toHaveValue("24500");
  await button(page, "Check figures").click();
  await expect(dialog(page)).toContainText("Add the dealer text");
  await source.fill(written + "\nA loan through us is required.");
  const reviewed = page.getByRole("checkbox", { name: /I reviewed/ });
  await expect(reviewed).not.toBeChecked();
  await reviewed.check();
  await button(page, "Check figures").click();
  await expect(dialog(page).locator(".issues")).toContainText("A loan through us is required.");
  // A replacement from the seller still needs separate review.
  await source.fill(written);
  await expect(reviewed).not.toBeChecked();
  await reviewed.check();
  await button(page, "Check figures").click();
  await expect(dialog(page)).toContainText("Ready to compare");
  await button(page, "Save changes").click();
  await expect(summary).toContainText("$27,125");
  await expect(summary.getByRole("button", { name: /Add dealer text/ })).toHaveCount(0);
  await page.reload();
  await expect(summary).toContainText("One reviewed price");
  const inbox = page.url();
  await summary.getByRole("link", { name: "Compare offers" }).click();
  await expect(page.locator("main")).toContainText("$27,125");
  await page.goto(inbox);
  await expect(page.locator(".mail-focus")).toContainText("Reviewed in garage");
  await expect(page.locator(".mail-focus")).not.toContainText("Get a written cash price");
  await expect(button(page, "Review request")).toHaveCount(0);
  await expect(page.locator(".mail-counts")).toContainText("0 drafts ready");
  await button(page, "Review price update request").click();
  await expect(field(page, "Subject")).not.toHaveValue(/^Re:/);
  await expect(field(page, "Message")).toHaveValue(/stock CS423.*85004/);
  await expect(field(page, "Message")).not.toHaveValue(/27,125|27125|Sunrise|24,500/);
  await button(page, "Save draft").click();
  await expect(button(page, "Review saved draft")).toBeVisible();
  await button(page, "Add reply").click();
  await field(page, "Dealer reply").fill("Stock CS423 is no longer available.");
  await button(page, "Save reply").click();
  await expect(page.locator(".mail-focus")).not.toContainText("Reviewed in garage");
  await expect(summary).toContainText("No current cash offers");
  await expect(button(page, "Retire offer")).toBeVisible();
  await expect(summary).not.toContainText("27,125");
  await summary.getByRole("link", { name: "Compare offers" }).click();
  await expect(page.locator("main")).not.toContainText("1 of 1 comparable");
  await expect(page.locator("main")).toContainText(/inbox/i);
});

test("a garage winner without a conversation opens from the brief and is in the actual offline file", async ({ page, context }, testInfo) => {
  await garagePrice(page, true);
  await page.goto("/inbox");
  await field(page, "Shopping email").fill("buyer@shopping.example");
  await field(page, "Registration ZIP").fill("85004");
  await button(page, "Start shopping inbox").click();
  await button(page, "Add dealer").click();
  await page.getByLabel("Choose a car").selectOption("");
  await field(page, "Dealer name").fill("Pine Motors");
  await field(page, "Vehicle").fill("2027 Civic");
  await field(page, "Stock number or VIN").fill("CS4237");
  await field(page, "Dealer email").fill("pine@dealer.example");
  await button(page, "Save contact").click();
  await button(page, "Add reply").click();
  const more = written.replace("24,500", "25,500").replace("27,125", "28,125");
  await field(page, "Dealer reply").fill("Stock CS4237. ZIP 85004.\n" + more);
  await button(page, "Save reply").click();
  await button(page, "Review price").click();
  await dialog(page).getByRole("checkbox").check();
  await button(page, "Add to Compare").click();
  const summary = page.locator(".mail-comparison");
  await expect(summary).toContainText("Lowest of 2 · Sunrise Motors");
  await page.reload();
  await button(page, "View brief").click();
  const doc = dialog(page);
  await expect(doc.getByRole("heading", { name: /27,125 · Sunrise Motors/ })).toBeVisible();
  const selected = doc.getByRole("button", { name: /Sunrise Motors.*CS423\b/ });
  await expect(selected).toContainText("$27,125");
  await expect(selected).toContainText("Dealer date unknown");
  await expect(doc.getByRole("button", { name: /Pine Motors.*CS4237/ })).toContainText("$28,125");
  await expectAccessible(page);
  const pending = page.waitForEvent("download");
  await button(page, "Save offline brief").click();
  const download = await pending;
  expect(download.suggestedFilename()).toMatch(/^outthedoor-brief-[0-9-]+\.html$/);
  const file = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(file);
  const html = await readFile(file, "utf8");
  expect(html).not.toMatch(/buyer@|pine@|85004|Sales price|No financing|<script|days ago/i);
  await selected.click();
  await expect(doc.getByRole("heading", { name: "Sunrise Motors" })).toBeVisible();
  await expect(doc).toContainText("CS423");
  await expect(doc).toContainText("$27,125");
  await expect(doc).not.toContainText("Pine Motors");
  await expect(doc.getByRole("link", { name: "Dealer visit sheet" })).toBeVisible();
  const copy = await context.newPage();
  const requests: string[] = [];
  copy.on("request", (request) => { if (!request.url().startsWith("file:")) requests.push(request.url()); });
  await context.setOffline(true);
  try {
    await copy.goto(pathToFileURL(file).href);
    await expect(copy.locator("article")).toHaveCount(2);
    const first = copy.locator("article").first();
    await expect(first).toContainText("Sunrise Motors");
    await expect(first).toContainText("CS423");
    await expect(first).toContainText("$27,125");
    await expect(first).toContainText("Dealer date unknown");
    await expect(copy.locator("article").last()).toContainText("$28,125");
    expect(await copy.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    expect(requests).toEqual([]);
  } finally {
    await context.setOffline(false);
    await copy.close();
  }
});
