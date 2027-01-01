import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, printedCashVisit } from "./inspection";
import { priceHeadings } from "./firstMessages";
import { add, click, dialog, message, open, paste, review, start } from "./shoppingInbox";

async function twoReviewedOffers(page: Page) {
  await start(page);
  const offer = (stock: string, price: string) => [
    "Stock " + stock + ". ZIP 85004.", "Selling price $" + price + ",000", "Doc fee $350",
    "Sales tax $1,875", "Title and registration $175", "Out the door $" + (Number(price) + 2) + ",400",
    "No required add-ons. No dealer financing or trade-in required.",
  ].join("\n");
  for (const [name, stock, price] of [["East", "QT-170", "30"], ["West", "QT-17", "31"]]) {
    await add(page, name + " Motors", "2027 Alder Cove", stock);
    await paste(page, offer(stock, price));
    await review(page);
  }
  await expect(page.locator(".mail-comparison")).toContainText("$32,400");
}

test("the shopping inbox keeps a pending seller off a different dealer’s visit sheet", async ({ page }) => {
  await twoReviewedOffers(page);
  await paste(page, "Stock QT-17. The rebate has changed. Call me this afternoon.");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Overview" }).click();
  const reminder = page.getByRole("region", { name: "Shopping inbox update" });
  await expect(reminder).toContainText("West Motors");
  await page.getByRole("button", { name: /Review East Motors/ }).click();
  await dialog(page).getByRole("link", { name: "Dealer visit sheet" }).click();
  const paper = await printedCashVisit(page, "QT-170");
  expect(paper).toContain("East Motors");
  expect(paper).toContain("32,400");
  expect(paper).not.toContain("West Motors");
  expect(paper).not.toMatch(/QT-17\b/);
  expect(paper).not.toContain("33,400");
  expect(paper).not.toContain("afternoon");
  expect(paper).not.toContain("@");
  await expect(reminder).toContainText("West Motors");
});

test("a crossed stock number pauses both sellers and opens the actual reply before either price can return", async ({ page }) => {
  await twoReviewedOffers(page);
  await paste(page, "Stock QT-170 sold. Can we talk about another car?");
  await expect(page.locator(".mail-focus > div > h3")).toHaveText("Check the car");
  await expect(page.getByRole("button", { name: "Retire offer" })).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).toContainText("No current cash offers");
  await expect(open(page, "East Motors")).toContainText("Check stock number");
  await open(page, "East Motors").click();
  await page.reload();
  await expect(page.locator(".mail-party")).toContainText("QT-170@dealer.example");
  await expect(page.getByRole("button", { name: "Review final ask" })).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).not.toContainText("$32,400");
  await click(page, "Check reply from West Motors");
  await expect(page.locator(".mail-party h2")).toBeFocused();
  await expect(page.locator(".mail-party")).toContainText("QT-17@dealer.example");
  await expect(page.locator(".mail-thread")).toContainText("East Motors · QT-170");
  await click(page, "Review before setting aside");
  await expect(dialog(page)).toContainText("East Motors · QT-170");
  await expect(dialog(page)).toContainText("Stock QT-170 sold.");
  await expectAccessible(page);
  await click(page, "Back");
  await expect(page.locator(".mail-comparison")).toContainText("No current cash offers");
  await click(page, "Review before setting aside");
  await expect(dialog(page).getByRole("button", { name: "No changes to these offers" })).toBeDisabled();
  await dialog(page).getByRole("checkbox").check();
  await click(page, "No changes to these offers");
  await expect(page.locator(".mail-comparison")).toContainText("$32,400");
  await expect(page.locator(".mail-comparison")).toContainText("Lowest of 2");
});

test("a dealer who answered the best-price question leads to comparison instead of another identical ask", async ({ page }) => {
  await start(page);
  await add(page, "Porter Motors", "2027 Alder Cove", "AJ543");
  const price = (selling: string, total: string) => [
    "Stock AJ543. ZIP 85004.", "Selling price $" + selling, "Doc fee $350", "Sales tax $1,875",
    "Title and registration $175", "Out the door $" + total, "No required add-ons.", "No dealer financing or trade-in required.",
  ].join("\n");
  await paste(page, price("30,000", "32,400"));
  await review(page);
  await click(page, "Review final ask");
  const sent = await message(page).inputValue();
  await click(page, "I sent it myself");
  await dialog(page).getByRole("checkbox").check();
  await click(page, "Record sent");
  await paste(page, price("29,500", "31,900"));
  await review(page);
  await expect(page.getByRole("button", { name: "Review final ask" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "See comparison" })).toBeVisible();
  await expect(page.locator(".mail-focus")).toContainText("already asked");
  await expect(page.locator(".mail-comparison")).toContainText("$31,900");
  await page.reload();
  await click(page, "Write a new question");
  await expect(message(page)).toHaveValue("");
  await expect(dialog(page).getByText("Your last question")).toBeVisible();
  await message(page).fill(sent.replace(/\s+/g, " ").toUpperCase());
  await expect(dialog(page).getByRole("alert")).toContainText(/already/);
  await expect(page.getByRole("button", { name: "Download draft" })).toBeDisabled();
  await message(page).fill("Could you confirm the car is still on site?");
  await click(page, "Save draft");
  await click(page, "Review saved draft");
  await expect(message(page)).toHaveValue("Could you confirm the car is still on site?");
});

test("another loan offer after a cash question stays on hold without drafting the same question again", async ({ page }) => {
  await start(page);
  await add(page, "Valley", "2027 Alder Cove", "CAR54");
  const offer = (price: string) => "Stock CAR54 is $" + price + " out the door if you finance here.";
  await paste(page, offer("31,000"));
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/without dealer financing/);
  await click(page, "I sent it myself");
  await dialog(page).getByRole("checkbox").check();
  await click(page, "Record sent");
  await paste(page, offer("30,900"));
  await expect(page.locator(".mail-focus")).toContainText("This price has conditions");
  await expect(page.locator(".mail-focus")).toContainText("already asked");
  await expect(page.locator(".mail-comparison")).not.toContainText("$30,900");
  await expect(page.getByRole("button", { name: "Review follow-up" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await click(page, "Write a new question");
  await expect(message(page)).toHaveValue("");
  await click(page, "Set aside");
  await expect(page.getByRole("button", { name: "Reopen draft" })).toBeVisible();
  await expect(page.locator(".mail-comparison")).not.toContainText("$30,900");
});


test("a saved-price confirmation never covers the current comparison or the next action", async ({ page }) => {
  await start(page);
  await add(page, "Sunnyside", "2027 Alder Cove", "AJ545");
  await paste(page, [
    "Stock AJ545. ZIP 85004.", "Selling price $30,000", "Doc fee $350", "Sales tax $1,875",
    "Title and registration $175", "Out the door $32,400", "No required add-ons.", "No dealer financing or trade-in required.",
  ].join("\n"));
  await review(page);
  const notice = page.getByRole("status").filter({ hasText: "Price saved." });
  await expect(notice).toBeVisible();
  await page.locator(".mail-comparison").evaluate((node) => node.scrollIntoView({ block: "end" }));
  const overlay = await notice.evaluate((node) => {
    const area = node.getBoundingClientRect();
    return [...document.querySelectorAll(".mail-comparison,.mail-focus,.mail-foot")].some((item) => {
      const rect = item.getBoundingClientRect();
      return area.bottom > rect.top && area.top < rect.bottom && area.left < rect.right && area.right > rect.left;
    });
  });
  expect(overlay).toBe(false);
  await click(page, "Dismiss inbox notice");
  await expect(notice).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).toContainText("$32,400");
});


async function quotedRequest(page: Page, inserted: string) {
  await start(page);
  await add(page, "West Motors", "2027 Alder Cove", "QT-17");
  await click(page, "Review request");
  const sent = await message(page).inputValue();
  await click(page, "I sent it myself");
  await dialog(page).getByRole("checkbox").check();
  await click(page, "Record sent");
  const rows = ["Stock QT-17. ZIP 85004.", "Selling price $30,000", "Doc fee $350", "Sales tax $1,875",
    "Title and registration $175", "Out the door $32,400", "No required add-ons. No dealer financing or trade-in required."];
  const attribution = "On Tue, Dec 29, 2026 at 10:12 AM <buyer@inbox.example> wrote:";
  await click(page, "Add reply");
  await dialog(page).locator("input[type=file]").setInputFiles({
    name: "reply.eml", mimeType: "message/rfc822", buffer: Buffer.from([
      "From: QT-17@dealer.example", "To: buyer@inbox.example", "Subject: Written price QT-17",
      "MIME-Version: 1.0", "Content-Type: multipart/alternative; boundary=two", "",
      "--two", "Content-Type: text/plain; charset=utf-8", "", ...rows, "",
      attribution.replace(" AM", "\u202fAM"), "", sent.replace("Please itemize", "Please\nitemize").replace(/^/gm, "> "),
      "--two", "Content-Type: text/html; charset=utf-8", "", rows.join("<br>"),
      "<p>" + attribution.replace("<", "&lt;").replace(">", "&gt;") + "</p>",
      "<blockquote>" + sent.replace("Hello,", "Hello,\n" + inserted).replace(/\n/g, "<br>") + "</blockquote>",
      "--two--",
    ].join("\r\n")),
  });
  await expect(dialog(page)).toHaveCount(0);
}

test("a rewrapped request in both versions keeps its original evidence after the buyer reviews the top", async ({ page }) => {
  await quotedRequest(page, "");
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("The same words wrap differently");
  const complete = focus.getByRole("button", { name: "Check complete text" });
  await expect(complete).toBeDisabled();
  await focus.getByRole("checkbox").check();
  await complete.click();
  await expect(focus).toContainText("your sent message");
  await click(page, "Check only the top reply");
  await expect(focus).toContainText("Checking the top reply only");
  await click(page, "Check the whole email");
  await expect(focus).toContainText("Check the latest reply");
  await click(page, "Check only the top reply");
  await review(page);
  await page.reload();
  await expect(page.locator(".mail-comparison")).toContainText("$32,400");
  await page.locator(".mail-event summary").first().click();
  const history = page.locator(".mail-event").first();
  await expect(history).toContainText("Other version of this email");
  await expect(history).toContainText("Please itemize");
});

test("an added condition inside a quoted request stays visible after reload and cannot become a price", async ({ page }) => {
  const line = "The price requires our dealer financing.";
  await quotedRequest(page, line);
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("Check the quoted text");
  await page.reload();
  await expect(focus.getByRole("region", { name: "Other version of email" })).toContainText(line);
  await expect(focus.getByRole("region", { name: "Original email text" })).not.toContainText(line);
  await expect(focus.getByRole("button", { name: /Review (price|follow-up)|Check only|Check complete|Correct figures/ })).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).not.toContainText("$32,400");
  await expectAccessible(page);
});

test("a copied request offers the top reply before drafting a follow-up and keeps the complete email", async ({ page }) => {
  await start(page);
  await add(page, "Porter Motors", "2027 Alder Cove", "AJ543");
  await click(page, "Review request");
  const sent = await message(page).inputValue();
  await click(page, "I sent it myself");
  await dialog(page).getByRole("checkbox").check();
  await click(page, "Record sent");
  const reply = [
    "Stock AJ543. ZIP 85004.", "Selling price $30,000", "Doc fee $350", "Sales tax $1,875",
    "Title and registration $175", "Out the door $32,400", "No required add-ons.", "No dealer financing or trade-in required.",
  ].join("\r\n");
  const eml = (subject: string, id: string) => [
    "From: AJ543@dealer.example", "To: buyer@inbox.example", "Subject: " + subject,
    "Message-ID: <" + id + "@dealer.example>", "Content-Type: text/plain; charset=utf-8", "", reply, "",
    "> On Dec 29, 2026, at 10:45 AM, Alex <buyer@inbox.example> wrote:", ">",
    sent.replace(/^/gm, "> ").replace(/\n/g, "\r\n"),
  ].join("\r\n");
  const receive = async (subject: string, id: string) => {
    await click(page, "Add reply");
    await dialog(page).locator("input[type=file]").setInputFiles({
      name: "quote.eml", mimeType: "message/rfc822", buffer: Buffer.from(eml(subject, id)),
    });
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator(".mail-focus > div > h3")).toHaveText("Check the latest reply");
    await expect(page.locator(".mail-focus")).toContainText("your sent message");
    await expect(page.getByRole("button", { name: "Review follow-up", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Review price", exact: true })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Top reply to check" })).toContainText("Out the door $32,400");
    await expect(page.getByRole("region", { name: "Top reply to check" })).not.toContainText("Please itemize");
    await click(page, "Check only the top reply");
    await expect(page.getByText("Checking the top reply only", { exact: true })).toBeVisible();
  };
  await receive("Written price AJ543", "v1");
  await click(page, "Check the whole email");
  await expect(page.locator(".mail-focus > div > h3")).toHaveText("Check the latest reply");
  await click(page, "Check only the top reply");
  await click(page, "Review price");
  await expect(dialog(page)).toContainText("You selected the top reply");
  await dialog(page).getByRole("checkbox").check();
  await click(page, "Add to Compare");
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByText("Reviewed by you", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Reviewed by you", { exact: true })).toBeVisible();
  await expect(page.locator(".mail-comparison")).toContainText("$32,400");
  await receive("Only with dealer financing", "v2");
  await expect(page.getByText("This price has conditions", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Review price", exact: true })).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).not.toContainText("$32,400");
  await page.getByText("Read the original reply", { exact: true }).click();
  const original = page.getByRole("region", { name: "Original email text" });
  await expect(original).toContainText("Please itemize");
  await expect(original).toHaveAttribute("tabindex", "0");
  await page.locator(".mail-focus").getByText("Read the original reply", { exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(original).toBeFocused();
  await page.keyboard.press("End");
  await expect.poll(() => original.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  await expectAccessible(page);
});


test("high contrast and keyboard navigation keep the chosen stock, dealer and focus together", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  await start(page);
  for (const [name, stock] of [["Lakeside West", "QW777"], ["Lakeside East", "QE701"], ["Canyon Motors", "CA880"]]) {
    await add(page, name, "2027 Alder Cove", stock);
  }
  const east = open(page, "Lakeside East");
  await east.focus();
  await page.keyboard.press("Enter");
  await expect(east).toHaveAttribute("aria-pressed", "true");
  const selected = page.locator(".mail-dealer[aria-pressed=true]");
  const heading = page.locator(".mail-party h2");
  await expect(heading).toHaveText("Lakeside East");
  await expect(heading).toBeFocused();
  await expect(selected.locator("small")).toBeVisible();
  await expect(selected).toContainText("QE701");
  await expect(selected.locator(".mail-selected")).toBeVisible();
  await expect(page.locator(".mail-dealer[aria-pressed=false] .mail-selected")).toHaveCount(0);
  await add(page, "North Valley Motors", "2027 Alder Cove", "NO475");
  await add(page, "Park Avenue Motors", "2027 Alder Cove", "PA221");
  await expect(selected).toContainText("PA221");
  const chooseNext = page.getByRole("button", { name: "Next dealer", exact: true });
  await chooseNext.focus();
  await page.keyboard.press("Space");
  await expect(heading).toHaveText("Lakeside West");
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  await expect(selected).toContainText("QW777");
  await expect(selected).toBeInViewport({ ratio: 0.97 });
  await click(page, "View brief");
  await dialog(page).getByRole("button", { name: /Park Avenue Motors/ }).click();
  await expect(heading).toHaveText("Park Avenue Motors");
  await expect(heading).toBeFocused();
  await expect(selected).toBeInViewport({ ratio: 0.97 });
  await expect(selected.locator("small")).toHaveText("PA221");
  await expectAccessible(page);
});

test("saved writing survives a new reply as a reference outside the follow-up and its approval", async ({ page }) => {
  await start(page);
  await add(page, "Porter Motors", "2027 Alder Cove", "AJ543");
  await click(page, "Review request");
  const note = "Are the winter mats included? Please reply by email.";
  await message(page).fill(note);
  await click(page, "Save draft");
  await paste(page, "Stock AJ543 is $32,400 out the door if you finance here.");
  await page.reload();
  const earlier = page.getByText("Earlier draft · reference only", { exact: true });
  await expect(earlier).toBeVisible();
  await earlier.click();
  await expect(page.getByText(note, { exact: true })).toBeVisible();
  await click(page, "Review follow-up");
  await expect(message(page)).not.toHaveValue(/winter mats/);
  await dialog(page).getByText("Earlier draft · reference only", { exact: true }).click();
  await expect(dialog(page).getByText(note, { exact: true })).toBeVisible();
  const request = await message(page).inputValue();
  await click(page, "I sent it myself");
  await expect(dialog(page)).not.toContainText("winter mats");
  await expect(dialog(page).locator(".mail-letter")).toHaveText(request);
  await click(page, "Close");
  page.once("dialog", (confirm) => confirm.accept());
  await click(page, "Delete earlier draft");
  await expect(earlier).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".mail-focus")).toContainText("This price has conditions");
  await expect(earlier).toHaveCount(0);
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(request);
});

test("correct an unused account or dealer and recheck the recipient before logging a sent request", async ({ page }) => {
  await start(page);
  await add(page, "Porter Motors", "2027 Alder Cove", "AJ543");
  await click(page, "Review request");
  await message(page).fill("Please send your complete price.");
  await click(page, "Save draft");

  await click(page, "Edit shopping email");
  await dialog(page).getByLabel("New email address").fill("car@inbox.example");
  await expect(dialog(page).getByRole("button", { name: "Save address" })).toBeDisabled();
  await dialog(page).getByRole("checkbox").check();
  await click(page, "Save address");
  await expect(page.locator(".mail-account")).toContainText("car@inbox.example");

  await click(page, "Edit dealer email");
  await expect(dialog(page)).toContainText("AJ543@dealer.example");
  await dialog(page).getByLabel("New email address").fill("car@inbox.example");
  await dialog(page).getByRole("checkbox").check();
  await click(page, "Save address");
  await expect(dialog(page)).toContainText("already belongs");
  await dialog(page).getByLabel("New email address").fill("porter@dealer.example");
  await expect(dialog(page).getByRole("checkbox")).not.toBeChecked();
  await dialog(page).getByRole("checkbox").check();
  await expectAccessible(page);
  await click(page, "Save address");
  await expect(page.locator(".mail-party")).toContainText("porter@dealer.example");
  await page.reload();
  await click(page, "Review request");
  await expect(dialog(page)).toContainText("car@inbox.example");
  await expect(dialog(page)).toContainText("porter@dealer.example");
  await expect(message(page)).toHaveValue("Please send your complete price.");
  await click(page, "I sent it myself");
  await dialog(page).getByRole("checkbox").check();
  await click(page, "Record sent");
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Edit (dealer|shopping) email/ })).toHaveCount(0);
});

