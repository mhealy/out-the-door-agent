import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

import { losePair, lostPair } from "../../e2e/lostPair";
import { loanExamples, restoredPair } from "../../e2e/pairedPrice";
import { savedInline } from "../../e2e/inlineEvidence";
import { searchableSheet } from "../../e2e/documentProof";
import { budgetIsPrivate, differentTerms, quotedEstimate } from "../../e2e/financeRestores";
import { changedAnswer, legacyAttachment, mismatchedVehicle, missingWorksheet, omittedPrice, priceExamples, restoredConfirmation, restoredEvidence, restoredExpiration, restoredPayment, restoredRecord, restoredSale, restoredTax, restoredZip, restoreStopped } from "../../e2e/restoredPrice";
import { loadArtifact } from "./offline";
import { printedCashVisit, printedText } from "../../e2e/inspection";
import { ad, addedFees, answeredQuestions, cash, paymentOnly, pineAlternative, pineReply, priceHeadings, splitFees } from "../../e2e/firstMessages";
import { pricingCase } from "../../e2e/pricingCases";

const quote = [
  "Selling price $24,500.",
  "Doc fee $225.",
  "Tax, title and registration $2,400.",
  "No required add-ons.",
  "No financing or trade-in required.",
  "Your cash OTD is $27,125.",
].join("\n");

async function openFile(page: Page) {
  const verify = await loadArtifact(page, "OutTheDoor.html");
  const ready = page.getByRole("heading", { name: /Price gap.*1,465/ });
  const failed = page.getByText(/Couldn’t load the sample/);
  await expect(ready.or(failed)).toBeVisible({ timeout: 40_000 });
  if (await failed.isVisible()) throw new Error("The offline engine failed to initialize the sample.");
  await expect(ready).toBeVisible();
  await verify();
  return verify;
}

test("offline calculations work when the browser refuses module workers from a file", async ({ page }) => {
  // Also exercise this file-origin restriction on hosts that replay the bytes at localhost.
  await page.addInitScript(() => {
    window.Worker = class extends Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        if (options?.type === "module" && String(url).startsWith("blob:")) {
          throw new DOMException("Module workers unavailable for this file", "SecurityError");
        }
        super(url, options);
      }
    };
  });
  const verify = await openFile(page);
  await page.getByRole("link", { name: "Financing", exact: true }).click();
  await page.getByRole("textbox", { name: "Cash down" }).fill("5000");
  await expect(page.getByRole("heading", { name: /690\.98/ })).toBeVisible();
  await verify();
});

test("compares and finances the example without any connection or personal storage", async ({ page }) => {
  const verify = await openFile(page);
  await expect(page.getByText("Agent demo", { exact: true })).toHaveCount(0);
  const overview = await printedText(page, 1);
  expect(overview).toContain("Sample purchase");
  expect(overview).toContain("Baytown Hyundai");
  expect(overview).toContain("40,315");
  expect(overview).not.toContain("42,000");
  expect(overview).not.toContain("1,685");
  expect(overview).not.toMatch(/budget/i);
  await page.getByRole("link", { name: "Compare offers" }).click();
  await expect(page.getByRole("table")).toContainText("$1,895");
  const difference = page.getByRole("region", { name: "Price difference" });
  await expect(difference).toContainText("$1,465 less at Baytown Hyundai");
  await difference.getByRole("button", { name: /Required add-ons/ }).click();
  await expect(difference).toContainText("Ceramic Shield");
  await page.getByRole("link", { name: "Financing", exact: true }).click();
  await page.getByRole("textbox", { name: "Cash down" }).fill("5000");
  await expect(page.getByRole("heading", { name: /690\.98/ })).toBeVisible();
  await expect(page.locator(".loan-figures")).toContainText("$6,143.65");
  await page.getByRole("button", { name: "Find my price limit" }).click();
  await page.getByRole("textbox", { name: "Monthly payment limit" }).fill("500");
  await expect(page.getByRole("heading", { name: "$30,554.36" })).toBeVisible();
  await page.getByRole("button", { name: "Use in payment estimate" }).click();
  await expect(page.getByRole("heading", { name: /500\.00/ })).toBeVisible();
  await page.getByRole("link", { name: "Check a dealer discount" }).click();
  await expect(page.getByRole("heading", { name: "Cash costs $3,269.40 less" })).toBeVisible();
  await page.getByRole("checkbox", { name: /I confirmed the payoff terms/ }).check();
  await page.getByRole("spinbutton", { name: "Required payments" }).fill("6");
  await page.getByRole("textbox", { name: "Flat early payoff fee" }).fill("100");
  await expect(page.getByRole("region", { name: "Early payoff" })).toContainText("$955.48 less than cash");
  await page.getByRole("link", { name: "Financing", exact: true }).click();
  await page.getByRole("link", { name: "Check a loan contract" }).click();
  await page.getByRole("button", { name: "Check these figures" }).click();
  const report = page.getByRole("region", { name: "Contract findings" });
  await expect(report).toContainText("$895 more financed");
  await expect(report).toContainText("$1,500 increase");
  await page.getByRole("link", { name: "Overview" }).click();
  await page.getByRole("link", { name: /Dealer visit sheet/ }).click();
  await page.getByRole("textbox", { name: "Buyer’s order total" }).fill("41214");
  await expect(page.getByText(/899\.00 above/)).toBeVisible();
  const visit = page.url();
  await page.getByRole("button", { name: "Read an order" }).click();
  await page.getByRole("textbox", { name: "Order text" }).fill("Private paperwork\nOTD $41,215");
  await page.getByRole("button", { name: "Find amounts" }).click();
  await page.getByRole("button", { name: "Use as Order total" }).click();
  await page.getByRole("button", { name: "Review choices" }).click();
  await page.goBack();
  await expect(page.getByRole("dialog").getByRole("combobox")).toHaveValue("total");
  await expect(page).toHaveURL(visit);
  await page.getByRole("button", { name: "Review choices" }).click();
  await page.getByRole("checkbox", { name: /I checked each/ }).check();
  await page.getByRole("button", { name: "Replace order check" }).click();
  await expect(page.getByText(/900\.00 above/)).toBeVisible();
  expect(JSON.stringify(await page.evaluate(() => history.state))).not.toMatch(/Private|41,215/);
  await verify();
});

