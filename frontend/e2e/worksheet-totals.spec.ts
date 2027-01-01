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

test("pre-tax subtotal explains this quote, while a later exclusion or wrong sum still holds it", async ({ page }) => {
  const subtotal = sheet.replace("No required", "Total before tax: $28,730\nNo required");
  const focus = await quote(page, subtotal);
  await expect(focus).toContainText("Ready for your review");
  await expect(focus).not.toContainText("59,230");
  await click(page, "Review price");
  await expect(dialog(page)).toContainText("Total before tax: $28,730");
  await dialog(page).getByRole("checkbox").check();
  await click(page, "Add to Compare");
  await expect(page.locator(".mail-comparison")).toContainText("$30,500");
  await page.reload();
  await expect(page.locator(".mail-comparison")).toContainText("$30,500");

  await paste(page, subtotal + "\nThis price is before tax.");
  await expect(page.locator(".mail-comparison")).not.toContainText("$30,500");
  await expect(focus).toContainText(/may exclude/i);
  await expect(focus).toContainText("This price is before tax.");
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await click(page, "Review follow-up");
  expect(await message(page).inputValue()).not.toMatch(/difference|28,730|59,230/);
  await page.keyboard.press("Escape");

  await add(page, "South Mazda", car, "QT-24");
  await paste(page, subtotal.replace("QT-17", "QT-24").replace("28,730", "28,730.01"));
  await expect(focus).toContainText("Check the subtotal");
  await expect(focus).toContainText("Total before tax: $28,730.01");
  await expect(focus).not.toContainText(/59,230|difference/);
  await expect(page.getByRole("button", { name: "Review follow-up" })).toHaveCount(0);
});

test("verify both discounts before using the price or asking the dealer to explain it", async ({ page }) => {
  const text = sheet.replace("Selling price", [
    "MSRP $30,120", "Less dealer discount $1,300", "Less internet discount $500", "Selling price",
  ].join("\n"));
  const focus = await quote(page, text);
  await expect(focus).toContainText("Ready for your review");
  await expect(focus).not.toContainText(/29,200|difference/);
  await click(page, "Review price");
  await expect(dialog(page)).toContainText("Less internet discount $500");
  await dialog(page).getByRole("checkbox").check();
  await click(page, "Add to Compare");
  await expect(page.locator(".mail-toast")).toContainText("Price saved.");
  await page.reload();
  await expect(page.locator(".mail-comparison")).toContainText("$30,500");

  await paste(page, text.replace("30,500", "31,000") + "\nWith a cash purchase you lose the internet discount.");
  await expect(page.locator(".mail-comparison")).not.toContainText("$30,500");
  await expect(focus).toContainText("you lose the internet discount");
  await expect(focus).not.toContainText(/difference/);
  await click(page, "Review follow-up");
  expect(await message(page).inputValue()).toMatch(/discounts/i);
  expect(await message(page).inputValue()).not.toMatch(/difference/);
  await page.keyboard.press("Escape");
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);

  await add(page, "South Mazda", car, "QT-24");
  await paste(page, text.replace("QT-17", "QT-24").replace("30,120", "30,120.01"));
  await expect(focus).toContainText("Less dealer discount $1,300");
  await expect(focus).not.toContainText(/29,200|difference/);
  await click(page, "Review follow-up");
  expect(await message(page).inputValue()).toMatch(/discounts.*selling price.*separately/i);
  expect(await message(page).inputValue()).not.toMatch(/1,300|29,200|difference/i);
});

test("keep the printed discount sign and withhold the old offer after a cent changes", async ({ page }) => {
  const reduction = "Dealer Discount        1,750.00-";
  const text = sheet.replace("Selling price", "M.S.R.P.           30,070.00\n" + reduction + "\nSale price");
  const focus = await quote(page, text);
  await expect(focus).toContainText("Ready for your review");
  await click(page, "Review price");
  const d = dialog(page);
  await expect(d).toContainText(reduction);
  await expect(d).toContainText("$28,320");
  await expect(d).not.toContainText("$28,750");
  await d.getByRole("checkbox").check();
  await click(page, "Add to Compare");
  await expect(page.locator(".mail-toast")).toContainText("Price saved.");
  const board = page.locator(".mail-comparison");
  await page.reload();
  await expect(board).toContainText("$30,500");
  await paste(page, text.replace("1,750.00-", "1,750.01-"));
  await expect(board).not.toContainText("$30,500");
  await page.reload();
  await expect(focus).toContainText("1,750.01-");
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await expect(board).not.toContainText("$30,500");
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/discounts.*selling price.*separately/i);
  await expect(message(page)).not.toHaveValue(/1,750|28,750|difference/i);
});
