import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./inspection";
import { add, click, dialog, message, open, paste, review, start } from "./shoppingInbox";

const phone = "Happy to help with QT-17. What is the best phone number to reach you?";
const quote = [
  "2027 Mazda CX-5. Stock QT-17. Registration ZIP 85004.", "Selling price $28,320", "Doc fee $225",
  "Sales tax $1,770", "Title and registration $185", "Out the door $30,500",
  "No required add-ons. No financing or trade-in required. Valid through January 8, 2097.",
].join("\n");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function record(page: Page) {
  const body = await message(page).inputValue();
  await click(page, "I sent it myself");
  await expect(dialog(page)).toContainText("west@dealer.example");
  await expect(dialog(page)).toContainText(body);
  await expect(button(page, "Record sent")).toBeDisabled();
  await dialog(page).getByRole("checkbox").check();
  await click(page, "Record sent");
  await expect(dialog(page)).toHaveCount(0);
}

async function receive(page: Page, body: string) {
  await start(page);
  await add(page, "West", "2027 Mazda CX-5", "QT-17", "west@dealer.example");
  await click(page, "Review request");
  await record(page);
  await paste(page, body);
}

test("a matching quote can have a different ZIP in the seller's full address", async ({ page }) => {
  await receive(page, quote + "\nWest | 1200 W Example Ave | Tempe AZ | ZIP: 85281");
  await expect(button(page, "Review price")).toBeVisible();
  await expect(page.locator(".mail-focus")).not.toContainText("Different ZIP");
});

const cases = [
  ["phone", phone, "Insert a polite decline", /email/i],
  ["documents", "Happy to help with QT-17. I need a copy of your driver’s license and your street address before I can send numbers.",
    "Insert a polite decline", /private|documents/i],
  ["visit", "I can do QT-17 at $30,500 out the door if you come in today. A $500 deposit will hold it.",
    "Insert a polite decline", /deposit/i],
  ["credit", "I can get you a great price on QT-17. Please fill out our credit application first.",
    "Insert a polite decline", /credit/i],
  ["deposit", quote + "\nWe require a $500 refundable deposit to hold the car.", "Insert a polite decline", /deposit/i],
  ["substitute", "QT-17 is a demo. I have stock QT-18 in the same trim for $29,900 out the door.",
    "Insert a stock question", /availab/i],
  ["price area", quote.replace("Out the door $30,500", "Cash OTD for 12207 is $30,500"),
    "Insert a ZIP question", /85004.*tax|tax.*85004/i],
  ["tax ZIP", quote.replace("Sales tax $1,770", "Sales tax $1,770 (your rate in 85201)"),
    "Insert a ZIP question", /85004.*tax|tax.*85004/i],
  ["ZIP", quote.replace("85004", "85201"), "Insert a ZIP question", /85004.*tax|tax.*85004/i],
] as const;

for (const [name, incoming, insert, scope] of cases) test("answer once while the price stays on hold · " + name, async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (/shopping\/(prepare|approve)|\/openai\//.test(request.url())) requests.push(request.url());
  });
  await receive(page, incoming);
  const focus = page.locator(".mail-focus");
  const board = page.locator(".mail-comparison");
  await expect(focus).toContainText("Write to dealer");
  if (name === "phone") await expect(focus.getByRole("blockquote")).toHaveText(phone);
  await expect(button(page, "Review price")).toHaveCount(0);
  await expect(button(page, "Review follow-up")).toHaveCount(0);
  await click(page, "Write to dealer");
  const form = dialog(page);
  await expect(form).toContainText("west@dealer.example");
  await expect(form.getByLabel("Subject", { exact: true })).toHaveValue("Re: Written cash price · QT-17");
  await expect(message(page)).toBeEmpty();
  await expect(button(page, "I sent it myself")).toBeDisabled();
  await expect(button(page, "Save draft")).toBeDisabled();
  await expect(button(page, "Download draft")).toBeDisabled();
  if (name === "phone") await expectAccessible(page);
  await click(page, insert);
  const body = await message(page).inputValue();
  expect(body).toContain("QT-17");
  expect(body).toMatch(scope);
  expect(body).not.toMatch(/85201|QT-18|\$|@|30,500|29,900|driver’s license|street address|I accept|I agree/i);
  await message(page).fill(body + "\nPlease answer in writing.");
  await expect(button(page, insert)).toHaveCount(0);
  await click(page, "Save draft");
  await expect(form).toHaveCount(0);
  await page.reload();
  await click(page, "Review saved draft");
  await expect(message(page)).toHaveValue(body + "\nPlease answer in writing.");
  await record(page);
  await expect(page.locator(".mail-foot")).toContainText("2 of 3");
  await expect(open(page, "West")).toContainText("Waiting for reply");
  await expect(focus.getByRole("heading", { name: "Waiting for a reply" })).toBeVisible();
  await expect(focus).not.toContainText("Your decision is needed");
  await expect(page.locator(".mail-history")).toContainText("Answered");
  await expect(board).not.toContainText(/30,500|29,900/);
  await expect(page.getByRole("button", { name: /Write to dealer|Review follow-up|Review saved draft|Review request/ })).toHaveCount(0);
  expect(requests).toEqual([]);
});