test("a buyer can review another held message and file a verified salesperson reply without redirecting mail", async ({ page }) => {
  await start(page);
  await add(page, "West Motors", "2027 Alder Cove", "QT-17");
  await click(page, "Add reply");
  const file = (from: string, text: string) => ({
    name: from + ".eml", mimeType: "message/rfc822", buffer: Buffer.from(
      "From: " + from + "@dealer.example\r\nTo: buyer@inbox.example\r\nMessage-ID: <" + from + "@dealer.example>\r\n" +
      "Reply-To: reception@dealer.example\r\nSubject: New message\r\n\r\n" + text),
  });
  await dialog(page).locator("input[type=file]").setInputFiles([
    file("marketing", "Dealership newsletter."), file("jo", "Stock QT-17. OTD is $31,080 with dealer financing."),
  ]);
  await click(page, "Review held mail");
  await expect(dialog(page)).toContainText("Dealership newsletter");
  await expect(dialog(page).getByRole("checkbox")).toHaveCount(0);
  await click(page, "Next held message");
  await expect(dialog(page)).toContainText("jo@dealer.example");
  await expect(dialog(page)).toContainText("QT-17@dealer.example");
  const match = dialog(page).getByRole("button", { name: "File for review" });
  await expect(match).toBeDisabled();
  await expectAccessible(page);
  await dialog(page).getByRole("checkbox").check();
  await match.click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator(".mail-focus")).toContainText("This price has conditions");
  await expect(page.locator(".mail-focus")).toContainText("jo@dealer.example");
  await page.reload();
  await click(page, "Review follow-up");
  await expect(dialog(page)).toContainText("QT-17@dealer.example");
  await expect(dialog(page)).not.toContainText("jo@dealer.example");
  await expect(dialog(page)).not.toContainText("reception@dealer.example");
  await click(page, "Close");
  await click(page, "Review held mail");
  await expect(dialog(page)).toContainText("Dealership newsletter");
  await expect(dialog(page)).not.toContainText("jo@dealer.example");
});


const printedRows = [
  "Your offer for stock AJ543. ZIP 85004.",
  "Vehicle price                    $32,040.50",
  "Document preparation fee            $255.00",
  "Safety inspection                    $27.25",
  "County title                         $27.25",
  "State sales tax (6.0%)              $1,922.43",
  "Grand total                        $34,772.43",
].join("\n");

async function checkPair(page: Page) {
  const panel = page.getByRole("group", { name: "Check 2 replies" });
  await page.getByText("Check 2 replies", { exact: true }).click();
  await expect(panel).toBeVisible();
  const proceed = panel.getByRole("button", { name: "Use latest reply" });
  await expect(proceed).toBeDisabled();
  await panel.getByRole("checkbox", { name: /I checked both replies/ }).check();
  await proceed.click();
  await expect(panel).toHaveCount(0);
}

test("a new quote cannot quietly replace a separate eligibility condition from the same batch", async ({ page }) => {
  await start(page);
  await add(page, "Porter Motors", "2027 Alder Cove", "AJ543");
  const condition = "Stock AJ543. The discount in the next quote requires our financing.";
  const revised = unfamiliarFee.replace("County permit fee 175", "Dealer fee $175") + "\n" + noConditions;
  await click(page, "Add reply");
  await dialog(page).locator("input[type=file]").setInputFiles([condition, revised].map((body, index) => ({
    name: "reply" + index + ".eml", mimeType: "message/rfc822", buffer: Buffer.from(
      "From: AJ543@dealer.example\r\nTo: buyer@inbox.example\r\nSubject: Update " + index + "\r\n\r\n" + body),
  })));
  await expect(open(page, "Porter")).toContainText("Check replies");
  await expect(page.getByRole("button", { name: "Review price", exact: true })).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).toContainText("No current cash");
  await click(page, "View brief");
  await expect(dialog(page)).toContainText("Check earlier replies");
  await click(page, "Back to inbox");
  await page.reload();
  await page.getByText("Check 2 replies", { exact: true }).click();
  const panel = page.getByRole("group", { name: "Check 2 replies" });
  await expect(panel).toContainText(condition);
  await expect(panel).toContainText("Out the door $32600");
  await expectAccessible(page);
  await page.reload();
  await checkPair(page);
  await page.reload();
  await click(page, "Review price");
  await expect(dialog(page)).toContainText(condition);
  await expect(dialog(page).getByRole("checkbox")).not.toBeChecked();
  await click(page, "Close");
  await click(page, "Review before setting aside");
  await click(page, "Set reply aside");
  await expect(page.locator(".mail-focus")).not.toContainText("Ready for your review");
  await expect(page.locator(".mail-comparison")).toContainText("No current cash");
  await expect(page.locator(".mail-event")).toHaveCount(2);
});


test("show the printed rows, a neutral discrepancy question, and why an exact sum still needs terms", async ({ page }) => {
  await start(page);
  await add(page, "Porter Motors", "2027 Alder Cove", "AJ543");
  await paste(page, printedRows);
  const rows = page.getByRole("region", { name: "Written line check" });
  await expect(rows).toContainText("$500 difference");
  await expect(rows).toContainText("$34,272.43");
  await expect(rows).toContainText("$34,772.43");
  await rows.getByText("Show 6 written rows").click();
  await expect(rows).toContainText("Safety inspection");
  await expect(rows).toContainText("County title");
  await expect(rows.getByText(/27\.25/)).toHaveCount(2);
  await expectAccessible(page);
  await click(page, "Review follow-up");
  const draft = await message(page).inputValue();
  expect(draft).toContain("$500");
  expect(draft).toContain("$34,272.43");
  expect(draft).toContain("85004");
  expect(draft).not.toMatch(/overcharg|fake|wrong|hid|unfair/i);
  await click(page, "Close");
  await click(page, "View brief");
  await expect(dialog(page)).toContainText("$500 difference");
  await expect(dialog(page)).toContainText("No verified cash prices");
  await click(page, "Back to inbox");
  await paste(page, printedRows.replace("34,772.43", "34,272.43"));
  await checkPair(page);
  await expect(rows).toContainText("Printed rows add up");
  await page.reload();
  await expect(rows).toContainText("Printed rows add up");
  await expect(page.getByRole("button", { name: "Review price", exact: true })).toHaveCount(0);
  await click(page, "Review follow-up");
  expect(await message(page).inputValue()).not.toContain("$500");
});

test("a subtotal and an already applied discount are checked but do not inflate the price gap", async ({ page }) => {
  await start(page);
  await add(page, "Porter Motors", "2027 Alder Cove", "AJ543");
  await paste(page, [
    "Stock AJ543. ZIP 85004.", "MSRP $36,500.00", "Dealer discount ($1,400.00)", "Net selling price $35,100.00",
    "Doc fee $335", "Subtotal $35,435.00", "Sales tax (6%) $2,126.10", "Title and plates $148.90", "Grand total $38,210.00",
  ].join("\n"));
  const table = page.getByRole("region", { name: "Written line check" });
  await expect(table).toContainText("$500 difference");
  await expect(table).toContainText("$37,710");
  await table.getByText("Show 8 written rows").click();
  await expect(table).toContainText("Each discount counts once");
  await expect(table).toContainText("Already in selling price");
  await expect(table).toContainText("Subtotal checked");
  await expect(table).toContainText("Dealer discount ($1,400.00)");
  await expect(page.locator(".mail-comparison")).toContainText("No current cash");
  await click(page, "Review follow-up");
  const proposal = await message(page).inputValue();
  expect(proposal).toContain("$500");
  expect(proposal).not.toMatch(/\$1,900|overcharg|unfair/);
});


test("a one-off check distinguishes an unlabeled cash basis from a complete itemized sum", async ({ page }) => {
  await page.goto("/");
  await click(page, "Check a quote");
  await dialog(page).getByRole("textbox", { name: "Dealer text", exact: true }).fill(printedRows);
  await click(page, "Check quote");
  await expect(dialog(page).locator(".check-headline")).toContainText("$34,772.43");
  await expect(dialog(page).locator(".check-headline")).toContainText("Printed total");
  await expect(dialog(page)).toContainText("$500 difference");
  const reply = await dialog(page).getByRole("textbox", { name: "Reply to the dealer" }).inputValue();
  expect(reply).toMatch(/confirm which lines|reconcile/i);
  expect(reply).not.toMatch(/\$|overcharg|mistake|fake/i);
});


const noConditions = "No required add-ons. No dealer financing or trade-in required.";

test("a higher amount due survives a cash edit and reload without changing the other dealer’s visit sheet", async ({ page }) => {
  await start(page);
  const west = [
    "Stock QT-17. Registration ZIP 85004.", "Selling price $28,320", "Doc fee $225",
    "Sales tax $1,770", "Title and registration $185", "Out the door $30,500", noConditions,
  ].join("\n");
  await add(page, "East Motors", "2027 Alder Cove", "QT-170");
  await paste(page, west.replace("QT-17", "QT-170").replace("28,320", "28,820").replace("30,500", "31,000")
    + "\nThis vehicle is sold with a full warranty.");
  await review(page);
  await add(page, "West Motors", "2027 Alder Cove", "QT-17");
  await paste(page, west + "\nTotal due at signing $31,000\nSales team 👨‍🔧");
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("Confirm which total applies");
  await expect(focus).toContainText("$500.00 difference");
  await click(page, "Correct figures");
  const form = dialog(page);
  await form.getByLabel("Purchase conditions").selectOption("cash");
  await click(page, "Check my figures");
  await expect(form.locator(".issues")).toContainText("Total due at signing $31,000");
  await expect(form.getByRole("button", { name: "Add to Compare" })).toHaveCount(0);
  await expectAccessible(page);
  await page.reload();
  await open(page, "West").click();
  await expect(focus).toContainText("$500.00 difference");
  await expect(page.locator(".mail-comparison")).toContainText("One reviewed price");
  await expect(page.locator(".mail-comparison")).toContainText("$31,000");
  await expect(page.getByRole("button", { name: "Review price", exact: true })).toHaveCount(0);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Overview" }).click();
  await page.getByRole("button", { name: /Review East Motors/ }).click();
  await dialog(page).getByRole("link", { name: "Dealer visit sheet" }).click();
  const paper = await printedCashVisit(page, "QT-170");
  expect(paper).toContain("East Motors");
  expect(paper).toContain("31,000");
  expect(paper).not.toMatch(/West Motors|30,500|QT-17\b|signing \$31,000/);
});

const unfamiliarFee = [
  "Your offer for stock AJ543. ZIP 85004.",
  "Selling price $30,000", "Doc fee $250", "County permit fee 175",
  "Sales tax $2100", "Title and registration $75", "Out the door $32600",
].join("\n");

const printedCash = [
  "Stock AJ543. ZIP 85004.", "Selling price $30,000", "Doc fee $350", "Sales tax $1,875",
  "Title and registration $175", "Grand total 32,400", noConditions,
].join("\n");

test("confirm a printed total without retyping it, then separately check and approve the price", async ({ page }) => {
  await start(page);
  await add(page, "Porter Motors", "2027 Alder Cove", "AJ543");
  await paste(page, printedCash);
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("Confirm the printed total");
  await expect(focus).not.toContainText("No written out-the-door total");
  await expect(page.getByRole("button", { name: "Review price", exact: true })).toHaveCount(0);
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/does the printed \$32,400 include/i);
  await expect(message(page)).not.toHaveValue(/missing|reconcile|difference/i);
  await click(page, "Close");
  await click(page, "Correct figures");
  const modal = dialog(page);
  await expect(modal.getByLabel("Written out-the-door total")).toHaveValue("");
  const proposal = modal.getByRole("region", { name: "Check the original rows" });
  await expect(proposal).toContainText("Grand total 32,400");
  await expect(proposal).toContainText("taxes");
  await click(page, "I confirmed the $32,400 total");
  await expect(modal.getByLabel("Written out-the-door total")).toHaveValue("32400");
  await expect(modal.getByRole("button", { name: /I confirmed the/ })).toHaveCount(0);
  await click(page, "Check my figures");
  await expect(modal.getByRole("button", { name: "Add to Compare" })).toBeDisabled();
  await expect(modal.locator(".quote-text")).toContainText("Grand total 32,400");
  await modal.getByRole("checkbox").check();
  await click(page, "Add to Compare");
  await expect(page.getByText("Reviewed by you", { exact: true })).toBeVisible();
  await expect(page.locator(".mail-comparison")).toContainText("$32,400");
  await page.reload();
  await expect(page.locator(".mail-comparison")).toContainText("$32,400");
  await expect(page.getByText("Reviewed by you", { exact: true })).toBeVisible();
});

async function askAboutTotal(page: Page, sheet = printedCash) {
  await start(page);
  await add(page, "Porter Motors", "2027 Alder Cove", "AJ543");
  await paste(page, sheet);
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/does the printed \$32,400 include/i);
  await click(page, "I sent it myself");
  await dialog(page).getByRole("checkbox").check();
  await click(page, "Record sent");
  await expect(dialog(page)).toHaveCount(0);
}

const answer = "Yes, $32,400 is the cash out-the-door price for stock AJ543. All fees included.";

