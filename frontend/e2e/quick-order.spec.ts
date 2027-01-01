import { expect, test, type Page, type Request } from "@playwright/test";
import { expectAccessible, printedText } from "./inspection";
import { addedFees, splitFees } from "./firstMessages";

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

async function startPrivateOrder(page: Page) {
  await start(page);
  const posts: Request[] = [];
  page.on("request", (r) => { if (r.method() === "POST") posts.push(r); });
  await compare(page);
  expect(posts).toHaveLength(1);

  // The ID exists before any order entry and can contain the digits of a price.
  // Pin it and check the whole request, including the destination, on every recheck.
  const id = posts[0].postDataJSON().offers[0].id;
  expect(id).toMatch(/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/);
  const endpoint = new URL("/api/buyer/compare", page.url()).href;
  function expectQuoteOnly(request: Request, reviewed: boolean) {
    expect(request.url()).toBe(endpoint);
    expect(request.postDataJSON()).toStrictEqual({
      offers: [{
        id, reference: "PS415", advertised_price: null,
        quote: {
          source: quote, selling_price: "27100", claimed_otd: "29500", reviewed,
          charges: [
            { kind: "dealer", name: "Doc fee", amount: "175" },
            { kind: "government", name: "tax, title and registration", amount: "2225" },
          ],
          addons: "none", terms: "cash", expires_on: null,
        },
      }],
      budget: null,
    });
  }
  expectQuoteOnly(posts[0], true);
  return { posts, expectQuoteOnly };
}

test("a single temporary quote reveals equal and opposite changes without a garage", async ({ page }) => {
  const { posts, expectQuoteOnly } = await startPrivateOrder(page);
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
  expect(posts).toHaveLength(2);
  expectQuoteOnly(posts[1], false);
});

test("temporary order capture stays local, survives a cancelled replacement and can lead into saving", async ({ page }) => {
  const { posts, expectQuoteOnly } = await startPrivateOrder(page);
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
  expect(posts).toHaveLength(1);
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
  expect(posts).toHaveLength(2);
  expectQuoteOnly(posts[1], true);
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

const financingOnly = quote.replace("Cash out the door $29,500, no financing or trade required.",
  "Out the door $29,500. No trade required. Dealer financing required.");

test("a financing-only quote carries its condition and private order findings across saving and loan review", async ({ page }) => {
  await start(page, financingOnly);
  const orderName = "Check financing-only order";
  await expect(b(page, "Check buyer’s order")).toHaveCount(0);
  await b(page, orderName).click();
  await expect(dialog(page)).toContainText("Dealer financing required");
  await expect(dialog(page)).not.toContainText("Make sure the cash price applies");
  await expect(b(page, "Compare under this condition")).toBeDisabled();
  await review(page).check();
  await b(page, "Compare under this condition").click();
  await expect(f(page, "Buyer’s order total")).toBeEmpty();
  await expect(dialog(page)).toContainText("Dealer financing required");
  await expect(dialog(page)).not.toContainText("Save this quote for later");
  await f(page, "Buyer’s order total").fill("30395");
  await f(page, "VIN or stock number on order").fill("PS415");
  await expect(dialog(page)).toContainText("$895.00 above");
  await dialog(page).getByText("Questions for the dealer").click();
  const question = dialog(page).getByRole("region", { name: "Order breakdown" }).locator("blockquote");
  await expect(question).toContainText("dealer financing");
  await expect(question).not.toContainText("cash");
  await expectAccessible(page);
  await b(page, "Save quote").click();
  await f(page, "Dealer name").fill("Harbor Motors");
  await f(page, "Vehicle").fill("Civic");
  await review(page).check();
  await b(page, "Save offer").click();
  await page.getByRole("button", { name: /Review Harbor Motors/ }).click();
  await expect(dialog(page).getByRole("link", { name: /Dealer visit sheet|Estimate payments/ })).toHaveCount(0);
  await dialog(page).getByRole("link", { name: orderName }).click();
  await expect(f(page, "Buyer’s order total")).toHaveValue("30395");
  await expect(page.locator("main")).toContainText("Dealer financing required");
  await expect(b(page, "Copy quote")).toHaveCount(0);
  const checked = await page.locator(".visit-banner .kicker").first().innerText();
  const print = await printedText(page, 1);
  expect(print).toContain(checked);
  expect(print).toMatch(/dealer financing required/i);
  expect(print).not.toMatch(/cash total|30,395|895\.00/i);
  await expectAccessible(page);
  await b(page, "Check a loan contract").click();
  await expect(page.locator("main")).toContainText("Dealer financing required");
  await expect(page.locator("main")).toContainText("The order is $895.00 above the quote");
  await b(page, "Back to visit").click();
  await expect(f(page, "Buyer’s order total")).toHaveValue("30395");
});

test("a financing-only order shortcut stays closed while cost or eligibility conditions are unresolved", async ({ page }) => {
  for (const extra of ["County tax will be collected separately.", "Must also trade in a vehicle.",
    "Cash buyers pay a 3% surcharge.", "Minimum amount financed $25,000."]) {
    await start(page, financingOnly + " " + extra);
    await expect(dialog(page).getByRole("button", { name: /Check (financing-only|buyer’s) order/ })).toHaveCount(0);
    await expect(b(page, "Save to garage")).toBeVisible();
    page.once("dialog", (event) => event.accept());
    await page.keyboard.press("Escape");
  }
});

test("a revised requirement cannot transfer a cash price to a financing-only order", async ({ page }) => {
  await start(page, quote + "\nDealer financing is now required.");
  await expect(dialog(page)).toContainText("conflicting instructions about required financing");
  await expect(dialog(page).getByRole("button", { name: /Check (financing-only|buyer’s) order/ })).toHaveCount(0);
  await expect(f(page, "Reply to the dealer")).toHaveValue(/lender|financing/i);
});

for (const [text, filing, doc, plates] of [
  [splitFees, "electronic filing", "documentation", "registration and plates"],
  [addedFees, "e-file", "doc", "reg and plates"],
]) test("only the printed parts of a fee carry into an order at signing · " + filing, async ({ page }) => {
  await start(page, text.replace("QT-17", "PS415"));
  await expect(dialog(page)).toContainText("Figures add up");
  await compare(page);
  await f(page, "Buyer’s order total").fill("30500");
  await f(page, "VIN or stock number on order").fill("PS415");
  await expect(b(page, "Change Dealer fees on order")).toHaveCount(0);
  await expect(b(page, "Change Title and registration on order")).toHaveCount(0);
  await b(page, "Change " + filing + " on order").click();
  await f(page, filing + " on order").fill("35");
  await b(page, "Change title on order").click();
  await f(page, "title on order").fill("50");
  for (const name of [/^Selling price /, new RegExp("^" + doc + " ", "i"), /^sales tax /i, new RegExp("^" + plates + " ", "i")]) {
    await page.getByRole("checkbox", { name }).check();
  }
  const result = page.getByRole("region", { name: "Order breakdown" });
  await expect(result).toContainText("Same total, different charges");
  await expect(result).toContainText("−$15.00");
  await expect(result).toContainText("+$15.00");
  await expect(result).not.toContainText("$410");
});
