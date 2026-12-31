import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, printedText } from "./inspection";

const b = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
const f = (p: Page, name: string) => p.getByRole("textbox", { name, exact: true });
const d = (p: Page) => p.getByRole("dialog");
const review = (p: Page) => p.getByRole("checkbox", { name: /I reviewed/ });
const initial = "Stock #PS415. Selling price $27,100. Doc fee $175 plus $2,225 for tax, title and registration. No required add-ons. Cash out the door $29,500, no financing or trade required.";
const revised = "This replaces the previous quote for this vehicle. " + initial.replace("27,100", "28,100").replace("29,500", "30,500");
const evergreen = initial.replace("PS415", "MM158").replace("27,100", "27,700").replace("29,500", "30,100");

async function check(p: Page, text: string) {
  await f(p, "Dealer text").fill(text);
  await b(p, "Check quote").click();
  await b(p, "Save to garage").click();
  await expect(d(p)).toContainText("Written total");
}

async function first(page: Page, text = initial) {
  await page.goto("/");
  await b(page, "Use my quotes").click();
  await b(page, "Check a quote first").click();
  await check(page, text);
  await f(page, "Dealer name").fill("Cumberland");
  await f(page, "Vehicle").fill("2026 Civic Sport");
  await review(page).check();
  await b(page, "Save offer").click();
  await expect(page.getByText("1 of 1 comparable")).toBeVisible();
}

async function addAlternative(page: Page) {
  await b(page, "Check a quote").click();
  await check(page, evergreen);
  await f(page, "Dealer name").fill("Evergreen");
  await review(page).check();
  await b(page, "Save offer").click();
  await expect(d(page)).toHaveCount(0);
}

test("a quick revision keeps history and replaces the old price throughout the purchase", async ({ page }) => {
  await first(page);
  await b(page, "Check a quote").click();
  await check(page, revised);
  await page.getByRole("button", { name: /Update Cumberland/ }).click();
  await expect(d(page)).toContainText("$1,000.00 higher");
  await expect(d(page)).toContainText("Selling price");
  await expect(b(page, "Save revision")).toBeDisabled();
  await page.getByRole("radio", { name: /Use the incoming quote/ }).check();
  await expect(review(page)).not.toBeChecked();
  await expectAccessible(page);
  await review(page).check();
  await b(page, "Save revision").click();
  await expect(page.getByText("1 of 1 comparable")).toBeVisible();
  const row = page.getByRole("button", { name: /Review Cumberland/ });
  await expect(row).toContainText("$30,500");
  await row.click();
  await expect(d(page)).toContainText("Since the previous quote");
  await expect(d(page)).toContainText("$1,000.00 higher");
  await d(page).getByText(/#1 · .*29,500 written total/).click();
  await expect(d(page)).toContainText(initial);
  await b(page, "Close").click();
  await addAlternative(page);
  await expect(page.getByText("2 of 2 comparable")).toBeVisible();
  await page.reload();
  const visit = page.getByRole("link", { name: /Dealer visit sheet/ });
  await expect(visit).toContainText("Evergreen");
  await page.getByRole("link", { name: "Compare", exact: true }).click();
  await expect(page.getByRole("region", { name: "Price difference" })).toContainText("$400 less at Evergreen");
  expect(await printedText(page)).not.toContain("29,500");
});

test("same dealer with no vehicle ID prompts before two prices can compete", async ({ page }) => {
  await first(page, initial.replace("Stock #PS415. ", ""));
  await b(page, "Check a quote").click();
  await check(page, initial.replace("Stock #PS415. ", "").replace("175", "525").replace("29,500", "29,850"));
  await f(page, "Dealer name").fill("CUMBERLAND");
  await expect(d(page)).toContainText(/both prices stay out/i);
  await page.getByRole("button", { name: /Update Cumberland/ }).click();
  await expect(d(page)).toContainText("Doc fee");
  await expect(d(page)).toContainText("$350.00 higher");
  await page.getByRole("radio", { name: /Use the incoming quote/ }).check();
  await review(page).check();
  await b(page, "Save revision").click();
  await expect(page.getByText("1 of 1 comparable")).toBeVisible();
  await expect(page.getByRole("button", { name: /Review Cumberland/ })).toContainText("$29,850");
});

test("separate duplicates cannot win after a third price, reload, or archive restore", async ({ page }) => {
  await first(page);
  await b(page, "Check a quote").click();
  await check(page, revised);
  await f(page, "Dealer name").fill("Cumberland");
  await review(page).check();
  const comparison = page.waitForRequest((r) => r.url().endsWith("/buyer/compare") && r.postDataJSON().offers.length === 2);
  await b(page, "Save separate offer").click();
  const data = (await comparison).postDataJSON();
  expect(data.possible_revisions).toEqual(data.offers.map((v: { id: string }) => v.id));
  expect(JSON.stringify(data)).not.toMatch(/Cumberland|2026 Civic/);
  await expect(page.getByText("0 of 2 comparable")).toBeVisible();
  await expect(page.getByRole("link", { name: /Dealer visit sheet/ })).toHaveCount(0);
  await addAlternative(page);
  await expect(page.getByText("1 of 3 comparable")).toBeVisible();
  await page.reload();
  const paused = page.getByRole("region", { name: "Possible revisions" });
  await expect(paused).toContainText("$29,500");
  await expect(paused).toContainText("$30,500");
  await expectAccessible(page);
  await page.getByRole("link", { name: "Compare", exact: true }).click();
  await expect(paused).toBeVisible();
  await expect(page.getByRole("region", { name: "Price difference" })).toHaveCount(0);
  await page.getByRole("link", { name: "Financing", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Start with a price" })).not.toContainText("Cumberland");
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await expect(page.getByRole("link", { name: /Dealer visit sheet/ })).toContainText("Evergreen");
  await paused.getByRole("button", { name: /29,500/ }).click();
  await b(page, "Archive offer").click();
  await b(page, "Move to archive").click();
  await expect(paused).toHaveCount(0);
  await expect(page.getByText("2 of 2 comparable")).toBeVisible();
  await b(page, "Archived offers (1)").click();
  await d(page).locator("summary").first().click();
  await b(page, "Restore offer").click();
  await expect(page.getByText("1 of 3 comparable")).toBeVisible();
  await expect(paused).toBeVisible();
});