test("the reply can confirm one printed total without merging prices or asking for the same worksheet again", async ({ page }) => {
  await askAboutTotal(page, printedCash.replace("Grand total 32,400", "Grand total $32,400.00"));
  await paste(page, answer);
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("Check the dealer’s confirmation");
  await expect(focus.getByRole("button", { name: "Review follow-up" })).toHaveCount(0);
  await expect(focus).toContainText(answer);
  await page.reload();
  await click(page, "Review price");
  const form = dialog(page);
  await expect(form).toContainText("Does the printed $32,400 include");
  await expect(form).toContainText(answer);
  await expect(form.locator(".quote-text")).toContainText("Grand total $32,400.00");
  await expect(form.locator(".quote-text")).not.toContainText(answer);
  await expect(form.getByRole("button", { name: "Edit figures" })).toHaveCount(0);
  const apply = form.getByRole("button", { name: "Add to Compare" });
  await expect(apply).toBeDisabled();
  await form.getByRole("checkbox", { name: /same worksheet/ }).check();
  await apply.click();
  await expect(focus).toContainText("Saved cash total");
  await page.reload();
  await expect(focus).toContainText("Saved cash total");
  await expect(page.locator(".mail-comparison")).toContainText("$32,400");
  await page.getByText("Dealer confirmation", { exact: true }).first().click();
  await expect(focus.getByText(answer)).toBeVisible();
  await paste(page, "Correction on stock AJ543. $32,400 only applies if you finance with us.");
  await expect(focus).toContainText("This price has conditions");
  await expect(page.locator(".mail-comparison")).not.toContainText("$32,400");
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
});

test("a confirmation waits for held mail and is rechecked without a reload", async ({ page }) => {
  await askAboutTotal(page);
  await click(page, "Add reply");
  const text = "From: newsletter@dealer.example\r\nTo: buyer@inbox.example\r\nSubject: Model news\r\n\r\n" +
    "Read our review of stock AJ543.";
  await dialog(page).locator("input[type=file]").setInputFiles({
    name: "news.eml", mimeType: "message/rfc822", buffer: Buffer.from(text),
  });
  await expect(open(page, "Porter")).toContainText("Review held mail");
  await paste(page, answer);
  await expect(page.getByRole("heading", { name: "Review held mail" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Review price", exact: true })).toHaveCount(0);
  await click(page, "Review held mail");
  await click(page, "Keep aside");
  await expect(page.locator(".mail-focus")).toContainText("Check the dealer’s confirmation");
  await expect(page.getByRole("button", { name: "Review price", exact: true })).toBeVisible();
});

test("an answer with extra terms cannot confirm a printed price", async ({ page }) => {
  await askAboutTotal(page);
  await paste(page, answer + " Only if you finance with us.");
  await expect(page.locator(".mail-focus")).toContainText("This price has conditions");
  await expect(page.getByRole("button", { name: "Review price", exact: true })).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).not.toContainText("$32,400");
});

test("a quick quote can confirm the dealer's printed total without treating a balance as delivery", async ({ page }) => {
  await page.goto("/");
  await click(page, "Check a quote");
  const modal = dialog(page);
  const source = modal.getByRole("textbox", { name: "Dealer text", exact: true });
  await source.fill(printedCash.replace("Grand total 32,400", "Balance due on delivery $32,400"));
  await click(page, "Check quote");
  await expect(modal).not.toContainText("$64,800");
  await expect(modal.getByRole("button", { name: /I confirmed the/ })).toHaveCount(0);
  await click(page, "Back to text");
  await source.fill(printedCash);
  await click(page, "Check quote");
  await expect(modal).toContainText("Printed rows add up");
  await expect(modal).not.toContainText("No written out-the-door total");
  await expect(modal.getByRole("textbox", { name: "Reply to the dealer" })).toHaveValue(/does the printed \$32,400 include/i);
  await expectAccessible(page);
  await click(page, "I confirmed the $32,400 total");
  await expect(modal).toContainText("Figures add up");
  await expect(modal.locator(".check-headline")).toContainText("$32,400");
});


test("separate the tax charge from the amount taxed and ask a neutral question about a conflict", async ({ page }) => {
  await start(page);
  await add(page, "Linden", "2027 Alder Cove", "AJ543");
  const first = printedCash.replace("Sales tax $1,875", "Sales tax (6.25% of $30,000) $1,875.00")
    .replace("Grand total", "Out the door");
  await paste(page, first);
  await click(page, "Review price");
  const modal = dialog(page);
  await expect(modal).toContainText("$1,875");
  await expect(modal).toContainText("Sales tax (6.25% of $30,000) $1,875.00");
  await modal.getByRole("checkbox").check();
  await click(page, "Add to Compare");
  await expect(page.locator(".mail-comparison")).toContainText("$32,400");
  await paste(page, first.replace("6.25%", "6.5%"));
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("Check the tax calculation");
  await expect(focus).not.toContainText("The amounts differ");
  await expect(page.locator(".mail-comparison")).not.toContainText("$32,400");
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/taxable amount.*rate.*dollar amount/i);
  await expect(message(page)).not.toHaveValue(/reconcile|\$30,000|\$1,875|difference/i);
});

test("the same printed amount can be checked against a formula and the dealer’s answer", async ({ page }) => {
  await askAboutTotal(page, printedCash.replace("Sales tax $1,875", "Sales tax (6.25% of $30,000) $1,875"));
  await paste(page, answer);
  await click(page, "Review price");
  await expect(dialog(page)).toContainText("Sales tax (6.25% of $30,000) $1,875");
  await dialog(page).getByRole("checkbox", { name: /same worksheet/ }).check();
  await click(page, "Add to Compare");
  await expect(page.locator(".mail-comparison")).toContainText("$32,400");
});

test("a higher cash quote stays on hold after typing, review and reload", async ({ page }) => {
  await start(page);
  await add(page, "Linden", "2027 Alder Cove", "AJ543");
  const condition = "That's the number when you do the loan through us here, if you're paying cash it's 750 more.";
  await paste(page, printedCash.replace("Grand total", "Out the door") + "\n" + condition);
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("Paying cash or using your own lender may increase this price");
  await click(page, "Correct figures");
  const sheet = dialog(page);
  await sheet.getByLabel("Selling price", { exact: true }).fill("30000");
  await click(page, "Check my figures");
  await expect(sheet).toContainText("Paying cash or using your own lender may increase this price");
  await expect(sheet).toContainText(condition);
  await expect(sheet.getByRole("button", { name: "Add to Compare" })).toHaveCount(0);
  await page.reload();
  await expect(focus).toContainText("Paying cash or using your own lender may increase this price");
  await expect(page.locator(".mail-comparison")).not.toContainText("$32,400");
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/cash.*(?:own lender|surcharge)/i);
  await expect(message(page)).not.toHaveValue(/750|\$|loan through us/);
});

test("a dealer loan requirement keeps a verified tax calculation out of the cash comparison", async ({ page }) => {
  await start(page);
  await add(page, "Linden", "2027 Alder Cove", "AJ543");
  const reply = printedCash.replace("Sales tax $1,875", "Sales tax (6.25% of $30,000) $1,875.00")
    .replace("Grand total", "Out the door") + "\nA loan through us is required.";
  await paste(page, reply);
  await expect(page.locator(".mail-focus")).toContainText("This price depends on dealer financing");
  await expect(page.locator(".mail-comparison")).not.toContainText("$32,400");
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/without dealer financing/i);
});

for (const [description, source] of [
  ["matching mileage", "Odometer 30,000 miles"],
  ["a dealer identifier", "Dealer ID: 30000"],
  ["a wrapped option code", "Port option code\n30000"],
  ["a wrapped recording of the odometer", "Odometer reading:\n30000"],
  ["a number without monetary context", "Office extension 30000"],
  ["a trade appraisal in dollars", "Your trade is worth $30,000."],
]) test(description + " cannot stand in for a missing selling price during correction", async ({ page }) => {
  await start(page);
  await add(page, "Valley", "2024 Alder Cove", "AJ543");
  const reply = printedCash.replace("Selling price $30,000", source).replace("Grand total", "Out the door");
  await paste(page, reply);
  await click(page, "Correct figures");
  const sheet = dialog(page);
  const price = sheet.getByLabel("Selling price", { exact: true });
  await expect(price).toHaveValue("");
  await price.fill("30000");
  await click(page, "Check my figures");
  await expect(sheet).toContainText("selling price of $30,000.00");
  await expect(sheet.getByRole("button", { name: "Add to Compare" })).toHaveCount(0);
  await expect(sheet).toContainText(source);
});

test("a VIN fragment cannot support a missing fee while correcting a quote", async ({ page }) => {
  await start(page);
  await add(page, "Valley", "2024 Alder Cove", "AJ543");
  const code = "VIN number:\n350";
  await paste(page, printedCash.replace("Doc fee $350", code).replace("Grand total", "Out the door"));
  await click(page, "Correct figures");
  const sheet = dialog(page);
  await expect(sheet.getByLabel("Item 3 name")).toHaveCount(0);
  await click(page, "Add line item");
  await sheet.getByLabel("Item 3 name").fill("Doc fee");
  await sheet.getByLabel("Item 3 type").selectOption("dealer");
  await sheet.getByLabel("Item 3 amount").fill("350");
  await click(page, "Check my figures");
  await expect(sheet).toContainText("Doc fee of $350.00");
  await expect(sheet).toContainText(code);
  await expect(sheet.getByRole("button", { name: "Add to Compare" })).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).not.toContainText("$32,400");
});

test("an unfamiliar product keeps its exact price without assuming it is required", async ({ page }) => {
  await start(page);
  await add(page, "Lark Motors", "2027 Alder Cove", "AJ543");
  const reply = unfamiliarFee.replace("County permit fee 175", "Cargo net $175.00") +
    "\nNo dealer financing or trade-in required.";
  await paste(page, reply);
  await expect(page.getByRole("region", { name: "Written line check" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Review price", exact: true })).toHaveCount(0);
  // The seller didn't confirm required add-ons. That leaves more than a transcription gap.
  await expect(page.locator(".mail-focus")).not.toContainText("entered so far");
  await expect(page.locator(".mail-comparison")).not.toContainText("$32,425");
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/required|optional/i);
  await expect(message(page)).not.toHaveValue(/\$|reconcile|difference|below|entered/i);
  await click(page, "Close");
  await click(page, "Correct figures");
  const sheet = dialog(page);
  const addItem = sheet.getByRole("button", { name: "Add Cargo net · $175" });
  await expect(sheet).toContainText("Unclassified amount");
  await addItem.click();
  await expect(addItem).toHaveCount(0);
  await expect(sheet.getByLabel("Item 4 name")).toHaveValue("Cargo net");
  await expect(sheet.getByLabel("Item 4 type")).toHaveValue("unknown");
  await expect(sheet.getByLabel("Item 4 amount")).toHaveValue("175.00");
  await click(page, "Check my figures");
  await expect(sheet.getByRole("button", { name: "Add to Compare" })).toHaveCount(0);
  await sheet.getByLabel("Item 4 type").selectOption("addon");
  await sheet.getByLabel("Required add-ons").selectOption("listed");
  await click(page, "Check my figures");
  await expect(sheet.getByRole("button", { name: "Add to Compare" })).toBeDisabled();
  await expect(sheet.locator(".quote-text")).toContainText("Cargo net $175.00");
  await expectAccessible(page);
  await sheet.getByRole("checkbox").check();
  await click(page, "Add to Compare");
  await expect(page.locator(".mail-comparison")).toContainText("$32,600");
  await page.reload();
  await expect(page.locator(".mail-focus")).toContainText("Cargo net");
});


test("a dealer address and quote ID leave an unfamiliar state fee available for buyer confirmation", async ({ page }) => {
  await start(page);
  await add(page, "Lark Motors", "2027 Alder Cove", "AJ543");
  const reply = [
    "744 Red Willow Drive, Mesa, AZ 85201   (480) 555-0107",
    "Quote #QC-421   Date 01/03/2027", unfamiliarFee.replace("County permit fee", "AZ VLT"), noConditions,
  ].join("\n");
  await paste(page, reply);
  const sum = page.getByRole("region", { name: "Written line check" });
  await expect(sum).toContainText("Printed rows add up");
  await sum.getByText("Show 6 written rows").click();
  await expect(sum).toContainText("Line 6 · Added");
  await expect(sum).toContainText("AZ VLT 175");
  await expect(page.locator(".mail-comparison")).not.toContainText("$32,600");
  await click(page, "Correct figures");
  await click(page, "Add AZ VLT · $175");
  await expect(dialog(page).getByLabel("Item 4 type")).toHaveValue("unknown");
  await dialog(page).getByLabel("Item 4 type").selectOption("government");
  await click(page, "Check my figures");
  await expect(dialog(page).getByRole("button", { name: "Add to Compare" })).toBeDisabled();
  await expect(dialog(page).locator(".quote-text")).toContainText("Quote #QC-421");
  await dialog(page).getByRole("checkbox").check();
  await click(page, "Add to Compare");
  await expect(page.locator(".mail-comparison")).toContainText("$32,600");
});


test("a wrapped permit amount absent from the total blocks ranking and points to both lines", async ({ page }) => {
  await start(page);
  await add(page, "Porter Motors", "2027 Alder Cove", "AJ543");
  const reply = unfamiliarFee.replace("fee 175", "fee\n\n175").replace("32600", "32425");
  await paste(page, reply + "\n" + noConditions);
  const sum = page.getByRole("region", { name: "Written line check" });
  await expect(sum).toContainText("$175 difference");
  await expect(page.locator(".mail-comparison")).toContainText("No current cash");
  await expect(page.getByRole("button", { name: "Review price", exact: true })).toHaveCount(0);
  await sum.getByText("Show 6 written rows").click();
  await expect(sum).toContainText("Lines 4–6 · Added");
  await expect(sum).toContainText("County permit fee 175");
  await click(page, "Correct figures");
  await click(page, "Add County permit fee · $175");
  await expect(dialog(page).getByLabel("Item 4 amount")).toHaveValue("175");
  await dialog(page).getByLabel("Item 4 type").selectOption("government");
  await click(page, "Check my figures");
  await expect(dialog(page)).toContainText("$175");
  await expect(dialog(page).getByRole("button", { name: "Add to Compare" })).toHaveCount(0);
});


test("an inspection charge in a pasted chat holds an incomplete price and a false discrepancy", async ({ page }) => {
  await start(page);
  await add(page, "Elk Street", "2027 Ridge Sport", "A771");
  const reply = [
    "Cash price for stock A771. ZIP 85004.",
    "Selling price $20,000", "Doc fee $200", "Sales tax $1,400",
    "[4:21 PM] Alex: DMV title/reg/plates approx 240",
    "[4:22 PM] Alex: inspection 22",
    "Cash OTD $21,862",
    "No required add-ons. No dealer financing or trade required.",
  ].join("\n");
  await paste(page, reply);
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("We couldn’t match $240.00, $22.00 to a price or item");
  await expect(focus).not.toContainText("The amounts differ");
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/label each|each amount/i);
  await expect(message(page)).not.toHaveValue(/\$262|add up|discrepancy|difference/i);
  await click(page, "Close");
  await click(page, "Review before setting aside");
  await click(page, "Set reply aside");
  await paste(page, reply.replace("$21,862", "$21,600"));
  await expect(focus).toContainText("We couldn’t match $240.00, $22.00 to a price or item");
  await expect(focus.getByRole("button", { name: "Review price", exact: true })).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).toContainText("No current cash offers");
  await focus.getByText("Read the original reply").click();
  await expect(focus).toContainText("[4:22 PM] Alex: inspection 22");
});

