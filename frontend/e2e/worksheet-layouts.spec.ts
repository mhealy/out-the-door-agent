import { expect, test, type Page } from "@playwright/test";
import { addedFees, answeredQuestions, priceHeadings, splitFees } from "./firstMessages";
import { add, cashConversation, click, dialog, message, paste, review, start } from "./shoppingInbox";

const car = "2027 Mazda CX-5 Select AWD";
const itemized = [
  "Stock QT-17. Registration ZIP 85004.", "Selling price $28,320", "Doc fee $225",
  "Sales tax $1,770", "Title and registration $185", "Out the door $30,500",
  "No required add-ons. No dealer financing or trade-in required.",
].join("\n");

async function prepare(page: Page, text: string) {
  await start(page);
  await add(page, "West Mazda", car, "QT-17");
  await paste(page, text);
  return page.locator(".mail-focus");
}

test("confirm a purchase total, then hold a later price that excludes inspection", async ({ page }) => {
  const text = itemized.replace("Out the door", "Total purchase price");
  const focus = await prepare(page, text);
  await expect(focus).toContainText("Confirm the printed total");
  await expect(focus).not.toContainText(/unassigned|add another fee|difference/i);
  await click(page, "Review follow-up");
  expect(await message(page).inputValue()).toMatch(/does the printed \$30,500 include/i);
  await click(page, "Close");
  await click(page, "Correct figures");
  const form = dialog(page);
  await expect(form.getByLabel("Written out-the-door total")).toHaveValue("");
  await expect(form.getByRole("region", { name: "Check the original rows" })).toContainText("Total purchase price $30,500");
  await click(page, "I confirmed the $30,500 total");
  await click(page, "Check my figures");
  await expect(form.getByRole("button", { name: "Add to Compare" })).toBeDisabled();
  await form.getByRole("checkbox").check();
  await click(page, "Add to Compare");
  await expect(page.getByText("Reviewed by you", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator(".mail-comparison")).toContainText("$30,500");

  await paste(page, itemized.replace("Out the door $30,500", "Total with tax and fees $30,500 plus inspection."));
  await expect(page.locator(".mail-comparison")).not.toContainText("$30,500");
  await expect(focus).toContainText("plus inspection");
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await click(page, "Review follow-up");
  expect(await message(page).inputValue()).toMatch(/inspection/i);
  expect(await message(page).inputValue()).not.toMatch(/difference/);
});

test("use the price with tax and fees as a printed total in a discrepancy", async ({ page }) => {
  const focus = await prepare(page, itemized.replace("Out the door $30,500", "Total with tax and fees $31,000"));
  await expect(focus).toContainText("Check the printed total");
  await click(page, "Review follow-up");
  expect(await message(page).inputValue()).toMatch(/30,500.*31,000.*500 difference/);
});

test("keep a tax amount with its row and pause the old price when the charge becomes provisional", async ({ page }) => {
  const text = itemized.replace("Doc fee", "Dealer fees:\nDoc fee")
    .replace("Sales tax", "Sales tax at 6.25%:")
    .replace("Title and registration $185", "$185.00 title and plates")
    .replace("Out the door $30,500", "$30,500.00 out the door. 2 keys included.");
  const focus = await prepare(page, text);
  await click(page, "Review price");
  const form = dialog(page);
  for (const line of ["Sales tax at 6.25%: $1,770", "$185.00 title and plates", "$30,500.00 out the door"]) {
    await expect(form).toContainText(line);
  }
  await form.getByRole("checkbox").check();
  await click(page, "Add to Compare");
  const board = page.locator(".mail-comparison");
  await expect(board).toContainText("$30,500");
  await page.reload();
  await expect(board).toContainText("$30,500");
  await paste(page, text.replace("$1,770", "$1,770 subject to change."));
  await expect(board).not.toContainText("$30,500");
  await expect(focus).toContainText("subject to change");
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/tax/i);
  await expect(message(page)).not.toHaveValue(/\bdifference\b|reconcile/);
  await click(page, "Close");
  await page.reload();
  await expect(board).not.toContainText("$30,500");
});

for (const [description, offer] of [
  ["a printed sum", itemized.replace(/Selling price[\s\S]*?Out the door \$30,500/,
    "$28,320 price + $225 doc + $1,770 tax + $185 optional tint = $30,500 out the door")],
  ["a possible match", itemized.replace("$30,500", "$30,685") + "\nOptional wheel locks $185."],
] as const) {
  test("ask for the price without optional products in " + description, async ({ page }) => {
    const focus = await prepare(page, offer);
    await expect(focus).toContainText("Check optional products");
    await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
    await click(page, "Review follow-up");
    await expect(message(page)).toHaveValue(/without optional/);
    await expect(message(page)).not.toHaveValue(/difference|\$185|reconcile/);
  });
}