test("a buyer can scan, check, back up and restore a private quote offline", async ({ page, context, isMobile }) => {
  const verify = await openFile(page);
  const image = await context.newPage();
  await image.setViewportSize({ width: 1220, height: 680 });
  await image.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><pre style="font:36px/1.65 Arial;padding:48px;background:white">' + quote + '</pre>');
  const buffer = isMobile
    ? await image.locator("pre").screenshot({ type: "jpeg", quality: 93 })
    : await image.pdf({ format: "A3" });
  await image.close();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const field = (name: string) => page.getByRole("textbox", { name, exact: true });
  await button("Use my quotes").click();
  await field("Purchase name").fill("Civic Sport");
  await button("Create purchase").click();
  await field("Dealer name").fill("Sunrise Honda");
  await button("Written quote").click();
  await expect(button("Read with OpenAI")).toHaveCount(0);
  const picker = page.waitForEvent("filechooser");
  await button(isMobile ? "Scan photo" : "Import PDF or TXT").click();
  await (await picker).setFiles(isMobile
    ? { name: "dealer.jpg", mimeType: "image/jpeg", buffer }
    : { name: "dealer.pdf", mimeType: "application/pdf", buffer });
  await expect(field("Dealer text (optional)")).toHaveValue(/27,125/, { timeout: 35_000 });
  if (isMobile) {
    await expect(page.getByRole("dialog")).toContainText("4 dollar amounts found");
    await button("Inspect $225").click();
    await field("Selected scan text").fill("$250");
    await expect(field("Dealer text (optional)")).toHaveValue(/Doc fee \$250\./);
    await field("Selected scan text").fill("$225");
  }
  await button("Find figures").click();
  await button("Use these figures").click();
  await field("Written out-the-door total").fill("27125.01");
  await button("Check figures").click();
  await expect(page.getByRole("dialog")).toContainText("$0.01 difference");
  await field("Written out-the-door total").fill("27125");
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await button("Check figures").click();
  await expect(page.getByRole("dialog")).toContainText("Ready to compare");
  await button("Save offer").click();
  await expect(page.getByText("1 of 1 comparable")).toBeVisible();
  const download = page.waitForEvent("download");
  await button("Save copy").click();
  const file = await (await download).path();
  const saved = JSON.parse(await readFile(file, "utf8"));
  expect(saved.plan.listings[0].offer.quote.claimed_otd).toBe("27125");
  expect(saved.plan.name).toBe("Civic Sport");
  await verify();
  await page.reload();
  await expect(button("Use my quotes")).toBeVisible({ timeout: 40_000 });
  await button("My garage").click();
  await expect(page.getByRole("dialog")).not.toContainText("Civic Sport");
  await page.getByRole("dialog").locator('input[type="file"]').setInputFiles(file);
  await button("Restore a copy").click();
  await expect(page.getByRole("heading", { name: "Civic Sport" })).toBeVisible();
  await expect(page.getByText("1 of 1 comparable")).toBeVisible();
  await page.getByRole("button", { name: /Review Sunrise Honda/ }).click();
  await page.getByRole("button", { name: /Show source for Selling price/ }).click();
  await button("Show in full text").click();
  await expect(page.locator("mark.selected")).toBeFocused();
  await button("Back to figure").click();
  await button("Edit offer").click();
  const dialog = page.getByRole("dialog");
  const through = dialog.getByLabel("Valid through");
  const reviewed = dialog.getByRole("checkbox", { name: /I reviewed/ });
  const pastDate = dialog.getByRole("listitem").filter({
    hasText: /Buyer-entered end date 2000-01-01 is before the comparison date \d{4}-\d{2}-\d{2} \(UTC\)/,
  });
  // Isolate the date hold from an unchecked edit or a financing requirement.
  await through.fill("2000-01-01");
  await reviewed.check();
  await button("Check figures").click();
  await expect(pastDate).toContainText("Check the dealer’s local cutoff");
  await expect(dialog).not.toContainText("Ready to compare");
  await through.fill("");
  await reviewed.check();
  await button("Check figures").click();
  await expect(dialog).toContainText("Ready to compare");
  await expect(pastDate).toHaveCount(0);

  const source = field("Dealer text (optional)");
  await source.fill((await source.inputValue()) + " Requires dealer financing.");
  await button("Check figures").click();
  await expect(dialog).toContainText("depends on dealer financing");
  await through.fill("2000-01-01");
  await reviewed.check();
  await button("Check figures").click();
  await expect(pastDate).toBeVisible();
  await expect(dialog).toContainText("depends on dealer financing");
  await button("Save changes").click();
  await expect(page.getByText("0 of 1 comparable")).toBeVisible();
  await page.getByRole("button", { name: /Review Sunrise Honda/ }).click();
  const changes = page.getByRole("region", { name: "Quote changes" });
  await changes.locator("summary").filter({ hasText: "Compare dealer wording" }).click();
  await expect(changes).toContainText("Requires dealer financing.");
  await expect(changes.locator("mark.active").last()).toContainText("Requires dealer financing.");
  await verify();
});

test("check a reply without creating a record, then keep and archive it offline", async ({ page }) => {
  const verify = await openFile(page);
  const dialog = page.getByRole("dialog");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const field = (name: string) => page.getByRole("textbox", { name, exact: true });
  await button("Use my quotes").click();
  await button("Check a quote first").click();
  await field("Dealer text").fill(quote.replace("No required add-ons.", "GPS $899 (required)."));
  await button("Check quote").click();
  await expect(dialog).toContainText("$899.00 difference");
  await expect(button("Save copy")).toHaveCount(0);
  await button("Back to text").click();
  await field("Dealer text").fill(quote);
  await button("Check quote").click();
  await expect(dialog).toContainText("Figures add up");
  await button("Save to garage").click();
  await field("Dealer name").fill("Cedar");
  await field("Vehicle").fill("Blue Civic");
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await button("Save offer").click();
  await expect(page.getByText("1 of 1 comparable")).toBeVisible();
  await page.getByRole("button", { name: /Review Cedar/ }).click();
  await button("Archive offer").click();
  await page.getByRole("combobox", { name: "Reason" }).selectOption("sold");
  await button("Move to archive").click();
  await expect(page.getByText("No active offers")).toBeVisible();
  const downloading = page.waitForEvent("download");
  await button("Save copy").click();
  const file = await (await downloading).path();
  const saved = JSON.parse(await readFile(file, "utf8"));
  expect(saved.version).toBe(3);
  expect(saved.plan.listings).toEqual([]);
  expect(saved.plan.archive[0]).toMatchObject({ reason: "sold", listing: { dealer: "Cedar" } });
  expect(JSON.stringify(saved)).not.toContain("GPS");
  await button("Backups").click();
  await dialog.locator('input[type="file"]').setInputFiles(file);
  await button("Restore a copy").click();
  await button("Archived offers (1)").click();
  await dialog.getByText("Cedar", { exact: true }).click();
  await button("Restore offer").click();
  await expect(page.getByText("1 of 1 comparable")).toBeVisible();
  await verify();
});

const packets = JSON.parse(await readFile(new URL("../../../demo/study/packets.json", import.meta.url), "utf8"));

function controls(page: Page) {
  return {
    button: (name: string) => page.getByRole("button", { name, exact: true }),
    field: (name: string) => page.getByRole("textbox", { name, exact: true }),
    review: page.getByRole("checkbox", { name: /I reviewed/ }),
    dialog: page.getByRole("dialog"),
  };
}

test("the example and a personal check use the same order evidence offline", async ({ page, isMobile }) => {
  const verify = await openFile(page);
  const { button, field, review, dialog } = controls(page);
  if (isMobile) await page.setViewportSize({ width: 320, height: 568 });
  await button("Try an example").click();
  await expect(dialog.getByRole("table")).toContainText("$895");
  await button("Order B").click();
  await expect(dialog.getByRole("table")).toContainText("$1,910");
  await expect(dialog).toContainText("Same fees, separate lines");
  await button("Check my quote").click();
  await expect(field("Dealer text")).toBeEmpty();
  await field("Dealer text").fill(packets["14"].documents[0][1]);
  await button("Check quote").click();
  await button("Check buyer’s order").click();
  await review.check();
  await button("Continue to order").click();
  for (const code of ["14", "38"]) {
    await button("Read an order").click();
    await field("Order text").fill(packets[code].documents[1][1]);
    await button("Find amounts").click();
    await button("Review suggested matches").click();
    const apply = button(code === "14" ? "Apply to order check" : "Replace order check");
    await expect(apply).toBeDisabled();
    await dialog.getByRole("radio", { name: "Use order ID PS415" }).check();
    await dialog.getByRole("checkbox", { name: /I checked each/ }).check();
    await apply.click();
    const result = page.getByRole("region", { name: "Order breakdown" });
    if (code === "14") {
      await expect(result).toContainText("Same total, different charges");
      await expect(result).toContainText("+$895.00");
      await expect(result).toContainText("−$895.00");
    } else {
      await expect(result).toContainText("Split fees add up");
      await expect(result).toContainText("$1,950.00 + $100.00 + $175.00 = $2,225.00");
      await expect(result).not.toContainText("Protection package");
    }
    await verify();
  }
  await button("Back to quote").click();
  await expect(button("Resume order check")).toBeVisible();
  expect(JSON.stringify(await page.evaluate(() => history.state))).not.toMatch(/PS415|Protection|29,500/);
});

test("an offline financing-only comparison stays out of cash and carries open questions", async ({ page }) => {
  const verify = await openFile(page);
  const { button, field, review, dialog } = controls(page);
  await button("Check a quote").click();
  await field("Dealer text").fill(packets["67"].documents[0][1]);
  await button("Check quote").click();
  await expect(button("Check buyer’s order")).toHaveCount(0);
  await button("Check financing-only order").click();
  await expect(button("Compare under this condition")).toBeDisabled();
  await review.check();
  await button("Compare under this condition").click();
  await field("Buyer’s order total").fill("26695");
  await field("VIN or stock number on order").fill("CP303");
  await button("Save quote").click();
  await field("Dealer name").fill("Cedar Point");
  await field("Vehicle").fill("Civic");
  await review.check();
  await button("Save offer").click();
  await page.getByRole("button", { name: /Review Cedar Point/ }).click();
  await expect(dialog).toContainText("Conditional");
  await expect(dialog.getByRole("link", { name: /Dealer visit sheet/ })).toHaveCount(0);
  await dialog.getByRole("link", { name: "Check financing-only order" }).click();
  await expect(field("Buyer’s order total")).toHaveValue("26695");
  await expect(button("Copy quote")).toHaveCount(0);
  await button("Check a loan contract").click();
  await expect(page.locator("main")).toContainText("Dealer financing required");
  await expect(page.locator("main")).toContainText("The order is $895.00 above the quote");
  await button("Back to visit").click();
  await expect(field("Buyer’s order total")).toHaveValue("26695");
  await verify();
});