test("leaving a checked but unsaved correction keeps the original reply pending", async ({ page }) => {
  await start(page);
  await add(page, "Porter Motors", "2027 Alder Cove", "AJ543");
  await paste(page, unfamiliarFee + "\n" + noConditions);
  await click(page, "Correct figures");
  await click(page, "Add County permit fee · $175");
  await dialog(page).getByLabel("Item 4 type").selectOption("government");
  await click(page, "Check my figures");
  await dialog(page).getByRole("checkbox").check();
  await expect(dialog(page).getByRole("button", { name: "Add to Compare" })).toBeEnabled();
  let warning = "";
  page.once("dialog", (event) => {
    warning = event.type();
    return event.accept();
  });
  await page.reload();
  expect(warning).toBe("beforeunload");
  await expect(page.locator(".mail-comparison")).toContainText("No current cash");
  await expect(page.locator(".mail-focus")).toContainText("We couldn’t match $175.00 to a price or item");
  await click(page, "Correct figures");
  await expect(dialog(page).getByRole("button", { name: "Add County permit fee · $175" })).toBeEnabled();
  await expect(dialog(page).getByLabel("Item 4 type")).toHaveCount(0);
});


test("a partial AI reading needs a correction with the original and cannot take a shortcut to Compare", async ({ page }) => {
  const shared: Record<string, unknown>[] = [];
  await page.route("**/api/capabilities", (route) => route.fulfill({ json: { demo_mode: "sample", ai_available: true } }));
  await page.route("**/buyer/read", async (route) => {
    const body = route.request().postDataJSON();
    const response = await route.fetch({ postData: { text: body.text, mode: "local" } });
    if (body.mode !== "openai") return route.fulfill({ response });
    shared.push(body);
    const draft = await response.json();
    draft.omitted_fields = ["government_fees"];
    draft.quote.terms = "unknown";
    await route.fulfill({ json: draft });
  });
  await start(page);
  await add(page, "Porter Motors", "2027 Alder Cove", "AJ543");
  const reply = unfamiliarFee + "\n" + noConditions;
  await paste(page, reply);
  await page.getByText("Get a second reading with AI", { exact: true }).click();
  await click(page, "Share this text with OpenAI");
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("Check the partial AI reading");
  await expect(focus).toContainText("government charges");
  await expect(focus.getByRole("button", { name: /Review price|Review follow-up/ })).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).toContainText("No current cash");
  await click(page, "Correct figures");
  const sheet = dialog(page);
  await expect(sheet).toContainText("government charges");
  await expect(sheet.getByLabel("Selling price")).toHaveValue("30000");
  await expect(sheet.getByLabel("Purchase conditions")).toHaveValue("unknown");
  await click(page, "Add County permit fee · $175");
  await sheet.getByLabel("Item 4 type").selectOption("government");
  await sheet.getByLabel("Purchase conditions").selectOption("cash");
  await click(page, "Check my figures");
  const save = sheet.getByRole("button", { name: "Add to Compare" });
  await expect(save).toBeDisabled();
  await expect(sheet.locator(".quote-text")).toContainText("County permit fee 175");
  await sheet.getByRole("checkbox").check();
  // A reload while the edit is dirty asks whether to leave. Cancel
  // that navigation and confirm the edit is still awaiting approval.
  let warning = "";
  page.once("dialog", async (event) => {
    await event.dismiss();
    warning = event.type();
  });
  await page.evaluate(() => location.reload());
  await expect.poll(() => warning).toBe("beforeunload");
  await expect(save).toBeEnabled();
  await save.click();
  // Reload only after the purchase transaction commits. Forcing a
  // navigation during "Saving price…" can abandon an unsaved edit.
  await expect(page.locator(".mail-toast")).toContainText("Price saved.");
  await expect(page.locator(".mail-comparison")).toContainText("$32,600");
  await page.reload();
  await expect(page.locator(".mail-comparison")).toContainText("$32,600");
  expect(shared).toEqual([{ mode: "openai", text: reply, keep_supported_fields: true }]);
});

test("correct a missing fee on the original reply, recheck the evidence, then explicitly approve for comparison", async ({ page }) => {
  await start(page);
  await add(page, "Porter Motors", "2027 Alder Cove", "AJ543");
  await paste(page, unfamiliarFee + "\n" + noConditions);
  await expect(page.getByText("Printed rows add up")).toBeVisible();
  const correct = page.getByRole("button", { name: "Correct figures" });
  await expect(correct).toBeVisible();
  await correct.click();
  const sheet = dialog(page);
  const include = sheet.getByRole("button", { name: "Add County permit fee · $175", exact: true });
  await include.click();
  await expect(include).toHaveCount(0);
  await expect(sheet.getByLabel("Item 4 name")).toHaveValue("County permit fee");
  await expect(sheet.getByLabel("Item 4 amount")).toHaveValue("175");
  await expect(sheet.getByLabel("Item 4 type")).toHaveValue("unknown");
  await sheet.getByLabel("Item 4 type").selectOption("government");
  await sheet.getByLabel("Item 4 amount").fill("174");
  await click(page, "Check my figures");
  await expect(sheet).toContainText(/couldn’t match \$175|missing or conflict/i);
  await expect(sheet.getByRole("button", { name: "Add to Compare" })).toHaveCount(0);
  await sheet.getByLabel("Item 4 amount").fill("175");
  await expectAccessible(page);
  await click(page, "Check my figures");
  await expect(sheet.getByRole("heading", { name: "Check the written price" })).toBeVisible();
  await expect(sheet.locator(".quote-text")).toContainText("County permit fee 175");
  await expect(sheet.locator(".figure-list")).toContainText("County permit fee");
  await expect(sheet).toContainText("Edited by you");
  const save = sheet.getByRole("button", { name: "Add to Compare" });
  await expect(save).toBeDisabled();
  await sheet.getByRole("checkbox").check();
  await click(page, "Edit figures");
  await click(page, "Check my figures");
  await expect(save).toBeDisabled();
  await sheet.getByRole("checkbox").check();
  await save.click();
  await expect(page.locator(".mail-comparison")).toContainText("$32,600");
  await page.reload();
  await expect(page.locator(".mail-comparison")).toContainText("$32,600");
  await page.locator(".mail-event summary").first().click();
  await expect(page.locator(".mail-event .mail-letter")).toHaveText(unfamiliarFee + "\n" + noConditions);
});

test("a signed receipt waits without drafting, but an automatic reply cannot hide a quote or a stop", async ({ page }) => {
  await start(page);
  await add(page, "West Motors", "2027 Alder Cove", "QT-17");
  const receive = async (stock: string, body: string) => {
    await click(page, "Add reply");
    await dialog(page).locator("input[type=file]").setInputFiles({
      name: "response.eml", mimeType: "message/rfc822", buffer: Buffer.from([
        "From: " + stock + "@dealer.example", "To: buyer@inbox.example", "Subject: Re: Written cash price " + stock,
        "Auto-Submitted: auto-replied", "Content-Type: text/plain; charset=utf-8", "", body,
      ].join("\r\n")),
    });
    await expect(dialog(page)).toHaveCount(0);
  };
  const focus = page.locator(".mail-focus");
  await receive("QT-17", "Thank you for your interest. A product specialist will contact you.\n\nWest Motors\n602-555-0143");
  await expect(focus).toContainText("This looks like an update");
  await page.reload();
  await expect(focus).toContainText("wait for the dealer");
  await focus.getByText("Read the original reply").click();
  await expect(focus).toContainText("sender marked this as an automatic reply");
  await expect(focus).toContainText("602-555-0143");
  await expect(page.getByRole("button", { name: "Review follow-up" })).toHaveCount(0);

  await add(page, "South Motors", "2027 Alder Cove", "QT-19");
  await paste(page, "Your inquiry has been received. We will be in touch with you shortly.\n\n" +
    "South Motors, 1200 W Example Ave, Tempe, AZ 85281\n602-555-0143");
  await expect(focus).toContainText("This looks like an update");
  await add(page, "East Motors", "2027 Alder Cove", "QT-18");
  await receive("QT-18", ["Stock QT-18. ZIP 85004.", "Selling price $30,000", "Doc fee $350", "Sales tax $1,875",
    "Title and registration $175", "Out the door $32,400", "No required add-ons. No dealer financing or trade-in required."].join("\n"));
  await review(page);
  await expect(page.locator(".mail-comparison")).toContainText("$32,400");
  await receive("QT-18", "Your message was received. Please stop emailing us.\n602-555-0143");
  await expect(open(page, "East")).toContainText("Contact stopped");
  await expect(page.locator(".mail-comparison")).not.toContainText("$32,400");
  await expect(page.getByRole("button", { name: "Review final ask" })).toHaveCount(0);
});

test("a crossed-out sheet and a picture pause a price without loading the picture", async ({ page }) => {
  await start(page);
  await add(page, "West Motors", "2027 Alder Cove", "QT-17");
  const quote = ["Stock QT-17. ZIP 85004.", "Selling price $30,000", "Doc fee $350", "Sales tax $1,875",
    "Title and registration $175", "Out the door $32,400", "No required add-ons. No dealer financing or trade-in required."];
  const url = "https://dealer.example/banner.jpg";
  const requests: string[] = [];
  await page.route(url, (route) => { requests.push(route.request().url()); return route.abort(); });
  await click(page, "Add reply");
  await dialog(page).locator("input[type=file]").setInputFiles({
    name: "withdrawn.eml", mimeType: "message/rfc822", buffer: Buffer.from([
      "From: QT-17@dealer.example", "To: buyer@inbox.example", "Subject: Revised", "MIME-Version: 1.0",
      "Content-Type: text/html", "", "<p>We'll send a corrected sheet soon.</p><del>" + quote.join("<br>") + "</del>",
      '<img src="' + url + '" alt="Finance here for this price">',
    ].join("\r\n")),
  });
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("Check the original email");
  await page.reload();
  await expect(focus).toContainText("crossed out");
  await expect(focus).toContainText("picture");
  await expect(focus).toContainText("$32,400");
  await expect(focus).not.toContainText("Finance here");
  await expect(page.getByRole("button", { name: /^Review (price|follow-up)/ })).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).not.toContainText("$32,400");
  await expectAccessible(page);

  await paste(page, quote.join("\n").replace("30,000", "31,000").replace("32,400", "33,400"));
  await page.getByText("Check 2 replies", { exact: true }).click();
  await expect(focus).toContainText("crossed out");
  await focus.getByRole("checkbox").check();
  await click(page, "Use latest reply");
  await review(page);
  await expect(page.locator(".mail-comparison")).toContainText("$33,400");
  await expect(page.locator(".mail-comparison")).not.toContainText("$32,400");
  expect(requests).toEqual([]);
});

test("a second salesperson mentioning the stock pauses the ranking even before the sender is verified", async ({ page }) => {
  await start(page);
  await add(page, "Porter Motors", "2027 Alder Cove", "AJ543");
  await paste(page, unfamiliarFee.replace("County permit fee 175", "Dealer fee $175") + "\n" + noConditions);
  await review(page);
  await expect(page.locator(".mail-comparison")).toContainText("$32,600");
  await click(page, "Add reply");
  const text = "From: manager@dealer.example\r\nTo: buyer@inbox.example\r\nSubject: Availability\r\n\r\n" +
    "Sorry, stock AJ543 just sold.";
  await dialog(page).locator("input[type=file]").setInputFiles({
    name: "changed.eml", mimeType: "message/rfc822", buffer: Buffer.from(text),
  });
  await expect(open(page, "Porter")).toContainText("Review held mail");
  await expect(page.locator(".mail-comparison")).not.toContainText("$32,600");
  await page.reload();
  await expect(page.locator(".mail-comparison")).toContainText("No current cash");
  await expect(page.getByRole("button", { name: "Review final ask" })).toHaveCount(0);
  await click(page, "Review held mail");
  await dialog(page).getByRole("checkbox").check();
  await click(page, "File for review");
  await expect(page.getByText("This offer may be gone")).toBeVisible();
  await expect(page.locator(".mail-party")).toContainText("AJ543@dealer.example");
  await expect(page.locator(".mail-comparison")).not.toContainText("$32,600");
});


test("an expired reply asks about the date without repeating an out-of-date total", async ({ page }) => {
  await start(page);
  await add(page, "Porter Motors", "2027 Alder Cove", "AJ543");
  await paste(page, unfamiliarFee.replace("County permit fee 175", "Dealer fee $175") +
    "\n" + noConditions + "\nValid through July 10, 2025.");
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("Confirm the deadline");
  await expect(focus).toContainText("2025-07-10");
  await expect(focus).toContainText("UTC");
  await expect(focus).toContainText("Valid through July 10, 2025.");
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/AJ543.*time zone/s);
  await expect(message(page)).not.toHaveValue(/expired|32,600|2025/);
});

test("an approved price that ages out is a decision again, with an editable renewal question", async ({ page }) => {
  await page.clock.install({ time: new Date("2031-04-09T23:58:00Z") });
  await start(page);
  await add(page, "Porter Motors", "2027 Alder Cove", "AJ543");
  await paste(page, unfamiliarFee.replace("County permit fee 175", "Dealer fee $175") +
    "\n" + noConditions + "\nGood through April 9, 2031.");
  await review(page);
  await click(page, "Review final ask");
  await message(page).fill("Can you do better?");
  await click(page, "Save draft");
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).toContainText("$32,600");

  // The live server clock doesn't move with the browser. Project the
  // next day's response, separately verified in the two policy adapters.
  await page.route("**/api/buyer/compare", async (route) => {
    const response = await route.fetch();
    const report = await response.json();
    report.as_of = "2031-04-10";
    report.best_ids = [];
    Object.assign(report.results[0], { valid_through: "2031-04-09", status: "expired", rank: null,
      budget_remaining: null, issues: [{ code: "expired", detail: "Written end date 2031-04-09 is before the comparison date 2031-04-10 (UTC).",
        request: null, excerpts: ["Good through April 9, 2031."] }] });
    await route.fulfill({ response, json: report });
  });
  await page.clock.fastForward(130_000);
  await expect(open(page, "Porter")).toContainText("Confirm deadline");
  await expect(page.locator(".mail-comparison")).not.toContainText("$32,600");
  await expect(page.locator(".mail-focus")).toContainText("Good through April 9, 2031.");
  await expect(page.locator(".mail-focus")).toContainText("2031-04-10 (UTC)");
  await click(page, "View brief");
  await expect(dialog(page)).toContainText("Confirm deadline");
  await expect(dialog(page)).toContainText("2031-04-09");
  await expect(dialog(page)).not.toContainText("$32,600");
  await click(page, "Close");
  await click(page, "Review deadline question");
  await expect(message(page)).toHaveValue("Can you do better?");
  await click(page, "Use current question");
  await expect(message(page)).toHaveValue(/AJ543.*time zone/s);
  await expect(message(page)).not.toHaveValue(/32,600|expired/);
  await click(page, "Restore saved draft");
  await expect(message(page)).toHaveValue("Can you do better?");
  await expectAccessible(page);
});


test("a frozen group of drafts needs fresh approval on a new comparison day", async ({ page }) => {
  await page.clock.install({ time: new Date("2028-04-09T23:58:00Z") });
  await start(page);
  await add(page, "Porter Motors", "2027 Alder Cove", "AJ543");
  await add(page, "Ocean Motors", "2027 Alder Cove", "OC125");
  await click(page, "Review 2 drafts");
  await click(page, "I sent it myself");
  const record = dialog(page).getByRole("button", { name: "Record sent" });
  await dialog(page).getByRole("checkbox").check();
  await expect(record).toBeEnabled();
  await page.clock.fastForward(130_000);
  await expect(record).toBeDisabled();
  await expect(dialog(page).getByRole("alert")).toContainText("comparison day changed");
  await click(page, "Edit");
  await expect(dialog(page).getByRole("button", { name: "Download draft" })).toBeDisabled();
  await click(page, "Close");
  await click(page, "Review 2 drafts");
  await click(page, "I sent it myself");
  await expect(record).toBeDisabled();
  await expect(dialog(page).getByRole("checkbox")).not.toBeChecked();
});


test("price approval never carries into the next comparison day", async ({ page }) => {
  await page.clock.install({ time: new Date("2028-04-09T23:58:00Z") });
  await start(page);
  await add(page, "Porter Motors", "2027 Alder Cove", "AJ543");
  await paste(page, unfamiliarFee.replace("County permit fee 175", "Dealer fee $175") + "\n" + noConditions);
  await click(page, "Review price");
  const save = dialog(page).getByRole("button", { name: "Add to Compare" });
  await dialog(page).getByRole("checkbox").check();
  await expect(save).toBeEnabled();
  await page.clock.fastForward(130_000);
  await expect(save).toBeDisabled();
  await expect(dialog(page).getByRole("alert")).toContainText("Time or purchase details changed");
  await click(page, "Close");
  await click(page, "Review price");
  await expect(save).toBeDisabled();
  await expect(dialog(page).getByRole("checkbox")).not.toBeChecked();
});