test("count included costs once, then catch a later line that makes delivery extra", async ({ page }) => {
  const rows = itemized
    .replace("$28,320", "$28,320\nIncludes $1,495 destination")
    .replace("$185", "$185 (includes $5 tire fee)")
    .replace("\nNo required", "\nWindow tint is optional, $299, not included.\nNo required");
  const focus = await prepare(page, rows.replace("$30,500", "$31,000"));
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/30,500.*31,000.*500 difference/);
  await expect(message(page)).not.toHaveValue(/1,495|\$299/);
  await click(page, "Close");
  await paste(page, rows);
  await page.getByText("Check 2 replies", { exact: true }).click();
  await focus.getByRole("checkbox", { name: /I checked both replies/ }).check();
  await click(page, "Use latest reply");
  await click(page, "Review price");
  const form = dialog(page);
  for (const line of ["Includes $1,495 destination", "(includes $5 tire fee)", "$299, not included"]) {
    await expect(form).toContainText(line);
  }
  await form.getByRole("checkbox").check();
  await click(page, "Add to Compare");
  const board = page.locator(".mail-comparison");
  await expect(board).toContainText("$30,500");
  await page.reload();
  await expect(board).toContainText("$30,500");

  await paste(page, rows.replace("destination", "destination\nFreight isn’t included."));
  await expect(board).not.toContainText("$30,500");
  await expect(focus).toContainText("Freight isn’t included.");
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/freight|delivery/i);
  await expect(message(page)).not.toHaveValue(/difference|reconcile/);
  await click(page, "Close");
  await page.reload();
  await expect(board).not.toContainText("$30,500");
});

test("distinguish a past price from a direction to use it again", async ({ page }) => {
  const price = itemized.replace("Selling price", "Last week this one was $28,900.\nSelling price");
  const focus = await prepare(page, price);
  await review(page);
  const board = page.locator(".mail-comparison");
  await expect(board).toContainText("$30,500");
  await paste(page, price + "\nPlease use last week’s price instead.");
  await expect(board).not.toContainText("$30,500");
  await expect(focus).toContainText("earlier price");
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await page.reload();
  await expect(board).not.toContainText(/\$30,500|\$28,900/);
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/QT-17.*current selling price/);
  await expect(message(page)).not.toHaveValue(/difference|reconcile|amount due|\$/i);
  await click(page, "Close");

  await paste(page, itemized.replace("$28,320", "$28,900 (was $28,320)").replace("$30,500", "$31,080"));
  await page.getByText("Check 2 replies", { exact: true }).click();
  await focus.getByRole("checkbox", { name: /I checked both replies/ }).check();
  await click(page, "Use latest reply");
  await review(page);
  await page.reload();
  await expect(board).toContainText("$31,080");
  await expect(board).not.toContainText("$30,500");
});

test("compare the full price after a deposit and withhold a revised balance", async ({ page }) => {
  const gross = itemized.replace("\nNo required",
    "\nDeposit received $500\nBalance due at delivery $30,000\nNo required");
  const focus = await prepare(page, gross);
  await review(page);
  const board = page.locator(".mail-comparison");
  await expect(board).toContainText("$30,500");
  await expect(board).not.toContainText("$30,000");
  await paste(page, gross.replace("$30,000", "$30,400"));
  await expect(board).not.toContainText("$30,500");
  await expect(focus).toContainText("Check the balance due");
  await expect(focus).toContainText(/If \$500.00.*30,500.00.*30,000.00.*30,400.00/);
  await page.reload();
  await expect(focus).toContainText("Check the balance due");
  await expect(board).not.toContainText(/\$30,500|\$30,400/);
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/QT-17.*before.*deposit.*credit.*balance/i);
  await expect(message(page)).not.toHaveValue(/reconcile|difference|\$/i);
  await click(page, "Close");
  await paste(page, gross + "\nPlease wire a deposit to hold it.");
  await expect(focus).toContainText("Your decision is needed");
  await expect(focus.getByRole("button", { name: "Review follow-up" })).toHaveCount(0);
  await expect(board).not.toContainText("$30,500");
});

