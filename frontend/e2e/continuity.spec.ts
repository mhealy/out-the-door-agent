import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, printedText } from "./inspection";

const b = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
const f = (p: Page, name: string) => p.getByRole("textbox", { name, exact: true });
const price = (p: Page) => p.getByRole("combobox", { name: "Start with a price" });
const report = "**/api/buyer/compare";

async function open(page: Page, path: string, finance = false) {
  const updated = "2026-01-01T00:00:00Z";
  const plan = {
    id: "6e5d0dbd-f476-4062-930b-0a931732696c", revision: 1, updated, name: "Civic", budget: "33900", location: "",
    listings: [{
      dealer: "Summit", vehicle: "2026 Civic", color: "", updated, url: "", miles_away: null, notes: "", history: [],
      offer: {
        id: "river", reference: "RR01", advertised_price: null,
        quote: {
          reviewed: true, selling_price: "30000", claimed_otd: "31500", addons: "none", terms: finance ? "finance" : "cash",
          expires_on: null, source: "", charges: [
            { kind: "dealer", name: "Doc", amount: "200" }, { kind: "government", name: "Tax", amount: "1300" },
          ],
        },
      },
    }],
  };
  await page.goto("/");
  await b(page, "My garage").click();
  await page.getByRole("dialog").locator("input[type=file]").setInputFiles({
    name: "practice.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ format: "out-the-door", version: 1, plan })),
  });
  await b(page, "Restore a copy").click();
  await expect(page.getByRole("button", { name: /Review Summit/ })).toContainText("31,500");
  const other = await page.context().newPage();
  const planId = new URL(page.url()).searchParams.get("plan");
  await other.goto(path + "?plan=" + planId + "&offer=river");
  return other;
}

async function revise(page: Page, what: "notes" | "car" | "budget") {
  if (what === "budget") {
    await b(page, "Edit purchase").click();
    await f(page, "Out-the-door budget (optional)").fill("33000");
  } else {
    await page.getByRole("button", { name: /Review Summit/ }).click();
    await b(page, "Edit offer").click();
    if (what === "notes") {
      await page.getByText("Color, distance, listing link and notes").click();
      await f(page, "Private notes").fill("Private visit notes");
    } else {
      await f(page, "Vehicle").fill("2026 Accord");
      const reviewed = page.getByRole("checkbox", { name: /I reviewed/ });
      await expect(reviewed).not.toBeChecked();
      await reviewed.check();
    }
  }
  await b(page, "Save changes").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test("another tab’s budget or notes cannot erase the order in progress, including during a failed check", async ({ page }) => {
  const visit = await open(page, "/visit");
  const total = f(visit, "Buyer’s order total");
  await total.fill("32111");
  await f(visit, "VIN or stock number on order").fill("RR01");
  await visit.getByRole("checkbox", { name: /Selling price/ }).check();
  await expect(visit.getByText(/611.00 above/)).toBeVisible();
  const requests: string[] = [];
  visit.on("request", (r) => { if (r.url().endsWith("/buyer/compare")) requests.push(r.postData() ?? ""); });
  await revise(page, "notes");
  await visit.route(report, (r) => r.fulfill({ status: 503, json: {} }), { times: 1 });
  await revise(page, "budget");
  await expect(b(visit, "Try again")).toBeVisible();
  await expect(b(visit, "Print sheet")).toHaveCount(0);
  expect(await printedText(visit)).not.toMatch(/611\.00|32111|31,500|RR01/);
  await b(visit, "Try again").click();
  await expect(total).toHaveValue("32111");
  await expect(visit.getByText("1 of 3 checked")).toBeVisible();
  await expect(visit.getByText("Vehicle ID matches.")).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests.join()).not.toMatch(/Private visit|32111/);
  await revise(page, "car");
  await expect(visit.getByText(/This quote changed/)).toBeVisible();
  await expect(b(visit, "Print sheet")).toHaveCount(0);
  await expect(visit.getByText(/611.00 above/)).toHaveCount(0);
  await b(visit, "Start a new visit").click();
  await expect(total).toBeEmpty();
  await expect(visit.getByText("0 of 3 checked")).toBeVisible();
  await expect(visit.getByText("2026 Accord")).toBeVisible();
});

