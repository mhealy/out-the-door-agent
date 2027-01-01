import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, photographedQuote, printedText } from "./inspection";

const b = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
const field = (p: Page, name: string) => p.getByRole("textbox", { name, exact: true });
const dialog = (p: Page) => p.getByRole("dialog");
const line = (p: Page, n: number) => dialog(p).getByRole("combobox", { name: "Use amount " + n, exact: true });
const paper = [
  "Private customer 774569", "Selling price $37,450.00", "Doc fee $225", "Tax, title, and license $2,140",
  "Glass plan $500", "OTD $40,315", "Down payment $2,140", "Amount financed $38,175",
].join("\n");

async function visit(page: Page) {
  await page.goto("/");
  await page.getByRole("link", { name: /Dealer visit sheet/ }).click();
  await expect(page.getByText("0 of 3 checked")).toBeVisible();
}

function trackRequests(page: Page) {
  const calls: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" || r.url().includes("/api/")) calls.push(r.url() + " " + r.postData());
  });
  return calls;
}

test("matching unchanged labels is reversible and leaves a same-total swap for the buyer", async ({ page }) => {
  await visit(page);
  const calls = trackRequests(page);
  await b(page, "Read an order").click();
  await field(page, "Order text").fill(paper);
  await b(page, "Find amounts").click();
  const match = b(page, "Match 3 unchanged amounts");
  await match.click();
  for (const [i, value] of ["", "1", "2", "", "total", "", ""].entries()) await expect(line(page, i + 1)).toHaveValue(value);
  await expect(b(page, "Review choices")).toBeDisabled();
  await b(page, "Undo 3 matches").click();
  for (let i = 1; i <= 7; i++) await expect(line(page, i)).toHaveValue("");
  await line(page, 6).selectOption("skip");
  await line(page, 7).selectOption("skip");
  await match.click();
  await expect(line(page, 6)).toHaveValue("skip");
  await expect(dialog(page)).toContainText("2 of 7 to choose");
  await b(page, "Use as Selling price").click();
  await expect(b(page, "Undo 3 matches")).toHaveCount(0);
  await line(page, 4).selectOption("charge");
  await field(page, "Name for amount 4").fill("Glass plan");
  await b(page, "Review choices").click();
  await expect(dialog(page)).toContainText("Glass plan");
  await expect(dialog(page)).toContainText("$37,450.00");
  await expect(b(page, "Apply to order check")).toBeDisabled();
  await page.getByRole("checkbox", { name: /I checked each selection/ }).check();
  await b(page, "Apply to order check").click();
  await expect(field(page, "New item 1 amount")).toHaveValue("500");
  expect(calls).toEqual([]);
});

test("review order figures on the device and catch a new fee despite matching totals", async ({ page }) => {
  await visit(page);
  const calls = trackRequests(page);
  await b(page, "Read an order").click();
  const area = field(page, "Order text");
  await expect(dialog(page)).toContainText("stay on this device");
  await expect(b(page, "Read with OpenAI")).toHaveCount(0);
  await area.fill(paper);
  await b(page, "Find amounts").click();
  await expect(line(page, 1)).toHaveValue("");
  await expect(b(page, "Review choices")).toBeDisabled();
  await b(page, "Use as Selling price").click();
  await expect(line(page, 1)).toHaveValue("0");
  await b(page, "Use as Documentation fee").click();
  await b(page, "Use as Tax, title, and license").click();
  await line(page, 4).selectOption("charge");
  await field(page, "Name for amount 4").fill("Glass plan");
  await b(page, "Use as Order total").click();
  await expect(line(page, 6).locator('option[value="2"]')).toBeDisabled();
  await line(page, 6).selectOption("skip");
  await line(page, 7).selectOption("skip");
  await expectAccessible(page);
  await b(page, "Review choices").click();
  await expect(dialog(page)).toContainText("$37,450.00");
  await expect(dialog(page)).toContainText("Glass plan");
  // Keep the editor mounted so Back can recover a corrected photo. Neither
  // the visible review nor the accessibility tree should expose the source.
  await expect(dialog(page)).not.toContainText("Private customer", { useInnerText: true });
  expect(await dialog(page).ariaSnapshot()).not.toContain("Private customer");
  await expect(b(page, "Apply to order check")).toBeDisabled();
  await dialog(page).getByRole("checkbox", { name: /I checked each/ }).check();
  await expectAccessible(page);
  await b(page, "Apply to order check").click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByText("3 of 3 checked")).toBeVisible();
  await expect(page.getByText("Same total, different charges")).toBeVisible();
  await expect(field(page, "New item 1 amount")).toHaveValue("500");
  await expect(field(page, "Selling price on order")).toHaveValue("37450.00");
  const breakdown = page.getByRole("region", { name: "Order breakdown" });
  await expect(breakdown).toContainText("−$500.00");
  await expect(breakdown).toContainText("+$500.00");
  await breakdown.getByText("Questions for the dealer").click();
  await expect(breakdown.locator("blockquote")).not.toContainText("774569");
  await expect(breakdown.locator("blockquote")).toContainText("Glass plan");
  expect(await printedText(page, 1)).not.toMatch(/774569|Glass plan|37,450|38,175/);
  expect(calls).toEqual([]);
  await page.reload();
  await expect(page.getByText("0 of 3 checked")).toBeVisible();
  await expect(field(page, "Buyer’s order total")).toHaveValue("");
});