test("review selected messages and download a draft without a connection", async ({ page }) => {
  const verify = await openFile(page);
  const { button, field, dialog } = controls(page);
  await button("Inbox").click();
  await expect(dialog).not.toContainText("Receive from a local assistant");
  const chooser = page.waitForEvent("filechooser");
  await button("Choose files").click();
  await (await chooser).setFiles(["../demo/inbox/assistant-update.json", "../demo/study/mail/03-evergreen.eml"]);
  await expect(dialog).toContainText("4 messages to review");
  await button("Review quote").first().click();
  await expect(field("Dealer text")).toHaveValue(/PS415/);
  await button("Check quote").click();
  await expect(dialog).toContainText("Another reply mentions this vehicle");
  await expect(button("Check buyer’s order")).toHaveCount(0);
  const draft = "Can I see the itemized order?";
  await field("Reply to the dealer").fill(draft);
  const download = page.waitForEvent("download");
  await button("Download email draft").click();
  const eml = await readFile(await (await download).path(), "utf8");
  expect(eml).toMatch(/X-Unsent: 1/);
  expect(eml).not.toMatch(/^(?:To|From|Cc|Bcc):/mi);
  expect(Buffer.from(eml.split("\r\n\r\n")[1], "base64").toString()).toBe(draft);
  await verify();
});


test("original eligibility and cost clauses survive offline without ranking a net price", async ({ page }) => {
  const verify = await openFile(page);
  const { button, field, dialog } = controls(page);
  await button("Check a quote").click();
  for (const [key, question] of [
    ["D09", /before any deposit/], ["S12", /freight/], ["S14", /inspection/],
    ["S18", /sales tax/], ["S08", /membership/], ["S16", /offer or code/],
  ] as const) {
    await field("Dealer text").fill(pricingCase(key));
    await button("Check quote").click();
    await expect(field("Reply to the dealer")).toHaveValue(question);
    await expect(dialog.locator(".issues blockquote").first()).toBeVisible();
    await expect(button("Check buyer’s order")).toHaveCount(0);
    await expect(button("Check financing-only order")).toHaveCount(0);
    await button("Back to text").click();
  }
  await field("Dealer text").fill(pricingCase("D10"));
  await button("Check quote").click();
  await expect(button("Check buyer’s order")).toBeVisible();
  await verify();
});


test("the offline copy reads the amounts under each question and rejects a buyer bid", async ({ page }) => {
  const verify = await openFile(page);
  const { button, field, dialog } = controls(page);
  await button("Check a quote").click();
  await field("Dealer text").fill(answeredQuestions);
  await button("Check quote").click();
  await expect(dialog).toContainText("Figures add up");
  await expect(dialog).toContainText("$30,500");
  await expect(button("Check buyer’s order")).toBeVisible();
  await button("Back to text").click();
  await field("Dealer text").fill("Would you accept these numbers?\n" + answeredQuestions);
  await button("Check quote").click();
  await expect(dialog.locator(".issues")).toContainText("Would you accept these numbers?");
  await expect(button("Check buyer’s order")).toHaveCount(0);
  await expect(button("Check financing-only order")).toHaveCount(0);
  await verify();
});

test("offline price headings stay separate from a ZIP, a proposal and a changed condition", async ({ page }) => {
  const verify = await openFile(page);
  const { button, field, dialog } = controls(page);
  await button("Check a quote").click();
  await field("Dealer text").fill(priceHeadings);
  await button("Check quote").click();
  await expect(dialog).toContainText("Figures add up");
  await expect(dialog).toContainText("$30,500");
  await expect(button("Check buyer’s order")).toBeVisible();
  for (const changed of [
    priceHeadings.replace("(85004)", "(06103)"),
    priceHeadings.replace("*CASH", "Proposed\n*CASH"),
    priceHeadings + "\nDealer financing is now required.",
    priceHeadings + "\n*Cash OTD*\nTBD",
  ]) {
    await button("Back to text").click();
    await field("Dealer text").fill(changed);
    await button("Check quote").click();
    await expect(dialog.locator(".issues blockquote").first()).toBeVisible();
    await expect(dialog).not.toContainText("$6,103");
    await expect(button("Check buyer’s order")).toHaveCount(0);
    await expect(button("Check financing-only order")).toHaveCount(0);
  }
  await verify();
});

test("offline itemized fees still have to match each printed subtotal", async ({ page }) => {
  const verify = await openFile(page);
  const { button, field, dialog } = controls(page);
  await button("Check a quote").click();
  for (const text of [splitFees, addedFees]) {
    await field("Dealer text").fill(text);
    await button("Check quote").click();
    await expect(dialog).toContainText("Figures add up");
    await expect(dialog).toContainText("$30,500");
    await expect(button("Check buyer’s order")).toBeVisible();
    await button("Back to text").click();
  }
  await field("Dealer text").fill(addedFees.replace("e-file", "e-file if required"));
  await button("Check quote").click();
  await expect(button("Check buyer’s order")).toHaveCount(0);
  await expect(dialog).not.toContainText("$30,480");
  await button("Back to text").click();
  await field("Dealer text").fill(splitFees.replace("$120.00", "$121.00"));
  await button("Check quote").click();
  await expect(dialog.locator(".issues")).toContainText("subtotal");
  await expect(dialog.locator(".issues")).toContainText("$121.00");
  await expect(field("Reply to the dealer")).toHaveValue(/included.*subtotal.*separate/);
  await expect(field("Reply to the dealer")).not.toHaveValue(/difference|reconcile|\$30,501/i);
  await expect(button("Check buyer’s order")).toHaveCount(0);
  await expect(button("Check financing-only order")).toHaveCount(0);
  await verify();
});

test("a balanced price still needs a current car, a complete total and unconditional terms offline", async ({ page }) => {
  const verify = await openFile(page);
  const { button, field, dialog } = controls(page);
  await button("Check a quote").click();
  const text = "Stock AB321\n" + quote;
  const answer = text.replace("No financing or trade-in required.",
    "Does it require dealer financing, a trade-in or special eligibility?\nNo to all three.");
  await field("Dealer text").fill(answer);
  await button("Check quote").click();
  await expect(button("Check buyer’s order")).toBeVisible();
  await button("Back to text").click();
  for (const [reply, cue] of [
    [answer + "\nYou have to use our lender.", "You have to use our lender."],
    ["Our price last week:\n" + answer, "Our price last week:"],
    [text + "\nTotal due at signing $27,625", "$500.00 difference"],
    [text + "\nTheft recovery 795 (required)", "$795.00"],
    [text.replace("27,125.", "27,125, but registration is extra."), "registration is extra"],
    [text + "\nThis offer is void if not signed by 12/01/2020.", "12/01/2020"],
    [text + "\nThe desk hasn't approved these numbers.", "hasn't approved"],
    [text + "\nA couple bought AB321 this morning.", "bought AB321"],
    [text + "\nThe price goes up without dealer financing.", "goes up"],
    [text + "\nThis price is only for financed deals.", "financed deals"],
    [text + "\nIf you're paying cash it's 750 more.", "750 more"],
    [text + "\nWarranty? No\nRegistration is extra.", "Registration is extra."],
    [text + "\nThat's the number when you do the loan through us here, if you're paying cash it's 750 more.", "loan through us"],
    [text + "\nAn extra $250 per month for the tracking service.", "tracking service"],
  ]) {
    await field("Dealer text").fill(reply);
    await button("Check quote").click();
    await expect(dialog.locator(".issues")).toContainText(cue);
    await expect(button("Check buyer’s order")).toHaveCount(0);
    await expect(button("Check financing-only order")).toHaveCount(0);
    await button("Back to text").click();
  }
  await field("Dealer text").fill(text + "\nIf you pay cash you'll have $225 more in savings.");
  await button("Check quote").click();
  await expect(button("Check buyer’s order")).toBeVisible();
  await button("Back to text").click();
  await field("Dealer text").fill(text + "\nThis vehicle is sold with two keys.\nBalance due $27,125");
  await button("Check quote").click();
  await expect(button("Check buyer’s order")).toBeVisible();
  await verify();
});