test("an amount due to the dealer is separate from a fee, even after review", async ({ page }) => {
  const terms = itemized.replace("\nNo required",
    "\nDeposit received $500\nAMOUNT DUE DEALER 30000.00\nNo required");
  const focus = await prepare(page, terms);
  await review(page);
  const board = page.locator(".mail-comparison");
  await expect(board).toContainText("$30,500");
  await page.reload();
  await expect(board).toContainText("$30,500");
  await expect(board).not.toContainText("$30,000");

  await paste(page, terms.replace("30000.00", "30400.00"));
  await expect(focus).toContainText("Check the balance due");
  await expect(focus).toContainText(/If \$500.00.*30,500.00.*30,000.00.*30,400.00/);
  await expect(board).not.toContainText(/\$30,500|\$30,400/);
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/QT-17.*before.*deposit.*credit.*balance/i);
  await expect(message(page)).not.toHaveValue(/reconcile|difference|\$/i);
  await click(page, "Close");

  await paste(page, itemized + "\nAdditional fee amount due dealer $500");
  await expect(focus).toContainText("Check earlier replies");
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await page.reload();
  await expect(board).not.toContainText("$30,500");
  await page.getByText("Check 2 replies", { exact: true }).click();
  await focus.getByRole("checkbox", { name: /I checked both replies/ }).check();
  await click(page, "Use latest reply");
  await expect(focus).toContainText("$500.00");
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await expect(board).not.toContainText("$30,500");
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/required|optional/i);
  await expect(message(page)).not.toHaveValue(/\$|reconcile|difference/i);
});

test("enter an unplaced charge before relying on the total", async ({ page }) => {
  const text = itemized.replace("$30,500", "$31,000").replace("Out the door", "Cargo tray $500\nOut the door");
  const focus = await prepare(page, text);
  await expect(focus).toContainText("Items entered so far total $30,500.00, $500.00 below");
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).not.toContainText(/\$30,500|\$31,000/);
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/required|optional/i);
  await expect(message(page)).not.toHaveValue(/\$|reconcile|difference|below|entered/i);
  await click(page, "Close");
  await click(page, "Correct figures");
  const form = dialog(page);
  await form.getByRole("button", { name: "Add Cargo tray · $500" }).click();
  await expect(form.getByLabel("Item 4 type")).toHaveValue("unknown");
  await form.getByLabel("Item 4 type").selectOption("dealer");
  await click(page, "Check my figures");
  await expect(form).not.toContainText("entered so far");
  await expect(form.getByRole("button", { name: "Add to Compare" })).toBeDisabled();
  await form.getByRole("checkbox").check();
  await click(page, "Add to Compare");
  await expect(page.getByText("Reviewed by you", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator(".mail-comparison")).toContainText("$31,000");
});

test("a port option without a dollar sign blocks the low offer until the seller clarifies", async ({ page }) => {
  await start(page);
  await add(page, "East Mazda", car, "QT-22");
  await paste(page, itemized.replace("QT-17", "QT-22").replace("28,320", "28,820").replace("30,500", "31,000"));
  await review(page);
  await add(page, "West Mazda", car, "QT-17");
  await paste(page, itemized + "\nPort-installed option\n500");
  const board = page.locator(".mail-comparison");
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("We couldn’t match $500.00 to a price or item");
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await expect(board).toContainText("East Mazda");
  await expect(board).not.toContainText("West Mazda");
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/required|optional/i);
  await expect(message(page)).not.toHaveValue(/\$|reconcile|difference/i);
  await click(page, "Close");
  await page.reload();
  await expect(board).not.toContainText("$30,500");
  await paste(page, itemized + "\nPort-installed option 500 waived.");
  await page.getByText("Check 2 replies", { exact: true }).click();
  await focus.getByRole("checkbox", { name: /I checked both replies/ }).check();
  await click(page, "Use latest reply");
  await expect(board).not.toContainText("$30,500");
  await review(page);
  await page.reload();
  await expect(board).toContainText("$30,500");
});

const zeroFields = "\nRebate 0.00\nTrade allowance 0.00\nTrade payoff 0.00";

