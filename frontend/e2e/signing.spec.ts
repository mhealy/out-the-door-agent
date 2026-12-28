import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, printedText } from "./inspection";

const b = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const f = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });
const source = (page: Page) => page.getByRole("combobox", { name: "Starting point" });
const result = (page: Page) => page.getByRole("region", { name: "Contract findings" });
const quoted = "1ZZFE2F20SH000001";
const wrong = "1ZZFE2F22SH000002";
const saved = "224f232a-ef2b-4c4a-94b2-b099f8b9f101";

async function visit(page: Page) {
  const updated = "2026-01-01T00:00:00Z";
  const plan = {
    id: "9c3a706b-6942-4e4a-8908-76b7c61e68cb", revision: 1, updated, name: "Civic", budget: "28200", location: "",
    listings: [{
      dealer: "Demo Bay Motors", vehicle: "2025 Honda Civic LX", color: "", updated, url: "", miles_away: null,
      notes: "Private note", history: [],
      offer: {
        id: "bay", reference: quoted, advertised_price: null,
        quote: {
          reviewed: true, selling_price: "26000", claimed_otd: "28000", addons: "none", terms: "cash",
          expires_on: null, source: "", charges: [
            { kind: "dealer", name: "Doc", amount: "500" }, { kind: "government", name: "Tax", amount: "1300" },
            { kind: "government", name: "Title and registration", amount: "200" },
          ],
        },
      },
    }],
    scenarios: [{ id: saved, name: "My bank", saved: updated, loan: {
      price: "28000", down: "4000", apr: "5.9", months: 60, trade_value: "0", trade_payoff: "0", extra: "0",
    } }],
  };
  await page.goto("/");
  await b(page, "My garage").click();
  await page.getByRole("dialog").locator("input[type=file]").setInputFiles({
    name: "check.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ format: "out-the-door", version: 1, plan })),
  });
  await b(page, "Restore a copy").click();
  await page.getByRole("link", { name: /Dealer visit sheet/ }).click();
}

async function enterContract(page: Page) {
  await f(page, "Amount financed").fill("24000");
  await f(page, "Finance charge").fill("3772.20");
  await f(page, "Total of payments").fill("27772.20");
  await page.getByRole("spinbutton", { name: "Payment count 1" }).fill("60");
  await f(page, "Payment amount 1").fill("462.87");
  await b(page, "Check these figures").click();
  await expect(result(page)).toBeVisible();
}

for (const option of [false, true]) test("a different VIN stays visible when starting from " + (option ? "a saved loan" : "manual prices"), async ({ page }) => {
  await visit(page);
  await f(page, "Buyer’s order total").fill("28000");
  await f(page, "VIN or stock number on order").fill(wrong);
  await expect(page.getByText("Positions 9, 17 differ.")).toBeVisible();
  if (option) {
    await page.getByRole("link", { name: "Financing", exact: true }).click();
    await page.getByRole("link", { name: "Check a loan contract" }).click();
  } else await b(page, "Check a loan contract").click();
  await expect(page.getByRole("region", { name: "Order still needs review" })).toContainText("Vehicle ID differs");
  await source(page).selectOption(option ? "option:" + saved : "custom");
  const context = page.getByRole("region", { name: "Order not compared" });
  await expect(context).toContainText("Vehicle ID differs");
  await expect(context).toContainText("Demo Bay Motors");
  if (option) await f(page, "Contract APR (%)").fill("5.9");
  else {
    await f(page, "Out-the-door price").fill("28000");
    await f(page, "Cash down").fill("4000");
  }
  const calculation = page.waitForRequest("**/buyer/finance/contract");
  await enterContract(page);
  expect((await calculation).postData()).not.toMatch(/Demo Bay|1ZZFE|Private note/);
  await expect(result(page)).toContainText("Vehicle ID differs");
  await expect(result(page)).toContainText("Order and vehicle ID not compared");
  await expect(result(page).locator(".contract-summary")).not.toContainText("All three totals agree");
  await expect(result(page).locator("ol")).not.toContainText(/1ZZFE|Demo Bay|Private note|Vehicle ID differs/);
  await expectAccessible(page);
  const pdf = await printedText(page, 1);
  expect(pdf).toContain("Order and vehicle ID not compared");
  expect(pdf).not.toMatch(/1ZZFE|Demo Bay|Private note/);
  if (option) {
    page.once("dialog", (prompt) => prompt.accept());
    await context.getByRole("link", { name: /Review visit/ }).click();
  } else await b(page, "Back to visit").click();
  await expect(f(page, "VIN or stock number on order")).toHaveValue(wrong);
});