test("a replacement must be reviewed and an abandoned scan cannot erase a manual check", async ({ page }) => {
  await visit(page);
  const id = field(page, "VIN or stock number on order");
  await id.fill("KEEP-ID");
  await field(page, "Buyer’s order total").fill("41234");
  await page.getByRole("checkbox", { name: /Selling price/ }).check();
  await b(page, "Read an order").click();
  await field(page, "Order text").fill("VIN 2HGFC2F86TH000001\n7.95% APR");
  await b(page, "Find amounts").click();
  await expect(dialog(page).getByRole("alert")).toContainText("No clear dollar amounts");
  await field(page, "Order text").fill("Private order\nOTD $40,315");
  await b(page, "Find amounts").click();
  await b(page, "Use as Order total").click();
  await b(page, "Review choices").click();
  await expect(dialog(page)).toContainText("replaces your current check");
  await expect(b(page, "Replace order check")).toBeDisabled();
  await b(page, "Back to matches").click();
  await expect(line(page, 1)).toHaveValue("total");
  await b(page, "Back to text").click();
  await expect(field(page, "Order text")).toHaveValue(/40,315/);
  await field(page, "Order text").fill("Private order\nOTD $40,399");
  await b(page, "Find amounts").click();
  await expect(line(page, 1)).toHaveValue("");
  page.once("dialog", d => void d.accept());
  await b(page, "Close").click();
  await expect(id).toHaveValue("KEEP-ID");
  await expect(field(page, "Buyer’s order total")).toHaveValue("41234");
  await expect(page.getByText("1 of 3 checked")).toBeVisible();

  await b(page, "Read an order").click();
  await expect(field(page, "Order text")).toHaveValue("");
  await dialog(page).locator("input[accept*=pdf]").setInputFiles({
    name: "paper.txt", mimeType: "text/plain", buffer: Buffer.from("OTD $40,399"),
  });
  await b(page, "Find amounts").click();
  await b(page, "Use as Order total").click();
  await b(page, "Review choices").click();
  await dialog(page).getByRole("checkbox", { name: /I checked each/ }).check();
  await b(page, "Replace order check").click();
  await expect(field(page, "Buyer’s order total")).toHaveValue("40399");
  await expect(id).toHaveValue("");
  await expect(page.getByText("0 of 3 checked")).toBeVisible();
  await expect(page.getByText("$84.00 above the quote. Ask what changed.")).toBeVisible();
});

test("a two-page PDF keeps credits signed and offers only confirmed lines", async ({ page, context }) => {
  const source = await context.newPage();
  await source.setContent('<p>Buyer 87345</p><p>Doc fee $225</p><p>Rebate ($100)</p>' +
    '<p style="break-before:page">OTD $40,215</p><p>Interest 3.40% APR</p>');
  const pdf = await source.pdf({ format: "Letter" });
  await source.close();
  await visit(page);
  const calls = trackRequests(page);
  await b(page, "Read an order").click();
  await dialog(page).locator("input[accept*=pdf]").setInputFiles({
    name: "order.pdf", mimeType: "application/pdf", buffer: pdf,
  });
  await expect(field(page, "Order text")).toHaveValue(/Buyer 87345[\s\S]*OTD \$40,215/);
  await b(page, "Find amounts").click();
  await expect(dialog(page).getByRole("combobox")).toHaveCount(3);
  await b(page, "Use as Documentation fee").click();
  await expect(line(page, 2).locator('option[value="charge"]')).toBeDisabled();
  await line(page, 2).selectOption("credit");
  await field(page, "Name for amount 2").fill("New rebate");
  await b(page, "Use as Order total").click();
  await b(page, "Review choices").click();
  const review = dialog(page).getByRole("table", { name: "Order choices" });
  await expect(review).toContainText("−$100.00");
  await expect(review.getByText("Check later")).toHaveCount(2);
  await dialog(page).getByRole("checkbox", { name: /I checked each/ }).check();
  await b(page, "Apply to order check").click();
  await expect(page.getByText("1 of 3 checked")).toBeVisible();
  await expect(page.getByText("$100.00 below the quote. Ask what changed.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Order breakdown" })).toContainText("New rebate");
  expect(calls).toEqual([]);
});