test("a payoff after a zero allowance stops the old quote and changes the question", async ({ page }) => {
  const focus = await prepare(page, itemized + zeroFields);
  await review(page);
  const board = page.locator(".mail-comparison");
  await expect(board).toContainText("$30,500");
  const revised = (itemized + zeroFields).replace("$30,500", "$31,000").replace("payoff 0.00", "payoff 500.00");
  await paste(page, revised);
  await page.reload();
  await expect(board).not.toContainText(/\$30,500|\$31,000/);
  await expect(focus).toContainText("trade equity or a payoff");
  await expect(focus).not.toContainText(/amounts differ|500.00 difference|special eligibility/i);
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/before my trade.*payoff/i);
  await expect(message(page)).not.toHaveValue(/reconcile|difference|\$/i);
  await click(page, "Close");
  await paste(page, itemized + zeroFields.replace("payoff 0.00", "payoff 500.00") + "\nThe OTD is before trade.");
  await page.getByText("Check 2 replies", { exact: true }).click();
  await focus.getByRole("checkbox", { name: /I checked both replies/ }).check();
  await click(page, "Use latest reply");
  await expect(board).not.toContainText("$30,500");
  await review(page);
  await page.reload();
  await expect(board).toContainText("$30,500");
});

test("a zero rebate does not waive membership", async ({ page }) => {
  const focus = await prepare(page, itemized + zeroFields + "\nMembership required for this price.");
  await expect(focus).toContainText("Membership required for this price.");
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).not.toContainText("$30,500");
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/without a membership/i);
  await expect(message(page)).not.toHaveValue(/reconcile|difference|\$/i);
});

test("accept explicit denials and show the exception when the dealer qualifies an answer", async ({ page }) => {
  const text = itemized.replace("No required add-ons.", "Required add-ons: none\n")
    .replace("No dealer financing or trade-in required.", "It does not require dealer financing, a trade-in or special eligibility.");
  const focus = await prepare(page, text);
  await review(page);
  await page.reload();
  const board = page.locator(".mail-comparison");
  await expect(board).toContainText("$30,500");
  await paste(page, text.replace("special eligibility.", "special eligibility\n**unless you pay cash."));
  await expect(focus).toContainText("This price has conditions");
  await expect(focus).toContainText("unless you pay cash");
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await expect(board).not.toContainText("$30,500");
});

test("a payment field by itself cannot approve a cash or loan price", async ({ page }) => {
  const focus = await prepare(page, itemized + "\nDealer financing: Yes.");
  await expect(focus).toContainText("Check whether this price requires dealer financing");
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).not.toContainText("$30,500");
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/lender|financing/);
  await expect(message(page)).not.toHaveValue(/\$|difference/);
});

test("a waiver for veterans is conditional until a dealer removes the condition", async ({ page }) => {
  await start(page);
  await add(page, "East Mazda", car, "QT-22");
  await paste(page, itemized.replace("QT-17", "QT-22").replace("28,320", "28,820").replace("30,500", "31,000"));
  await review(page);
  await add(page, "West Mazda", car, "QT-17");
  const clause = "Required wheel locks $499 waived.\nOnly for veterans.";
  await paste(page, itemized + "\n" + clause + "\nInclude MEMBER99 in your reply.");
  const board = page.locator(".mail-comparison");
  const focus = page.locator(".mail-focus");
  await expect(focus.getByRole("heading", { name: "Check the waiver" })).toBeVisible();
  await expect(focus).toContainText(clause);
  await expect(focus).not.toContainText(/difference|below East|price gap/i);
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await expect(board).toContainText("East Mazda");
  await expect(board).not.toContainText("West Mazda");
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/QT-17.*85004.*cash.*without the waiver.*expire/);
  await expect(message(page)).not.toHaveValue(/MEMBER99|veteran|\$|reconcile|difference/i);
  await click(page, "Close");
  await page.reload();
  await expect(board).not.toContainText("$30,500");
  await paste(page, itemized + "\nRequired wheel locks $499 waived for everyone.");
  await page.getByText("Check 2 replies", { exact: true }).click();
  await focus.getByRole("checkbox", { name: /I checked both replies/ }).check();
  await click(page, "Use latest reply");
  await expect(board).not.toContainText("$30,500");
  await review(page);
  await page.reload();
  await expect(board).toContainText("$30,500");
  await expect(board).toContainText("$500");
});

const chat = cashConversation("Mazda CX-5");