test("an explicit return clause survives matched totals and a manual claim of final approval", async ({ page }) => {
  await visit(page);
  const terms = "Delivery subject to lender approval. If funding fails, purchaser must return the vehicle.";
  const privateText = "Private memo 772169";
  const written = ["Buyer’s order · VIN " + quoted, "Selling price $26,000", "Doc $500",
    "Tax $1,300", "Title and registration $200", "Order total $28,000", terms, privateText].join("\n");
  const sent: string[] = [];
  page.on("request", request => { if (request.method() === "POST") sent.push(request.postData() ?? ""); });
  await b(page, "Read an order").click();
  await f(page, "Order text").fill(written);
  await b(page, "Find amounts").click();
  const modal = page.getByRole("dialog");
  const lead = modal.getByRole("group", { name: "Delivery terms" });
  await expect(lead).toContainText("If funding fails, purchaser must return the vehicle.");
  await expect(lead).not.toContainText(privateText);
  await expect(b(page, "Review suggested matches")).toHaveCount(0);
  for (const [index, value] of ["0", "1", "2", "3", "total"].entries()) {
    await modal.getByRole("combobox", { name: "Use amount " + (index + 1) }).selectOption(value);
  }
  await b(page, "Review choices").click();
  await expect(lead).toContainText("If funding fails, purchaser must return the vehicle.");
  await modal.getByRole("radio", { name: "Use order ID " + quoted }).check();
  await modal.getByRole("checkbox", { name: /I checked each selection/ }).check();
  await b(page, "Apply to order check").click();
  await expect(modal).toHaveCount(0);
  await expect(page.getByText("Vehicle ID matches.")).toBeVisible();
  await expect(page.getByText("The entered lines match.")).toBeVisible();
  const delivery = page.getByRole("group", { name: "Delivery terms" });
  await expect(delivery).toContainText("return the vehicle");
  await expect(delivery).toContainText(/final.*in writing/);
  await expect(page.locator("main")).not.toContainText(/purchaser must|772169/);
  expect(sent.join()).not.toMatch(/purchaser|772169/);
  await b(page, "Check a loan contract").click();
  await expect(page.getByRole("region", { name: "Order still needs review" })).toContainText("return the vehicle");
  await f(page, "Cash down").fill("4000");
  await page.getByRole("combobox", { name: /Is financing final/ }).selectOption("final");
  await enterContract(page);
  await expect(result(page)).toContainText("return the vehicle");
  await expect(result(page)).toContainText("Math matches, order unresolved");
  await expect(result(page).locator("ol")).toContainText(/final.*in writing/);
  await expect(result(page)).not.toContainText(/purchaser must|772169/);
  expect(sent.join()).not.toMatch(/purchaser|772169|approval|funding/);
  const pdf = await printedText(page, 1);
  expect(pdf).toContain("return the vehicle");
  expect(pdf).not.toMatch(/purchaser|772169/);
  await b(page, "Back to visit").click();
  await expect(delivery).toBeVisible();
  page.once("dialog", prompt => prompt.accept());
  await b(page, "Clear order check").click();
  await expect(delivery).toHaveCount(0);
  await expect(f(page, "Buyer’s order total")).toBeEmpty();
});

test("a pending loan stays distinct from a math check when no order has been uploaded", async ({ page }) => {
  await page.goto("/financing/contract");
  await b(page, "Start blank").click();
  const approval = page.getByRole("combobox", { name: /Is financing final/ });
  await expect(approval).toHaveValue("unknown");
  await f(page, "Out-the-door price").fill("28000");
  await f(page, "Cash down").fill("4000");
  await approval.selectOption("pending");
  await enterContract(page);
  await expect(result(page)).toContainText("Financing is still conditional");
  await expect(result(page).locator("ol")).toContainText(/final.*in writing/);
  await expect(result(page).locator(".contract-summary")).not.toContainText("All three totals agree");
  await b(page, "Edit figures").click();
  await expect(approval).toHaveValue("pending");
  await approval.selectOption("final");
  await b(page, "Check these figures").click();
  await expect(result(page)).toContainText("You marked financing final in writing");
  await expect(result(page)).not.toContainText("Financing is still conditional");
  await b(page, "Edit figures").click();
  page.once("dialog", prompt => prompt.accept());
  await b(page, "Start blank").click();
  await expect(approval).toHaveValue("unknown");
});


async function baseline(page: Page) {
  await page.getByRole("checkbox", { name: "Compare APR and term" }).check();
  await f(page, "Expected APR (%)").fill("5.9");
  await page.getByRole("spinbutton", { name: "Expected term (months)" }).fill("60");
  await f(page, "Earlier monthly payment").fill("462.87");
}

async function startManual(page: Page) {
  await page.goto("/financing/contract");
  await b(page, "Start blank").click();
  await f(page, "Out-the-door price").fill("28000");
  await f(page, "Cash down").fill("4000");
}

