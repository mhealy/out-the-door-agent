import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./inspection";
import { add, click, dialog, message, paste, start } from "./shoppingInbox";

const car = "2027 Mazda CX-5 Select AWD";
const cashSheet = [
  "Stock QT-17. Registration ZIP 85004.", "Selling price $28,320", "Doc fee $225",
  "Sales tax $1,770", "Title and registration $185", "Out the door $30,500",
  "No required add-ons. This is our cash price. Valid through January 8, 2097.",
].join("\n");

async function quote(page: Page, body = cashSheet) {
  await start(page);
  await add(page, "West Mazda", car, "QT-17");
  await paste(page, body);
  await expect(page.locator(".mail-focus")).toContainText("$");
}

test("ask only about cash or review an answer already verified with the dealer", async ({ page }) => {
  await quote(page);
  await click(page, "Review follow-up");
  const body = await message(page).inputValue();
  expect(body).toContain("$30,500");
  expect(body).toContain("QT-17");
  expect(body).toContain("85004");
  expect(body).toMatch(/financing.*trade-in.*eligibility/);
  expect(body.match(/\?/g)).toHaveLength(1);
  expect(body).not.toMatch(/itemiz|selling price|what registration|cutoff/i);
  await click(page, "Close");
  await click(page, "I confirmed cash terms");
  await expect(dialog(page)).toContainText("Check the written price");
  await expect(dialog(page)).toContainText("$30,500");
  await expect(dialog(page)).toContainText("This is our cash price.");
  const save = dialog(page).getByRole("button", { name: "Add to Compare" });
  await expect(save).toBeDisabled();
  await expectAccessible(page);
  await dialog(page).getByRole("checkbox").check();
  await save.click();
  await expect(page.locator(".mail-comparison")).toContainText("$30,500");
  await page.reload();
  await expect(page.locator(".mail-comparison")).toContainText("$30,500");
});

test("a priced protection row is a product question, never a general cash shortcut", async ({ page }) => {
  const protection = cashSheet.replace("Out the door $30,500", "Paint and fabric protection $995\nOut the door $31,495");
  await quote(page, protection);
  await expect(page.getByRole("button", { name: "I confirmed cash terms" })).toHaveCount(0);
  await click(page, "Review follow-up");
  const body = await message(page).inputValue();
  expect(body).toMatch(/required/i);
  expect(body).toMatch(/without optional/i);
  expect(body).toMatch(/financing.*trade-in/);
  expect(body).not.toMatch(/itemiz|what registration|selling price|difference|paint|\$/i);
  await click(page, "Close");
  await expect(page.getByRole("button", { name: "Review price" })).toHaveCount(0);
});

const terms = "No financing, trade or rebate required on QT-17. We used 85004. Good through January 8, 2097.";

async function record(page: Page, first = false) {
  await click(page, first ? "Review request" : "Review follow-up");
  if (!first) {
    await expect(message(page)).toHaveValue(/QT-17.*85004.*\$30,500.*January 8, 2097.*financing.*trade-in.*eligibility/);
  }
  await click(page, "I sent it myself");
  await dialog(page).getByRole("checkbox").check();
  await click(page, "Record sent");
  await expect(dialog(page)).toHaveCount(0);
}

test("one short answer completes the dated cash worksheet only after checking both messages", async ({ page }) => {
  await start(page);
  await add(page, "East Mazda", car, "QT-22");
  await paste(page, cashSheet.replace("QT-17", "QT-22").replace("28,320", "28,820").replace("30,500", "31,000")
    .replace("This is our cash price.", "No dealer financing or trade-in required."));
  await click(page, "Review price");
  await dialog(page).getByRole("checkbox").check();
  await click(page, "Add to Compare");
  const board = page.locator(".mail-comparison");
  await expect(board).toContainText("$31,000");
  await add(page, "West Mazda", car, "QT-17");
  await record(page, true);
  await paste(page, cashSheet.replace("QT-17.", "QT-17. VIN JM3KFBCM9V0123456."));
  await record(page);
  await paste(page, terms);
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("Check the dealer’s confirmation");
  await expect(focus).toContainText("$30,500");
  await expect(focus).toContainText(terms);
  await expect(focus.getByRole("button", { name: "Review follow-up" })).toHaveCount(0);
  await expect(board).not.toContainText("$30,500");
  await page.reload();
  await click(page, "Review price");
  const form = dialog(page);
  await expect(form).toContainText("does your $30,500");
  await expect(form).toContainText(terms);
  await expect(form).toContainText("This is our cash price.");
  await expect(form.getByRole("button", { name: "Edit figures" })).toHaveCount(0);
  const accept = form.getByRole("button", { name: "Add to Compare" });
  await expect(accept).toBeDisabled();
  await expectAccessible(page);
  await form.getByRole("checkbox", { name: /QT-17.*JM3KFBCM9V0123456.*same worksheet/ }).check();
  await accept.click();
  await expect(board).toContainText("$30,500");
  await page.reload();
  await expect(board).toContainText("$30,500");
  await expect(board).toContainText("$500");
  await focus.getByText("Dealer confirmation", { exact: true }).click();
  await expect(focus.getByText(terms)).toBeVisible();
  await paste(page, "Correction for stock QT-17. You must finance with us.");
  await expect(board).toContainText("$31,000");
  await expect(board).not.toContainText("$30,500");
});

