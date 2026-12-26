import { expect, test, type Page } from "@playwright/test";
import { readDiscount, readLimits, readLoanComparison, readPayments } from "../src/garage/financeReport";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

// Reproduce a stale proxy or an out-of-date response schema against the
// actual server. Tamper with only one field and keep the rest of the response.
test("a corrupted refresh retires every action tied to an older payment schedule", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-04-09T15:30:00Z") });
  await page.goto("/financing");
  const first = page.getByRole("heading", { name: /788\.81/ });
  await expect(first).toBeVisible();
  await expect(button(page, "Print estimate")).toBeEnabled();
  await page.getByText("Payment schedule", { exact: true }).click();
  await expect(button(page, "Download CSV")).toBeVisible();
  await page.route("**/api/buyer/finance", async (route) => {
    const response = await route.fetch();
    const report = await response.json();
    report.schedule.at(-1).balance = "0.01";
    await route.fulfill({ response, json: report });
  }, { times: 1 });
  await page.clock.fastForward(70_000);
  const requested = page.waitForRequest("**/api/buyer/finance", { timeout: 5000 });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
  await requested;
  await expect(page.getByRole("alert")).toContainText("verify");
  await expect(button(page, "Print estimate")).toBeDisabled();
  await expect(button(page, "Download CSV")).toHaveCount(0);
  await expect(page.locator(".terms-comparison")).toHaveCount(0);
  await expect(first).toHaveCount(0);
  await button(page, "Recalculate").click();
  await expect(first).toBeVisible();
  await expect(button(page, "Print estimate")).toBeEnabled();
});

test("an inflated ceiling is never available as a purchase budget", async ({ page }) => {
  await page.goto("/financing");
  await button(page, "Find my price limit").click();
  await page.route("**/api/buyer/finance/limit", async (route) => {
    const response = await route.fetch();
    const result = await response.json();
    result.selected.last_payment = "500.01";
    await route.fulfill({ response, json: result });
  }, { times: 1 });
  await page.getByRole("textbox", { name: "Monthly payment limit" }).fill("500");
  await expect(page.getByRole("alert")).toContainText("verify");
  await expect(button(page, "Print estimate")).toBeDisabled();
  await expect(button(page, "Use in payment estimate")).toHaveCount(0);
  await button(page, "Recalculate").click();
  await expect(button(page, "Use in payment estimate")).toBeEnabled();
});

test("FastAPI and the cent checks agree at loan and rounding boundaries", async ({ request }) => {
  const submit = async (path: string, body: unknown) => {
    const response = await request.post("/api/buyer/finance" + path, { data: body });
    expect(response.status()).toBe(200);
    return await response.json();
  };
  const base = { apr: "7", months: 1, down: "0", trade_value: "0", trade_payoff: "0" };
  const maximum = "99999999.99";
  const loans = [
    { ...base, price: "162", extra: "0" },
    { ...base, price: maximum, apr: "99.999", months: 120, trade_payoff: maximum, extra: "0.01" },
    { ...base, price: "25000", down: "25000", months: 73, extra: "250" },
    { ...base, price: "0.01", months: 120, apr: "0.001", extra: "0" },
  ];
  for (const loan of loans) readPayments(await submit("", loan), loan);
  readLoanComparison(await submit("/compare", { loans }), loans);
  for (const target of [
    { ...base, monthly: "579.99", months: 60, apr: "6", down: "99969999.99" },
    { ...base, monthly: "0", trade_payoff: "2700" },
    { ...base, monthly: "0", trade_value: "10000" },
    { ...base, monthly: "1250", apr: "8.5", months: 37, trade_value: "0.02", trade_payoff: "2.79" },
    { ...base, monthly: maximum, apr: "99.999", months: 120, trade_payoff: maximum },
  ]) readLimits(await submit("/limit", target), target);

  const prices = { cash_price: "29000", finance_price: "28000", down: "2500", apr: "6.25", months: 60 };
  for (const input of [
    { ...prices, early: null }, { ...prices, early: { after: 6, fee: "99.50" } },
    { ...prices, cash_price: "26000", early: { after: 1, fee: "0" } },
    { ...prices, cash_price: "0.01", finance_price: "0.02", down: "0", early: { after: 50, fee: "100" } },
  ]) readDiscount(await submit("/discount", input), input);
});
