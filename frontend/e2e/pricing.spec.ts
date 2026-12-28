import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./inspection";
import { pricingCase } from "./pricingCases";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const field = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });

async function check(page: Page, key: string) {
  await button(page, "Check a quote").click();
  await field(page, "Dealer text").fill(pricingCase(key));
  await button(page, "Check quote").click();
  await expect(field(page, "Reply to the dealer")).toBeVisible();
}

async function save(page: Page, dealer: string) {
  await button(page, "Save to garage").click();
  await field(page, "Dealer name").fill(dealer);
  await field(page, "Vehicle").fill("2026 Camry LE");
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await button(page, "Save offer").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

for (const [key, included] of [["D09", true], ["D10", false]] as const) {
  test("a deposit " + (included ? "already deducted" : "not yet subtracted") + " changes the comparison and budget", async ({ page }) => {
    await page.goto("/");
    await check(page, key);
    if (included) {
      await expect(page.getByRole("dialog").locator(".issues blockquote")).toContainText("already netted your $3,500 deposit");
      await expect(field(page, "Reply to the dealer")).toHaveValue(/before any deposit.*credit/);
      await expect(field(page, "Reply to the dealer")).not.toHaveValue(/3,500|netted/);
      await expect(button(page, "Check buyer’s order")).toHaveCount(0);
      await expect(button(page, "Ask about a deposit")).toHaveCount(0);
      await expectAccessible(page);
    } else {
      await expect(button(page, "Check buyer’s order")).toBeVisible();
    }
    await save(page, "Pine");
    await check(page, "V01");
    await save(page, "Summit");
    await button(page, "Edit purchase").click();
    await field(page, "Out-the-door budget (optional)").fill("30800");
    await button(page, "Save changes").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.reload();
    const main = page.getByRole("main");
    await expect(main).toContainText(included ? "1 of 2 comparable" : "2 of 2 comparable");
    await expect(main).toContainText(included ? "$162 over budget" : "$50 under budget");
    if (included) {
      await expect(main).toContainText("Summit has the lowest reviewed cash total");
      await expect(main).not.toContainText("Price gap");
      await expect(main).not.toContainText("$50 under budget");
      await expect(main.getByRole("link", { name: /Dealer visit sheet/ })).toHaveCount(0);
    } else {
      await expect(page.getByRole("heading", { name: "Price gap $212" })).toBeVisible();
    }
  });
}

test("an unverified cost prevents order review even under a financing condition", async ({ page }) => {
  await page.goto("/");
  for (const [id, detail] of [
    ["S14", /inspection/], ["S18", /tax/], ["S16", /without.*code/], ["S08", /membership/],
  ] as const) {
    await check(page, id);
    await expect(button(page, "Check financing-only order")).toHaveCount(0);
    await expect(button(page, "Check buyer’s order")).toHaveCount(0);
    await expect(field(page, "Reply to the dealer")).toHaveValue(detail);
    page.once("dialog", prompt => void prompt.accept());
    await button(page, "Close").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
});
