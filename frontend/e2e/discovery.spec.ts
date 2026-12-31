import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, garageModule } from "./inspection";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const list = (page: Page) => page.getByRole("region", { name: /Dealer offers/ });
const filter = (page: Page) => page.getByRole("combobox", { name: "Filter offers" });
const rows = (page: Page) => list(page).getByRole("listitem");

async function setup(page: Page, limit = 7) {
  const report = await page.request.post("/api/buyer/compare", { data: { offers: [] } });
  const { as_of } = await report.json();
  const date = (n: number) => new Date(Date.parse(as_of) + n * 86400000).toISOString().slice(0, 10);
  const updated = "2026-01-01T00:00:00Z";
  const plan = {
    name: "Civic Sport", location: "Austin, TX", budget: "26600", revision: 1, updated,
    id: "aaf7c5fe-18a9-40cf-9d05-cfbf7de49d21",
    listings: [
      ["Juniper Honda", "Gray", "JH-204", "26000", null],
      ["Lakeview Honda", "Blue", "1HGCM82633A004352", "26500", 0],
      ["Juniper Honda", "Blue", "JH-044", "26600.01", 1],
      ["Riverside Honda", "Blue", "R-12", "24800", -1],
      ["Hilltop Honda", "Black", "HH-45", "25500", 5],
      ["Vista Honda", "Blue", "VH-101", null, null],
      ["Oak Valley Honda", "Blue", "OV-193", null, null],
    ].slice(0, limit).map(([dealer, color, reference, price, days], index) => ({
      dealer, color, updated, notes: "Private observation", url: "", history: [], vehicle: "2026 Honda Civic Sport", miles_away: 8 + index,
      offer: { id: "test-" + index, reference, advertised_price: "23500", quote: !price ? null : {
        selling_price: price, claimed_otd: price, expires_on: typeof days === "number" ? date(days) : null,
        source: "", reviewed: true, addons: "none", terms: index === 4 ? "finance" : "cash",
        charges: [{ name: "Docs", kind: "dealer", amount: "0" }, { name: "Tax", kind: "government", amount: "0" }],
      } },
    })),
  };
  await page.goto("/");
  await button(page, "My garage").click();
  await page.getByRole("dialog").locator("input[type=file]").setInputFiles({
    name: "buy.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ format: "out-the-door", version: 1, plan })),
  });
  await button(page, "Restore a copy").click();
  await expect(page.getByText(`3 of ${limit} comparable`)).toBeVisible();
}

test("a small purchase keeps search compact and returns focus to its button", async ({ page }) => {
  await setup(page, 3);
  const trigger = button(page, "Find or filter offers");
  const search = page.getByRole("searchbox", { name: "Find an offer" });
  await expect(search).toHaveCount(0);
  await trigger.press("Enter");
  await expect(search).toBeFocused();
  await search.fill("Lakeview");
  await expect(rows(page)).toHaveCount(1);
  await trigger.press("Enter");
  await expect(search).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(rows(page)).toHaveCount(3);
  await page.setViewportSize({ width: 320, height: 800 });
  await page.getByRole("combobox", { name: "Sort offers" }).selectOption("updated");
  await expectAccessible(page);
});

test("find two similar vehicles without changing the comparison or sending search terms", async ({ page }) => {
  await setup(page);
  const calls: string[] = [];
  page.on("request", (r) => { if (r.url().includes("/api/")) calls.push(r.url()); });
  const search = page.getByRole("searchbox", { name: "Find an offer" });
  await search.fill("juniper blue jh044");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("JH-044");
  await expect(rows(page)).toContainText("$26,600.01");
  await expect(rows(page)).not.toContainText("Best price");
  await expect(page.getByRole("heading", { name: "Price gap $500" })).toBeVisible();
  await filter(page).selectOption("budget");
  await expect(list(page)).toContainText("No matching offers");
  await expect(list(page)).toContainText("Rankings use all 7 offers");
  await button(page, "Clear filters").click();
  await expect(rows(page)).toHaveCount(7);
  await filter(page).selectOption("budget");
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).first()).toContainText("JH-204");
  await search.fill("4352");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("VIN · 004352");
  await expectAccessible(page);
  await search.fill("private observation");
  await expect(rows(page)).toHaveCount(0);
  expect(calls).toEqual([]);
  expect(page.url()).not.toMatch(/private|juniper|budget/i);
  await page.getByRole("link", { name: "Compare", exact: true }).click();
  await expect(page.getByRole("table")).toContainText("Lakeview");
  await expect(page.getByRole("table")).toContainText("Juniper");
});

test("take exactly two filtered offers to Compare without changing the global ranking", async ({ page }) => {
  await setup(page);
  const shortcut = button(page, "Compare these two");
  await expect(shortcut).toHaveCount(0);
  await filter(page).selectOption("soon");
  await expect(rows(page)).toHaveCount(2);
  await shortcut.click();
  const table = page.getByRole("table");
  await expect(table).toContainText("Lakeview Honda");
  await expect(table).toContainText("JH-044");
  await expect(table).not.toContainText("JH-204");
  await expect(table).toContainText("Ranked #2");
  await expect(table).toContainText("Over budget");
  await expect(table).not.toContainText("Lowest price");
  await button(page, "Reset comparison").click();
  await expect(table).toContainText("JH-204");
  await expect(table).toContainText("Lowest price");
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await expect(filter(page)).toHaveValue("soon");
  await expect(rows(page)).toHaveCount(2);
  await expectAccessible(page);
});

