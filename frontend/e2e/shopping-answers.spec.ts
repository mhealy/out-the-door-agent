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