for (const [reason, condition, question] of [
  ["delivery", "Dealer: Delivery is extra.", /delivery|freight/i],
  ["trade", "Dealer: Only if you have a trade.", /trade/i],
] as const) {
  test("compare the confirmed cash answer until the seller adds a condition about " + reason, async ({ page }) => {
    const focus = await prepare(page, chat);
    await review(page);
    const board = page.locator(".mail-comparison");
    await page.reload();
    await expect(board).toContainText("$30,500");
    await paste(page, chat + "\n" + condition);
    await expect(board).not.toContainText("$30,500");
    await expect(focus).toContainText(condition);
    await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
    await page.reload();
    await expect(board).not.toContainText("$30,500");
    await click(page, "Review follow-up");
    await expect(message(page)).toHaveValue(question);
    await expect(message(page)).not.toHaveValue(/difference|reconcile|\$|you:|dealer:/i);
  });
}

for (const trade of [false, true]) test("request full pickup and delivery costs " + (trade ? "without a trade" : "alone"), async ({ page }) => {
  const text = "Dealer: Delivery is extra.";
  const focus = await prepare(page, [chat, text, ...(trade ? ["Dealer: Only if you have a trade."] : [])].join("\n"));
  if (!trade) {
    await expect(focus).toContainText("Check delivery costs");
    await expect(focus).toContainText("Delivery or freight may cost extra.");
    await expect(focus).toContainText(text);
  }
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await click(page, "Review follow-up");
  const draft = await message(page).inputValue();
  expect(draft).toMatch(/QT-17.*85004.*full cash totals.*pickup and delivery/);
  expect(draft).toMatch(/expire/);
  expect(/without a trade/i.test(draft)).toBe(trade);
  expect(draft).not.toMatch(/dealer financing|which figure|\$|dealer:|you:/i);
});

test("correct fee names under a filled heading before saving a balanced total", async ({ page }) => {
  const text = itemized
    .replace("Doc fee $225", "Dealer fees:\n$175.00 (documentation fee)\n$50.00 (tire recycling fee)")
    .replace("Sales tax $1,770", "Sales tax:\n$1,770 (your rate in 85004)")
    .replace("Title and registration $185", "Title and registration:\nTitle is $40. Registration and plates are $145.");
  const focus = await prepare(page, text);
  await click(page, "Review price");
  await click(page, "Edit figures");
  const form = dialog(page);
  const tax = form.getByLabel("Item 3 name");
  const title = form.getByLabel("Item 4 name");
  await expect(tax).toHaveValue(/sales tax/i);
  await expect(title).toHaveValue(/title/i);
  await tax.fill("Title");
  await title.fill("Sales tax");
  await click(page, "Check my figures");
  await expect(form).toContainText("Check the charge names");
  await expect(form).toContainText("Title is $40");
  await expect(form).not.toContainText(/difference|missing fee|follow-up/i);
  await expect(form.getByRole("button", { name: "Add to Compare" })).toHaveCount(0);
  await tax.fill("Sales tax");
  await title.fill("Title fee");
  await click(page, "Check my figures");
  await expect(form.getByRole("button", { name: "Add to Compare" })).toBeDisabled();
  await form.getByRole("checkbox").check();
  await click(page, "Add to Compare");
  await expect(page.getByText("Reviewed by you", { exact: true })).toBeVisible();
  await page.reload();
  const board = page.locator(".mail-comparison");
  await expect(board).toContainText("$30,500");
  await paste(page, text + "\nRegistration fees are extra.");
  await expect(board).not.toContainText("$30,500");
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
});

test("offer corrections for a bare number without treating it as a written total", async ({ page }) => {
  await prepare(page, "Stock QT-17. All included I get 30500.");
  await click(page, "Correct figures");
  const form = dialog(page);
  await expect(form.getByLabel("Written out-the-door total")).toHaveValue("");
  await expect(form.getByRole("button", { name: "Add to Compare" })).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).not.toContainText("$30,500");
});