test("a private offer search and comparison pair survive switching pages but clear for a new vehicle", async ({ page }) => {
  await setup(page);
  const search = page.getByRole("searchbox", { name: "Find an offer" });
  const sort = page.getByRole("combobox", { name: "Sort offers" });
  const compare = page.getByRole("link", { name: "Compare", exact: true });
  const overview = page.getByRole("link", { name: "Overview", exact: true });
  const first = page.getByRole("combobox", { name: "Offer 1" });
  await search.fill("juniper blue JH044");
  await filter(page).selectOption("soon");
  await sort.selectOption("deadline");
  await expect(rows(page)).toHaveCount(1);
  await compare.click();
  await first.selectOption("test-2");
  await expect(first).toHaveValue("test-2");
  await overview.click();
  await expect(search).toHaveValue("juniper blue JH044");
  await expect(filter(page)).toHaveValue("soon");
  await expect(sort).toHaveValue("deadline");
  expect(page.url()).not.toMatch(/JH044|juniper|soon|deadline/i);
  await compare.click();
  await expect(first).toHaveValue("test-2");
  await overview.click();
  await button(page, "Add offer").click();
  await page.getByRole("textbox", { name: "Dealer name" }).fill("New dealer");
  await page.getByRole("textbox", { name: "Listed price (optional)" }).fill("23500");
  await button(page, "Save listing").click();
  await expect(search).toHaveValue("");
  await expect(filter(page)).toHaveValue("all");
  await expect(rows(page)).toHaveCount(8);
  await search.fill("JH-044");
  await page.reload();
  await expect(search).toHaveValue("");
});

test("surface expiring prices before unresolved listings and keep worded conditions visible", async ({ page }) => {
  await setup(page);
  await filter(page).selectOption("soon");
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).first()).toContainText("Ends today");
  await expect(rows(page).last()).toContainText("Ends tomorrow");
  const steps = page.getByRole("region", { name: "Next steps" });
  await expect(steps.getByRole("listitem").first()).toContainText("Lakeview");
  await steps.getByRole("button", { name: /Check price before expiry.*Lakeview/ }).click();
  await expect(page.getByRole("dialog")).toContainText("$26,500");
  await page.keyboard.press("Escape");
  await steps.getByRole("button", { name: /Show 3 more/ }).click();
  await expect(steps).toContainText("Oak Valley");
  await button(page, "Clear filters").click();
  await page.getByRole("combobox", { name: "Sort offers" }).selectOption("deadline");
  await expect(rows(page).first()).toContainText("Lakeview");
  await expect(rows(page).nth(2)).toContainText("Conditional");
  await expect(rows(page).nth(3)).toContainText("Expired");
  await filter(page).selectOption("listing");
  await rows(page).first().getByRole("button").click();
  await button(page, "Request quote").click();
  await page.getByRole("checkbox", { name: /I sent this message myself/ }).check();
  await button(page, "Record as sent").click();
  await expect(page.getByRole("region", { name: "Follow-ups" })).toContainText("Vista");
  await filter(page).selectOption("waiting");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("Vista");
  await expectAccessible(page);
  await page.setViewportSize({ width: 320, height: 800 });
  await expectAccessible(page);
});

test("narrow a common year fragment to a stock code or VIN without changing the ranking", async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 320, height: 740 });
  const search = page.getByRole("searchbox", { name: "Find an offer" });
  const stock = button(page, "Stock only");
  const vin = button(page, "VIN only");
  const requests: string[] = [];
  page.on("request", (r) => { if (r.url().includes("/api/")) requests.push(r.url()); });
  await search.fill("20");
  await expect(rows(page)).toHaveCount(7);
  await expect(stock).toBeVisible();
  await expect(vin).toHaveCount(0);
  await expectAccessible(page);
  await stock.press("Enter");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("stock 20");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("JH-204");
  await expect(stock).toHaveCount(0);
  await search.fill("26");
  await expect(vin).toBeVisible();
  await vin.press("Space");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("VIN 26");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("Lakeview");
  await expect(list(page)).toContainText("Rankings use all 7 offers");
  await expect(page.getByRole("heading", { name: "Price gap $500" })).toBeVisible();
  await filter(page).selectOption("soon");
  await search.fill("stock 202");
  await expect(list(page)).toContainText("No matching offers");
  await expect(filter(page)).toHaveValue("soon");
  await button(page, "Clear filters").click();
  await expect(search).toBeFocused();
  await search.fill("grey civic");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("JH-204");
  await expect(rows(page)).toContainText("Gray");
  await expectAccessible(page);
  expect(requests).toEqual([]);
  expect(page.url()).not.toMatch(/grey|stock|vin|JH-204/i);
});

test("a failed filter download still leaves all seven saved offers readable", async ({ page }) => {
  await page.route(garageModule("OfferFilters"), (route) => route.abort("failed"));
  await setup(page);
  await expect(list(page)).toContainText("Couldn’t open offer filters");
  await expect(rows(page)).toHaveCount(7);
  await rows(page).filter({ hasText: "Lakeview" }).getByRole("button").first().click();
  await expect(page.getByRole("dialog")).toContainText("Lakeview Honda");
});