test("a funding condition follows an order from a temporary check without retaining its text", async ({ page }) => {
  const verify = await openFile(page);
  const { button, field, review, dialog } = controls(page);
  await button("Check a quote").click();
  await field("Dealer text").fill("Stock #AB321\n" + quote);
  await button("Check quote").click();
  await button("Check buyer’s order").click();
  await review.check();
  await button("Continue to order").click();
  await button("Read an order").click();
  await field("Order text").fill("Buyer’s order · Stock #AB321\nOut the door $27,125\nLoan approval is still pending.\nPrivate note 55984");
  await button("Find amounts").click();
  await expect(dialog.getByRole("group", { name: "Delivery terms" })).toContainText("Loan approval is still pending.");
  await button("Use as Order total").click();
  await button("Review choices").click();
  await dialog.getByRole("radio", { name: "Use order ID AB321" }).check();
  await dialog.getByRole("checkbox", { name: /I checked each selection/ }).check();
  await button("Apply to order check").click();
  await expect(dialog).toContainText("financing may still need approval");
  await button("Save quote").click();
  await field("Dealer name").fill("Green Valley");
  await field("Vehicle").fill("Civic");
  await review.check();
  await button("Save offer").click();
  await page.getByRole("link", { name: /Dealer visit sheet/ }).click();
  await button("Check a loan contract").click();
  await expect(page.getByRole("region", { name: "Order still needs review" })).toContainText("financing may still need approval");
  await expect(page.locator("main")).not.toContainText("Private note");
  expect(JSON.stringify(await page.evaluate(() => history.state))).not.toMatch(/55984|approval is still pending/);
  await verify();
});

test("the offline loan check compares earlier payments, changed cash and all scheduled payments", async ({ page }) => {
  const verify = await openFile(page);
  const { button, field } = controls(page);
  await page.getByRole("link", { name: "Financing", exact: true }).click();
  await page.getByRole("link", { name: "Check a loan contract" }).click();
  await button("Start blank").click();
  await field("Out-the-door price").fill("28000");
  await field("Cash down").fill("4000");
  await page.getByRole("checkbox", { name: /Cash down changed/ }).check();
  await field("Cash down on contract").fill("5500");
  await page.getByRole("checkbox", { name: "Compare APR and term" }).check();
  await field("Expected APR (%)").fill("5.9");
  await page.getByRole("spinbutton", { name: "Expected term (months)" }).fill("60");
  await field("Earlier monthly payment").fill("462.87");
  await field("Earlier final payment").fill("464");
  await field("Amount financed").fill("24000");
  await field("Finance charge").fill("7062.24");
  await field("Total of payments").fill("31062.24");
  await field("Contract APR (%)").fill("8.9");
  await page.getByRole("spinbutton", { name: "Payment count 1" }).fill("72");
  await field("Payment amount 1").fill("431.42");
  await button("Check these figures").click();
  const report = page.getByRole("region", { name: "Contract findings" });
  await expect(report).toContainText("$1,500 more cash down");
  await expect(report).toContainText("$31.45 lower");
  await expect(report).toContainText("$4,788.91 more");
  await expect(report).toContainText("$31,773.33");
  await expect(report).toContainText("$36,562.24");
  await expect(report.locator("ol")).not.toContainText(/4,000|5,500|31,773|36,562/);
  await verify();
});

test("an offline ad keeps eligibility and a separate cash breakdown needs explicit confirmation", async ({ page }) => {
  const verify = await openFile(page);
  const { button, field, dialog } = controls(page);
  await button("Check a quote").click();
  await field("Dealer text").fill(ad);
  await button("Check quote").click();
  await expect(dialog.locator(".check-headline")).toContainText("Advertised price");
  await expect(field("Reply to the dealer")).toHaveValue(/without.*loyalty.*financing/i);
  await button("Back to text").click();
  await field("Dealer text").fill(cash);
  await button("Check quote").click();
  await expect(dialog.locator(".check-headline")).not.toContainText("24,490");
  await expect(button("Check buyer’s order")).toHaveCount(0);
  await button("I confirmed cash terms").click();
  await expect(button("Check buyer’s order")).toBeVisible();
  await expect(dialog.locator(".check-headline")).toContainText("$27,175");
  await verify();
});

test("a private note survives a saved offline copy without a prior sent message", async ({ page }) => {
  const verify = await openFile(page);
  const { button, field, dialog } = controls(page);
  await button("Check a quote").click();
  await field("Dealer text").fill(ad);
  await button("Check quote").click();
  await button("Save to garage").click();
  await field("Dealer name").fill("Birch");
  await field("Vehicle").fill("Civic");
  await button("Save offer").click();
  const row = page.getByRole("button", { name: /Review Birch/ });
  await expect(row).toContainText("$24,490");
  await button("Check a quote").click();
  await field("Dealer text").fill(paymentOnly);
  await button("Check quote").click();
  await button("Save to garage").click();
  await button("Keep with offer").click();
  await dialog.getByRole("button", { name: /Birch/ }).click();
  await dialog.getByRole("button", { name: /Keep as private note/ }).click();
  await expect(field("Private reply or note")).toHaveValue(paymentOnly);
  await button("Save private note").click();
  await expect(dialog).toHaveCount(0);
  const download = page.waitForEvent("download");
  await button("Save copy").click();
  const file = await (await download).path();
  const data = JSON.parse(await readFile(file, "utf8"));
  expect(data.version).toBe(7);
  expect(data.plan.listings[0].replies[0].note).toBe(paymentOnly);
  expect(data.plan.listings[0].messages).toBeUndefined();
  await button("My garage").click();
  await dialog.locator('input[type="file"]').setInputFiles(file);
  await button("Restore a copy").click();
  await row.click();
  await dialog.getByText("Private replies (1)").click();
  await expect(dialog.getByText(paymentOnly)).toBeVisible();
  await verify();
});

test("two prices on one car survive an offline copy and compare with the same final payments", async ({ page }) => {
  const verify = await openFile(page);
  const { button, field, dialog } = controls(page);
  const check = async (source: string) => {
    await button("Check a quote").click();
    await field("Dealer text").fill(source);
    await button("Check quote").click();
    await expect(button("Save to garage")).toBeVisible();
  };
  await check(pineReply);
  await button("Edit figures").click();
  await field("VIN or stock number (optional)").fill("P812");
  await button("Check figures").click();
  await button("Save to garage").click();
  await field("Dealer name").fill("Pine Auto");
  await field("Vehicle").fill("Civic Sport");
  await button("Save offer").click();
  await check(pineAlternative);
  await button("Save to garage").click();
  const update = dialog.getByRole("button", { name: /Update Pine Auto/ });
  if (!await update.isVisible()) await dialog.getByText("Update an existing offer", { exact: true }).click();
  await update.click();
  await dialog.getByRole("radio", { name: /Both prices still apply/ }).check();
  await dialog.getByRole("radio", { name: /Incoming.*dealer financing/ }).check();
  await dialog.getByRole("checkbox", { name: /I checked both prices/ }).check();
  await button("Save both prices").click();
  await expect(page.getByText("0 of 1 comparable")).toBeVisible();
  const download = page.waitForEvent("download");
  await button("Save copy").click();
  const path = await (await download).path();
  const file = JSON.parse(await readFile(path, "utf8"));
  expect(file.version).toBe(8);
  expect(file.plan.listings).toHaveLength(1);
  expect(file.plan.listings[0].offer.quote.source).toBe(pineReply);
  expect(file.plan.listings[0].dealerOption.quote.source).toBe(pineAlternative);
  await button("My garage").click();
  await dialog.locator('input[type="file"]').setInputFiles(path);
  await button("Restore a copy").click();
  await page.getByRole("link", { name: "Compare both prices", exact: true }).click();
  await button("Use 7.9% for 60 months").click();
  await field("My APR (%)").fill("5.9");
  await field("Cash down").fill("6000");
  await expect(page.getByRole("heading", { name: /Your lender.*741.74/ })).toBeVisible();
  for (const value of ["$435.79", "$423.88", "$31,418.64", "$32,160.38"]) {
    await expect(page.getByRole("table", { name: "Loan costs" })).toContainText(value);
  }
  await verify();
});

