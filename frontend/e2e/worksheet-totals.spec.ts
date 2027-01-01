import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./inspection";
import { add, click, dialog, message, paste, start } from "./shoppingInbox";

const car = "2027 Mazda CX-5 Select AWD";
const sheet = [
  "Stock QT-17. Registration ZIP 85004.", "Selling price $28,320", "Doc fee $225",
  "Sales tax $1,770", "Title and registration $185", "Out the door $30,500",
  "No required add-ons. No dealer financing or trade-in required.",
].join("\n");

async function quote(page: Page, text: string) {
  await start(page);
  await add(page, "West Mazda", car, "QT-17");
  await paste(page, text);
  return page.locator(".mail-focus");
}

test("correct a repeated worksheet before any draft about a nonexistent difference", async ({ page }) => {
  const focus = await quote(page, sheet + "\n\n" + sheet);
  await expect(focus).toContainText("Check repeated charges");
  await expect(focus).not.toContainText(/2,180|32,680/);
  await expect(page.getByRole("button", { name: "Review follow-up" })).toHaveCount(0);
  await click(page, "View brief");
  await expect(dialog(page)).toContainText("Check repeated charges");
  await expect(dialog(page)).not.toContainText(/2,180|32,680|difference/);
  await click(page, "Back to inbox");
  await click(page, "Correct figures");
  for (const n of [6, 5, 4]) await click(page, "Remove item " + n);
  await click(page, "Check my figures");
  const form = dialog(page);
  await expect(form.locator(".quote-text")).toContainText(/Doc fee.*Doc fee/s);
  await form.getByRole("checkbox").check();
  await click(page, "Add to Compare");
  await expect(page.locator(".mail-comparison")).toContainText("$30,500");
  await page.reload();
  await expect(page.locator(".mail-comparison")).toContainText("$30,500");
});

test("check a grouped fee and its components first, while a genuine gap still has a useful question", async ({ page }) => {
  const focus = await quote(page, sheet.replace("Out the door", "Title $15\nRegistration $170\nOut the door"));
  await expect(focus).toContainText("Check repeated charges");
  await expect(focus).not.toContainText(/185 difference|30,685/);
  await expect(focus).toContainText("Registration $170");
  await expectAccessible(page);
  await expect(page.getByRole("button", { name: "Review follow-up" })).toHaveCount(0);
  await add(page, "East Mazda", car, "QT-22");
  await paste(page, sheet.replace("QT-17", "QT-22").replace("30,500", "31,000"));
  await expect(focus).toContainText("The amounts differ");
  await click(page, "Review follow-up");
  expect(await message(page).inputValue()).toMatch(/30,500.*31,000.*500 difference/);
});