test("an unfinished scan pauses during a purchase recheck and resumes with the same choices", async ({ page }) => {
  const visit = await open(page, "/visit");
  await b(visit, "Read an order").click();
  await f(visit, "Order text").fill("OTD $31,204.20");
  await b(visit, "Find amounts").click();
  await b(visit, "Use as Order total").click();
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => { release = resolve; });
  await visit.route(report, async (route) => {
    await waiting;
    await route.continue();
  });
  try {
    await revise(page, "budget");
    await expect(visit.getByText("Rechecking current offers…")).toBeVisible();
    await expect(visit.getByRole("dialog")).toHaveCount(0);
    await expect(b(visit, "Review choices")).toHaveCount(0);
    expect(await printedText(visit)).not.toMatch(/31,204|31,500|RR01|Review choices/);
  } finally { release(); }
  await b(visit, "Review choices").click();
  await expect(visit.getByRole("table", { name: "Order choices" })).toContainText("$31,204.20");
  await b(visit, "Back to matches").click();
  await b(visit, "Back to text").click();
  await expect(f(visit, "Order text")).toHaveValue("OTD $31,204.20");
  await expectAccessible(visit);
});

test("a revised vehicle with an identical price cannot inherit a submitted contract", async ({ page }) => {
  const contract = await open(page, "/financing/contract");
  const calls: string[] = [];
  contract.on("request", (r) => { if (r.url().endsWith("/finance/contract")) calls.push(r.postData() || ""); });
  const selector = contract.getByRole("combobox", { name: "Starting point" });
  await selector.selectOption("quote:river");
  await f(contract, "Cash down").fill("1500");
  await f(contract, "Amount financed").fill("30000");
  await f(contract, "Finance charge").fill("3000");
  await f(contract, "Total of payments").fill("33000");
  await contract.getByRole("spinbutton", { name: "Payment count 1" }).fill("60");
  await f(contract, "Payment amount 1").fill("550");
  await b(contract, "Check these figures").click();
  await expect(b(contract, "Print private copy")).toBeVisible();
  const checked = contract.waitForResponse(report);
  await revise(page, "budget");
  await checked;
  await expect(b(contract, "Print private copy")).toBeVisible();
  expect(calls).toHaveLength(1);
  await revise(page, "car");
  await expect(contract.getByText(/The starting point changed/)).toBeVisible();
  await expect(b(contract, "Print private copy")).toHaveCount(0);
  expect(await printedText(contract)).not.toMatch(/Accord|Civic|31,500|33,000/);
  await b(contract, "Keep figures without the quote").click();
  await expect(selector).toHaveValue("custom");
  await expect(f(contract, "Amount financed")).toHaveValue("30000");
  await expect(f(contract, "Out-the-door price")).toBeEditable();
  await expect(f(contract, "Out-the-door price")).toBeEmpty();
  await expectAccessible(contract);
});

test("removing a saved loan keeps only the buyer’s own disclosure edits", async ({ page }) => {
  const contract = await open(page, "/financing/contract");
  await page.getByRole("link", { name: "Financing", exact: true }).click();
  await f(page, "Cash down").fill("1550");
  await f(page, "APR (%)").fill("4.25");
  await f(page, "Option name").fill("Credit union");
  await b(page, "Save option").click();
  await contract.getByRole("combobox", { name: "Starting point" }).selectOption({ label: "Credit union · 60 months at 4.25%" });
  await expect(f(contract, "Cash down")).toHaveValue("1550");
  await f(contract, "Amount financed").fill("30042");
  await b(page, "Remove Credit union").click();
  await b(page, "Remove option").click();
  await expect(contract.getByText(/The starting point changed/)).toBeVisible();
  await b(contract, "Keep disclosure without loan terms").click();
  await expect(f(contract, "Amount financed")).toHaveValue("30042");
  await expect(f(contract, "Cash down")).toBeEmpty();
  await expect(f(contract, "Out-the-door price")).toBeEmpty();
  await expect(contract.getByRole("checkbox", { name: "Compare APR and term" })).not.toBeChecked();
  await expect(contract.getByRole("combobox", { name: "Starting point" })).not.toContainText("Credit union");
});

test("private edits preserve lender details and a quote revision invalidates the payoff confirmation", async ({ page }) => {
  const loan = await open(page, "/financing/discount", true);
  await f(loan, "Cash total").fill("33500");
  await f(loan, "Dealer APR (%)").fill("7.25");
  const agreed = loan.getByRole("checkbox", { name: /I confirmed the payoff/ });
  await agreed.check();
  await loan.getByRole("spinbutton", { name: "Required payments" }).fill("6");
  await f(loan, "Flat early payoff fee").fill("25");
  await expect(b(loan, "Print comparison")).toBeEnabled();
  await revise(page, "notes");
  const checked = loan.waitForResponse(report);
  await revise(page, "budget");
  await checked;
  await expect(agreed).toBeChecked();
  await expect(f(loan, "Flat early payoff fee")).toHaveValue("25");
  await revise(page, "car");
  await expect(loan.getByText(/This quote changed/)).toBeVisible();
  await expect(b(loan, "Print comparison")).toHaveCount(0);
  await b(loan, "Use updated quote").click();
  await expect(agreed).not.toBeChecked();
  await expect(f(loan, "Dealer APR (%)")).toBeEmpty();
  await expect(f(loan, "Cash total")).toBeEmpty();
  await expect(loan.getByText("2026 Accord · RR01", { exact: true })).toBeVisible();
});