test("a dealer ad and written quote survive an offline stock-only note and a new backup", async ({ page }) => {
  const verify = await openFile(page);
  const { button, field, dialog } = controls(page);
  const updated = "2026-01-01T00:00:00Z";
  const inventory = {
    source: "dealer", dealerId: "summit", listingId: "L1", vin: "1TEST2345T0000001", stock: "S-216",
    price: "26600.25", observed: updated, updated, terms: "unconditional", note: null,
  };
  const offer = {
    id: "listing-216", reference: inventory.vin, advertised_price: inventory.price,
    quote: {
      source: quote, selling_price: "24500", claimed_otd: "27125", addons: "none",
      terms: "cash", reviewed: true, expires_on: null,
      charges: [{ kind: "dealer", name: "Doc fee", amount: "225" },
        { kind: "government", name: "Tax, title and registration", amount: "2400" }],
    },
  };
  const plan = {
    id: "27523bc4-7e85-442a-b6cf-94550c2eb073", name: "Touring", revision: 1, updated,
    location: "", budget: null, scenarios: [], listings: [{
      dealer: "Summit", color: "", vehicle: "2026 Alder Cove Touring", miles_away: null,
      url: "", notes: "", history: [], updated, inventory, offer,
    }],
  };
  await button("My garage").click();
  await dialog.locator("input[type=file]").setInputFiles({
    name: "garage.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ format: "out-the-door", version: 9, plan })),
  });
  await button("Restore a copy").click();
  const row = page.getByRole("button", { name: /Review Summit/ });
  await expect(row).toContainText("$27,125");
  await row.click();
  await button("Enter dealer reply").click();
  await dialog.getByRole("button", { name: /Keep as private note/ }).click();
  const note = "Stock S-216. Friday at noon.";
  await field("Private reply or note").fill(note);
  await expect(button("Save private note")).toBeEnabled();
  await button("Save private note").click();
  await expect(row).toContainText("$27,125");
  const download = page.waitForEvent("download");
  await button("Save copy").click();
  const backup = await (await download).path();
  const file = JSON.parse(await readFile(backup, "utf8"));
  expect(file.version).toBe(9);
  expect(file.plan.id).not.toBe(plan.id);
  expect(file.plan.listings).toHaveLength(1);
  const [saved] = file.plan.listings;
  expect(saved.inventory).toEqual(inventory);
  expect(saved.offer).toEqual(offer);
  expect(saved.replies).toMatchObject([{ note, kind: "note", reference: inventory.vin }]);
  expect(saved.messages).toBeUndefined();
  await page.reload();
  await expect(button("Use my quotes")).toBeVisible({ timeout: 40_000 });
  await button("My garage").click();
  await dialog.locator("input[type=file]").setInputFiles(backup);
  await button("Restore a copy").click();
  await row.click();
  await dialog.getByText("Private replies (1)").click();
  await expect(dialog.getByText(note)).toBeVisible();
  await button("Close").click();
  await page.getByRole("link", { name: /Dealer visit sheet/ }).click();
  const sheet = await printedCashVisit(page, inventory.vin);
  expect(sheet).toContain("Summit");
  expect(sheet).toContain("27,125");
  expect(sheet).not.toContain("Friday");
  expect(sheet).not.toContain("noon");
  await verify();
});

for (const version of [10, 11]) test("a connected v" + version + " backup keeps history offline and explains where to read it", async ({ page }) => {
  const verify = await openFile(page);
  const { button, dialog } = controls(page);
  const updated = "2026-12-31T12:00:00Z";
  const message = { id: crypto.randomUUID(), sender: "dealer@west.example", subject: "Quote",
    body: "Stock QT-17 is no longer available.", decision: "pending", receivedAt: updated, attachments: 0,
    ...(version === 11 && { htmlWarning: "struck" }) };
  const plan = {
    id: crypto.randomUUID(), name: "Private shopping", revision: 3, updated, location: "", budget: null, scenarios: [],
    listings: [{ dealer: "West", vehicle: "Alder", color: "", miles_away: null, url: "", notes: "", history: [], updated,
      offer: { id: "west", reference: "QT-17", advertised_price: "28900", quote: null } }],
    shopping: { mode: "connected", address: "buyer@shop.example", zip: "85004", phase: "active", held: [],
      threads: [{ listingId: "west", recipient: message.sender, dealer: "West", vehicle: "Alder",
        reference: "QT-17", closed: true, messages: [message], outgoing: [] }] },
  };
  await button("My garage").click();
  await dialog.locator("input[type=file]").setInputFiles({
    name: "purchase.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ format: "out-the-door", version, plan })),
  });
  await expect(dialog).toContainText("Open the backup in the server edition to read messages");
  const mail = dialog.getByRole("checkbox", { name: /Include shopping inbox/ });
  await mail.uncheck();
  await expect(dialog).toContainText("Check the original mail for West · QT-17");
  await expect(dialog).toContainText("Keep contact stopped for West · QT-17");
  await expect(dialog).not.toContainText(message.body);
  await mail.check();
  await expect(dialog).not.toContainText("Keep contact stopped");
  await button("Restore a copy").click();
  await expect(page.getByRole("link", { name: "Shopping inbox" })).toHaveCount(0);
  const download = page.waitForEvent("download");
  await button("Save copy").click();
  const saved = JSON.parse(await readFile(await (await download).path(), "utf8"));
  expect(saved.version).toBe(version);
  expect(saved.plan.shopping).toEqual({ ...plan.shopping, mode: "copy", phase: "stopped" });
  await verify();
});

test("omitted revision allows a newly confirmed cash total for this stock", async ({ page }) => {
  const verify = await openFile(page);
  await omittedPrice(page, "renewed", true);
  await verify();
});

test("omitted revision blocks the same old email without its subject", async ({ page }) => {
  const verify = await openFile(page);
  await omittedPrice(page, "subject", true);
  await verify();
});

for (const version of [10, 11]) test("omitted v" + version + " revision cannot win offline", async ({ page }) => {
  const verify = await openFile(page);
  await omittedPrice(page, version, true);
  await verify();
});

for (const changed of [false, true]) test("restoring a linked cash answer" + (changed ? " with a new date" : ""), async ({ page }) => {
  const verify = await openFile(page);
  await restoredConfirmation(page, true, changed);
  await verify();
});

test("omitting a linked cash answer keeps the worksheet out of comparison", async ({ page }) => {
  const verify = await openFile(page);
  await omittedPrice(page, "terms", true);
  await verify();
});

test("omitting the dealer confirmation takes the printed price out of comparison offline", async ({ page }) => {
  const verify = await openFile(page);
  await omittedPrice(page, "answer", true);
  await verify();
});

test("offline budget privacy preserves an explicit estimate with the same digits", async ({ page }) => {
  const verify = await openFile(page);
  await budgetIsPrivate(page, true);
  await verify();
});

test("offline financing cannot carry a revised or excluded price into the next copy", async ({ page }) => {
  const verify = await openFile(page);
  await quotedEstimate(page, true);
  await verify();
});

test("saved stock and color searches work with only a local purchase copy", async ({ page }) => {
  const verify = await openFile(page);
  const { button, dialog } = controls(page);
  const updated = "2026-01-01T00:00:00Z";
  const plan = {
    id: "27523bc4-7e85-442a-b6cf-94550c2eb073", name: "Civic", revision: 1, updated,
    location: "Austin", budget: null, scenarios: [],
    listings: [["Juniper", "Blue", "JH-101"], ["Hilltop", "Gray", "HH-202"]].map(([dealer, color, ref]) => ({
      dealer, color, vehicle: "2026 Honda Civic", miles_away: null, url: "", notes: "", history: [], updated,
      offer: { id: "listing-" + ref, reference: ref, advertised_price: "25999", quote: null },
    })),
  };
  await button("My garage").click();
  await dialog.locator("input[type=file]").setInputFiles({
    name: "garage.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ format: "out-the-door", version: 1, plan })),
  });
  await button("Restore a copy").click();
  await button("Find or filter offers").click();
  const search = page.getByRole("searchbox", { name: "Find an offer" });
  await search.fill("202");
  await button("Stock only").click();
  await expect(search).toHaveValue("stock 202");
  const rows = page.getByRole("region", { name: /Dealer offers/ }).getByRole("listitem");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("HH-202");
  await search.fill("grey");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Gray");
  await verify();
});

test("a stopped email leaves a private contact restriction when restoring without the inbox", async ({ page }) => {
  const verify = await openFile(page);
  await restoreStopped(page, true);
  await verify();
});

test("a different vehicle on a restored worksheet cannot supply a price or visit sheet", async ({ page }) => {
  const verify = await openFile(page);
  await mismatchedVehicle(page, true);
  await verify();
});