test("a price-ready reply can be questioned before the buyer approves any figures", async ({ page }) => {
  await receive(page, quote);
  await expect(button(page, "Review price")).toBeVisible();
  await click(page, "Write to dealer");
  await expect(message(page)).toBeEmpty();
  await message(page).fill("Call me on 602-555-0123");
  await expect(button(page, "Set aside")).toBeDisabled();
  await expect(button(page, "Save draft")).toBeDisabled();
  await message(page).fill("What does your document fee cover on QT-17?");
  await record(page);
  await expect(page.locator(".mail-comparison")).not.toContainText("$30,500");
  await expect(button(page, "Write to dealer")).toHaveCount(0);
  await expect(button(page, "Review price")).toBeVisible();
});

test("setting a request aside keeps one opportunity to respond, even after reopening", async ({ page }) => {
  await receive(page, phone);
  await click(page, "Review before setting aside");
  await click(page, "Set reply aside");
  await expect(open(page, "West")).toContainText("Reply set aside");
  await page.reload();
  await expect(page.locator(".mail-focus")).not.toContainText("Waiting for the dealer");
  await click(page, "Write to dealer");
  await click(page, "Insert a polite decline");
  await record(page);
  await expect(open(page, "West")).toContainText("Waiting for reply");
  await click(page, "Review the last reply again");
  await expect(page.locator(".mail-focus")).toContainText("Waiting for a reply");
  await expect(page.locator(".mail-focus")).not.toContainText("Your decision is needed");
  await expect(button(page, "Write to dealer")).toHaveCount(0);
  await paste(page, quote.replace("85004", "85201"));
  await click(page, "Write to dealer");
  await click(page, "Insert a ZIP question");
  await record(page);
  await paste(page, phone);
  await expect(page.locator(".mail-foot")).toContainText("3 of 3");
  await expect(page.locator(".mail-thread")).toContainText("limit of three messages");
  await expect(button(page, "Write to dealer")).toHaveCount(0);
});


test("sensitive text never becomes a draft or leaves the browser", async ({ page }) => {
  const leaked: string[] = [];
  const number = "602-555-0123";
  page.on("request", (request) => {
    if (request.url().includes(number) || request.postData()?.includes(number)) leaked.push(request.method());
  });
  await receive(page, phone);
  await click(page, "Write to dealer");
  await message(page).fill("Call me at " + number + ".");
  const form = dialog(page);
  await expect(form.getByRole("alert")).toContainText("Remove personal details");
  await expect(button(page, "Save draft")).toBeDisabled();
  await expect(button(page, "I sent it myself")).toBeDisabled();
  await expect(button(page, "Download draft")).toBeDisabled();
  await expect(button(page, "Copy message")).toHaveCount(0);
  await expect(button(page, "Set aside")).toBeDisabled();
  await message(page).clear();
  await click(page, "Set aside");
  await expect(form).toHaveCount(0);
  await page.reload();
  await expect(button(page, "Write to dealer")).toHaveCount(0);
  await click(page, "Reopen draft");
  await click(page, "Write to dealer");
  await expect(message(page)).toBeEmpty();
  await expect(form).not.toContainText(number);
  expect(leaked).toEqual([]);
});

test("a high-risk instruction cannot be answered by setting the message aside", async ({ page }) => {
  await receive(page, "For stock QT-17, please send your SSN and a deposit via wire transfer.");
  const box = page.locator(".mail-thread");
  await expect(box).toContainText("Your decision is needed");
  await expect(box).toContainText("Check this request with the dealer independently");
  const write = box.getByRole("button", { name: /Write to dealer|Review follow-up|Review saved draft|Review request/ });
  await expect(write).toHaveCount(0);
  await click(page, "Review before setting aside");
  await click(page, "Set reply aside");
  await expect(open(page, "West")).toContainText("Reply set aside");
  await expect(write).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".mail-thread")).toContainText("Check this request with the dealer independently");
  await expect(write).toHaveCount(0);
});