test("rechecking edits cannot remove a financing condition or override a withdrawn car", async ({ page }) => {
  await start(page);
  await add(page, "Porter Motors", "2027 Alder Cove", "AJ543");
  await paste(page, unfamiliarFee + "\nNo required add-ons. Price only with dealer financing.");
  const correct = page.getByRole("button", { name: "Correct figures" });
  await expect(correct).toBeVisible();
  await correct.click();
  await click(page, "Add County permit fee · $175");
  await dialog(page).getByLabel("Item 4 type").selectOption("government");
  await dialog(page).getByLabel("Purchase conditions").selectOption("cash");
  await click(page, "Check my figures");
  await expect(dialog(page).locator(".issues")).toContainText(/financ/i);
  await expect(page.getByRole("button", { name: "Add to Compare" })).toHaveCount(0);
  await click(page, "Discard edits");
  await paste(page, "Stock AJ543 has sold. Pick up our other car for $30,000.");
  await expect(page.getByText("This offer may be gone")).toBeVisible();
  await expect(correct).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).toContainText("No current cash offers");
});


test("a lower incomplete revision stays visible next to the current cash price without reviving the prior offer", async ({ page }) => {
  const car = "2026 Subaru Forester Premium";
  await start(page);
  await add(page, "Cedar Valley Subaru", car, "CV2093");
  await paste(page, car + ", stock CV2093.\nSelling price: $32,150.00\nDoc fee: $699.00\nSales tax: $2,211.45\n" +
    "Title and registration: $318.55\nOut-the-door total: $35,379.00\n" + noConditions + "\nCedar Valley Subaru");
  await review(page);
  await add(page, "Northgate Subaru", car, "NG881");
  await paste(page, car + ", stock NG881.\nSelling price: $32,480.00\nDoc fee: $399.00\nSales tax: $2,008.40\n" +
    "Title and registration: $279.20\nOut-the-door total: $35,166.60\n" + noConditions + "\nNorthgate Subaru");
  await review(page);
  await open(page, "Cedar Valley").click();
  await paste(page, "My manager signed off on $34,690 out the door on CV2093.");
  await expect(page.locator("main")).toContainText("$476.60 below Northgate Subaru");
  await expect(page.locator(".mail-comparison")).toContainText("$35,166.60");
  await expect(page.locator(".mail-comparison")).toContainText("One reviewed price");
  await expect(page.locator(".mail-focus")).toContainText("$34,690");
  await expect(page.locator(".mail-focus")).toContainText(/selling price|breakdown|itemiz/i);
  await expect(page.getByRole("button", { name: "Review price", exact: true })).toHaveCount(0);
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(/itemiz|breakdown|selling price/i);
  await expect(message(page)).not.toHaveValue(/Northgate|35,166|budget/i);
});

test("a reordering due to tax asks for matching registration assumptions on both written offers", async ({ page }) => {
  const car = "2026 Mazda CX-5 Select";
  await start(page);
  await add(page, "Bay Mazda", car, "AA1");
  await paste(page, car + ", stock AA1\nSelling price: $33,900.00\nDoc fee: $199.00\nSales tax: $2,067.90\n" +
    "Title and registration: $180.00\nOut the door: $36,346.90\n" + noConditions);
  await review(page);
  await add(page, "West Mazda", car, "BB2");
  await paste(page, car + ", stock BB2\nSelling price: $33,450.00\nDoc fee: $199.00\nSales tax: $2,642.55\n" +
    "Title and registration: $180.00\nOut the door: $36,471.55\n" + noConditions);
  await review(page);
  for (const name of ["West Mazda", "Bay Mazda"]) {
    await open(page, name).click();
    await expect(page.locator("main")).toContainText("Sales tax changes the order.");
    await expect(page.locator("main")).toContainText("$574.65 lower");
    await expect(page.locator("main")).toContainText("$450 higher");
    await expect(page.locator("main")).toContainText("$124.65 below West Mazda");
    await click(page, "Review tax question");
    await expect(message(page)).toHaveValue(/registration ZIP, taxable amount and rate/);
    await click(page, "Close");
  }
});

test("a balanced quote with a required product keeps the full amount and asks about an equivalent car", async ({ page }) => {
  await start(page);
  await add(page, "Stone Kia", "2026 Kia Sportage EX", "K118");
  await paste(page, "2026 Kia Sportage EX, stock K118.\nSelling price $31,900.\nDoc fee $499.\n" +
    "Ceramic protection package $1,295 required.\nTax, title and registration $2,406.\n" +
    "No financing or trade-in required.\nYour cash OTD is $36,100.");
  await expect(page.locator("main")).toContainText("$1,295 in required products");
  await review(page);
  await expect(page.locator(".mail-comparison")).toContainText("$36,100");
  await expect(page.locator("main")).not.toContainText("$34,805");
  await click(page, "Ask about products");
  await expect(message(page)).toHaveValue(/equivalent vehicle without the required products/);
  await expect(message(page)).toHaveValue(/separate itemized cash price/);
});

test("checking multiple replies surfaces the next human decision without opening each email or using a model", async ({ page }) => {
  const checks: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/buyer/read")) checks.push(request.postData() ?? "");
  });
  await start(page);
  await add(page, "Canyon Auto", "2027 Alder Cove", "CA400");
  await add(page, "East Auto", "2027 Alder Cove", "EA420");
  await add(page, "River Auto", "2027 Alder Cove", "RA440");
  await click(page, "Add reply");
  const files = [
    ["CA400", "Stock CA400 sold this morning."],
    ["EA420", "Stock EA420. Please do not email me again."],
    ["XX99", "Stock XX99. Send $1 today to claim a prize."],
  ].map(([ref, body]) => ({
    name: ref + ".eml", mimeType: "message/rfc822", buffer: Buffer.from(
      "From: " + ref + "@dealer.example\r\nTo: buyer@inbox.example\r\nSubject: Reply\r\n\r\n" + body),
  }));
  await dialog(page).locator("input[type=file]").setInputFiles(files);
  await expect(open(page, "Canyon")).toContainText("Check availability");
  await expect(open(page, "East")).toContainText("Contact stopped");
  await expect(open(page, "River")).toHaveAttribute("aria-pressed", "true");
  await click(page, "Next decision");
  await expect(page.locator("main")).toContainText("This offer may be gone");
  await click(page, "Next decision");
  await expect(page.locator("main")).toContainText("The dealer asked for no more emails.");
  await expect(page.getByRole("button", { name: "Review follow-up", exact: true })).toHaveCount(0);
  await expectAccessible(page);
  expect(checks).toHaveLength(2);
  expect(checks.join(" ")).not.toMatch(/XX99|openai/i);
});

test("a retired conversation keeps the other price paused until a separate reversible decision", async ({ page }) => {
  await twoReviewedOffers(page);
  await paste(page, "Stock QT-170 sold yesterday. Please call before coming in.");
  await paste(page, "Sorry, stock QT-17 sold too.");
  await click(page, "Retire offer");
  await click(page, "Retire and stop");
  await expect(open(page, "West")).toContainText("Retired");
  await expect(page.locator(".mail-comparison")).toContainText("No current cash");
  await page.reload();
  await open(page, "East").click();
  const check = page.getByRole("button", { name: "Review update for QT-170" });
  await expect(check).toBeVisible();
  await check.click();
  await expect(dialog(page)).toContainText("QT-17@dealer.example");
  await expect(dialog(page)).toContainText("Stock QT-170 sold yesterday.");
  await expect(dialog(page)).toContainText("East Motors");
  await expect(dialog(page)).toContainText("$32,400");
  const accept = dialog(page).getByRole("button", { name: "Confirm for QT-170" });
  await expect(accept).toBeDisabled();
  await expectAccessible(page);
  await click(page, "Decide later");
  await expect(page.locator(".mail-comparison")).toContainText("No current cash");
  await check.click();
  await dialog(page).getByRole("checkbox").check();
  await accept.click();
  await expect(page.locator(".mail-comparison")).toContainText("$32,400");
  await expect(open(page, "West")).toContainText("Retired");
  await page.reload();
  await click(page, "Reopen update for QT-170");
  await expect(page.locator(".mail-comparison")).toContainText("No current cash");
  await expect(page.getByRole("button", { name: "Review final ask" })).toHaveCount(0);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Overview" }).click();
  await expect(page.getByRole("region", { name: "Shopping inbox update" })).toContainText("East Motors");
  await expect(page.getByRole("link", { name: /Dealer visit sheet/ })).toHaveCount(0);
  await page.route("**/api/buyer/compare", (route) => route.abort("failed"));
  await page.reload();
  await expect(page.getByRole("heading", { name: "Saved offers" })).toBeVisible();
  const row = page.locator(".saved-offers details").filter({ hasText: "East Motors" }).first();
  await expect(row.locator("summary").first()).toContainText("Price on hold");
  await row.locator("summary").first().click();
  await expect(row).toContainText("$32,400");
  await expect(row).toContainText("for reference");
});

test("a car saved in the garage after a sale can be checked without reopening the retired seller", async ({ page }) => {
  await start(page);
  await add(page, "West Motors", "2027 Alder Cove", "QT-17");
  await paste(page, "Stock QT-17 has sold.");
  await click(page, "Retire offer");
  await click(page, "Retire and stop");
  await expect(open(page, "West")).toContainText("Retired");
  const fresh = [
    "Stock QT-22. Registration ZIP 85004.", "Selling price $28,320", "Doc fee $225",
    "Sales tax $1,770", "Title and registration $185", "Out the door $30,500", noConditions,
  ].join("\n");
  await paste(page, fresh);
  const update = page.locator(".mail-event").filter({ hasText: "Stock QT-22." }).locator("summary");
  await expect(update).toContainText("After retirement");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Overview" }).click();
  await click(page, "Check a quote");
  await dialog(page).getByRole("textbox", { name: "Dealer text", exact: true }).fill(fresh);
  await click(page, "Check quote");
  await click(page, "Save to garage");
  await dialog(page).getByRole("textbox", { name: "Dealer name", exact: true }).fill("West Motors");
  await dialog(page).getByRole("textbox", { name: "Vehicle", exact: true }).fill("2027 Alder Cove");
  await dialog(page).getByRole("checkbox", { name: /I reviewed/ }).check();
  await click(page, "Save offer");
  const warning = page.getByRole("region", { name: "Shopping inbox update" });
  await expect(warning).toContainText("QT-22");
  await warning.getByRole("link", { name: "Open shopping inbox" }).click();
  await expect(update).toContainText("Check QT-22");
  await click(page, "Review update for QT-22");
  await expect(dialog(page)).toContainText("QT-17@dealer.example");
  await expect(dialog(page)).toContainText(fresh.split("\n")[0]);
  await dialog(page).getByRole("checkbox").check();
  await click(page, "Confirm for QT-22");
  await expect(page.locator(".mail-comparison")).toContainText("$30,500");
  await expect(open(page, "West")).toContainText("Retired");
  await page.reload();
  await expect(page.locator(".mail-comparison")).toContainText("$30,500");
  await expect(open(page, "West")).toHaveCount(1);
  await expect(page.locator(".mail-comparison")).toContainText("One reviewed price · West Motors · QT-22");
  await expect(page.locator(".mail-comparison")).not.toContainText("QT-17");
  await click(page, "View brief");
  await expect(dialog(page).locator(".digest-head")).toContainText("$30,500 · West Motors · QT-22");
  await click(page, "Back to inbox");
  await expect(update).toContainText("Checked for QT-22");
  await expect(update).not.toContainText("Needs review");
  await click(page, "Reopen update for QT-22");
  await expect(update).toContainText("Check QT-22");
  await expect(page.locator(".mail-comparison")).not.toContainText("$30,500");
  await expect(open(page, "West")).toContainText("Retired");
});

test("identify both cars when one dealer quotes two stocks", async ({ page }) => {
  await start(page);
  for (const [stock, price, total] of [["QT-170", "28,320", "30,500"], ["QT-17", "29,320", "31,500"]]) {
    await add(page, "West Motors", "2027 Alder Cove", stock);
    await paste(page, [
      "Stock " + stock + ". Registration ZIP 85004.", "Selling price $" + price, "Doc fee $225",
      "Sales tax $1,770", "Title and registration $185", "Out the door $" + total, noConditions,
    ].join("\n"));
    await review(page);
  }
  const summary = page.locator(".mail-comparison");
  await expect(summary).toContainText("Lowest of 2 · West Motors · QT-170");
  await expect(summary).toContainText("$1,000 below West Motors · QT-17.");
  await expectAccessible(page);
});

test("a bare exact reference in the subject or body only holds that car and never offers to file", async ({ page }) => {
  await twoReviewedOffers(page);
  const summary = page.locator(".mail-comparison");
  for (const [subject, body, paused] of [
    ["Availability", "QT-1700 sold yesterday.", false],
    ["Availability", "QT-170 sold yesterday.", true],
    ["Re: QT-170", "It sold yesterday.", true],
  ] as const) {
    await click(page, "Add reply");
    const raw = "From: manager@dealer.example\r\nTo: buyer@inbox.example\r\nSubject: " + subject + "\r\n\r\n" + body;
    await dialog(page).locator("input[type=file]").setInputFiles({
      name: "update.eml", mimeType: "message/rfc822", buffer: Buffer.from(raw),
    });
    await expect(dialog(page)).toHaveCount(0);
    await page.reload();
    await expect(summary).toContainText(paused ? "One reviewed price" : "Lowest of 2");
    await expect(summary).toContainText(paused ? "$33,400" : "$32,400");
    await expect(open(page, "West")).toContainText("Price saved");
    await expect(open(page, "East")).toContainText(paused ? "Review held mail" : "Price saved");
    await click(page, "Review held mail");
    await expect(dialog(page)).toContainText("manager@dealer.example");
    await expect(dialog(page).getByRole("button", { name: "File for review" })).toHaveCount(0);
    if (paused) {
      await expect(dialog(page)).toContainText("East Motors · QT-170");
      await expect(dialog(page)).toContainText("$32,400");
      await expect(dialog(page)).not.toContainText("West Motors");
    }
    await click(page, "Keep aside");
    await expect(summary).toContainText("Lowest of 2");
  }
});

test("two contacts for the same dealer stock cannot leave a sold car ahead of another dealer", async ({ page }) => {
  await twoReviewedOffers(page);
  await click(page, "Add dealer");
  for (const [label, value] of [
    ["Dealer name", "East Motors"], ["Vehicle", "2027 Alder Cove"], ["Stock number or VIN", "QT-170"],
    ["Dealer email", "second@dealer.example"],
  ]) await dialog(page).getByLabel(label, { exact: true }).fill(value);
  await click(page, "Save contact");
  await expect(page.locator(".mail-party")).toContainText("second@dealer.example");
  const first = open(page, "East").filter({ hasText: "QT-170@dealer.example" });
  const second = open(page, "East").filter({ hasText: "second@dealer.example" });
  await expect(first).toHaveAccessibleName(/QT-170@dealer\.example/);
  await expect(second).toHaveAccessibleName(/second@dealer\.example/);
  await expect(open(page, "West")).not.toContainText("@");
  await expect(second).toHaveAttribute("aria-pressed", "true");
  await first.click();
  await expect(page.locator(".mail-party")).toContainText("QT-170@dealer.example");
  await second.click();
  await click(page, "Stop seller");
  await expect(dialog(page)).toContainText("second@dealer.example");
  await expect(dialog(page)).toContainText("QT-170");
  await click(page, "Cancel");
  await paste(page, "Stock QT-170 is sold.");
  await expect(page.locator(".mail-comparison")).toContainText("$33,400");
  await expect(page.getByRole("button", { name: "Retire offer" })).toBeVisible();
  await click(page, "Retire offer");
  await expect(dialog(page)).toContainText("QT-170");
  await expect(dialog(page)).toContainText("second@dealer.example");
  await expect(dialog(page)).not.toContainText("QT-170@dealer.example");
  await expectAccessible(page);
  await click(page, "Retire and stop");
  await expect(dialog(page)).toHaveCount(0);
  await expect(second).toContainText("Retired");
  await expect(first).toContainText("Check stock number");
  await page.reload();
  await expect(second).toContainText("Retired");
  await expect(first).toContainText("Check stock number");
  await expect(page.locator(".mail-comparison")).toContainText("One reviewed price");
  await expect(page.locator(".mail-comparison")).toContainText("$33,400");
  await open(page, "East").filter({ hasText: "Check stock number" }).click();
  await expect(page.locator(".mail-party")).toContainText("QT-170@dealer.example");
  await click(page, "Review update for QT-170");
  await expect(dialog(page)).toContainText("second@dealer.example");
  await expect(dialog(page)).toContainText("$32,400");
  await expect(dialog(page)).toContainText("Stock QT-170 is sold.");
  await click(page, "Decide later");
  await page.locator(".mail-comparison").getByRole("link").click();
  await expect(page.getByRole("region", { name: "Shopping inbox update" })).toContainText("QT-170");
  await expect(page.getByText("Lowest of 2", { exact: true })).toHaveCount(0);
});