test("review a sentence with no dollar signs and withhold the old price on a later bid", async ({ page }) => {
  const source = "Hi, I can do 30,500 out the door on QT-17. That's 28,320 for the car, " +
    "225 doc, 1,770 tax and 185 title and registration. No add-ons, no trade or financing required.";
  const focus = await prepare(page, source);
  await click(page, "Correct figures");
  const form = dialog(page);
  const remove = form.getByRole("button", { name: /^Remove item/ });
  while (await remove.count()) await remove.first().click();
  await form.getByLabel("Selling price", { exact: true }).fill("28320");
  await form.getByLabel("Written out-the-door total").fill("30500");
  const items = [["dealer", "Doc fee", "225"], ["government", "Sales tax", "1770"],
    ["government", "Title and registration", "185"]];
  for (const [i, [kind, name, amount]] of items.entries()) {
    await click(page, "Add line item");
    await form.getByLabel("Item " + (i + 1) + " name").fill(name);
    await form.locator(".line-item").nth(i).locator("select").selectOption(kind);
    await form.getByLabel("Item " + (i + 1) + " amount").fill(amount);
  }
  await form.locator("label.field", { hasText: "Required add-ons" }).locator("select").selectOption("none");
  await form.locator("label.field", { hasText: "Purchase conditions" }).locator("select").selectOption("cash");
  await click(page, "Check my figures");
  await expect(form.getByRole("button", { name: "Add to Compare" })).toBeDisabled();
  await form.getByRole("checkbox").check();
  await click(page, "Add to Compare");
  await expect(page.getByText("Reviewed by you", { exact: true })).toBeVisible();
  await page.reload();
  const board = page.locator(".mail-comparison");
  await expect(board).toContainText("$30,500");
  await paste(page, source.replace("Hi, I can do 30,500", "Buyer asked for $30,500"));
  await expect(focus).toContainText("Request a current quote");
  await expect(focus.getByRole("button", { name: "Correct figures" })).toHaveCount(0);
  await expect(board).not.toContainText("$30,500");
});

test("a manager still deciding after a full worksheet pauses the saved price across reload", async ({ page }) => {
  const focus = await prepare(page, itemized);
  await review(page);
  const board = page.locator(".mail-comparison");
  await expect(board).toContainText("$30,500");
  await paste(page, itemized + "\nMy manager has not approved it.");
  await expect(focus).toContainText("Check what was offered");
  await expect(board).not.toContainText("$30,500");
  await page.reload();
  await expect(focus).toContainText("Check what was offered");
  await expect(focus.getByRole("button", { name: /^(Review price|Correct figures)$/ })).toHaveCount(0);
  await expect(board).not.toContainText("$30,500");
});

for (const row of ["$30,500 total OTD", "TOTAL OUT THE DOOR (cash) ........ $30,500.00"]) {
  test("keep the labeled total and stop at a conflicting update for " + row, async ({ page }) => {
    const text = itemized.replace("Out the door $30,500", row);
    const focus = await prepare(page, text);
    await click(page, "Review price");
    const form = dialog(page);
    await expect(form).toContainText(row);
    await form.getByRole("checkbox").check();
    await click(page, "Add to Compare");
    const board = page.locator(".mail-comparison");
    await expect(board).toContainText("$30,500");
    await page.reload();
    await expect(board).toContainText("$30,500");
    await paste(page, "We can do $31,400 total OTD.\n" + text);
    await expect(focus).toContainText("Confirm which total applies");
    await expect(focus).toContainText(/30,500\.00.*31,400\.00.*900\.00/);
    await expect(board).not.toContainText(/\$30,500|\$31,400/);
    await page.reload();
    await expect(board).not.toContainText(/\$30,500|\$31,400/);
  });
}

for (const [heading, question] of [
  ["Buyer offered", /current.*selling price/i],
  ["Finance price", /lender/i],
] as const) {
  test("respect the heading above a dotted total marked cash for " + heading, async ({ page }) => {
    const source = itemized.replace("Out the door $30,500", heading + "\nTOTAL OUT THE DOOR (cash) ........ $30,500.00");
    const focus = await prepare(page, source);
    await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
    await click(page, "Review follow-up");
    await expect(message(page)).toHaveValue(question);
    await expect(message(page)).not.toHaveValue(/30,500|30500|difference|reconcile/);
  });
}

