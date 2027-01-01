import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "../e2e/inspection";

const key = "fictional-inbox-for-the-local-browser-test-only";
const owner = "driver@shopping.example";
const button = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
const dialog = (p: Page) => p.getByRole("dialog");
const thread = (p: Page, name: string) => p.getByRole("button", { name: new RegExp("^Open " + name) });

async function add(page: Page, dealer: string, stock: string, address = dealer.toLowerCase() + "@dealer.example") {
  await button(page, "Add dealer").click();
  await dialog(page).getByLabel("Dealer name", { exact: true }).fill(dealer);
  await dialog(page).getByLabel("Vehicle", { exact: true }).fill("2027 Alder Cove");
  await dialog(page).getByLabel("Stock number or VIN", { exact: true }).fill(stock);
  await dialog(page).getByLabel("Dealer email", { exact: true }).fill(address);
  await button(page, "Save contact").click();
  await expect(thread(page, dealer)).toHaveAttribute("aria-pressed", "true");
}

async function unlock(page: Page) {
  await button(page, "Unlock inbox").first().click();
  await dialog(page).getByLabel("Private inbox key").fill(key);
  await dialog(page).getByRole("button", { name: "Unlock inbox" }).click();
  await expect(dialog(page)).toHaveCount(0);
}

async function prepare(page: Page, follow = false) {
  await button(page, follow ? "Review follow-up" : "Review request").click();
  const body = await dialog(page).getByRole("textbox", { name: "Message", exact: true }).inputValue();
  await button(page, "Check before sending").click();
  await expect(dialog(page)).toContainText(body);
  await expect(button(page, "Approve and send")).toBeDisabled();
  await dialog(page).getByRole("checkbox").check();
}