test("a searchable worksheet counts once offline and a conflicting replacement keeps the previous quote private", async ({ page }) => {
  const verify = await openFile(page);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const field = (name: string) => page.getByRole("textbox", { name, exact: true });
  const sheet = [
    "Cash purchase worksheet", "Selling price $30,000", "Doc fee $350", "Sales tax $1,875",
    "Title and registration $175", "Out the door $32,400", "No required add-ons.",
    "No dealer financing or trade-in required.",
  ].join("\n");
  const scan = async (native: string) => {
    const buffer = await searchableSheet(page, sheet, native);
    const picker = page.waitForEvent("filechooser");
    await button("Import PDF or TXT").click();
    await (await picker).setFiles({ name: "worksheet.pdf", mimeType: "application/pdf", buffer });
    await button("Scan PDF on this device").click();
  };
  await button("Use my quotes").click();
  await field("Purchase name").fill("Compact");
  await button("Create purchase").click();
  await button("Written quote").click();
  await scan(sheet);
  const text = field("Dealer text (optional)");
  await expect(text).toHaveValue(/32,400/, { timeout: 35_000 });
  expect((await text.inputValue()).replace(/\n+/g, "\n")).toBe(sheet);
  page.once("dialog", (dialog) => dialog.accept());
  await scan(sheet.replace("32,400", "32,450"));
  await expect(page.getByRole("alert")).toContainText("may overlap", { timeout: 35_000 });
  await expect(button("Find figures")).toBeDisabled();
  await expect(text).not.toHaveValue(/32,450/);
  await expect(page.getByText("Check for overlap.", { exact: true })).toBeVisible();
  expect(await text.evaluate((node: HTMLTextAreaElement) => node.checkValidity())).toBe(false);
  await button("Keep previous text").click();
  await expect(page.getByText("Check for overlap.", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Included once.", { exact: true })).toBeVisible();
  await expect(button("Inspect $32,400")).toBeVisible();
  await button("Find figures").click();
  await expect(page.getByRole("region", { name: "Suggested figures" })).toContainText("$32,400");
  await verify();
});

test("an older attachment price stays readable but cannot win or print offline", async ({ page }) => {
  const verify = await openFile(page);
  const { button, dialog } = controls(page);
  const { backup, mail } = legacyAttachment();
  await button("My garage").click();
  await dialog.locator("input[type=file]").setInputFiles({
    name: "purchase.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)),
  });
  await button("Restore a copy").click();
  const west = page.getByRole("button", { name: /^Review West/ });
  await west.click();
  await expect(dialog).not.toContainText(/Review and confirm|Draft message|Dealer visit sheet/);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  const download = page.waitForEvent("download");
  await button("Save copy").click();
  const saved = JSON.parse(await readFile(await (await download).path(), "utf8"));
  expect(saved.version).toBe(12);
  expect(saved.plan.shopping.threads[0].messages[0]).toMatchObject({
    decision: "pending", fileReview: { text: mail.fileReview.text, recheckingPrice: true },
  });
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Compare", exact: true }).click();
  await expect(page.getByRole("heading", { name: /East · \$31,000/ })).toBeVisible();
  const notice = page.getByRole("region", { name: "Shopping inbox update" });
  await expect(notice).toContainText(/West/);
  await expect(notice).toContainText(/original.*attachments/i);
  await verify();
});

for (const kind of ["same", "omit"] as const)
  test("a wrapped county tax still needs evidence offline — " + kind, async ({ page }) => {
    const verify = await openFile(page);
    await restoredTax(page, true, kind, "wrapped");
    await verify();
  });

for (const kind of ["same", "different", "omit"] as const)
  test("a percentage and county need the registration area offline — " + kind, async ({ page }) => {
    const verify = await openFile(page);
    await restoredTax(page, true, kind, "countyRate");
    await verify();
  });

for (const kind of ["same", "different", "omit"] as const)
  test("a local tax needs one matching county offline — " + kind, async ({ page }) => {
    const verify = await openFile(page);
    await restoredTax(page, true, kind, "county");
    await verify();
  });

for (const kind of ["same", "different", "omit"] as const)
  test("a rate after the tax amount needs matching evidence offline — " + kind, async ({ page }) => {
    const verify = await openFile(page);
    await restoredTax(page, true, kind, "rate");
    await verify();
  });

for (const kind of ["same", "different", "omit"] as const)
  test("a positive state tax needs registration evidence offline — " + kind, async ({ page }) => {
    const verify = await openFile(page);
    await restoredTax(page, true, kind, "itemized");
    await verify();
  });

for (const kind of ["same", "different", "omit"] as const)
  test("a restored state exemption needs registration evidence offline — " + kind, async ({ page }) => {
    const verify = await openFile(page);
    await restoredTax(page, true, kind);
    await verify();
  });

test("the standalone save decision cites unapproved numbers before review", async ({ page }) => {
  const verify = await openFile(page);
  const { button, field, dialog } = controls(page);
  await button("Check a quote").click();
  const warning = "Heads up, the sales desk hasn’t approved these numbers yet.";
  await field("Dealer text").fill(quote + "\n" + warning);
  await button("Check quote").click();
  await button("Save to garage").click();
  const terms = dialog.getByRole("region", { name: "Check the dealer’s terms" });
  await expect(terms.locator("blockquote")).toContainText([warning]);
  await expect(terms).not.toContainText("$27,125");
  await expect(dialog.getByRole("checkbox", { name: /I reviewed/ })).not.toBeChecked();
  await field("Dealer name").fill("Cedar");
  await field("Vehicle").fill("Blue Civic");
  await dialog.getByRole("checkbox", { name: /I reviewed/ }).check();
  await button("Save offer").click();
  await page.getByRole("button", { name: /Review Cedar/ }).click();
  await expect(dialog.locator(".issues")).toContainText(warning);
  await expect(dialog.getByRole("link", { name: "Dealer visit sheet" })).toHaveCount(0);
  await verify();
});

for (const form of ["lapsed", "heading"] as const)
  test("a restored review with a later date cannot revive expired figures — " + form, async ({ page }) => {
    const verify = await openFile(page);
    await restoredExpiration(page, true, form);
    await verify();
  });

test("UTC midnight changes the winner in a restored garage with no connection", async ({ page }) => {
  const before = new Date("2027-01-16T23:57:00Z");
  await page.clock.install({ time: before });
  const verify = await openFile(page);
  // Playwright's page clock doesn't set the WebAssembly worker's clock.
  // Drive both dates while the actual offline engine checks the same backup.
  const engine = page.workers()[0];
  const at = (ms: number) => engine.evaluate((time) => { Date.now = () => time; }, ms);
  await at(before.getTime());
  await restoredExpiration(page, true, async () => {
    await at(before.getTime() + 190_000);
    await page.clock.fastForward(190_000);
  });
  await verify();
});

for (const step of losePair) test("filing or removing the financing message · " + step, async ({ page }) => {
  const verify = await openFile(page);
  await lostPair(page, true, step);
  await verify();
});

for (const kind of loanExamples) test("restored linked prices · " + kind, async ({ page }) => {
  const verify = await openFile(page);
  await restoredPair(page, true, kind);
  await verify();
});

for (const where of ["rate", "total"] as const) for (const omit of [false, true]) {
  test("restored wrong tax ZIP on " + where + (omit ? " without mail" : ""), async ({ page }) => {
    const verify = await openFile(page);
    await restoredZip(page, true, omit, where);
    await verify();
  });
}

for (const kind of priceExamples) test("restored price evidence · " + kind, async ({ page }) => {
  const verify = await openFile(page);
  await restoredEvidence(page, true, kind);
  await verify();
});

for (const fee of [true, false]) test("a restored VIN fragment " + (fee ? "beside a real fee" : "instead of a fee"), async ({ page }) => {
  const verify = await openFile(page);
  await restoredRecord(page, true, fee);
  await verify();
});

for (const sold of [true, false]) test("a restored sale notice for " + (sold ? "this car" : "another car"), async ({ page }) => {
  const verify = await openFile(page);
  await restoredSale(page, true, sold);
  await verify();
});

for (const kind of ["higher", "unspecified", "net", "gross"] as const)
  test("a restored price depends on how the buyer can pay — " + kind, async ({ page }) => {
    const verify = await openFile(page);
    await restoredPayment(page, true, kind);
    await verify();
  });

test("a crossed-out email and a missing picture remain reference only offline", async ({ page }) => {
  const verify = await openFile(page);
  const { button, dialog } = controls(page);
  await button("Inbox").click();
  const chooser = page.waitForEvent("filechooser");
  await button("Choose files").click();
  const mail = (name: string, html: string) => ({ name, mimeType: "message/rfc822",
    buffer: Buffer.from("Content-Type: text/html\r\n\r\n" + html) });
  await (await chooser).setFiles([
    mail("old.eml", "<del>" + quote + "</del>"),
    mail("picture.eml", quote + '<img src="https://dealer.example/ad" alt="Add $300 if paying cash">'),
  ]);
  await expect(dialog).toContainText("2 messages");
  const messages = dialog.getByRole("article");
  await expect(messages.nth(0)).toContainText("crossed out");
  await expect(messages.nth(1)).toContainText("picture");
  await expect(dialog).not.toContainText(/dealer\.example|Add \$300/);
  await expect(messages.getByRole("button", { name: /Review|Keep|Log/ })).toHaveCount(0);
  await verify();
});

for (const changed of [true, false]) test("saved inline answers " + (changed ? "changed" : "intact"), async ({ page }) => {
  const verify = await openFile(page);
  await savedInline(page, true, changed);
  await verify();
});

for (const changed of [true, false]) test("annotated price in an offline copy · " + (changed ? "final" : "selling"), async ({ page }) => {
  const verify = await openFile(page);
  await savedInline(page, true, changed, "annotated");
  await verify();
});

for (const changed of [true, false]) test("repeated fields in an offline copy · " + (changed ? "example" : "confirmed"), async ({ page }) => {
  const verify = await openFile(page);
  await savedInline(page, true, changed, "repeated");
  await verify();
});

test("an older approval cannot revive a price from a missing worksheet offline", async ({ page }) => {
  const verify = await openFile(page);
  await missingWorksheet(page, true);
  await verify();
});

for (const changed of [true, false]) {
  test("the saved price and the dealer answer offline " + (changed ? "disagree" : "still agree"), async ({ page }) => {
    const verify = await openFile(page);
    await changedAnswer(page, true, changed);
    await verify();
  });
}

test("offline price checks keep a ZIP out of the math and a changed total out of first place", async ({ page }) => {
  const verify = await openFile(page);
  const { button, field, dialog, review } = controls(page);
  const source = "Registration ZIP 85004\n" + quote.replace("Your cash OTD is $27,125.", "27,125 out the door for 85004.");
  await button("Check a quote").click();
  await field("Dealer text").fill(source);
  await button("Check quote").click();
  await expect(dialog).toContainText("Figures add up");
  await expect(dialog).toContainText("$27,125");
  await expect(dialog).not.toContainText("$85,004");
  await button("Back to text").click();
  await field("Dealer text").fill(source + "\nRegistration ZIP 85004. Total 28500");
  await button("Check quote").click();
  await expect(field("Reply to the dealer")).toHaveValue(/Which total applies/);
  await button("Save to garage").click();
  await field("Dealer name").fill("Cedar");
  await field("Vehicle").fill("Blue Civic");
  await review.check();
  await button("Save offer").click();
  await page.getByRole("button", { name: /Review Cedar/ }).click();
  await expect(dialog.locator(".issues")).toContainText("$28,500");
  await expect(dialog.locator(".issues")).not.toContainText("$85,004");
  await expect(dialog.getByRole("link", { name: "Dealer visit sheet" })).toHaveCount(0);
  await verify();
});

test("offline cost checks reconcile subtotals and keep an excluded cost on hold after saving", async ({ page }) => {
  const verify = await openFile(page);
  const { button, field, dialog, review } = controls(page);
  const text = [
    "Stock QT-17. Registration ZIP 85004.", "Selling price $28,320", "Doc fee $225",
    "Subtotal $28,545", "Sales tax $1,770", "Title and registration $185",
    "Out the door $30,500", "Total before tax: $28,730",
    "No required add-ons. No dealer financing or trade-in required.",
  ].join("\n");
  await button("Check a quote").click();
  await field("Dealer text").fill(text);
  await button("Check quote").click();
  await expect(dialog).toContainText("Figures add up");
  await expect(dialog).not.toContainText("59,230");
  const history = text.replace("Selling price", "Last week this one was $28,900.\nSelling price");
  await button("Back to text").click();
  await field("Dealer text").fill(history);
  await button("Check quote").click();
  await expect(dialog).toContainText("Figures add up");
  await expect(dialog.locator(".check-headline")).toContainText("$30,500");
  await button("Back to text").click();
  await field("Dealer text").fill(history + "\nPlease use last week’s price instead.");
  await button("Check quote").click();
  await expect(dialog).not.toContainText(/Figures add up|difference/i);
  await expect(field("Reply to the dealer")).toHaveValue(/current selling price/i);
  await expect(field("Reply to the dealer")).not.toHaveValue(/reconcile|amount due|\$/i);
  const included = text.replace("$28,320", "$28,320\nIncludes $1,495 destination")
    .replace("$185", "$185 (includes $5 tire fee)") + "\nWindow tint is optional, $299, not included.";
  await button("Back to text").click();
  await field("Dealer text").fill(included);
  await button("Check quote").click();
  await expect(dialog).toContainText("Figures add up");
  await expect(dialog.locator(".check-headline")).toContainText("$30,500");
  await button("Back to text").click();
  await field("Dealer text").fill(included.replace("destination", "destination\nFreight isn’t included."));
  await button("Check quote").click();
  await expect(dialog).not.toContainText(/Figures add up|1,495 difference/);
  await expect(field("Reply to the dealer")).toHaveValue(/freight|delivery/i);
  await button("Back to text").click();
  await field("Dealer text").fill(text + "\nThe protection package gets added to the total above.");
  await button("Check quote").click();
  await expect(dialog).not.toContainText("Figures add up");
  await expect(field("Reply to the dealer")).toHaveValue(/Is the extra charge required\?/);
  const reductions = text.replace("Selling price", [
    "MSRP $30,120", "Less dealer discount $1,300", "Less internet discount $500", "Selling price",
  ].join("\n"));
  await button("Back to text").click();
  await field("Dealer text").fill(reductions);
  await button("Check quote").click();
  await expect(dialog.locator(".check-headline")).toContainText("$30,500");
  await expect(dialog).toContainText("hasn't been subtracted again");
  await expect(dialog).not.toContainText(/59,230|29,200|28,700/);
  await button("Back to text").click();
  await field("Dealer text").fill(reductions.replace("30,500", "31,000") + "\nInternet discount was withdrawn.");
  await button("Check quote").click();
  await expect(field("Reply to the dealer")).toHaveValue(/discounts.*selling price.*separately/i);
  await expect(dialog).not.toContainText(/Figures add up|500 difference/);
  for (const line of [
    "We can’t get there.", "Title $15\nRegistration $170", "This price is before tax.",
    "You pay additional registration tax at pickup.",
  ]) {
    await button("Back to text").click();
    await field("Dealer text").fill(text + "\n" + line);
    await button("Check quote").click();
    await expect(button("Save to garage")).toBeVisible();
    await expect(dialog).not.toContainText(/Figures add up|185 difference|30,685|59,230/);
    await expect(field("Reply to the dealer")).not.toHaveValue(/difference|reconcile/i);
  }
  await button("Save to garage").click();
  await field("Dealer name").fill("Cobalt Motors");
  await field("Vehicle").fill("2027 Alder Cove");
  await review.check();
  await button("Save offer").click();
  await page.getByRole("button", { name: /Review Cobalt Motors/ }).click();
  await expect(dialog.locator(".issues")).toContainText("may exclude");
  await expect(dialog.getByRole("link", { name: "Dealer visit sheet" })).toHaveCount(0);
  await verify();
});

test("worksheet layouts stay usable offline with explicit confirmation of generic totals and dates", async ({ page }) => {
  const today = new Date("2026-12-31T14:00:00Z");
  await page.clock.setFixedTime(today);
  const verify = await openFile(page);
  await page.workers()[0].evaluate((time) => { Date.now = () => time; }, today.getTime());
  const { button, field, dialog, review } = controls(page);
  const head = "Stock QT-17. Registration ZIP 85004.";
  const terms = "No required add-ons. No dealer financing or trade-in required. Valid through January 8, 2027.";
  const lines = ["Selling price $28,320", "Doc fee $225", "Sales tax $1,770",
    "Title and registration $185", "Out the door $30,500"];
  const body = lines.join("\n");
  const sum = "$28,320 price + $225 doc + $1,770 tax + $185 title and tag = $30,500 out the door";
  const layouts = [
    body + ". 2 keys included.", body.replace("Doc fee", "Dealer fees:\nDoc fee"),
    body.replace("Sales tax", "Sales tax at 6.25%:"),
    body.replace("Title and registration $185\nOut the door $30,500", "$185.00 title and plates\n$30,500.00 out the door"),
    lines.map((line) => line.replace(" $", " - $")).join("\n"), sum,
    body.replace("Out the door $30,500", "$30,500 total OTD"),
    body.replace("Out the door $30,500", "TOTAL OUT THE DOOR (cash) ........ $30,500.00"),
    lines.map((line, index) => (index + 1) + ". " + line.replace(" $", " . . . . ")).join("\n"),
    lines.map((line, index) => "(" + (index + 1) + ") " +
      line.replace("Out the door", "Total price").replace(" $", " . . . . ")).join("\n"),
    body.replace("Out the door", "Total purchase price"), body.replace("Out the door", "Total with tax and fees"), body,
  ];
  await button("Check a quote").click();
  for (const rows of layouts) {
    const last = rows === body ? "No add-ons, no hidden fees, no financing or trade needed. Price is good through January 8" : terms;
    await field("Dealer text").fill([head, rows, last].join("\n"));
    await button("Check quote").click();
    if (rows === body) {
      await expect(dialog).toContainText("Confirm date");
      await dialog.getByLabel("Confirmed last day").fill("2027-01-08");
      await button("Use confirmed date").click();
    } else if (rows.includes("Total ")) {
      await expect(dialog).not.toContainText("Figures add up");
      await button("I confirmed the $30,500 total").click();
    }
    await expect(dialog, rows).toContainText("Figures add up");
    await expect(dialog.locator(".check-headline")).toContainText("$30,500");
    await expect(button("Check buyer’s order")).toBeVisible();
    await button("Back to text").click();
  }
  await field("Dealer text").fill([head, body, terms, "We can do $31,400 total OTD."].join("\n"));
  await button("Check quote").click();
  await expect(dialog).not.toContainText("Figures add up");
  await expect(dialog).toContainText("$31,400.00");
  await expect(button("Check buyer’s order")).toHaveCount(0);
  await button("Back to text").click();
  await field("Dealer text").fill([head, sum.replace("title and tag", "optional tint"), terms].join("\n"));
  await button("Check quote").click();
  await expect(dialog).not.toContainText("Figures add up");
  await expect(field("Reply to the dealer")).toHaveValue(/without optional products/i);
  await expect(field("Reply to the dealer")).not.toHaveValue(/reconcile|difference/i);
  await button("Save to garage").click();
  await field("Dealer name").fill("Hillside");
  await field("Vehicle").fill("2027 Alder Cove");
  await review.check();
  await button("Save offer").click();
  await page.getByRole("button", { name: /Review Hillside/ }).click();
  await expect(dialog.locator(".issues")).toContainText("optional product");
  await expect(dialog.getByRole("link", { name: "Dealer visit sheet" })).toHaveCount(0);
  await verify();
});

test("offline compare uses the gross price and checks the credited balance", async ({ page }) => {
  const verify = await openFile(page);
  const { dialog, button, field } = controls(page);
  const text = [
    "Stock QT-17. Registration ZIP 85004.", "Selling price $28,320", "Doc fee $225",
    "Sales tax $1,770", "Title and registration $185", "Out the door $30,500",
    "Deposit received $500.00", "Balance due at delivery $30,000.00",
    "No required add-ons. No dealer financing or trade-in required.",
  ].join("\n");
  await button("Check a quote").click();
  for (const source of [text, text.replace("Balance due at delivery", "AMOUNT DUE DEALER")]) {
    if (source !== text) await button("Back to text").click();
    await field("Dealer text").fill(source);
    await button("Check quote").click();
    await expect(dialog).toContainText("Figures add up");
    await expect(dialog.locator(".check-headline")).toContainText("$30,500");
    await button("Back to text").click();
    await field("Dealer text").fill(source.replace("30,000.00", "30,400.00"));
    await button("Check quote").click();
    await expect(dialog).not.toContainText(/Figures add up|400 difference/);
    await expect(field("Reply to the dealer")).toHaveValue(/before.*deposit.*credit.*balance/i);
    await expect(field("Reply to the dealer")).not.toHaveValue(/reconcile|difference|before I pay|\$/i);
    await expect(button("Check buyer’s order")).toHaveCount(0);
  }
  await verify();
});

test("offline check shows the buyer’s own subtotal without alleging a dealer error", async ({ page }) => {
  const verify = await openFile(page);
  const { dialog, button, field } = controls(page);
  const text = [
    "Stock QT-17. Registration ZIP 85004.", "Selling price $28,320", "Doc fee $225",
    "Sales tax $1,770", "Title and registration $185", "Cargo tray $500", "Out the door $31,000",
    "No required add-ons. No dealer financing or trade-in required.",
  ].join("\n");
  await button("Check a quote").click();
  await field("Dealer text").fill(text);
  await button("Check quote").click();
  await expect(dialog).toContainText("Items entered so far total $30,500.00, $500.00 below");
  await expect(dialog).not.toContainText("Figures add up");
  await expect(field("Reply to the dealer")).toHaveValue(/required|optional/i);
  await expect(field("Reply to the dealer")).not.toHaveValue(/\$|reconcile|difference|below|entered/i);
  await expect(button("Check buyer’s order")).toHaveCount(0);
  await verify();
});

test("offline prices stay separate from equipment and option codes", async ({ page }) => {
  const verify = await openFile(page);
  const { dialog, button, field } = controls(page);
  const text = [
    "Stock QT-17. Registration ZIP 85004.", "Selling price $28,320", "Doc fee $225",
    "Sales tax $1,770", "Title and registration $185", "Out the door $30,500",
    "No required add-ons. No dealer financing or trade-in required.",
  ].join("\n");
  await button("Check a quote").click();
  await field("Dealer text").fill(text + "\nDealer port option 500");
  await button("Check quote").click();
  await expect(dialog).toContainText("We couldn’t match $500.00 to a price or item");
  await expect(field("Reply to the dealer")).not.toHaveValue(/reconcile|difference|\$/i);
  await button("Back to text").click();
  await field("Dealer text").fill(text.replace("Selling price $28,320", "Dealer ID 28320"));
  await button("Check quote").click();
  await expect(dialog).not.toContainText("Figures add up");
  await expect(dialog).toContainText(/selling price/i);
  await expect(button("Check buyer’s order")).toHaveCount(0);
  await button("Back to text").click();
  await field("Dealer text").fill("🚘 Option code 28320\n" + text);
  await button("Check quote").click();
  await expect(dialog).toContainText("Figures add up");
  await expect(dialog.locator(".check-headline")).toContainText("$30,500");
  await verify();
});

test("offline review distinguishes zero fields, a payoff and a membership requirement", async ({ page }) => {
  const verify = await openFile(page);
  const { dialog, button, field } = controls(page);
  const base = quote + "\nRebate 0.00\nTrade allowance 0.00\nTrade payoff 0.00";
  await button("Check a quote").click();
  await field("Dealer text").fill(base);
  await button("Check quote").click();
  await expect(dialog).toContainText("Figures add up");
  await button("Back to text").click();
  await field("Dealer text").fill(base.replace("payoff 0.00", "payoff 500.00").replace("27,125", "27,625"));
  await button("Check quote").click();
  await expect(dialog).toContainText("trade equity or a payoff");
  await expect(button("Check buyer’s order")).toHaveCount(0);
  await expect(field("Reply to the dealer")).toHaveValue(/before my trade.*payoff/i);
  await expect(field("Reply to the dealer")).not.toHaveValue(/reconcile|difference|\$/i);
  await button("Back to text").click();
  await field("Dealer text").fill(base + "\nMembership required for this price.");
  await button("Check quote").click();
  await expect(field("Reply to the dealer")).toHaveValue(/without a membership/i);
  await expect(button("Check buyer’s order")).toHaveCount(0);
  await verify();
});

test("offline review keeps a negative answer separate from a real exception", async ({ page }) => {
  const verify = await openFile(page);
  const { dialog, button, field } = controls(page);
  const cash = quote.replace("No required add-ons.", "Required add-ons: none")
    .replace("No financing or trade-in required.", "It does not require dealer financing, a trade-in or special eligibility.");
  await button("Check a quote").click();
  await field("Dealer text").fill(cash);
  await button("Check quote").click();
  await expect(dialog).toContainText("Figures add up");
  await button("Back to text").click();
  await field("Dealer text").fill(cash.replace("none\n", "none\n**except for window tint.\n"));
  await button("Check quote").click();
  await expect(dialog).toContainText("Required extras need clarification");
  await expect(dialog).toContainText("except for window tint");
  await expect(button("Check buyer’s order")).toHaveCount(0);
  await button("Back to text").click();
  await field("Dealer text").fill(cash + "\nMembership required for this price.");
  await button("Check quote").click();
  await expect(field("Reply to the dealer")).toHaveValue(/without a membership/i);
  await expect(button("Check buyer’s order")).toHaveCount(0);
  await verify();
});

test("conflicting backup holds only the affected payment pair offline", async ({ page }) => {
  const verify = await openFile(page);
  await differentTerms(page, true);
  await verify();
});