test("a pasted return to an earlier price pauses the latest quote and an accidental dismissal is reversible", async ({ page }) => {
  await start(page);
  await add(page, "West Motors", "2027 Alder Cove", "QT-17");
  const sheet = (selling: string, total: string) => [
    "Stock QT-17. Registration ZIP 85004.", "Selling price $" + selling, "Doc fee $225",
    "Sales tax $1,770", "Title and registration $185", "Out the door $" + total, noConditions,
  ].join("\n");
  const first = sheet("29,720", "31,900");
  await paste(page, first);
  await review(page);
  await paste(page, sheet("28,320", "30,500"));
  await review(page);
  await expect(page.locator(".mail-comparison")).toContainText("$30,500");
  await paste(page, first);
  await expect(page.locator(".mail-comparison")).toContainText("No current cash offers");
  await click(page, "Review before setting aside");
  const reviewBox = dialog(page);
  await expect(reviewBox).toContainText("West Motors · QT-17");
  await expect(reviewBox).toContainText("QT-17@dealer.example");
  await expect(reviewBox).toContainText("Saved total $30,500");
  await expect(reviewBox).toContainText("New written total $31,900");
  await expect(reviewBox).toContainText("$1,400 higher");
  const confirm = reviewBox.getByRole("button", { name: "No change to the offer" });
  await expect(confirm).toBeDisabled();
  await expectAccessible(page);
  await reviewBox.getByRole("checkbox").check();
  await confirm.click();
  await expect(page.locator(".mail-comparison")).toContainText("$30,500");
  await page.reload();
  await click(page, "Review the last reply again");
  await expect(page.locator(".mail-comparison")).toContainText("No current cash offers");
  await expect(page.locator(".mail-focus")).toContainText("$31,900");
  await review(page);
  await expect(page.locator(".mail-comparison")).toContainText("$31,900");
  await expect(page.locator(".mail-event")).toHaveCount(3);
});

test("a new exact sale notice halts the garage draft and a visit already open in another tab", async ({ page }) => {
  await twoReviewedOffers(page);
  const inbox = page.url();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Overview" }).click();
  await page.getByRole("button", { name: /Review East Motors/ }).click();
  const visit = dialog(page).getByRole("link", { name: "Dealer visit sheet" });
  await expect(visit).toBeVisible();
  const printTab = await page.context().newPage();
  await printTab.goto(new URL((await visit.getAttribute("href"))!, inbox).href);
  expect(await printedCashVisit(printTab, "QT-170")).toContain("32,400");
  await click(page, "Draft message");
  await click(page, "Save draft");
  await expect(page.getByRole("button", { name: /Resume draft for East/ })).toBeVisible();

  await page.goto(inbox);
  await open(page, "West").click();
  await paste(page, "QT-170 sold this morning.");
  await expect(page.locator(".mail-comparison")).toContainText("No current cash");
  await printTab.bringToFront();
  await expect(printTab.getByRole("button", { name: "Print sheet" })).toHaveCount(0);
  await expect(printTab.locator("main")).not.toContainText("$32,400");
  await printTab.reload();
  await expect(printTab.getByRole("button", { name: "Print sheet" })).toHaveCount(0);
  await printTab.close();
  await page.bringToFront();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Overview" }).click();
  await expect(page.getByRole("region", { name: "Shopping inbox update" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Resume draft for East/ })).toHaveCount(0);
  await page.getByRole("button", { name: /Review East Motors/ }).click();
  await expect(dialog(page)).toContainText("Check recent replies");
  await expect(dialog(page).getByRole("button", { name: /Draft message|Resume draft|Follow up/ })).toHaveCount(0);
  await expect(dialog(page).getByRole("link", { name: "Dealer visit sheet" })).toHaveCount(0);
});

async function overview(page: Page) {
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Overview" }).click();
  await expect(page.getByRole("button", { name: /Review West Motors/ })).toBeVisible();
}

test("a removed seller stays stopped for another car after reload while a second seller can still receive a draft", async ({ page }) => {
  await start(page);
  await add(page, "East Motors", "Alder Cove", "QT-22");
  await add(page, "West Motors", "Alder Cove", "QT-17", "west@dealer.example");
  await paste(page, "Stock QT-17 is sold. Please stop emailing me.");
  await expect(open(page, "West")).toContainText("Contact stopped");
  const inbox = page.url();
  await overview(page);
  await page.getByRole("button", { name: /Review West Motors/ }).click();
  await click(page, "Remove offer");
  await expect(dialog(page)).toContainText("Contact stays stopped for this address");
  await expect(dialog(page)).toContainText("match a guessed email address");
  await dialog(page).getByRole("button", { name: "Remove offer" }).click();
  await expect(page.getByRole("button", { name: /Review West Motors/ })).toHaveCount(0);
  await page.goto(inbox);
  await add(page, "West Motors", "Alder Cove", "QT-19", "WEST@dealer.example");
  await page.reload();
  await open(page, "West").click();
  const thread = page.locator(".mail-thread");
  await expect(open(page, "West")).toContainText("Contact stopped");
  await expect(thread).toContainText("QT-19");
  await expect(thread).not.toContainText("First request");
  await expect(thread.getByRole("button", { name: /Review request|^Edit$/ })).toHaveCount(0);
  await expectAccessible(page);
  await open(page, "East").click();
  await click(page, "Review request");
  await expect(message(page)).toHaveValue(/QT-22/);
});

test("the inbox and Overview share recorded requests and never reopen a stopped seller", async ({ page }) => {
  await start(page);
  await add(page, "West Motors", "Alder Cove", "QT-17");
  const inbox = page.url();
  await click(page, "Review request");
  await click(page, "I sent it myself");
  await dialog(page).getByRole("checkbox").check();
  await click(page, "Record sent");
  await expect(open(page, "West")).toContainText("Waiting for reply");
  await overview(page);
  const row = page.getByRole("button", { name: /Review West Motors/ });
  await expect(row).toContainText("Waiting for reply");
  await expect(page.getByRole("button", { name: /Request a written quote/ })).toHaveCount(0);
  await row.click();
  await expect(dialog(page).getByRole("button", { name: /Request quote|Draft message|Follow up/ })).toHaveCount(0);
  await dialog(page).getByRole("link", { name: "Shopping inbox" }).click();
  await click(page, "Stop seller");
  await click(page, "Confirm stop");
  await expect(open(page, "West")).toContainText("Contact stopped");
  await expect(page.locator(".mail-thread")).not.toContainText("Waiting for the dealer");
  await overview(page);
  await expect(row).toContainText("Contact stopped");
  await row.click();
  await expect(dialog(page)).toContainText("Contact stopped");
  await expect(dialog(page).getByRole("button", { name: /Request quote|Draft message|Follow up/ })).toHaveCount(0);
  await page.goto(inbox);
  await expect(open(page, "West")).toContainText("Contact stopped");
});

test("a garage request holds the inbox first draft and stays out of the queue after a seller stop", async ({ page }) => {
  await start(page);
  await add(page, "West Motors", "Alder Cove", "QT-17");
  const inbox = page.url();
  await overview(page);
  await page.getByRole("button", { name: /Review West Motors/ }).click();
  await click(page, "Request quote");
  await dialog(page).getByRole("checkbox", { name: /I sent this message myself/ }).check();
  await click(page, "Record as sent");
  await expect(dialog(page)).toHaveCount(0);
  await page.goto(inbox);
  await expect(open(page, "West")).toContainText("Waiting for reply");
  await expect(page.locator(".mail-thread")).toContainText("Recorded in My garage");
  await expect(page.getByRole("button", { name: "Review request" })).toHaveCount(0);
  await paste(page, "Please stop emailing me.");
  await expect(open(page, "West")).toContainText("Contact stopped");
  await click(page, "Review before setting aside");
  await click(page, "Set reply aside");
  await expect(dialog(page)).toHaveCount(0);
  await overview(page);
  await expect(page.getByRole("region", { name: "Follow-ups" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Review West Motors/ })).toContainText("Contact stopped");
});

test("a purchase pause hides an old garage draft in Overview and comparison until explicitly resumed", async ({ page }) => {
  await twoReviewedOffers(page);
  const inbox = page.url();
  await overview(page);
  const east = page.getByRole("button", { name: /Review East Motors/ });
  await east.click();
  await click(page, "Draft message");
  await click(page, "Save draft");
  const resume = page.getByRole("button", { name: /Resume draft for East/ });
  await expect(resume).toBeVisible();
  await page.goto(inbox);
  await open(page, "East").click();
  await expect(open(page, "East")).toContainText("Draft in garage");
  await expect(page.getByRole("button", { name: /Review final ask/ })).toHaveCount(0);
  await click(page, "Pause outreach");
  await expect(page.getByRole("button", { name: "Resume outreach" })).toBeVisible();
  await overview(page);
  await expect(resume).toHaveCount(0);
  await east.click();
  await expect(dialog(page)).toContainText("Outreach paused");
  await expect(dialog(page).getByRole("button", { name: /Resume draft|Draft message/ })).toHaveCount(0);
  await dialog(page).getByRole("link", { name: "Shopping inbox" }).click();
  await click(page, "Resume outreach");
  await expect(page.getByRole("button", { name: "Pause outreach" })).toBeVisible();
  await overview(page);
  await expect(resume).toBeVisible();
  await page.goto(inbox);
  await click(page, "End outreach");
  await click(page, "End all outreach");
  await expect(page.locator(".mail-account")).toContainText("Outreach ended");
  await page.reload();
  await overview(page);
  await expect(resume).toHaveCount(0);
  await expect(east).toContainText("Outreach ended");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Compare" }).click();
  const difference = page.getByRole("region", { name: "Price difference" });
  await expect(difference).toBeVisible();
  await expect(difference.getByRole("button", { name: /Resume draft|Draft a|Ask for/ })).toHaveCount(0);
});

test("a dealer time restriction needs explicit review, survives a price decision and never lifts a firm stop", async ({ page }) => {
  await start(page);
  await add(page, "West Motors", "Alder Cove", "QT-17");
  const instruction = "Please do not contact me until Monday, I am off.";
  await paste(page, instruction);
  const pick = open(page, "West");
  await expect(pick).toContainText("Contact paused");
  await click(page, "Review before setting aside");
  await click(page, "Set reply aside");
  await expect(dialog(page)).toHaveCount(0);
  await page.reload();
  await expect(pick).toContainText("Contact paused");
  const request = page.getByRole("button", { name: "Review request" });
  await expect(request).toHaveCount(0);
  await overview(page);
  const seller = page.getByRole("button", { name: /Review West Motors/ });
  await expect(seller).toContainText("Contact paused");
  await seller.click();
  await expect(dialog(page).getByRole("button", { name: "Request quote" })).toHaveCount(0);
  await dialog(page).getByRole("link", { name: "Shopping inbox" }).click();
  await click(page, "Review contact limit");
  await expect(dialog(page)).toContainText(instruction);
  await expect(dialog(page)).toContainText("QT-17@dealer.example");
  const resume = dialog(page).getByRole("button", { name: "Resume this contact" });
  await expect(resume).toBeDisabled();
  await expectAccessible(page);
  await click(page, "Keep paused");
  await expect(request).toHaveCount(0);
  await click(page, "Review contact limit");
  await dialog(page).getByRole("checkbox").check();
  await resume.click();
  await expect(request).toBeVisible();
  await expect(page.locator(".mail-thread")).toContainText("0 of 3 messages used");
  await paste(page, "Please do not contact me again about this car.");
  await expect(pick).toContainText("Contact stopped");
  await expect(request).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Review contact limit" })).toHaveCount(0);
});

for (const [zip, matches, local] of [
  ["85004", false], ["97205", true], ["02861", false],
  ["80202", true, true], ["80903", false, true], ["80123", false, true],
] as const) {
  test((local ? "local" : "state-specific") + " tax evidence uses registration area " + zip + " through a buyer correction", async ({ page }) => {
    const requests: Record<string, unknown>[] = [];
    page.on("request", (r) => {
      if (r.url().endsWith("/buyer/compare") && r.postData()?.includes("QT-17")) requests.push(r.postDataJSON());
    });
    await start(page, zip);
    await add(page, "West", "2027 Alder Cove", "QT-17");
    const total = local ? "$30,500" : "$28,730";
    const claim = local ? "Sales tax for Denver comes to $1,770.00" :
      zip === "02861" ? "No sales tax is due in Rhode Island." :
      matches ? "There is no sales tax in Oregon." : "No sales tax is due in Oregon.";
    await paste(page, [
      "Stock QT-17", "Selling price $28,320", "Doc fee $225", "Title and registration $185",
      "Out the door " + total, "No required add-ons. No dealer financing or trade-in required.", claim,
    ].join("\n"));
    const panel = dialog(page);
    const focus = page.locator(".mail-focus");
    const summary = page.locator(".mail-comparison");
    if (matches) {
      await click(page, "Review price");
      await expect(panel).toContainText("Registration ZIP " + zip);
      await click(page, "Edit figures");
    } else {
      await expect(focus).toContainText("Check tax for your address");
      await expect(focus).toContainText("Registration ZIP " + zip);
      await expect(focus.locator("blockquote").first()).toContainText(claim);
      await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
      await expect(summary).not.toContainText(total);
      await click(page, "Correct figures");
    }
    await panel.getByLabel("Selling price", { exact: true }).fill("28320.00");
    await click(page, "Check my figures");
    if (matches) {
      await panel.getByRole("checkbox").check();
      await click(page, "Add to Compare");
      await expect(summary).toContainText(total);
      await expect(page.locator(".mail-toast")).toContainText("Price saved.");
      await page.reload();
      await expect(summary).toContainText(total);
    } else {
      await expect(panel).toContainText("registration address");
      await expect(panel.getByRole("button", { name: "Add to Compare" })).toHaveCount(0);
      await click(page, "Discard edits");
      await click(page, "Review follow-up");
      const draft = await message(page).inputValue();
      expect(draft).toContain(zip);
      expect(draft).toMatch(/sales.*tax/i);
      expect(draft).not.toMatch(/Rhode Island|Oregon|Denver|28,730|30,500/);
      await page.reload();
      await expect(focus).toContainText("Check tax for your address");
      await expect(summary).not.toContainText(total);
    }
    const checks = requests.filter((r) => JSON.stringify(r).includes(claim));
    expect(checks.length).toBeGreaterThanOrEqual(3);
    for (const request of checks) {
      expect(request.registration_state).toBe(matches && !local ? "OR" : undefined);
      const offers = request.offers as { id: string; quote: { source: string } }[];
      const dealer = offers.find((offer) => offer.quote?.source.includes(claim))!;
      const source = dealer.quote.source;
      expect(request.tax_place_matches).toEqual(matches && local ? [{
        id: dealer.id, dealer: false, start: Array.from(source.slice(0, source.indexOf("Denver"))).length,
      }] : undefined);
      // A random ID can contain the same digits. Inspect the actual fields.
      const rest = { ...request, offers: offers.map(({ id: _, ...body }) => body), tax_place_matches: undefined };
      expect(JSON.stringify(rest)).not.toMatch(/85004|97205|02861|80202|80903|80123|@inbox\.example|@dealer\.example/);
    }
  });
}

