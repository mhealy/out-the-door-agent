import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, printedText } from "./inspection";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const field = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });
const months = (page: Page) => page.getByRole("spinbutton", { name: "My loan term (months)" });

test("a cheaper monthly payment can cost more overall, and extending a term can reverse the result", async ({ page }) => {
  await page.goto("/financing/discount");
  await button(page, "My lender").click();
  const bank = page.getByRole("heading", { name: "Your lender costs $533.24 less" });
  await expect(bank).toBeVisible();
  await expect(page.getByText(/first payment is \$123.35 lower/)).toBeVisible();
  const table = page.getByRole("table", { name: "Loan costs" });
  await expect(table).toContainText("$537.82");
  await expect(table).toContainText("$538.02");
  await expect(table).toContainText("$661.17");
  await expect(table).toContainText("$34,736.16");
  await expect(table).toContainText("$35,269.40");
  await expect(page.getByText(/adds \$2,533.24 in interest/)).toBeVisible();
  await expect(button(page, "Save both options")).toHaveCount(0);
  await expectAccessible(page);
  const slider = page.getByRole("slider", { name: "Month of the loan" });
  await expect(slider).toHaveValue("36");
  const balance = page.getByRole("region", { name: "Remaining balances" });
  await expect(balance).toContainText("$11,982.11");
  await expect(balance).toContainText("$7,744.41");
  await slider.focus();
  await slider.press("End");
  await expect(balance).toContainText("Month 60");
  await expect(balance.getByText("Paid off", { exact: true })).toHaveCount(2);
  await slider.press("Home");
  await expect(balance).toContainText("$27,000.00");
  await expect(balance).toContainText("$29,000.00");

  const paper = await printedText(page, 1);
  for (const part of ["Practice figures", "4.49%", "7.25%", "$34,736.16", "$533.24", "$3,000.00"]) {
    expect(paper).toContain(part);
  }
  expect(paper).not.toMatch(/Early payoff fee|Preview questions|Buyer estimate/i);
  await months(page).fill("60");
  await expect(page.getByRole("heading", { name: "Dealer financing costs $161.53 less" })).toBeVisible();
  await expect(bank).toHaveCount(0);
  await field(page, "My APR (%)").fill("0");
  await field(page, "Dealer APR (%)").fill("0");
  await field(page, "Price with my lender").fill("30000");
  await expect(page.getByRole("heading", { name: "Both loans cost the same" })).toBeVisible();
  await field(page, "Price with my lender").fill("30000.01");
  await expect(page.getByRole("heading", { name: "Dealer financing costs $0.01 less" })).toBeVisible();
  await field(page, "Price with my lender").fill("3000");
  await expect(page.getByText(/positive balance on both loans/)).toBeVisible();
  await expect(table).toHaveCount(0);
  await expect(button(page, "Print comparison")).toBeDisabled();
  await button(page, "Pay cash").click();
  await expect(field(page, "Cash total")).toHaveValue("32000");
  await expect(page.getByRole("heading", { name: "Financing costs $2,000.00 less" })).toBeVisible();
  await button(page, "My lender").click();
  await expect(field(page, "Price with my lender")).toHaveValue("3000");
  await button(page, "Reset").click();
  await expect(bank).toBeVisible();
});

test("keep two lender offers from a conditional quote without changing the cash ranking", async ({ page }) => {
  const queryBodies: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/buyer/finance")) queryBodies.push(r.postData()!);
  });
  await page.goto("/");
  await button(page, "Use my quotes").click();
  await button(page, "Check a quote first").click();
  await field(page, "Dealer text").fill(
    "Stock #SS-345\nSelling price $24,500. Doc fee $225. Tax $2,400. No required add-ons. Dealer financing only. OTD $27,125.",
  );
  await button(page, "Check quote").click();
  await button(page, "Save to garage").click();
  await field(page, "Vehicle").fill("Blue Civic");
  await field(page, "Dealer name").fill("Riverbank Honda");
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await button(page, "Save offer").click();
  const row = page.getByRole("button", { name: /Review Riverbank/ });
  await expect(row).toContainText("Conditional");
  await row.click();
  await page.getByRole("link", { name: "Check the financing discount" }).click();
  await field(page, "Cash total").fill("29134");
  await field(page, "Dealer APR (%)").fill("7.25");
  await button(page, "My lender").click();
  await expect(field(page, "Price with my lender")).toBeEmpty();
  await expect(field(page, "My APR (%)")).toBeEmpty();
  await field(page, "Price with my lender").fill("28125");
  await field(page, "My APR (%)").fill("2");
  await months(page).fill("48");
  await expect(button(page, "Save both options")).toBeEnabled();
  await expectAccessible(page);
  await button(page, "Save both options").click();
  await expect(page.getByText("Both options saved")).toBeVisible();
  await expect(field(page, "My APR (%)")).toHaveValue("2");
  const paper = await printedText(page, 1);
  expect(paper).toContain("Riverbank Honda");
  expect(paper).toContain("$27,125.00");
  expect(paper).toContain("$28,125.00");
  expect(paper).not.toMatch(/29,134|29134|Doc fee|Practice/);
  expect(queryBodies.length).toBeGreaterThanOrEqual(2);
  for (const body of queryBodies) expect(body).not.toMatch(/Civic|Riverbank|SS-345|29134|budget/i);
  await page.getByRole("link", { name: "View saved options" }).click();
  await expect(page.getByRole("article", { name: "Dealer loan" })).toContainText("7.25%");
  await expect(page.getByRole("article", { name: "My lender" })).toContainText("2%");
  await page.reload();
  await expect(page.getByRole("article", { name: "My lender" })).toContainText("$28,125");
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await expect(row).toContainText("Conditional");
  await expect(page.getByText("0 of 1 comparable")).toBeVisible();
});