test("an edited question and matching answer cannot extend the original deadline", async ({ page }) => {
  await quote(page);
  await click(page, "Review follow-up");
  const draft = await message(page).inputValue();
  expect(draft).toContain("January 8, 2097");
  await message(page).fill(draft.replace("January 8", "January 9"));
  await click(page, "I sent it myself");
  await dialog(page).getByRole("checkbox").check();
  await click(page, "Record sent");
  await expect(dialog(page)).toHaveCount(0);
  await paste(page, terms.replace("January 8", "January 9"));
  await expect(page.locator(".mail-focus")).toBeVisible();
  await expect(page.locator(".mail-focus")).not.toContainText("Check the dealer’s confirmation");
  await expect(page.getByRole("button", { name: "Review price", exact: true })).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).not.toContainText("$30,500");
});

for (const [name, answer] of [
  ["new amount", terms + "\nWheel locks 495"],
  ["different ZIP", terms.replace("85004", "85005")],
  ["changed date", terms.replace("January 8", "January 9")],
  ["new condition", terms + " You must finance with us."],
]) test("a short answer with a " + name + " cannot bring back the previous price", async ({ page }) => {
  await quote(page);
  await record(page);
  await paste(page, answer);
  await expect(page.locator(".mail-focus")).toBeVisible();
  await expect(page.locator(".mail-focus")).not.toContainText("Check the dealer’s confirmation");
  await expect(page.getByRole("button", { name: "Review price", exact: true })).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).not.toContainText("$30,500");
});

test("a complete three-part answer can be reviewed until the dealer adds a bank condition", async ({ page }) => {
  const answer = cashSheet.replace("This is our cash price.", "Does it require dealer financing, a trade-in or special eligibility?\nNo to all three.");
  await quote(page, answer);
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("Ready for your review");
  await click(page, "Review price");
  await dialog(page).getByRole("checkbox").check();
  await click(page, "Add to Compare");
  const current = page.locator(".mail-comparison");
  await expect(current).toContainText("$30,500");
  await paste(page, answer + "\nTo get this price you have to use our bank.");
  await expect(focus).toContainText("you have to use our bank");
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await page.reload();
  await expect(current).not.toContainText("$30,500");
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/lender|financ/i);
  await expect(message(page)).not.toHaveValue(/difference|\$30,500|we have to use/i);
});

test("a new financing requirement pauses the earlier cash approval after reload", async ({ page }) => {
  const first = cashSheet.replace("This is our cash price.", "No dealer financing or trade-in required.");
  await quote(page, first);
  await click(page, "Review price");
  await dialog(page).getByRole("checkbox").check();
  await click(page, "Add to Compare");
  const board = page.locator(".mail-comparison");
  await expect(board).toContainText("$30,500");
  await paste(page, first + "\nDealer financing is now required.");
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("conflicting instructions about required financing");
  await page.reload();
  await expect(focus).toContainText("Dealer financing is now required.");
  await expect(focus).toContainText("No dealer financing or trade-in required.");
  await expect(focus).not.toContainText("I confirmed cash terms");
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await expect(board).not.toContainText("$30,500");
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/lender|financing/i);
  await expect(message(page)).not.toHaveValue(/difference|reconcile|\$/i);
});