test("the buyer can approve a message, check IMAP, recover a closed tab and resolve uncertain SMTP", async ({ page, context }) => {
  const requests: string[] = [];
  const offsite: string[] = [];
  let reopened = 0;
  context.on("request", (request) => {
    if (request.url().includes("/api/shopping/approve")) requests.push(request.method());
    if (request.url().endsWith("/shopping/reopen")) reopened++;
    if (request.postData()?.includes("602-555-0123")) offsite.push("unsent phone number");
    if (request.postData()?.includes("private-buyer-worksheet")) offsite.push("private filename");
    if (request.url().includes(key) || request.postData()?.includes(key) ||
      /^https?:/.test(request.url()) && !request.url().startsWith("http://127.0.0.1:5182/")) offsite.push("unexpected request");
  });
  await page.goto("/inbox");
  await page.getByLabel("Purchase name", { exact: true }).fill("Phoenix");
  await page.getByLabel("Shopping email", { exact: true }).fill(owner);
  await page.getByLabel("Registration ZIP", { exact: true }).fill("85004");
  await button(page, "Start shopping inbox").click();
  await add(page, "West", "CC445", "typo@dealer.example");
  await button(page, "Connect mailbox").click();
  await dialog(page).getByLabel("Private inbox key").fill("wrong-key");
  await dialog(page).getByRole("checkbox").check();
  await dialog(page).getByLabel("Private inbox key").fill(key);
  await button(page, "Pair mailbox").click();
  await button(page, "Check mail").click();
  await expect(page.getByText("No new mail. Only the Inbox was checked. Look in spam and other folders for missing replies.", { exact: true })).toBeVisible();
  await expect(button(page, "Edit shopping email")).toHaveCount(0);
  const edit = async (newAddress: string) => {
    await button(page, "Edit dealer email").click();
    await dialog(page).getByLabel("New email address").fill(newAddress);
    await dialog(page).getByRole("checkbox").check();
    await button(page, "Save address").click();
  };
  await edit("west@dealer.example");
  await expect(page.locator(".mail-party")).toContainText("west@dealer.example");
  await prepare(page);
  await button(page, "Close").click();
  await edit("alternate@dealer.example");
  await expect(dialog(page)).toContainText("The server has locked this contact");
  await button(page, "Cancel").click();
  await prepare(page);
  await expect(dialog(page)).toContainText("west@dealer.example");
  expect(requests).toEqual([]);
  // Editing a reviewed preview must not carry the confirmation forward.
  await button(page, "Edit").click();
  await dialog(page).getByRole("textbox", { name: "Message", exact: true }).fill("Please confirm stock CC445 in writing.");
  await button(page, "Check before sending").click();
  await expect(button(page, "Approve and send")).toBeDisabled();
  await dialog(page).getByRole("checkbox").check();
  await button(page, "Approve and send").click();
  await expect(thread(page, "West")).toContainText("Waiting for reply");
  await button(page, "Check mail").click();
  await expect(page.getByText("This price has conditions", { exact: true })).toBeVisible();
  await expectAccessible(page);
  await prepare(page, true);
  await button(page, "Approve and send").click();
  await expect(thread(page, "West")).toContainText("Waiting for reply");
  await button(page, "Check mail").click();
  await button(page, "Review price").click();
  await expect(dialog(page)).toContainText("$30,500");
  await dialog(page).getByRole("checkbox").check();
  await button(page, "Add to Compare").click();
  await expect(thread(page, "West")).toContainText("Price saved");
  expect(requests).toEqual(["POST", "POST"]);
  await page.reload();
  await expect(page.locator("main")).toContainText("Mailbox locked");
  await expect(button(page, "Approve and send")).toHaveCount(0);
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(key);
  await unlock(page);
  await add(page, "River", "RV820");
  await prepare(page);

  // Lose only the browser response, after the server has recorded acceptance.
  const url = page.url();
  const lost = new Promise<void>((resolve) => {
    void page.route("**/shopping/approve", async (route) => {
      await route.fetch();
      resolve();
      await route.abort().catch(() => {});
    });
  });
  await button(page, "Approve and send").click();
  await lost;
  await page.close();
  const phone = await context.newPage();
  await phone.setViewportSize({ width: 390, height: 844 });
  await phone.goto(url);
  await expect(phone.locator("main")).toContainText("This message may already be out");
  await unlock(phone);
  await button(phone, "Refresh status").click();
  await expect(thread(phone, "River")).toContainText("Waiting for reply");
  await button(phone, "Check mail").click();
  // River quotes a question that isn't a copy of the recorded request.
  // Keep both parts visible and hold this seller alone. Storm below is
  // the ordinary receipt control, with no unverified history.
  await expect(thread(phone, "River")).toContainText("Check quoted text");
  await expect(phone.locator(".mail-focus")).toContainText("Check the quoted text");
  await expect(phone.locator(".mail-focus")).toContainText("Is it available?");
  await expect(button(phone, "Check only the top reply")).toHaveCount(0);
  await expect(button(phone, "Review price")).toHaveCount(0);
  await expect(phone.locator("main")).toContainText("Accepted message 3");
  await expect(phone.locator("main")).toContainText("Sent from my phone 👨\u200d🔧");
  await expect(thread(phone, "West")).toContainText("Price saved");
  await expect(phone.locator(".mail-comparison")).toContainText("$30,500");
  await add(phone, "Storm", "ST803");
  await prepare(phone);
  await button(phone, "Approve and send").click();
  await expect(phone.locator("main")).toContainText("This message may already be out");
  await expect(button(phone, "Review request")).toHaveCount(0);
  await phone.getByText("I checked with the provider", { exact: true }).click();
  await button(phone, "It went out").click();
  await button(phone, "Confirm it went out").click();
  await expect(thread(phone, "Storm")).toContainText("Waiting for reply");
  expect(requests).toHaveLength(4);

  // Storm's reply is already in IMAP. A different dealer's preview was
  // prepared using the prior cursor. Its approval must never reach SMTP.
  await add(phone, "Bay", "BB210");
  await prepare(phone);
  await button(phone, "Approve and send").click();
  await expect(phone.locator("main")).toContainText("cancelled the last approval before submission");
  await expect(button(phone, "Review request")).toHaveCount(0);
  await expect(phone.locator(".mail-comparison")).not.toContainText("$30,500");
  await expect(thread(phone, "West")).toContainText("Check remaining mail");
  await button(phone, "Check next batch").click();
  await expect(phone.locator(".mail-comparison")).toContainText("$30,500");
  await expect(thread(phone, "Storm")).toContainText("Review reply");
  await expect(button(phone, "Review request")).toBeVisible();
  await expect(phone.locator("main")).not.toContainText("This message may already be out");
  await thread(phone, "Storm").click();
  await expect(phone.locator("main")).toContainText("Accepted message 4");
  await expect(phone.locator("main")).not.toContainText("Accepted message 5");
  await expect(phone.getByRole("heading", { name: "This looks like an update" })).toBeVisible();
  await expect(button(phone, "Review follow-up")).toHaveCount(0);
  expect(requests).toHaveLength(5);

  // Approve only Bay in a two-draft review. Opening the next preview must
  // never carry the previous recipient, confirmation or approved message.
  await add(phone, "Birch", "BR781");
  await button(phone, "Review 2 drafts").click();
  await expect(dialog(phone)).toContainText("1 of 2");
  await expect(dialog(phone)).toContainText("bay@dealer.example");
  await button(phone, "Check before sending").click();
  await dialog(phone).getByRole("checkbox").check();
  await button(phone, "Approve and send").click();
  await expect(dialog(phone)).toContainText("2 of 2");
  await expect(dialog(phone)).toContainText("birch@dealer.example");
  await expect(dialog(phone)).not.toContainText("bay@dealer.example");
  await button(phone, "Check before sending").click();
  await expect(dialog(phone).getByRole("checkbox")).not.toBeChecked();
  await expect(button(phone, "Approve and send")).toBeDisabled();
  await button(phone, "Close").click();
  const positions: number[] = [];
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => { release = resolve; });
  const filter = "**/api/shopping/check";
  await phone.route(filter, async (route) => {
    positions.push(route.request().postDataJSON().cursor.uid);
    const response = await route.fetch();
    if (positions.length === 1) await blocked;
    await route.fulfill({ response });
  });
  await button(phone, "Check mail").click();
  try {
    await expect(phone.locator(".mail-comparison")).not.toContainText("$30,500");
    await button(phone, "Stop after this batch").click({ timeout: 4000 });
  } finally { release(); }
  await expect(button(phone, "Check next batch")).toBeEnabled();
  await expect(phone.getByRole("status").filter({ hasText: "12 duplicates skipped" })).toBeVisible();
  expect(positions).toEqual([4]);
  await phone.reload();
  await expect(phone.locator(".mail-comparison")).not.toContainText("$30,500");
  await unlock(phone);
  await button(phone, "Check next batch").click();
  await expect(button(phone, "Review held mail")).toBeEnabled();
  await expect(phone.getByRole("status").filter({ hasText: "1 held for review · 12 duplicates skipped" })).toBeVisible();
  expect(positions).toEqual([4, 16, 28]);
  await phone.unroute(filter);
  await expect(phone.locator(".mail-comparison")).not.toContainText("$30,500");
  await expect(button(phone, "Review request")).toHaveCount(0);
  await phone.reload();
  await button(phone, "Review held mail").click();
  await expect(dialog(phone)).toContainText("bay@dealer.example");
  await expect(dialog(phone)).toContainText("BB210");
  await expect(dialog(phone)).toContainText("Unlock");
  await expect(dialog(phone)).not.toContainText("Accepted message 5");
  await expect(button(phone, "Read this email")).toHaveCount(0);
  await expect(button(phone, "Keep aside")).toBeDisabled();
  await dialog(phone).getByRole("button", { name: "Unlock to read" }).click();
  await dialog(phone).getByLabel("Private inbox key").fill(key);
  await dialog(phone).getByRole("button", { name: "Unlock inbox" }).click();
  await expect(dialog(phone)).toContainText("2.2 MB");
  await expectAccessible(phone);
  expect(reopened).toBe(0);
  await button(phone, "Read this email").click();
  await expect(dialog(phone)).toHaveCount(0);
  expect(reopened).toBe(1);
  await expect(thread(phone, "Bay")).toContainText("Check attachments");
  await expect(phone.locator(".mail-comparison")).toContainText("$30,500");
  await thread(phone, "Bay").click();
  await expect(phone.locator("main")).toContainText("Accepted message 5");
  await expect(thread(phone, "Birch")).toContainText("Draft ready");

  // After a day away the original file is gone from browser memory. Let
  // the buyer request exactly this email, then review the attached quote.
  await expect(button(phone, "Review attachments")).toBeVisible();
  await phone.reload();
  await thread(phone, "Bay").click();
  await button(phone, "Review attachments").click();
  const file = button(phone, "Read attachment 1 · TXT");
  const retrieve = button(phone, "Retrieve from mailbox");
  await expect(file).toHaveCount(0);
  await expect(retrieve).toHaveCount(0);
  await expect(dialog(phone)).toContainText("Unlock");
  await button(phone, "Back").click();
  await unlock(phone);
  await button(phone, "Review attachments").click();
  await expect(file).toHaveCount(0);
  expect(reopened).toBe(1);
  await retrieve.click();
  await expect(file).toBeVisible();
  await expect(dialog(phone).getByLabel("Attachment text")).toHaveValue("");
  await expect(dialog(phone)).not.toContainText("private-buyer-worksheet");
  await expect(dialog(phone)).toContainText("File 1 · Plain text");
  await button(phone, "Show file names").click();
  await expect(dialog(phone)).toContainText("private-buyer-worksheet.txt");
  await expect(dialog(phone).getByLabel("Attachment text")).toHaveValue("");
  await button(phone, "Hide file names").click();
  await expect(dialog(phone)).not.toContainText("private-buyer-worksheet");
  expect(reopened).toBe(2);
  await file.click();
  await expect(dialog(phone).getByLabel("Attachment text")).toHaveValue(/29,500/);
  await expect(button(phone, "Save checked text")).toBeDisabled();
  await dialog(phone).getByRole("checkbox", { name: /I checked every/ }).check();
  await button(phone, "Save checked text").click();
  await expect(phone.locator(".mail-comparison")).not.toContainText("$29,500");
  await button(phone, "Review price").click();
  await expect(dialog(phone)).toContainText("$29,500");
  await dialog(phone).getByRole("checkbox").check();
  await button(phone, "Add to Compare").click();
  await expect(thread(phone, "Bay")).toContainText("Price saved");
  await expect(phone.locator(".mail-comparison")).toContainText("$29,500");
  await expect(phone.locator(".mail-comparison")).toContainText("Lowest of 2 · Bay");
  // One received offer, one actual submission, and the earlier cancellation.
  await expect(phone.locator(".mail-event summary")).toHaveText([
    /Bay.*Previously reviewed/, /You.*Submitted to mail server/, /You.*Approval cancelled/,
  ]);
  await expectAccessible(phone);
  expect(reopened).toBe(2);
  expect(requests).toHaveLength(6);

  // A second answer may confirm an unchanged printed total, but doesn't
  // supply a single line item. The test server also verifies reply linkage.
  await thread(phone, "Birch").click();
  await prepare(phone);
  await button(phone, "Approve and send").click();
  await expect(thread(phone, "Birch")).toContainText("Waiting for reply");
  await button(phone, "Check mail").click();
  await expect(phone.locator(".mail-focus")).toContainText("Confirm the printed total");
  await prepare(phone, true);
  await expect(dialog(phone)).toContainText("Does the printed $29,300 include");
  await button(phone, "Approve and send").click();
  await expect(thread(phone, "Birch")).toContainText("Waiting for reply");
  await button(phone, "Check mail").click();
  await expect(phone.locator(".mail-focus")).toContainText("Check the dealer’s confirmation");
  await expect(phone.locator(".mail-comparison")).toContainText("$29,500");
  await button(phone, "Review price").click();
  await expect(dialog(phone)).toContainText("Yes, $29,300 is the cash out-the-door price");
  await expect(dialog(phone)).toContainText("Grand total $29,300.00");
  await expect(button(phone, "Add to Compare")).toBeDisabled();
  await dialog(phone).getByRole("checkbox", { name: /same worksheet/ }).check();
  await button(phone, "Add to Compare").click();
  await expect(phone.locator(".mail-comparison")).toContainText("$29,300");
  expect(requests).toHaveLength(8);

  // A narrow cash question can also resolve a dated worksheet. The dealer
  // repeats neither the price nor any figures from the original breakdown.
  await add(phone, "Cedar", "CX718");
  await prepare(phone);
  await button(phone, "Approve and send").click();
  await expect(thread(phone, "Cedar")).toContainText("Waiting for reply");
  await button(phone, "Check mail").click();
  await expect(phone.locator(".mail-focus")).toContainText("Confirm cash terms");
  await prepare(phone, true);
  await expect(dialog(phone)).toContainText("does your $29,100 out-the-door price through");
  await button(phone, "Approve and send").click();
  await expect(thread(phone, "Cedar")).toContainText("Waiting for reply");
  await button(phone, "Check mail").click();
  await expect(phone.locator(".mail-focus")).toContainText("Check the dealer’s confirmation");
  await expect(phone.locator(".mail-comparison")).toContainText("$29,300");
  await button(phone, "Review price").click();
  await expect(dialog(phone)).toContainText("No financing, trade or rebate required on CX718");
  await expect(dialog(phone)).toContainText("Selling price $26,900");
  await expect(button(phone, "Add to Compare")).toBeDisabled();
  await dialog(phone).getByRole("checkbox", { name: /same worksheet/ }).check();
  await button(phone, "Add to Compare").click();
  await expect(phone.locator(".mail-comparison")).toContainText("$29,100");
  // Setting the first reply aside doesn't answer the dealer's question.
  // Approve one new reply to that precise Message-ID, never a second one.
  await add(phone, "Pine", "PN662");
  await prepare(phone);
  await button(phone, "Approve and send").click();
  await expect(thread(phone, "Pine")).toContainText("Waiting for reply");
  await button(phone, "Check mail").click();
  await expect(phone.locator(".mail-focus")).toContainText("Your decision is needed");
  await button(phone, "Review before setting aside").click();
  await expect(dialog(phone)).toContainText("No price will be added to Compare");
  await button(phone, "Set reply aside").click();
  await expect(thread(phone, "Pine")).toContainText("Reply set aside");
  await button(phone, "Write to dealer").click();
  const response = dialog(phone).getByRole("textbox", { name: "Message", exact: true });
  await expect(response).toBeEmpty();
  await expect(button(phone, "Check before sending")).toBeDisabled();
  await response.fill("Please call me at 602-555-0123.");
  await expect(button(phone, "Check before sending")).toBeDisabled();
  await response.clear();
  await button(phone, "Insert a polite decline").click();
  const decline = await response.inputValue();
  await button(phone, "Check before sending").click();
  await expect(dialog(phone)).toContainText("pine@dealer.example");
  await expect(dialog(phone)).toContainText(decline);
  await expect(dialog(phone)).not.toContainText("602-555");
  await expect(button(phone, "Approve and send")).toBeDisabled();
  expect(requests).toHaveLength(11);
  await dialog(phone).getByRole("checkbox").check();
  await button(phone, "Approve and send").click();
  await expect(thread(phone, "Pine")).toContainText("Waiting for reply");
  await expect(button(phone, "Write to dealer")).toHaveCount(0);
  await button(phone, "Check mail").click();
  await expect(phone.locator(".mail-focus")).toContainText("Ready for your review");
  await expect(phone.locator(".mail-focus")).toContainText("$29,000");
  await expect(phone.locator(".mail-comparison")).toContainText("$29,100");
  await expect(phone.locator(".mail-comparison")).not.toContainText("$29,000");
  // The address remains pinned to its earlier submission. Closing a new
  // listing for West must close both IDs and leave the other dealers usable.
  await phone.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Overview" }).click();
  await phone.getByRole("button", { name: /^Review West/ }).click();
  await button(phone, "Remove offer").click();
  await expect(dialog(phone)).toContainText("review only");
  await dialog(phone).getByRole("button", { name: "Remove offer" }).click();
  await expect(dialog(phone)).toHaveCount(0);
  await phone.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Shopping inbox" }).click();
  await add(phone, "West", "CC446");
  await unlock(phone);
  await expect(thread(phone, "West")).toContainText("Review only");
  await expect(button(phone, "Review request")).toHaveCount(0);
  await button(phone, "Add reply").click();
  await dialog(phone).getByLabel("Dealer reply", { exact: true }).fill("Please stop emailing us.");
  const closed = phone.waitForResponse((response) => response.url().endsWith("/shopping/control"));
  await button(phone, "Save reply").click();
  const result = await closed;
  expect(result.ok()).toBe(true);
  expect((await result.json()).closed).toHaveLength(2);
  await expect(thread(phone, "West")).toContainText("Contact stopped");
  await phone.reload();
  await unlock(phone);
  await button(phone, "Check mail").click();
  await expect(button(phone, "Check mail")).toBeEnabled();
  await expect(thread(phone, "Birch")).toContainText("Price saved");
  await expect(thread(phone, "Cedar")).toContainText("Price saved");
  await expect(phone.locator(".mail-comparison")).toContainText("$29,100");
  await expect(thread(phone, "West")).toContainText("Contact stopped");
  await button(phone, "Pause outreach").click();
  await expect(button(phone, "Resume outreach")).toBeVisible();
  await button(phone, "End outreach").click();
  await button(phone, "End all outreach").click();
  await expect(phone.getByText("Outreach ended", { exact: true })).toBeVisible();
  expect(requests).toHaveLength(12);
  expect(offsite).toEqual([]);
});
