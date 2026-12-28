import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, printedText } from "./inspection";

const b = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
const f = (p: Page, name: string) => p.getByRole("textbox", { name, exact: true });
const source = (p: Page) => p.getByRole("combobox", { name: "Starting point" });
const headline = (p: Page, name: string) => p.getByRole("heading", { name, exact: true });
const table = (p: Page) => p.getByRole("table", { name: "Trade and sale figures" });
const experiment = (p: Page) => p.getByRole("region", { name: "Try another bid" });
const endpoint = "**/buyer/finance/trade";

test("selling for more can still cost more, and a hypothetical bid stays on the device", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (r) => { if (r.url().endsWith("/finance/trade")) requests.push(r.postData() || ""); });
  await page.goto("/financing");
  await page.getByRole("link", { name: "Trade in or sell?", exact: true }).click();
  await expect(headline(page, "Trading in costs $250.00 less")).toBeVisible();
  await expect(table(page)).toContainText("$41,715.00");
  await expect(table(page)).toContainText("$41,965.00");
  await expect(page.getByText(/bring \$1,650.00/)).toBeVisible();
  await expect(experiment(page)).toContainText("$14,750.00");
  await expectAccessible(page);
  const before = requests.length;
  await b(page, "Try the tie").click();
  await expect(experiment(page)).toContainText("Both options cost the same");
  await f(page, "Test bid").fill("14750.01");
  await expect(experiment(page)).toContainText("Selling separately costs $0.01 less");
  await expect(f(page, "Outside offer")).toHaveValue("14500");
  await expect(headline(page, "Trading in costs $250.00 less")).toBeVisible();
  const print = await printedText(page, 1);
  for (const amount of ["$14,500.00", "$14,750.00", "$13,750.00", "$41,715.00", "$41,965.00", "$150.00"]) {
    expect(print).toContain(amount);
  }
  expect(print).not.toMatch(/14,750\.01|0\.01 less|Test bid|Try another bid|Houston|Katy|VIN/);
  await b(page, "Dealer").click();
  await expect(experiment(page)).toContainText("$13,750.00");
  await f(page, "Test bid").fill("13749.99");
  await expect(experiment(page)).toContainText("Selling separately costs $0.01 less");
  expect(requests).toHaveLength(before);
  expect(await page.evaluate(() => JSON.stringify(history.state) + location.href)).not.toMatch(/13749|14500|14750|16000/);
  await f(page, "Outside offer").fill("14750.01");
  await expect(table(page)).toHaveCount(0);
  await expect(b(page, "Print comparison")).toBeDisabled();
  await b(page, "Compare offers").click();
  await expect(headline(page, "Selling separately costs $0.01 less")).toBeVisible();
  await expect(f(page, "Test bid")).toHaveValue("14750.01");
  await page.setViewportSize({ width: 320, height: 760 });
  await expectAccessible(page);
});

test("a reviewed cash source only fills the price without trade and transmits exactly six numbers", async ({ page }) => {
  await page.goto("/financing/trade");
  await expect(source(page)).not.toContainText("Katy Hyundai");
  await source(page).selectOption("houston-white");
  await expect(f(page, "Without trade")).toBeDisabled();
  await expect(f(page, "Without trade")).toHaveValue(/41780/);
  await expect(f(page, "With trade")).toBeEmpty();
  await expect(f(page, "Loan payoff")).toBeEmpty();
  await expect(table(page)).toHaveCount(0);
  const calls: string[] = [];
  page.on("request", (r) => { if (r.url().endsWith("/finance/trade")) calls.push(r.postData() || ""); });
  await f(page, "With trade").fill("41000");
  await f(page, "Trade allowance").fill("14000");
  await f(page, "Outside offer").fill("14800");
  await f(page, "Selling costs").fill("20");
  await f(page, "Loan payoff").fill("0");
  expect(calls).toEqual([]);
  await b(page, "Compare offers").click();
  await expect(headline(page, "Both options cost the same")).toBeVisible();
  expect(calls).toHaveLength(1);
  expect(JSON.parse(calls[0])).toEqual({
    no_trade_price: expect.stringMatching(/^41780(\.00)?$/), trade_price: "41000",
    trade_value: "14000", sale_offer: "14800", sale_costs: "20", payoff: "0",
  });
  await expect(table(page)).toContainText("$27,000.00");
  await expect(experiment(page)).toContainText("$14,800.00");
  const print = await printedText(page, 1);
  expect(print).toMatch(/Houston Hyundai/i);
  expect(print).toContain("KM8JCDD11SU000002 · $41,780");
  expect(print).not.toMatch(/Baytown|Katy|budget|42,000|14,500/i);
  page.once("dialog", async (dialog) => { await dialog.dismiss(); });
  await source(page).selectOption("practice");
  await expect(source(page)).toHaveValue("houston-white");
  await expect(table(page)).toContainText("$27,000.00");
  await page.reload();
  await expect(source(page)).toHaveValue("practice");
  await expect(f(page, "With trade")).toHaveValue("39715");
});

test("a trade comparison never displays stale math and can represent surplus proceeds", async ({ page }) => {
  await page.route(endpoint, async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.sale.balance = "111.11";
    await route.fulfill({ response, json: data });
  }, { times: 1 });
  await page.goto("/financing/trade");
  await expect(page.getByRole("alert")).toContainText("verify");
  await expect(b(page, "Print comparison")).toBeDisabled();
  await expect(table(page)).toHaveCount(0);
  await b(page, "Compare offers").click();
  await expect(table(page)).toContainText("$41,715.00");
  await f(page, "Without trade").fill("3000");
  await f(page, "With trade").fill("2500");
  await f(page, "Loan payoff").fill("0");
  await b(page, "Compare offers").click();
  await expect(headline(page, "Trading in costs $150.00 less")).toBeVisible();
  await expect(table(page)).toContainText("$11,500.00 left over");
  await expect(table(page)).toContainText("$11,350.00 left over");
  await f(page, "With trade").fill("20000");
  await b(page, "Compare offers").click();
  await expect(experiment(page)).toContainText(/even at \$0/);
  await expect(b(page, "Try the tie")).toHaveCount(0);
  await f(page, "Loan payoff").fill("0.001");
  await expect(table(page)).toHaveCount(0);
  await expect(b(page, "Print comparison")).toBeDisabled();
  await expect(b(page, "Compare offers")).toBeDisabled();
});