test("a photographed order is editable, never posted and absent from print", async ({ page, context }) => {
  test.setTimeout(80_000);
  const image = await photographedQuote(context, "Buyer order 774569\nSelling price $37,950\nDoc fee $225\nOTD $40,315");
  await visit(page);
  const calls = trackRequests(page);
  await b(page, "Read an order").click();
  await dialog(page).locator("input[accept*=jpeg]").setInputFiles({
    name: "my-order.jpg", mimeType: "image/jpeg", buffer: image,
  });
  const source = field(page, "Order text");
  await expect(source).toHaveValue(/40,315/, { timeout: 45_000 });
  const original = dialog(page).getByRole("group", { name: "Check the scan" });
  await expect(original).toContainText("3 dollar amounts found");
  await b(page, "Amounts only").click();
  await expect(original.getByLabel("Detected numbers").getByRole("button")).toHaveCount(3);
  await expect(b(page, "Inspect 774569")).toHaveCount(0);
  await b(page, "Inspect $225").click();
  await b(page, "Next number").click();
  await expect(field(page, "Selected scan text")).toHaveValue("$40,315");
  await b(page, "Amounts only").click();
  await expect(b(page, "Inspect 774569")).toBeVisible();
  await b(page, "Find amounts").click();
  await expect(line(page, 1)).toBeVisible();
  await b(page, "Back to text").click();
  await expect(dialog(page).getByRole("region", { name: "Photo preview" })).toBeVisible();
  await source.fill("Private customer 774569\nOTD $49,950.01");
  await expect(original).toContainText("3 dollar amounts found");
  await expect(original.getByLabel("Detected numbers")).toHaveCount(0);
  await b(page, "Find amounts").click();
  await expect(line(page, 2)).toHaveCount(0);
  await expect(dialog(page)).toContainText("$49,950.01");
  await page.setViewportSize({ width: 320, height: 840 });
  await expectAccessible(page);
  expect(await printedText(page)).not.toMatch(/49,950|774569|Private customer|Review choices/);
  expect(calls).toEqual([]);
});

test("a conflicting stock number stays visible through review and stays off the saved quote", async ({ page }) => {
  await visit(page);
  const id = field(page, "VIN or stock number on order");
  const calls = trackRequests(page);
  await expect(id).toHaveAttribute("placeholder", "Enter ID from order");
  await expect(field(page, "Buyer’s order total")).toHaveAttribute("placeholder", "Enter total from order");
  await b(page, "Read an order").click();
  await field(page, "Order text").fill("Buyer’s order · Stock #ZZ999\nOut the door $40,315");
  await b(page, "Find amounts").click();
  const warning = dialog(page).getByRole("group", { name: "Vehicle ID comparison" });
  await expect(warning).toContainText("ZZ999");
  await b(page, "Use as Order total").click();
  await b(page, "Review choices").click();
  await expect(warning).toContainText("Vehicle ID differs");
  const check = dialog(page).getByRole("checkbox", { name: /I checked each selection/ });
  await check.check();
  await expect(b(page, "Apply to order check")).toBeDisabled();
  await dialog(page).getByRole("radio", { name: "Use order ID ZZ999" }).check();
  await expect(check).not.toBeChecked();
  await check.check();
  await expectAccessible(page);
  await b(page, "Apply to order check").click();
  await expect(id).toHaveValue("ZZ999");
  await expect(page.getByRole("group", { name: "Vehicle ID comparison" })).toContainText("ZZ999");
  const copy = await printedText(page, 1);
  expect(copy).not.toContain("ZZ999");

  await b(page, "Read an order").click();
  await field(page, "Order text").fill("Stock ZZ999\nOTD $40,315");
  await b(page, "Find amounts").click();
  await b(page, "Use as Order total").click();
  await b(page, "Review choices").click();
  await dialog(page).getByRole("radio", { name: "I’ll enter the ID myself" }).check();
  await check.check();
  await b(page, "Back to matches").click();
  await b(page, "Back to text").click();
  await field(page, "Order text").fill("Stock #YY888 and Stock #XX777\nOTD $40,315");
  await b(page, "Find amounts").click();
  await b(page, "Use as Order total").click();
  await b(page, "Review choices").click();
  await expect(dialog(page)).toContainText("More than one vehicle ID");
  await expect(dialog(page)).not.toContainText("ZZ999");
  await expect(dialog(page).getByRole("radio")).toHaveCount(0);
  await check.check();
  await b(page, "Replace order check").click();
  await expect(id).toHaveValue("");
  await expect(page.locator(".order-check")).toContainText("Still check each line");
  expect(calls).toHaveLength(0);
});

test("an unreadable replacement order leaves the earlier figures available only after a decision", async ({ page }) => {
  await visit(page);
  await b(page, "Read an order").click();
  const text = field(page, "Order text");
  const earlier = paper.replace("$40,315", "$41,206.43");
  await text.fill(earlier);
  page.once("dialog", (dialog) => dialog.accept());
  await dialog(page).locator("input[accept*=jpeg]").setInputFiles({
    name: "order-revision.jpg", mimeType: "image/jpeg", buffer: Buffer.from("Unreadable image"),
  });
  await expect(dialog(page).getByRole("alert")).toContainText("previous text");
  await expect(text).toHaveValue(earlier);
  await expect(b(page, "Find amounts")).toBeDisabled();
  await text.fill("Order total $44,200.12");
  await expect(dialog(page).getByRole("alert")).toHaveCount(0);
  await b(page, "Find amounts").click();
  await expect(dialog(page).locator("mark")).toHaveText(["$44,200.12"]);
  await expect(line(page, 2)).toHaveCount(0);
  await expect(dialog(page)).not.toContainText("$41,206.43");
});