test("copy a numbered charge and confirm its printed total without retyping the sheet", async ({ page }) => {
  const source = [
    "Stock QT-17. Registration ZIP 85004.",
    "(1) Selling price . . . . . 28,320",
    "(2) Doc fee . . . . . 225",
    "(3) Sales tax . . . . . 1,770",
    "(4) Safety inspection . . . . . 185",
    "(5) Total price . . . . . 30,500",
    "No required add-ons. No dealer financing or trade-in required.",
  ].join("\n");
  await prepare(page, source);
  await click(page, "Correct figures");
  const form = dialog(page);
  await form.getByRole("button", { name: "Add Safety inspection · $185" }).click();
  await expect(form.getByLabel("Item 3 name")).toHaveValue("Safety inspection");
  await expect(form.getByLabel("Item 3 type")).toHaveValue("unknown");
  await form.getByLabel("Item 3 type").selectOption("dealer");
  await expect(form.getByRole("region", { name: "Check the original rows" })).toContainText(source.split("\n")[5]);
  await click(page, "I confirmed the $30,500 total");
  await click(page, "Check my figures");
  await expect(form.getByRole("button", { name: "Add to Compare" })).toBeDisabled();
  await form.getByRole("checkbox").check();
  await click(page, "Add to Compare");
  await expect(page.getByText("Reviewed by you", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator(".mail-comparison")).toContainText("$30,500");
});

for (const sheet of [true, false]) test("a later installed product outside the total retires the reviewed price " +
  (sheet ? "with a repeated price" : "without any figures"), async ({ page }) => {
  const focus = await prepare(page, itemized);
  await review(page);
  const board = page.locator(".mail-comparison");
  await expect(board).toContainText("$30,500");
  const added = "It’s already installed so it gets added to the total above.";
  await paste(page, sheet ? itemized + "\nAll units have our protection package for 1895. " + added :
    "Our trucks all come with the protection package. " + added);
  await expect(board).not.toContainText("$30,500");
  await expect(focus).toContainText(added);
  await expect(focus).toContainText("Check the extra charge");
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await page.reload();
  await expect(board).not.toContainText("$30,500");
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/Is the extra charge required\?/);
  await expect(message(page)).not.toHaveValue(/1895|protection package|difference|reconcile/);
});

test("review the amounts under each question until the dealer changes registration ZIP", async ({ page }) => {
  const focus = await prepare(page, answeredQuestions);
  await expect(focus).toContainText("Ready for your review");
  await review(page);
  const board = page.locator(".mail-comparison");
  await expect(board).toContainText("$30,500");
  await page.reload();
  await expect(board).toContainText("$30,500");
  await paste(page, answeredQuestions.replace("85004", "06103"));
  await expect(focus).toContainText("Different ZIP code");
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await page.reload();
  await expect(focus).toContainText("Different ZIP code");
  await expect(board).not.toContainText("$30,500");
  await click(page, "Write to dealer");
  await expect(message(page)).toBeEmpty();
  await click(page, "Insert a ZIP question");
  await expect(message(page)).toHaveValue(/85004/);
  await expect(message(page)).not.toHaveValue(/difference|reconcile|\$|06103/);
});

test("place one fee from the dealer’s own sentence and pause the price if it changes", async ({ page }) => {
  const sentence = "There is also a tire and battery fee of $37.50 which you did not ask about, but it belongs in the total.";
  const reply = answeredQuestions.replace("$225.00", "$187.50")
    .replace("Title and registration?\n$185.00", "Title is $40. Registration and plates are $145. " + sentence);
  const focus = await prepare(page, reply);
  const board = page.locator(".mail-comparison");
  await expect(focus).toContainText("Check one fee");
  await expect(focus.getByRole("blockquote")).toHaveText(sentence);
  await expect(focus).not.toContainText(/amounts differ|difference|reconcile/i);
  await expect(board).not.toContainText("$30,500");
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/tire and battery fee/i);
  await expect(message(page)).not.toHaveValue(/\$|which you|each amount|difference|reconcile/i);
  await click(page, "Close");
  await click(page, "Correct figures");
  const form = dialog(page);
  const row = form.locator(".mail-omissions");
  await expect(row.getByRole("blockquote")).toHaveText(sentence);
  await expect(row.getByRole("button")).toBeInViewport({ ratio: 1 });
  await expect(form.getByText("Original text being checked", { exact: true })).toBeVisible();
  await row.getByRole("button", { name: /Add tire and battery fee · \$37\.50/i }).click();
  const field = form.getByLabel("Item 5 type");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("unknown");
  await expect(row.getByRole("button")).toHaveCount(0);
  await expect(form.getByLabel("Item 5 name")).toHaveValue("tire and battery fee");
  await click(page, "Check my figures");
  await expect(form.getByRole("button", { name: "Add to Compare" })).toHaveCount(0);
  await field.selectOption("dealer");
  await click(page, "Check my figures");
  const save = form.getByRole("button", { name: "Add to Compare" });
  await expect(save).toBeDisabled();
  await form.getByRole("checkbox").check();
  await save.click();
  await expect(board).toContainText("$30,500");
  await page.reload();
  await expect(board).toContainText("$30,500");
  await paste(page, reply.replace("$37.50", "$62.50"));
  await expect(focus.getByRole("blockquote")).toHaveText(sentence.replace("$37.50", "$62.50"));
  await expect(board).not.toContainText("$30,500");
  await click(page, "Correct figures");
  await form.getByRole("button", { name: /Add tire and battery fee · \$62\.50/i }).click();
  await field.selectOption("dealer");
  await click(page, "Check my figures");
  await expect(form).toContainText("$25.00");
  await expect(form.getByRole("button", { name: "Add to Compare" })).toHaveCount(0);
});