test("a buyer reply stays out of draft review and yields to later dealer instructions", async ({ page }) => {
  await receive(page, phone);
  await click(page, "Write to dealer");
  await message(page).fill("Please keep this by email.");
  await click(page, "Save draft");
  await expect(dialog(page)).toHaveCount(0);
  await add(page, "East", "2027 Mazda CX-5", "QT-22", "east@dealer.example");
  await expect(page.getByRole("button", { name: /Review \d+ drafts/ })).toHaveCount(0);
  await expect(page.locator(".mail-counts")).toContainText("1 draft ready");
  await open(page, "West").click();
  await expect(button(page, "Review saved draft")).toBeVisible();
  await paste(page, "Please stop emailing me.");
  await expect(open(page, "West")).toContainText("Contact stopped");
  await expect(page.getByRole("button", { name: /Write to dealer|Review follow-up|Review saved draft|Review request/ })).toHaveCount(0);
  await page.reload();
  await open(page, "West").click();
  await expect(page.locator(".mail-thread")).not.toContainText("Please keep this by email.");
  await expect(button(page, "Write to dealer")).toHaveCount(0);
});

for (const courtesy of [
  "Call or text my cell 602-555-0143 with any questions.",
  "I can confirm the price includes tax, title and license.",
  "We do not require any deposit.",
  "Click here to unsubscribe.",
  "We don’t need a credit check.",
]) test("a courtesy line leaves an itemized price reviewable · " + courtesy, async ({ page }) => {
  await receive(page, quote + "\n" + courtesy);
  const focus = page.locator(".mail-focus");
  await expect(focus).toContainText("Written cash total");
  await expect(focus).toContainText("$30,500");
  await review(page);
  await expect(page.locator(".mail-comparison")).toContainText("$30,500");
});

for (const [request, warning] of [
  ["If you would like to go ahead, please reply with the full name that should be on the title and I will get the paperwork ready.", "personal details"],
  ["Send your pay stubs to hold it.", "personal details"],
  ["We do not require a deposit\nunless you want to reserve it.", "payment"],
  ["We need to pull your credit.", "credit"],
] as const) test("stop a new quote for a real decision · " + request.slice(0, 36), async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (r) => {
    if (/shopping\/(prepare|approve)|\/openai\//.test(r.url()) || /"provider":"openai"/.test(r.postData() ?? "")) requests.push(r.url());
  });
  await receive(page, quote);
  await review(page);
  const board = page.locator(".mail-comparison");
  await expect(board).toContainText("$30,500");
  const updated = quote.replace("28,320", "27,720").replace("30,500", "29,900");
  await paste(page, [updated, "Call or text my cell 602-555-0143 with any questions.", request].join("\n"));
  const focus = page.locator(".mail-focus");
  for (const restored of [false, true]) {
    if (restored) await page.reload();
    await expect(focus).toContainText("Your decision is needed");
    await expect(focus).toContainText(warning);
    await expect(board).not.toContainText(/\$30,500|\$29,900/);
    await expect(page.getByRole("button", { name: /Review price|Review follow-up|Review saved draft|Ask AI/ })).toHaveCount(0);
  }
  await click(page, "Write to dealer");
  await expect(message(page)).toBeEmpty();
  await click(page, "Insert a polite decline");
  const body = await message(page).inputValue();
  expect(body).toMatch(/keep this by email/);
  if (warning === "personal details") expect(body).toContain("personal details private");
  expect(body).not.toMatch(/\$|pay stub|full name|602|title/i);
  expect(requests).toEqual([]);
});

test("a mistaken ZIP is visible before keeping the old price and stays out of the dealer question", async ({ page }) => {
  await receive(page, quote);
  await review(page);
  const area = page.getByRole("group", { name: "ZIP comparison" });
  const card = page.locator(".mail-focus");
  const board = page.locator(".mail-comparison");
  await expect(area).toHaveCount(0);
  await paste(page, quote.replace(" Registration ZIP 85004.", "")
    .replace("Out the door $30,500", "$30,500 O.T.D. for 85040"));
  await expect(card).toContainText("Different ZIP code");
  await expect(card.getByRole("group", { name: "ZIP comparison" })).toBeVisible();
  await expect(area.getByRole("definition")).toHaveText(["85004", "85040"]);
  await expect(area.locator("mark")).toHaveCount(4);
  await expect(board).not.toContainText(/85040|30,500/);
  await expectAccessible(page);
  await click(page, "Review before setting aside");
  const warning = dialog(page).getByRole("group", { name: "ZIP comparison" });
  await expect(warning.getByRole("definition")).toHaveText(["85004", "85040"]);
  await expect(button(page, "No change to the offer")).toBeDisabled();
  await click(page, "Back");
  await click(page, "Write to dealer");
  await expect(message(page)).toBeEmpty();
  await click(page, "Insert a ZIP question");
  await expect(message(page)).toHaveValue(/85004/);
  await expect(message(page)).not.toHaveValue(/85040|30,500/);
  await click(page, "Save draft");
  await page.reload();
  await expect(area.getByRole("definition")).toHaveText(["85004", "85040"]);
  await expect(board).not.toContainText(/85040|30,500/);
});