test("a repeated vehicle price never turns the fee subtotal into a second final price", async ({ page }) => {
  await start(page);
  await add(page, "West Motors", "2027 Alder Cove", "QT-17");
  const terms = "No required add-ons. No dealer financing or trade-in required.";
  await paste(page, [
    "Stock QT-17. Registration ZIP 85004.",
    "We are at $28,320 for the car plus $225 doc fee, $1,770 sales tax and $185 title and registration, $31,000 out the door.",
    terms,
  ].join("\n"));
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText(/\$500(\.00)? difference/);
  await expect(focus).not.toContainText("$2,680");
  await click(page, "Review follow-up");
  const draft = await message(page).inputValue();
  expect(draft).toContain("$30,500");
  expect(draft).toContain("$31,000");
  expect(draft).toContain("$500");
  expect(draft).not.toMatch(/\$2,680|\$2,180|\$28,320/);
  await click(page, "Close");
  await add(page, "East Motors", "2027 Alder Cove", "EA119");
  await paste(page, [
    "Stock EA119. Registration ZIP 85004.",
    "Our price is $28,320.", "Selling price $28,320", "Doc fee $225",
    "Sales tax $1,770", "Title and registration $185", "Out the door $30,500", terms,
  ].join("\n"));
  await expect(focus).not.toContainText("$2,180");
  await review(page);
  await page.reload();
  await expect(page.locator(".mail-comparison")).toContainText("$30,500");
  await expect(page.locator(".mail-comparison")).not.toContainText("$31,000");
});

const reviewable = [
  "Stock QT-17. Registration ZIP 85004.",
  "Selling price $28,320", "Doc fee $225", "Sales tax $1,770", "Title and registration $185",
  "Out the door $30,500", "No required add-ons.", "No dealer financing or trade-in required.",
  "Valid through January 8, 2097.",
].join("\n");

for (const [label, sentence] of [
  ["approval", "Heads up, the sales desk hasn’t approved these numbers yet."],
  ["sign-off", "My manager needs to sign off on the price."],
  ["reservation", "The car was put on hold for another customer this morning."],
  ["deadline", "This offer is void if not signed by 12/19/2026."],
  ["sale", "A young couple bought QT-17 this morning."],
  ["financed deals", "This price is only for financed deals."],
]) test("the decisive sentence is visible before keeping the original price — " + label, async ({ page }) => {
  await start(page);
  await add(page, "West Motors", "2027 Alder Cove", "QT-17");
  await paste(page, reviewable);
  await review(page);
  const text = label === "financed deals" ? reviewable.replace("No dealer financing or trade-in required.", "") : reviewable;
  await paste(page, text + "\n" + sentence);
  const card = page.locator(".mail-focus");
  await expect(card.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await expect(card.locator("blockquote:visible").filter({ hasText: sentence })).toHaveCount(1);
  await expect(page.locator(".mail-comparison")).not.toContainText("$30,500");
  await click(page, "Review before setting aside");
  const box = dialog(page).getByRole("checkbox");
  await expect(box).not.toBeChecked();
  await expect(box).toHaveAccessibleName(/saved price, availability and conditions still apply/);
  await expect(dialog(page)).toContainText("Leave this reply open");
  const citation = dialog(page).getByRole("region", { name: "Check the dealer’s terms" })
    .locator("blockquote").filter({ hasText: sentence });
  await expect(citation).toBeVisible();
  await expect(citation).not.toContainText("$28,320");
  await expect(citation.locator("xpath=following::input[@type='checkbox']")).toHaveCount(1);
  await expect(dialog(page).getByRole("button", { name: "No change to the offer" })).toBeDisabled();
  await expectAccessible(page);
  await click(page, "Back");
  await page.reload();
  await expect(page.locator(".mail-focus blockquote:visible").filter({ hasText: sentence })).toHaveCount(1);
  await expect(page.locator(".mail-comparison")).not.toContainText("$30,500");
});

test("a balanced sheet separates extra dealer language before the price checkbox", async ({ page }) => {
  await start(page);
  await add(page, "West Motors", "2027 Alder Cove", "QT-17");
  const sentence = "The ski rack stays with the owner.";
  await paste(page, reviewable + " " + sentence);
  await click(page, "Review price");
  const terms = dialog(page).getByRole("region", { name: "Check the dealer’s terms" });
  await expect(terms.locator("blockquote").filter({ hasText: sentence })).toBeVisible();
  await expect(terms).not.toContainText("$28,320");
  await expect(dialog(page).getByRole("checkbox")).not.toBeChecked();
  await expectAccessible(page);
  await click(page, "Close");
  await review(page);
  await expect(page.locator(".mail-comparison")).toContainText("$30,500");
});

for (const [kind, sentence, question] of [
  ["cash increase", "The cash price would be higher.", /own lender.*surcharge/i],
  ["unknown lender", "This price is for a financed purchase only.", /which lender/i],
  ["applied credit", "Your trade-in credit is included in this total.", /before my trade/i],
] as const) test("payment evidence replaces a misleading difference with a question — " + kind, async ({ page }) => {
  await start(page);
  await add(page, "East Motors", "2027 Alder Cove", "QT-22");
  await paste(page, reviewable.replace("QT-17", "QT-22").replace("28,320", "28,820").replace("30,500", "31,000"));
  await review(page);
  await add(page, "West Motors", "2027 Alder Cove", "QT-17");
  await paste(page, reviewable);
  await review(page);
  await paste(page, reviewable + "\n" + sentence);
  const focus = page.locator(".mail-focus");
  await expect(focus.locator("blockquote:visible").filter({ hasText: sentence })).toHaveCount(1);
  await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await expect(focus).not.toContainText("$500");
  await expect(page.locator(".mail-comparison")).toContainText("$31,000");
  await click(page, "View brief");
  await expect(dialog(page)).not.toContainText(/lower on paper|\$30,500|\$500/);
  await dialog(page).getByRole("button", { name: "Close", exact: true }).click();
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(question);
  await expect(message(page)).not.toHaveValue(/East|QT-22|\$|31,000|30,500/);
  await expectAccessible(page);
  const edited = await message(page).inputValue() + "\nPlease reply in writing.";
  await message(page).fill(edited);
  await click(page, "Save draft");
  await expect(dialog(page)).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".mail-comparison")).toContainText("$31,000");
  await expect(page.locator(".mail-comparison")).not.toContainText("$30,500");
  await click(page, "Review follow-up");
  await expect(message(page)).toHaveValue(edited);
});

for (const kind of ["stop", "pause"] as const)
  test("a delayed price cannot replace a current reply or lose a " + kind, async ({ page }) => {
    await start(page);
    await add(page, "East", "2027 Alder Cove", "BE41");
    await add(page, "West", "2027 Alder Cove", "QA31", "west@dealer.example");
    const newer = "Stock QA31. ZIP 85004.\r\nSelling price $30,000\r\nDoc fee $350\r\nSales tax $1,875\r\n" +
      "Title and registration $175\r\nOut the door $32,400\r\nNo required add-ons. No dealer financing or trade-in required.";
    const instruction = kind === "stop" ? "Do not email me again." : "Do not email me until Monday.";
    const receive = async (when: string, body: string) => {
      await click(page, "Add reply");
      const header = "From: west@dealer.example\r\nTo: buyer@inbox.example\r\nDate: " + when +
        " Jan 2027 12:00:00 +0000\r\nSubject: West offer\r\n\r\n";
      await dialog(page).locator("input[type=file]").setInputFiles({ name: "reply.eml", mimeType: "message/rfc822",
        buffer: Buffer.from(header + body) });
      await expect(dialog(page)).toHaveCount(0);
    };
    await receive("Tue, 05", newer);
    await review(page);
    const summary = page.locator(".mail-comparison");
    await expect(summary).toContainText("$32,400");
    await receive("Mon, 04", "Price was $27,000. " + instruction);
    await expect(summary).not.toContainText("$27,000");
    await click(page, "Review held mail");
    await expect(dialog(page)).toContainText(instruction);
    await click(page, "Keep aside");
    await expect(dialog(page)).toHaveCount(0);
    await expect(summary).toContainText("$32,400");
    await expect(summary).not.toContainText("$27,000");
    await page.reload();
    await open(page, "West").click();
    await expect(summary).toContainText("$32,400");
    await expect(open(page, "West")).toContainText(kind === "stop" ? "Contact stopped" : "Contact paused");
    await expect(page.getByRole("button", { name: "Review follow-up" })).toHaveCount(0);
    if (kind === "pause") {
      await click(page, "Review contact limit");
      await expect(dialog(page)).toContainText(instruction);
      await dialog(page).getByRole("checkbox").check();
      await click(page, "Resume this contact");
      await expect(open(page, "West")).not.toContainText("Contact paused");
      await expect(summary).toContainText("$32,400");
    }
    await open(page, "East").click();
    await expect(page.getByRole("button", { name: "Review request" })).toBeVisible();
  });

