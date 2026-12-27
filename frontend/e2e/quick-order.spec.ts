import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./inspection";

const b = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const f = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });
const dialog = (page: Page) => page.getByRole("dialog");
const review = (page: Page) => page.getByRole("checkbox", { name: /I reviewed/ });
const quote = "Stock #PS415. Selling price $27,100. Doc fee $175 plus $2,225 for tax, title and registration. " +
  "No required add-ons. Cash out the door $29,500, no financing or trade required.";

async function start(page: Page, text = quote) {
  await page.goto("/");
  await b(page, "Check a quote").click();
  await f(page, "Dealer text").fill(text);
  await b(page, "Check quote").click();
  await expect(f(page, "Reply to the dealer")).toBeVisible();
}

async function compare(page: Page) {
  await b(page, "Check buyer’s order").click();
  await expect(b(page, "Continue to order")).toBeDisabled();
  await expect(dialog(page)).toContainText("PS415");
  await review(page).check();
  await b(page, "Continue to order").click();
  await expect(f(page, "Buyer’s order total")).toBeEmpty();
}

test("a single temporary quote reveals equal and opposite changes without a garage", async ({ page }) => {
  await start(page);
  const posts: string[] = [];
  page.on("request", (r) => { if (r.method() === "POST") posts.push(r.postData() ?? ""); });
  await compare(page);
  expect(posts).toHaveLength(1);
  expect(posts[0]).toContain('"reviewed":true');
  await expect(f(page, "Dealer name")).toHaveCount(0);
  await f(page, "Buyer’s order total").fill("29500");
  await f(page, "VIN or stock number on order").fill("PS415");
  await expect(dialog(page)).toContainText("Still check each line");
  await b(page, "Change tax, title and registration on order").click();
  await f(page, "tax, title and registration on order").fill("1330");
  for (const name of [/^Selling price /, /^Doc fee /]) await page.getByRole("checkbox", { name }).check();
  await b(page, "Add order item").click();
  await f(page, "New item 1 name").fill("Protection package");
  await f(page, "New item 1 amount").fill("895");
  const result = page.getByRole("region", { name: "Order breakdown" });
  await expect(result).toContainText("Same total, different charges");
  await expect(result).toContainText("−$895.00");
  await expect(result).toContainText("+$895.00");
  await expect(dialog(page)).not.toContainText("Totals match.");
  await result.getByText("Questions for the dealer").click();
  await expect(result.locator("blockquote")).toContainText("Protection package");
  await expect(result.locator("blockquote")).not.toContainText("overcharge");
  expect(posts).toHaveLength(1);
  await expectAccessible(page);
  await b(page, "Back to quote").click();
  await b(page, "Resume order check").click();
  await expect(f(page, "New item 1 name")).toHaveValue("Protection package");
  await b(page, "Back to quote").click();
  page.once("dialog", (d) => d.dismiss());
  await b(page, "Edit figures").click();
  await expect(b(page, "Resume order check")).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await b(page, "Edit figures").click();
  await b(page, "Check figures").click();
  await expect(b(page, "Check buyer’s order")).toBeVisible();
  await expect(b(page, "Resume order check")).toHaveCount(0);
  expect(posts.join("")).not.toMatch(/Protection package|1330|895/);
});

test("temporary order capture stays local, survives a cancelled replacement and can lead into saving", async ({ page }) => {
  await start(page);
  await compare(page);
  const posts: string[] = [];
  page.on("request", (r) => { if (r.method() === "POST") posts.push(r.postData() ?? ""); });
  await b(page, "Read an order").click();
  await f(page, "Order text").fill("Private buyer note\nOTD $30,455.55");
  await b(page, "Find amounts").click();
  await b(page, "Use as Order total").click();
  await b(page, "Review choices").click();
  await page.getByRole("checkbox", { name: /I checked each selection/ }).check();
  await b(page, "Apply to order check").click();
  await expect(dialog(page)).toContainText("$955.55 above");
  await b(page, "Read an order").click();
  await f(page, "Order text").fill("OTD $25,000");
  page.once("dialog", (d) => d.accept());
  await page.keyboard.press("Escape");
  await expect(f(page, "Buyer’s order total")).toHaveValue("30455.55");
  expect(posts).toEqual([]);
  await b(page, "Save quote").click();
  await expect(dialog(page)).toContainText("Order entries");
  await f(page, "Dealer name").fill("East Motors");
  await f(page, "Vehicle").fill("Civic");
  await expect(review(page)).not.toBeChecked();
  await review(page).check();
  await b(page, "Save offer").click();
  await page.getByRole("link", { name: /Dealer visit sheet/ }).click();
  await expect(f(page, "Buyer’s order total")).toHaveValue("30455.55");
  await expect(page.locator("main")).toContainText("$955.55 above");
  expect(posts.join("")).not.toMatch(/30455|30,455|Private buyer/);
  await page.reload();
  await expect(f(page, "Buyer’s order total")).toBeEmpty();
});

