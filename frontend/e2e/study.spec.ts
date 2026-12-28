import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./inspection";

const study = "../demo/study/";
const packets: Record<string, { documents: [string, string][] }> =
  JSON.parse(readFileSync(study + "packets.json", "utf8"));
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const field = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });
const review = (page: Page) => page.getByRole("checkbox", { name: /I reviewed/ });
const inbox = (page: Page) => button(page, "Inbox");
const dialog = (page: Page) => page.getByRole("dialog");

// Dry runs exercise the actual participant documents. These are mechanical
// checks of the product and materials, never observations of real buyers.
async function start(page: Page, text: string) {
  await button(page, "Check a quote").click();
  await field(page, "Dealer text").fill(text);
  await button(page, "Check quote").click();
  await expect(field(page, "Reply to the dealer")).toBeVisible();
}

for (const [code, stock, written, product, change] of [
  ["14", "PS415", "$29,500.00", "Protection package", "$895.00"],
  ["26", "RG312", "$34,400.00", "", ""],
  ["38", "PS415", "$29,500.00", "", ""],
  ["52", "RG312", "$34,400.00", "Key protection", "$645.00"],
]) {
  test("dry run buyer packet " + code, async ({ page, isMobile }) => {
    if (isMobile) await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/");
    const [[, quote], [, order]] = packets[code].documents;
    await start(page, quote);
    await button(page, "Check buyer’s order").click();
    await review(page).check();
    await button(page, "Continue to order").click();
    await button(page, "Read an order").click();
    await field(page, "Order text").fill(order);
    await button(page, "Find amounts").click();
    const line = (index: number) => page.getByRole("combobox", { name: "Use amount " + index, exact: true });
    await button(page, "Match 2 unchanged amounts").click();
    if (product) {
      await line(3).selectOption("2");
      await line(4).selectOption("charge");
      await field(page, "Name for amount 4").fill(product);
    } else await button(page, "Combine 3 amounts").click();
    await line(product ? 5 : 6).selectOption("total");
    await button(page, "Review choices").click();
    await dialog(page).getByRole("radio", { name: "Use order ID " + stock }).check();
    await page.getByRole("checkbox", { name: /I checked each selection/ }).check();
    await button(page, "Apply to order check").click();
    const result = page.getByRole("region", { name: "Order breakdown" });
    await expect(result).toContainText(written);
    if (product) {
      await expect(result).toContainText("Same total, different charges");
      await expect(result).toContainText(product);
      await expect(result).toContainText("−" + change);
      await expect(result).toContainText("+" + change);
    } else {
      await expect(dialog(page)).toContainText("The entered lines match");
      await expect(result).not.toContainText("Questions for the dealer");
    }
    await expect(dialog(page)).toContainText("Vehicle ID matches.");
    expect(await dialog(page).evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    await expectAccessible(page);
  });
}

test("dry run buyer packet 67 with a cash purchase", async ({ page }) => {
  await page.goto("/");
  for (const [dealer, text] of packets["67"].documents) {
    await start(page, text);
    await expect(button(page, dealer === "Grove" ? "Check buyer’s order" : "Check financing-only order")).toBeVisible();
    await button(page, "Save to garage").click();
    await field(page, "Dealer name").fill(dealer);
    await field(page, "Vehicle").fill("2026 Civic Sport");
    await review(page).check();
    await button(page, "Save offer").click();
    await expect(dialog(page)).toHaveCount(0);
  }
  await expect(page.getByRole("link", { name: /Dealer visit sheet/ })).toContainText("Grove");
  await expect(page.getByRole("button", { name: /Review Cedar Point/ })).toContainText("Conditional");
  await expect(page.getByRole("button", { name: /Review Grove/ })).toContainText("$26,900");
});

test("dry run packet 81 from three newest-first email attachments", async ({ page }) => {
  await page.goto("/");
  await inbox(page).click();
  const file = page.waitForEvent("filechooser");
  await button(page, "Choose files").click();
  await (await file).setFiles(["01-cumberland.eml", "02-cumberland.eml", "03-evergreen.eml"]
    .map(name => study + "mail/" + name));
  await expect(dialog(page)).toContainText("3 messages");
  const begin = async () => {
    await button(page, "Review quote").first().click();
    await button(page, "Check quote").click();
    await button(page, "Save to garage").click();
  };
  await begin();
  await field(page, "Dealer name").fill("Cumberland");
  await field(page, "Vehicle").fill("2026 Civic Sport");
  await review(page).check();
  await button(page, "Save offer").click();
  await expect(page.getByRole("button", { name: /Review Cumberland/ })).toContainText("30,500");
  await inbox(page).click();
  await begin();
  await page.getByRole("button", { name: /Update Cumberland/ }).click();
  await expect(dialog(page)).toContainText("Which quote is current?");
  await expect(dialog(page)).toContainText("This replaces the previous quote");
  await page.getByRole("radio", { name: /Keep the saved quote/ }).check();
  await button(page, "File in history").click();
  await expect(dialog(page)).toHaveCount(0);
  await inbox(page).click();
  await begin();
  await field(page, "Dealer name").fill("Evergreen");
  await review(page).check();
  await button(page, "Save offer").click();
  await expect(page.getByRole("link", { name: /Dealer visit sheet/ })).toContainText("Evergreen");
  await expect(page.getByRole("heading", { name: "Price gap $400" })).toBeVisible();
  await page.getByRole("button", { name: /Review Cumberland/ }).click();
  await expect(dialog(page)).toContainText("30,500");
  await dialog(page).getByText(/Filed as earlier.*29,500/).click();
  await expect(dialog(page)).toContainText("Stock #PS415");
});