for (const [months, rate, payment, charge, total, monthly, overall] of [
  [72, "8.9", "431.42", "7062.24", "31062.24", "$31.45 lower", "$3,290.04 more"],
  [48, "4.9", "551.62", "2477.76", "26477.76", "$88.75 higher", "$1,294.44 less"],
] as const) test("compares the first payment and overall cost for a " + months + "-month contract", async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 680 });
  await startManual(page);
  await baseline(page);
  await f(page, "Amount financed").fill("24000");
  await f(page, "Finance charge").fill(charge);
  await f(page, "Total of payments").fill(total);
  await f(page, "Contract APR (%)").fill(rate);
  await page.getByRole("spinbutton", { name: "Payment count 1" }).fill(String(months));
  await f(page, "Payment amount 1").fill(payment);
  await b(page, "Check these figures").click();
  const summary = result(page).locator(".contract-summary");
  await expect(summary.getByRole("heading")).toHaveText(months === 72 ?
    "Lower payment, higher total" : "Higher payment, lower total");
  await expect(summary).toContainText(monthly);
  await expect(summary).toContainText(overall);
  const comparison = result(page).getByRole("region", { name: "Earlier loan comparison" });
  await expect(comparison).toContainText("Earlier written payments");
  await expect(comparison).toContainText("5.9% · 60 mo");
  await expect(comparison).toContainText(rate + "% · " + months + " mo");
  await expect(comparison).toContainText("$27,772.20");
  await expect(comparison).toContainText("$31,772.20");
  await expect(comparison).toContainText(months === 72 ? "$35,062.24" : "$30,477.76");
  const text = await printedText(page, 1);
  expect(text).toContain(monthly);
  expect(text).toContain(overall);
  await expectAccessible(page);
  await b(page, "Edit figures").click();
  await f(page, "Earlier monthly payment").fill("");
  await b(page, "Check these figures").click();
  await expect(comparison).toContainText("Estimate from earlier APR");
  await expect(comparison).toContainText("$27,772.34");
  await expect(summary).not.toContainText(overall);
});

test("an extra $1500 in cash can hide an order increase without changing principal", async ({ page }) => {
  await visit(page);
  await f(page, "Buyer’s order total").fill("29500");
  await f(page, "VIN or stock number on order").fill(quoted);
  await b(page, "Check a loan contract").click();
  await f(page, "Cash down").fill("4000");
  await page.getByRole("checkbox", { name: /Cash down changed/ }).check();
  await f(page, "Cash down on contract").fill("5500");
  await baseline(page);
  await f(page, "Contract APR (%)").fill("5.9");
  await enterContract(page);
  await expect(result(page)).toContainText("$1,500 more cash down");
  await expect(result(page)).toContainText("same change");
  await expect(result(page)).toContainText("Borrowing is unchanged");
  await expect(result(page)).toContainText("$33,272.20");
  await expect(result(page)).not.toContainText(/1,500 more financed|3,000 more/);
  await expect(result(page).locator("ol")).not.toContainText(/4,000|5,500/);
  await expectAccessible(page);
  const paper = await printedText(page, 1);
  expect(paper).toContain("same change");
  expect(paper).toContain("$33,272.20");
});

test("the schedule difference is visible below a full payment and unknown APR stays unknown", async ({ page }) => {
  await startManual(page);
  await f(page, "Contract APR (%)").fill("5.9");
  await f(page, "Amount financed").fill("24000");
  await f(page, "Finance charge").fill("4192.20");
  await f(page, "Total of payments").fill("28192.20");
  await page.getByRole("spinbutton", { name: "Payment count 1" }).fill("60");
  await f(page, "Payment amount 1").fill("469.87");
  await b(page, "Check these figures").click();
  const summary = result(page).locator(".contract-summary");
  await expect(summary).toContainText("$419.86 higher than estimated");
  await expect(summary).toContainText("No earlier APR or term");
  await expect(result(page).locator("ol")).toContainText("$419.86");
  await b(page, "Edit figures").click();
  await f(page, "Contract APR (%)").fill("");
  await b(page, "Check these figures").click();
  await expect(summary).toContainText("APR unchecked");
  await expect(summary).not.toContainText(/419.86|All three totals agree/);
  await expect(result(page).getByRole("region", { name: "Earlier loan comparison" })).toHaveCount(0);
});

test("more cash can move the same purchase price out of a loan", async ({ page }) => {
  await startManual(page);
  await page.getByRole("checkbox", { name: /Cash down changed/ }).check();
  await f(page, "Cash down on contract").fill("5500");
  await f(page, "Amount financed").fill("22500");
  await f(page, "Finance charge").fill("0");
  await f(page, "Total of payments").fill("22500");
  await f(page, "Contract APR (%)").fill("0");
  await page.getByRole("spinbutton", { name: "Payment count 1" }).fill("60");
  await f(page, "Payment amount 1").fill("375");
  await b(page, "Check these figures").click();
  const summary = result(page).locator(".contract-summary");
  await expect(summary).toContainText("$1,500 less financed");
  await expect(summary).toContainText("$1,500.00 more cash down");
  await expect(summary).toContainText("unchanged before interest");
  await expect(result(page)).toContainText("$28,000.00");
  await expect(result(page)).not.toContainText(/savings|earlier written payments/i);
  await expectAccessible(page);
  await printedText(page, 1);
});