test("a price excluding tax never becomes the baseline for a temporary order", async ({ page }) => {
  await start(page, quote + " Your county tax will be collected separately.");
  await expect(b(page, "Check buyer’s order")).toHaveCount(0);
  await expect(b(page, "Save to garage")).toBeVisible();
});

for (const swap of [false, true]) {
  test(`an itemized government subtotal ${swap ? "reveals an offsetting product" : "does not create three fictitious changes"}`, async ({ page }) => {
    await start(page, "Stock #PS415, 2026 Civic Sport. We can do $27,100 selling price, $175 doc fee plus " +
      "$2,225 for tax, title and registration. No required add-ons. Cash out the door $29,500, no financing or trade required.");
    await compare(page);
    const calls: string[] = [];
    page.on("request", (r) => { if (r.method() !== "GET") calls.push(r.url()); });
    await b(page, "Read an order").click();
    await f(page, "Order text").fill("Buyer’s order · Cumberland · Stock #PS415 · 2026 Civic Sport\n" +
      "Selling price $27,100\nDoc fee $175\nState sales tax " + (swap ? "$1,055" : "$1,950") +
      "\nTitle fee $100\nRegistration $175\n" + (swap ? "Protection package $895\n" : "") + "Total $29,500");
    await b(page, "Find amounts").click();
    const line = (n: number) => page.getByRole("combobox", { name: "Use amount " + n, exact: true });
    const assertFits = async () => {
      expect(await dialog(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    };
    if (swap) await page.setViewportSize({ width: 320, height: 568 });
    await b(page, "Match 2 unchanged amounts").click();
    await assertFits();
    await b(page, "Combine 3 amounts").click();
    await expect(b(page, "Review choices")).toBeDisabled();
    await b(page, "Undo grouping").click();
    await expect(line(3)).toHaveValue("");
    await expect(line(2)).toHaveValue("1");
    await b(page, "Combine 3 amounts").click();
    if (swap) {
      await line(6).selectOption("charge");
      await f(page, "Name for amount 6").fill("Protection package");
    }
    await line(swap ? 7 : 6).selectOption("total");
    await b(page, "Review choices").click();
    await expect(dialog(page)).toContainText("Title fee");
    await assertFits();
    await expect(dialog(page)).toContainText(swap ? "$1,330.00" : "$2,225.00");
    await dialog(page).getByRole("radio", { name: "Use order ID PS415" }).check();
    await page.getByRole("checkbox", { name: /I checked each selection/ }).check();
    await b(page, "Apply to order check").click();
    await expect(f(page, "VIN or stock number on order")).toHaveValue("PS415");
    const result = page.getByRole("region", { name: "Order breakdown" });
    await expect(result).toContainText("$29,500.00");
    if (swap) {
      await expect(result).toContainText("Same total, different charges");
      await expect(result).toContainText("−$895.00");
      await expect(result).toContainText("+$895.00");
      await result.getByText("Questions for the dealer").click();
      await expect(result.locator("blockquote")).toContainText("Protection package adds $895.00. Is it required?");
    } else {
      await expect(dialog(page)).toContainText("The entered lines match");
      await expect(result).not.toContainText("different charges");
      await expect(result.getByText("Questions for the dealer")).toHaveCount(0);
    }
    await assertFits();
    await expect(dialog(page)).toContainText("State sales tax");
    await expect(dialog(page)).toContainText("Title fee");
    await expectAccessible(page);
    await b(page, "Reset tax, title and registration on order").click();
    await expect(dialog(page)).toContainText("2 of 3 checked");
    await expect(dialog(page)).not.toContainText("State sales tax");
    expect(calls).toHaveLength(0);
  });
}