test("review a price and cutoff on separate lines, then check an uncertain location on a later heading", async ({ page }) => {
  const focus = await prepare(page, priceHeadings);
  await expect(focus).toContainText("Ready for your review");
  await click(page, "Review price");
  const form = dialog(page);
  await expect(form).toContainText("30,500");
  await expect(form).toContainText("2097");
  await form.getByRole("checkbox").check();
  await click(page, "Add to Compare");
  await expect(form).toHaveCount(0);
  const board = page.locator(".mail-comparison");
  await expect(board).toContainText("$30,500");
  await page.reload();
  await expect(board).toContainText("$30,500");
  await paste(page, priceHeadings.replace(" Registration ZIP 85004.", "").replace("(85004)", "(06103)"));
  await expect(focus).toContainText("Check tax for your address");
  await expect(focus).toContainText("06103");
  await expect(focus).toContainText("85004");
  await expect(focus).not.toContainText(/\$6,103|difference|Ready for your review/);
  await expect(board).not.toContainText("$30,500");
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/stock QT-17.*confirm the total for registration ZIP 85004.*sales or use tax/i);
  await expect(message(page)).not.toHaveValue(/difference|reconcile|\$|06103/);
});

test("count two sets of itemized fees once and hold a later change of one cent", async ({ page }) => {
  const focus = await prepare(page, splitFees);
  await expect(focus).toContainText("Ready for your review");
  await expect(focus).not.toContainText(/difference|\$30,910/);
  await click(page, "Review price");
  const form = dialog(page);
  await expect(form).toContainText("30,500");
  await click(page, "Edit figures");
  for (const [index, value] of ["205", "20", "1770", "65", "120"].entries()) {
    const field = form.getByLabel("Item " + (index + 1) + " amount");
    expect(Number(await field.inputValue())).toBe(Number(value));
  }
  await expect(form.getByLabel("Item 6 amount")).toHaveCount(0);
  await form.getByLabel("Item 2 amount").fill("19.99");
  await click(page, "Check my figures");
  await expect(form).toContainText(/subtotal/i);
  await expect(form.getByRole("button", { name: "Add to Compare" })).toHaveCount(0);
  await form.getByLabel("Item 2 amount").fill("20.00");
  await click(page, "Check my figures");
  await form.getByRole("checkbox").check();
  await click(page, "Add to Compare");
  await expect(form).toHaveCount(0);
  const board = page.locator(".mail-comparison");
  await expect(board).toContainText("$30,500");
  await page.reload();
  await expect(board).toContainText("$30,500");
  await paste(page, splitFees.replace("$225.00", "$225.01"));
  await expect(focus).toContainText("Check the subtotal");
  await expect(focus).toContainText("Dealer fees $225.01");
  await expect(focus).not.toContainText(/difference|Ready for your review/);
  await expect(focus.getByRole("button", { name: "Review follow-up" })).toHaveCount(0);
  await expect(board).not.toContainText("$30,500");
});

test("a real gap survives a fee breakdown without adding its two subtotals", async ({ page }) => {
  const focus = await prepare(page, splitFees.replace("$30,500", "$31,000"));
  await expect(focus).toContainText("The amounts differ");
  await click(page, "Review follow-up");
  const draft = await message(page).inputValue();
  expect(draft).toContain("$30,500");
  expect(draft).toContain("$31,000");
  expect(draft).not.toMatch(/\$30,910|\$410|\$90\b/);
});

test("a fee after a plus sign counts once and an unclear replacement holds the saved offer", async ({ page }) => {
  const focus = await prepare(page, addedFees);
  await expect(focus).toContainText("Ready for your review");
  await expect(focus).not.toContainText(/difference|30,480/);
  await review(page);
  await page.reload();
  const board = page.locator(".mail-comparison");
  await expect(board).toContainText("$30,500");
  await paste(page, addedFees.replace("e-file", "e-file if required"));
  await expect(board).toContainText("No current cash offers");
  await expect(focus).not.toContainText(/difference|30,480|Ready for your review/);
  await click(page, "Review follow-up");
  expect(await message(page).inputValue()).not.toMatch(/difference|reconcile|30,480/);
});