test("a trade comparison survives budget changes but cannot be reused on a different vehicle", async ({ page }) => {
  const trade = await open(page, "/financing/trade");
  const source = trade.getByRole("combobox", { name: "Starting point" });
  await source.selectOption("river");
  await f(trade, "With trade").fill("31000");
  await f(trade, "Trade allowance").fill("15000");
  await f(trade, "Outside offer").fill("15200");
  await f(trade, "Selling costs").fill("0");
  await f(trade, "Loan payoff").fill("0");
  await b(trade, "Compare offers").click();
  const result = trade.getByRole("heading", { name: "Trading in costs $300.00 less" });
  await expect(result).toBeVisible();
  const checked = trade.waitForResponse(report);
  await revise(page, "budget");
  await checked;
  await expect(result).toBeVisible();
  await revise(page, "car");
  await expect(trade.getByText(/starting quote changed/)).toBeVisible();
  await expect(result).toHaveCount(0);
  await expect(b(trade, "Print comparison")).toBeDisabled();
  expect(await printedText(trade)).not.toMatch(/31,000|31,500|15,200|RR01/);
  await b(trade, "Use updated quote").click();
  await expect(f(trade, "With trade")).toBeEmpty();
  await expect(f(trade, "Without trade")).toHaveValue(/31500/);
  await expect(f(trade, "Outside offer")).toBeEmpty();
});

test("an estimate stays with its original quote until the buyer chooses another", async ({ page }) => {
  const loan = await open(page, "/financing");
  await expect(price(loan)).toHaveValue("river");
  await f(loan, "Cash down").fill("4222");
  await f(loan, "APR (%)").fill("4.49");
  await f(loan, "Option name").fill("My bank");
  await expect(b(loan, "Save option")).toBeEnabled();
  const checked = loan.waitForResponse(report);
  await revise(page, "budget");
  await checked;
  await expect(f(loan, "Option name")).toHaveValue("My bank");
  await expect(f(loan, "APR (%)")).toHaveValue("4.49");
  await expect(f(loan, "Cash down")).toHaveValue("4222");
  await revise(page, "car");
  await expect(loan.getByText(/This quote changed/)).toBeVisible();
  await expect(b(loan, "Print estimate")).toBeDisabled();
  await expect(b(loan, "Save option")).toBeDisabled();
  await b(loan, "Use updated quote").click();
  await expect(b(loan, "Print estimate")).toBeEnabled();
  await expect(price(loan)).toHaveValue("river");
  await expect(f(loan, "APR (%)")).toHaveValue("4.49");
  await expectAccessible(loan);
});

test("financing navigation follows the conditional offer and leaves a changed order behind", async ({ page }) => {
  const visit = await open(page, "/visit", true);
  await expect(visit.locator(".visit-banner")).toContainText("Dealer financing required");
  const total = f(visit, "Buyer’s order total");
  await total.fill("32111");
  const path = visit.url();
  await visit.getByRole("link", { name: "Financing", exact: true }).click();
  await expect(visit.getByRole("heading", { name: "Cash or dealer financing?" })).toBeVisible();
  await expect(visit.locator(".discount-quote")).toContainText("Summit");
  await expect(visit.locator(".discount-quote")).toContainText("$31,500.00");
  await expect(f(visit, "Cash total")).toBeEmpty();
  await expect(visit.locator("main")).not.toContainText("unavailable");
  await visit.goBack();
  await expect(visit).toHaveURL(path);
  await expect(total).toHaveValue("32111");
  await revise(page, "car");
  await expect(visit.getByText("This quote changed")).toBeVisible();
  await expect(b(visit, "Print conditional sheet")).toHaveCount(0);
  expect(await printedText(visit)).not.toMatch(/32111|31,500|611\.00 above/);
  await b(visit, "Start a new visit").click();
  await expect(total).toBeEmpty();
  await expect(visit.locator(".visit-banner")).toContainText("2026 Accord");
  await expect(visit.locator(".visit-banner")).toContainText("Dealer financing required");
});