test("an unreachable status endpoint holds saved prices before checking mail and survives a lost pairing", async ({ page }) => {
  await twoReviewedOffers(page);
  const status = { address: "buyer@inbox.example", phase: "active", send_enabled: true, receipts: [], closed: [], pinned: [] };
  const calls: string[] = [];
  let problem = "";
  let release!: () => void;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/shopping/*", async (route) => {
    const op = new URL(route.request().url()).pathname.split("/").at(-1)!;
    calls.push(op);
    if (op === "capabilities") return route.fulfill({ json: { enabled: true } });
    if (op === "status" && problem === "offline") {
      await wait;
      return route.fulfill({ status: 503, body: "private provider details" });
    }
    if (op === "status" && problem === "reset") {
      return route.fulfill({ status: 409, json: { detail: "pairing_missing" } });
    }
    if (op === "connect" || op === "status") return route.fulfill({ json: status });
    if (op === "check" && problem === "sign-in") {
      return route.fulfill({ status: 502, json: { detail: "mail_sign_in" } });
    }
    if (op === "check") {
      return route.fulfill({ json: { cursor: { validity: 8, uid: 59 }, more: false, messages: [] } });
    }
    throw new Error("Unexpected operation " + op);
  });
  const modal = dialog(page);
  const key = modal.getByLabel("Private inbox key", { exact: true });
  const fake = "fictional-very-long-local-inbox-key";
  const summary = page.locator(".mail-comparison");
  const account = page.getByRole("region", { name: "Shopping account" });
  const held = page.getByRole("region", { name: "Saved prices on hold" });
  await click(page, "Connect mailbox");
  await key.fill(fake);
  await modal.getByRole("checkbox").check();
  await click(page, "Pair mailbox");
  await click(page, "Check mail");
  await expect(summary).toContainText("$32,400");
  problem = "offline";
  await click(page, "Check mail");
  try {
    await expect.poll(() => calls.filter((op) => op === "status").length).toBe(2);
    await expect(summary).not.toContainText("$32,400", { timeout: 3500 });
    await expect(summary).toContainText("on hold");
  } finally { release(); }
  await expect(account).toContainText("Inbox only");
  await expect(account).toContainText("spam");
  await expect(held).toContainText("private server");
  await expect(held).toContainText("Saved total $32,400");
  await expect(held).toContainText("Saved total $33,400");
  await expect(page.locator("body")).not.toContainText("private provider");
  await expect(page.getByRole("button", { name: "Review request" })).toHaveCount(0);
  await page.reload();
  await expect(held).toContainText("private server");
  await expect(summary).not.toContainText("$32,400");
  await expectAccessible(page);

  problem = "reset";
  await account.getByRole("button", { name: "Unlock inbox" }).click();
  await key.fill(fake);
  const unlock = modal.getByRole("button", { name: "Unlock inbox" });
  await unlock.click();
  await expect(modal).toContainText("original server database");
  await expect(modal).not.toContainText("different purchase");
  await modal.getByRole("button", { name: "Cancel" }).click();
  await expect(held).toContainText("original server database");
  await page.reload();
  await expect(held).toContainText("original server database");
  expect(calls.filter((op) => op === "connect")).toHaveLength(1);
  expect(calls.filter((op) => op === "check")).toHaveLength(1);
  problem = "sign-in";
  await account.getByRole("button", { name: "Unlock inbox" }).click();
  await key.fill(fake);
  await unlock.click();
  await expect(modal).toHaveCount(0);
  await expect(summary).not.toContainText("$32,400");
  await click(page, "Retry mail check");
  await expect(held).toContainText("refused sign-in");
  await expect(held).toContainText("$32,400");
  await expect(summary).not.toContainText("$32,400");
  problem = "";
  await click(page, "Retry mail check");
  await expect(summary).toContainText("$32,400");
  await expect(held).toHaveCount(0);
  expect(calls.filter((op) => op === "check")).toHaveLength(3);
  expect(calls).not.toContain("approve");
});

test("a blocked preview preserves edits, requires a fresh check and holds a refused approval across reload", async ({ page }) => {
  await start(page);
  await add(page, "Willow", "2027 Alder", "QT-343");
  const status = { address: "buyer@inbox.example", phase: "active", send_enabled: true, receipts: [], closed: [], pinned: [] };
  const calls: string[] = [];
  let listing = "";
  const ticket = { id: "8a19d2e8-f359-43c2-97d2-1aa6ad1b83d6", message_id: "<123@shopping.example>", expires_at: Math.floor(Date.now() / 1000) + 600 };
  await page.route("**/api/shopping/*", async (route) => {
    const op = new URL(route.request().url()).pathname.split("/").at(-1)!;
    calls.push(op);
    if (op === "capabilities") return route.fulfill({ json: { enabled: true } });
    if (op === "connect" || op === "status") return route.fulfill({ json: status });
    if (op === "check") return route.fulfill({ json: { cursor: { validity: 8, uid: 4 }, more: false, messages: [] } });
    if (op === "prepare") {
      if (!listing) {
        listing = route.request().postDataJSON().listing_id;
        return route.fulfill({ status: 409, json: { detail: "check_mail" } });
      }
      return route.fulfill({ json: ticket });
    }
    if (op === "approve") return route.fulfill({ status: 502, json: { detail: "mail_sign_in" } });
    if (op === "receipt") return route.fulfill({ json: {
      ...ticket, listing_id: listing, status: "discarded", updated_at: 1_798_760_018,
    } });
    throw new Error("Unexpected operation " + op);
  });
  await click(page, "Connect mailbox");
  const modal = dialog(page);
  const key = modal.getByLabel("Private inbox key");
  await key.fill("fictional-very-long-local-inbox-key");
  await modal.getByRole("checkbox").check();
  await click(page, "Pair mailbox");
  await click(page, "Check mail");
  await click(page, "Review request");
  const edited = "Please include delivery to my ZIP in the itemized price.";
  await message(page).fill(edited);
  await click(page, "Check before sending");
  await expect(modal).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).toContainText("on hold");
  await expect(page.getByRole("button", { name: /Review saved draft|Review request/ })).toHaveCount(0);
  await click(page, "Check next batch");
  await expect(open(page, "Willow")).toContainText("Draft saved");
  await expect(page.getByRole("region", { name: "First request" })).toContainText(edited);
  await click(page, "Review request");
  await expect(message(page)).toHaveValue(edited);
  await click(page, "Check before sending");
  await expect(modal.getByRole("checkbox")).not.toBeChecked();
  await modal.getByRole("checkbox").check();
  await click(page, "Approve and send");
  await expect(modal).toHaveCount(0);
  await expect(page.locator("main")).toContainText("cancelled the last approval before submission");
  const held = page.getByRole("region", { name: "Saved prices on hold" });
  await expect(held).toContainText("refused sign-in");
  await page.reload();
  await expect(held).toContainText("refused sign-in");
  await expect(page.getByRole("button", { name: "Review request" })).toHaveCount(0);
  expect(calls.filter((op) => op === "approve")).toHaveLength(1);
  expect(calls.filter((op) => op === "receipt")).toHaveLength(1);
});

for (const position of ["top", "bottom"] as const) {
  test("a complete request copy leaves the " + position + " answer available for a separate review", async ({ page }) => {
    await start(page);
    await add(page, "Porter Motors", "2027 Alder Cove", "AJ543");
    await click(page, "Review request");
    const request = await message(page).inputValue();
    await click(page, "I sent it myself");
    await dialog(page).getByRole("checkbox").check();
    await click(page, "Record sent");
    const reply = [
      "Stock AJ543. ZIP 85004.", "Selling price $30,000", "Doc fee $350", "Sales tax $1,875",
      "Title and registration $175", "Out the door $32,400", "No required add-ons. No dealer financing or trade-in required.",
    ].join("\n");
    const header = "On Tue, Dec 29, 2026 at 10:12 AM <buyer@inbox.example> wrote:\n";
    const layout = (copy: string) => position === "bottom" ? header + copy.replace(/^/gm, "> ") + "\n\n" + reply
      : reply + "\n\n" + copy;
    await paste(page, layout(request));
    const focus = page.locator(".mail-focus");
    await expect(focus).toContainText("Check the latest reply");
    const button = "Check only the " + position + " reply";
    const excerpt = focus.getByRole("region", { name: new RegExp(position + " reply to check", "i") });
    await expect(excerpt).toContainText(reply);
    await expect(excerpt).not.toContainText("Please itemize");
    await expect(focus.getByRole("button", { name: /Review price|Review follow-up/ })).toHaveCount(0);
    await click(page, button);
    await expect(focus).toContainText("Checking the " + position + " reply only");
    await click(page, "Check the whole email");
    await expect(focus).toContainText("Check the latest reply");
    await click(page, button);
    await click(page, "Review price");
    await expect(dialog(page)).toContainText("You selected the " + position + " reply");
    await dialog(page).getByRole("checkbox").check();
    await click(page, "Add to Compare");
    await expect(page.locator(".mail-comparison")).toContainText("$32,400");
    await page.reload();
    await expect(page.locator(".mail-comparison")).toContainText("$32,400");
    const history = page.locator(".mail-event").first();
    await history.locator("summary").click();
    await expect(history).toContainText("Please itemize");
    await paste(page, layout(request.replace("Please itemize", "Add $900 for a required package. Please itemize")));
    await expect(focus).toContainText("Check the quoted text");
    await expect(focus.getByRole("button", { name: /Check only|Review price|Review follow-up/ })).toHaveCount(0);
    await expect(page.locator(".mail-comparison")).not.toContainText("$32,400");
    await expectAccessible(page);
  });
}

const zipSheet = [
  "Stock QT-17.", "Registration ZIP 85004", "Selling price $28,320", "Doc fee $225",
  "Sales tax $1,770", "Title and registration $185", "Total $30,500",
  "No required add-ons. No dealer financing or trade-in required.",
].join("\n");

test("the draft and brief keep a ZIP separate from the price before and after a correction", async ({ page }) => {
  await start(page);
  await add(page, "West Motors", "2027 Alder Cove", "QT-17");
  await paste(page, zipSheet);
  const impossible = /\$(85,004|115,504|54,504)/;
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("Confirm the printed total");
  await expect(focus).not.toContainText(impossible);
  await click(page, "Review follow-up");
  const draft = await message(page).inputValue();
  expect(draft).toMatch(/printed \$30,500.*ZIP 85004/);
  expect(draft).not.toMatch(impossible);
  await click(page, "Close");
  await page.reload();
  await click(page, "View brief");
  await expect(dialog(page)).toContainText("No verified cash prices");
  await expect(dialog(page)).not.toContainText(impossible);
  await click(page, "Back to inbox");
  await paste(page, zipSheet.replace("Total $30,500", "Cash out the door for 85004 is $30,500."));
  await checkPair(page);
  await review(page);
  await page.reload();
  await expect(page.locator(".mail-comparison")).toContainText("$30,500");
  await expect(page.locator(".mail-comparison")).not.toContainText(impossible);
});

test("a bare revised total holds a cheaper quote on reload and asks a neutral question", async ({ page }) => {
  await start(page);
  await add(page, "East Motors", "2027 Alder Cove", "QT-170");
  const source = zipSheet.replace("Total $30,500", "30,500 out the door for 85004.");
  await paste(page, source.replace("QT-17", "QT-170").replace("28,320", "28,820").replace("30,500", "31,000"));
  await review(page);
  await add(page, "West Motors", "2027 Alder Cove", "QT-17");
  await paste(page, source + "\nRegistration ZIP 85004. Total 31500");
  await page.reload();
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("Confirm which total applies");
  await expect(focus).toContainText("$31,500");
  await expect(page.getByRole("button", { name: "Review price", exact: true })).toHaveCount(0);
  await expect(page.locator(".mail-comparison")).toContainText("$31,000");
  await expect(page.locator(".mail-comparison")).not.toContainText("$30,500");
  await click(page, "Review follow-up");
  const draft = await message(page).inputValue();
  expect(draft).toContain("Which total applies?");
  expect(draft).not.toMatch(/85,004|115,504|54,504|itemize the .*difference|overcharg/i);
});

test("a price without an end date keeps the original email date through approval and Compare", async ({ page }) => {
  await start(page);
  await add(page, "East Motors", "2027 Alder Cove", "QT-170");
  const source = zipSheet.replace("Total $30,500", "Out the door $30,500");
  await paste(page, source.replace("QT-17", "QT-170").replace("28,320", "28,820").replace("30,500", "31,000"));
  await click(page, "Review price");
  await expect(dialog(page)).toContainText("Dealer date unknown");
  await dialog(page).getByRole("checkbox").check();
  await click(page, "Add to Compare");
  await expect(dialog(page)).toHaveCount(0);

  await add(page, "West Motors", "2027 Alder Cove", "QT-17");
  await click(page, "Add reply");
  await dialog(page).locator("input[type=file]").setInputFiles({
    name: "price.eml", mimeType: "message/rfc822", buffer: Buffer.from([
      "From: QT-17@dealer.example", "To: buyer@inbox.example", "Subject: Written price QT-17",
      "Date: Thu, 1 Oct 2026 10:15:00 -0700", "Content-Type: text/plain; charset=utf-8", "", source,
    ].join("\r\n")),
  });
  await click(page, "Review price");
  const original = "Email dated Oct 1, 2026";
  await expect(dialog(page)).toContainText(original);
  await expect(dialog(page)).toContainText("No expiry recorded");
  await expect(dialog(page).getByRole("checkbox")).not.toBeChecked();
  await expect(dialog(page).getByRole("button", { name: "Add to Compare" })).toBeDisabled();
  await dialog(page).getByRole("checkbox").check();
  await click(page, "Add to Compare");
  const comparison = page.locator(".mail-comparison");
  await expect(comparison).toContainText("Lowest of 2 · West Motors");
  await page.reload();
  await expect(comparison).toContainText(original);
  await page.getByRole("link", { name: "Compare offers" }).click();
  const summary = page.getByRole("region", { name: "Price difference" });
  await expect(summary).toContainText(original);
  await expect(summary).toContainText("Dealer date unknown");
  const positions = await summary.locator("dl > div").evaluateAll((rows) => rows.map((row) => {
    const name = row.querySelector("dt")!.getBoundingClientRect();
    const price = row.querySelector("dd")!.getBoundingClientRect();
    return { top: Math.abs(name.top - price.top), edge: price.right };
  }));
  expect(positions).toHaveLength(2);
  expect(positions.every(({ top }) => top < 3)).toBe(true);
  expect(Math.abs(positions[0].edge - positions[1].edge)).toBeLessThan(2);
  await expect(page.locator(".price-table").first()).toContainText(original);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await expectAccessible(page);
});

test("a refused or repeated bid cannot become a dealer lead or a clarification about the wrong price", async ({ page }) => {
  await start(page);
  const vehicle = "2027 Mazda CX-5 Select AWD";
  await add(page, "West Mazda", vehicle, "QT-17");
  await paste(page, zipSheet.replace("Total", "Out the door"));
  await review(page);
  const focus = page.locator(".mail-focus");
  const summary = page.locator(".mail-comparison");
  for (const [dealer, stock, line] of [
    ["East Mazda", "BB210", "I talked to my manager about $29,900 out the door on BB210 and we can’t get there."],
    ["South Mazda", "BB211", "I am asking the desk about $29,900 out the door on BB211."],
    ["North Mazda", "BB212", "Yes, we can do $29,900 out the door on BB212."],
  ]) {
    await add(page, dealer, vehicle, stock);
    await click(page, "Review request");
    await message(page).fill("Hello, another dealer quoted me $29,900 out the door on the same car. Can you beat it on stock " + stock + "? Thank you!");
    await click(page, "I sent it myself");
    await dialog(page).getByRole("checkbox").first().check();
    await click(page, "Record sent");
    await expect(dialog(page)).toHaveCount(0);
    await paste(page, line);
    await page.reload();
    await open(page, dealer).click();
    await expect(summary).toContainText("$30,500");
    await expect(summary).not.toContainText("$29,900");
    if (dealer === "North Mazda") {
      await expect(focus).toContainText("$600 below West Mazda");
      await expect(focus).toContainText("out of the ranking");
      await expect(focus.getByRole("button", { name: "Review price" })).toHaveCount(0);
      await click(page, "Review follow-up");
      expect(await message(page).inputValue()).not.toMatch(/West Mazda|30,500|600/);
      break;
    }
    await expect(focus).toContainText("Check what was offered");
    if (dealer === "East Mazda") await expect(focus).toContainText("we can’t get there");
    else await expect(focus).toContainText("also appears in your message");
    await expect(focus.locator(".mail-amount, .mail-difference")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Review follow-up|Review price/ })).toHaveCount(0);
    await click(page, "View brief");
    const entry = dialog(page).getByRole("button", { name: new RegExp(dealer) });
    await expect(entry).toContainText("Check what was offered");
    await expect(entry).not.toContainText(/29,900|600|lower/i);
    await click(page, "Back to inbox");
  }
});

test("a lower price that depends on approval cannot take first place", async ({ page }) => {
  await start(page);
  await add(page, "East Mazda", "2027 Mazda CX-5", "QT-22");
  await paste(page, reviewable.replace("QT-17", "QT-22").replace("28,320","28,820").replace("30,500","31,000"));
  await review(page);
  await add(page, "West Mazda", "2027 Mazda CX-5", "QT-17");
  const condition = "Our price depends on manager approval.";
  await paste(page, reviewable + "\n" + condition);
  const board = page.locator(".mail-comparison");
  const card = page.locator(".mail-focus");
  await expect(card.locator("blockquote:visible").filter({ hasText: condition })).toHaveCount(1);
  await expect(card).not.toContainText("declined price");
  await expect(card.getByRole("button", { name: "Review price" })).toHaveCount(0);
  await expect(board).toContainText("East Mazda");
  await expect(board).not.toContainText("West Mazda");
  await page.reload();
  await expect(board).toContainText("$31,000");
  await expect(board).not.toContainText("$30,500");
  await paste(page, reviewable + "\nMy manager already signed off on this price.");
  await page.getByText("Check 2 replies", { exact: true }).click();
  await card.getByRole("checkbox", { name: /I checked both replies/ }).check();
  await click(page, "Use latest reply");
  await expect(board).not.toContainText("$30,500");
  await review(page);
  await page.reload();
  await expect(board).toContainText("West Mazda");
  await expect(board).toContainText("$30,500");
});

test("an earlier price in a single reply needs the dealer's own current offer", async ({ page }) => {
  await twoReviewedOffers(page);
  const current = [
    "Stock QT-17. Registration ZIP 85004.", "Selling price $29,000", "Doc fee $350",
    "Sales tax $1,875", "Title and registration $175", "Out the door $31,400",
    "No required add-ons. No financing or trade-in required.",
  ].join("\n");
  const earlier = "Last week’s selling price $29,000";
  await paste(page, current.replace("Selling price $29,000", earlier));
  const focus = page.locator(".mail-focus");
  const board = page.locator(".mail-comparison");
  await expect(focus.getByRole("heading", { name: "Request a current quote" })).toBeVisible();
  await expect(focus.locator("blockquote:visible").filter({ hasText: earlier })).toHaveCount(1);
  await expect(board).toContainText("$32,400");
  await expect(board).not.toContainText(/31,400|33,400|1,000/);
  await expect(focus.getByRole("button", { name: /Correct figures|Review price/ })).toHaveCount(0);
  await click(page, "Review follow-up");
  const draft = await message(page).inputValue();
  expect(draft).toContain("QT-17");
  expect(draft).toContain("85004");
  expect(draft).toMatch(/current.*selling price.*cash out-the-door total/i);
  expect(draft).not.toMatch(/earlier replies|31,400|29,000|West Motors/);
  await expect(message(page)).toBeVisible();
  expect(await message(page).evaluate((field) => field.scrollHeight <= field.clientHeight + 1)).toBe(true);
  await click(page, "Close");
  await page.reload();
  await expect(board).toContainText("$32,400");
  await expect(focus).toContainText(earlier);
  await paste(page, "Here is today's current offer.\n" + current);
  await expect(focus.getByRole("heading", { name: "Check earlier replies" })).toBeVisible();
  await expect(board).not.toContainText("$31,400");
  await checkPair(page);
  await expect(board).not.toContainText("$31,400");
  await click(page, "Review price");
  await expect(dialog(page)).toContainText(earlier);
  await expect(dialog(page)).toContainText("Here is today's current offer.");
  const approval = dialog(page).getByRole("checkbox");
  await expect(approval).not.toBeChecked();
  await approval.check();
  await click(page, "Add to Compare");
  await expect(board).toContainText("$31,400");
  await expect(board).toContainText("$1,000");
  await page.reload();
  await expect(board).toContainText("$31,400");
  await expect(board).not.toContainText("$33,400");
});

test("the approval shows the answers and a late exception before duplicate price headings", async ({ page }) => {
  await start(page);
  await add(page, "West Mazda", "2027 Mazda CX-5", "QT-17");
  const sentence = "The ski rack stays with the owner.";
  const text = [
    "Hi Morgan,", "Thank you for choosing West Mazda!", "*VEHICLE*", priceHeadings, sentence,
  ].join("\n");
  await paste(page, text);
  const terms = dialog(page).getByRole("region", { name: "Check the dealer’s terms" });
  const visible = terms.locator("blockquote:visible");
  await click(page, "Review price");
  await expect(visible.filter({ hasText: "No dealer financing or trade-in required." })).toHaveCount(1);
  await expect(visible.filter({ hasText: "No required add-ons." })).toHaveCount(1);
  await expect(visible.filter({ hasText: /PRICE VALID THROUGH.*January 8, 2097/s })).toHaveCount(1);
  await expect(visible.filter({ hasText: sentence })).toHaveCount(1);
  await expect(visible.filter({ hasText: "PRICE DETAILS" })).toHaveCount(0);
  await expect(dialog(page).getByRole("checkbox")).not.toBeChecked();
  await expectAccessible(page);
  await terms.locator("summary").click();
  await expect(visible.filter({ hasText: "PRICE DETAILS" })).toHaveCount(1);
  await expect(dialog(page).getByRole("checkbox")).not.toBeChecked();
  await click(page, "Close");
  await review(page);
  await paste(page, text + "\nLet me know.");
  await click(page, "Review before setting aside");
  await expect(visible.filter({ hasText: sentence })).toHaveCount(1);
  await expect(visible.filter({ hasText: "No dealer financing or trade-in required." })).toHaveCount(1);
  await expect(dialog(page).getByRole("checkbox")).not.toBeChecked();
  await expect(dialog(page).getByRole("button", { name: "No change to the offer" })).toBeDisabled();
});
