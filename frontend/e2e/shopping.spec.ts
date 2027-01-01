import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./inspection";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const dialog = (page: Page) => page.getByRole("dialog");

async function tryInbox(page: Page) {
  await page.goto("/inbox");
  await expect(page.getByRole("heading", { name: "Shopping inbox", exact: true })).toBeVisible();
  await button(page, "Try a shopping week").click();
  await expect(page).toHaveURL(/inbox\?plan=/);
}

async function simulate(page: Page, action = "Review request") {
  await button(page, action).click();
  await expect(dialog(page)).toContainText("Practice");
  await expect(dialog(page).getByRole("textbox", { name: "Message", exact: true })).not.toHaveValue(/30,000|30000|budget/);
  await button(page, "Simulate send").click();
  await expect(dialog(page)).toHaveCount(0);
}

async function acceptPrice(page: Page, checkFirstReply = false) {
  await button(page, "Review price").click();
  await expect(button(page, "Add to Compare")).toBeDisabled();
  if (checkFirstReply) {
    await expect(dialog(page)).toContainText(/No special eligibility required/i);
    await expect(dialog(page).getByRole("checkbox")).toHaveAccessibleName(/HW402.*JM3KFBCM9V0123456/);
  }
  await dialog(page).getByRole("checkbox").check();
  await button(page, "Add to Compare").click();
  await expect(dialog(page)).toHaveCount(0);
}

const dealer = (page: Page, name: string) => page.getByRole("button", { name: new RegExp("^Open " + name) });

test("requests, dealer conditions, human approval and a changed winner use the real comparison", async ({ page }) => {
  const disallowed: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/shopping/") && r.method() === "POST" || r.postData()?.includes('"mode":"openai"')) disallowed.push(r.url());
  });
  await tryInbox(page);
  await simulate(page);
  await expect(page.locator(".mail-focus")).toContainText("stock HW402 and VIN JM3KFBCM9V0123456");
  await acceptPrice(page, true);
  await dealer(page, "Lakeview Motors").click();
  await simulate(page);
  await expect(page.getByText("This price has conditions", { exact: true })).toBeVisible();
  await expect(page.locator("main")).toContainText("$1,360 below Hawthorn Mazda");
  await expect(dealer(page, "Lakeview Motors")).toContainText("Cash price needed");
  await expect(button(page, "Review price")).toHaveCount(0);
  await button(page, "Review follow-up").click();
  await expect(dialog(page).getByRole("textbox", { name: "Message", exact: true })).toHaveValue(/without dealer financing/);
  await button(page, "Simulate send").click();
  await acceptPrice(page);
  await dealer(page, "Eastline Auto").click();
  await simulate(page);
  await expect(page.getByText("This offer may be gone", { exact: true })).toBeVisible();
  await expect(button(page, "Review follow-up")).toHaveCount(0);
  await button(page, "Retire offer").click();
  await button(page, "Retire and stop").click();
  await expect(dealer(page, "Eastline Auto")).toContainText("Retired");
  await page.reload();
  await expect(dealer(page, "Eastline Auto")).toContainText("Retired");
  await dealer(page, "Hawthorn Mazda").click();
  await simulate(page, "Review final ask");
  await expect(page.getByText("$29,905", { exact: true }).first()).toBeVisible();
  await expect(page.locator("main")).toContainText("$595 lower than this dealer’s previous $30,500 cash quote.");
  await acceptPrice(page);
  await page.getByRole("link", { name: "Compare offers", exact: true }).click();
  await expect(page).toHaveURL(/\/compare\?plan=/);
  await expect(page.locator("main")).toContainText("$85");
  await expect(page.locator("main")).toContainText("$29,990");
  expect(disallowed).toEqual([]);
});

test("a purchase can start without a mailbox and use paste, file import, holds and unsent email handoff", async ({ page }) => {
  await page.goto("/inbox");
  await expect(page.locator("main")).toContainText("enter that mailbox’s address now");
  await page.getByLabel("Purchase name", { exact: true }).fill("Phoenix");
  await page.getByLabel("Shopping email", { exact: true }).fill("mycar@shop.example");
  await page.getByLabel("Registration ZIP", { exact: true }).fill("85004");
  await button(page, "Start shopping inbox").click();
  await button(page, "Add dealer").click();
  await dialog(page).getByLabel("Dealer name", { exact: true }).fill("Canyon Cars");
  await dialog(page).getByLabel("Vehicle", { exact: true }).fill("2027 Alder Cove");
  await dialog(page).getByLabel("Stock number or VIN", { exact: true }).fill("CC445");
  await dialog(page).getByLabel("Dealer email", { exact: true }).fill("west@dealer.example");
  await button(page, "Save contact").click();
  await button(page, "Review request").click();
  await dialog(page).getByRole("textbox", { name: "Message", exact: true }).fill("My edited message for CC445.");
  await button(page, "Save draft").click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(dealer(page, "Canyon Cars")).toContainText("Draft saved");
  await page.reload();
  await button(page, "Review request").click();
  await expect(dialog(page).getByRole("textbox", { name: "Message", exact: true })).toHaveValue("My edited message for CC445.");
  const download = page.waitForEvent("download");
  await button(page, "Download draft").click();
  expect((await download).suggestedFilename()).toMatch(/\.eml$/);
  await expect(dialog(page)).toContainText(/unsent/i);
  await button(page, "Close").click();
  await expect(button(page, "Review request")).toBeVisible();
  await button(page, "Add reply").click();
  await dialog(page).getByRole("textbox", { name: "Dealer reply", exact: true }).fill(
    "Stock CC445, ZIP 85004.\nSelling price $28,320\nDoc fee $225\nSales tax $1,770\nTitle and registration $185\n" +
    "Out the door $30,500\nNo required add-ons. No dealer financing or trade-in required. Valid through January 5, 2099.");
  await button(page, "Save reply").click();
  await acceptPrice(page);
  await button(page, "Add reply").click();
  const incoming = "From: west@dealer.example\r\nTo: mycar@shop.example\r\nMessage-ID: <one@dealer.example>\r\n" +
    "Reply-To: stranger@dealer.example\r\nSubject: Price change\r\n\r\nStock CC445 sold.";
  await dialog(page).locator("input[type=file]").setInputFiles({ name: "saved.eml", mimeType: "message/rfc822", buffer: Buffer.from(incoming) });
  await expect(button(page, "Review held mail")).toBeVisible();
  await page.reload();
  await button(page, "Review held mail").click();
  await expect(dialog(page)).toContainText("stranger@dealer.example");
  await button(page, "Keep aside").click();
  await expect(button(page, "Review held mail")).toHaveCount(0);
  await button(page, "Pause outreach").click();
  await expect(button(page, "Resume outreach")).toBeVisible();
  await page.reload();
  await expect(button(page, "Resume outreach")).toBeVisible();
  await button(page, "Resume outreach").click();
  await button(page, "Stop seller").click();
  await expect(dialog(page)).toContainText("permanently");
  await expect(dialog(page)).toContainText("Pause outreach");
  await button(page, "Cancel").click();
  await expect(button(page, "Stop seller")).toBeVisible();
  await button(page, "End outreach").click();
  await button(page, "End all outreach").click();
  await expect(button(page, "Resume outreach")).toHaveCount(0);
  await expect(page.locator("main")).toContainText("Outreach ended");
});

test("several drafts can be reviewed together without approving another seller or sharing prices", async ({ page }) => {
  const actions: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/shopping/") && r.method() === "POST") actions.push(r.url());
  });
  await tryInbox(page);
  await button(page, "Review 3 drafts").click();
  await expect(dialog(page)).toContainText("1 of 3");
  await expect(dialog(page)).toContainText("sales@hawthorn.example");
  await expect(dialog(page)).not.toContainText("sales@lakeview.example");
  await button(page, "Simulate send").click();
  await expect(dialog(page)).toContainText("2 of 3");
  await expect(dialog(page)).toContainText("sales@lakeview.example");
  await expect(dialog(page).getByRole("textbox", { name: "Message", exact: true })).not.toHaveValue(/HW402|30,500/);
  await button(page, "Set aside").click();
  await expect(dialog(page)).toContainText("3 of 3");
  await expect(dialog(page)).toContainText("sales@eastline.example");
  await button(page, "Save draft").click();
  await expect(dialog(page)).toHaveCount(0);
  await page.reload();
  await expect(dealer(page, "Hawthorn")).toContainText("Review price");
  await expect(dealer(page, "Lakeview")).toContainText("Draft set aside");
  await expect(dealer(page, "Eastline")).toContainText("Draft saved");
  expect(actions).toEqual([]);
});


test("a small private brief opens offline, discloses its age and keeps a later revision separate", async ({ page, context }) => {
  await tryInbox(page);
  await simulate(page);
  await acceptPrice(page);
  await dealer(page, "Lakeview").click();
  await simulate(page);
  await expect(page.locator(".mail-focus")).toContainText("$1,360 below");
  await button(page, "View brief").click();
  await expect(dialog(page)).toContainText("$1,360 lower on paper");
  await expect(dialog(page)).toContainText("Outside the ranking");
  await expectAccessible(page);
  const download = page.waitForEvent("download");
  await button(page, "Save offline brief").click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/outthedoor-brief-.+\.html/);
  const html = await readFile(await file.path(), "utf8");
  expect(Buffer.byteLength(html)).toBeLessThan(16_000);
  expect(html).not.toMatch(/@shopping|@lakeview|@hawthorn|85004|\$30,000|<script|Message-ID|Email is best/);
  await dialog(page).getByRole("button", { name: /Hawthorn Mazda/ }).click();
  await simulate(page, "Review final ask");
  await acceptPrice(page);
  await button(page, "View brief").click();
  await expect(dialog(page)).toContainText("$29,905");
  const offline = await context.newPage();
  const requests: string[] = [];
  offline.on("request", (request) => requests.push(request.url()));
  await context.setOffline(true);
  try {
    await offline.setContent(html);
    await expect(offline.locator("main")).toContainText("Saved copy");
    await expect(offline.locator("main")).toContainText("This copy cannot update");
    await expect(offline.locator("main")).toContainText("$30,500");
    await expect(offline.locator("main")).not.toContainText("$29,905");
    expect(await offline.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(requests).toEqual([]);
  } finally {
    await context.setOffline(false);
    await offline.close();
  }
});

test("a purchase link on another device explains recovery without starting a replacement or revealing the garage", async ({ page, browser }) => {
  await tryInbox(page);
  const profile = await browser.newContext({ viewport: page.viewportSize()! });
  try {
    const phone = await profile.newPage();
    await phone.goto(page.url());
    await expect(phone.getByRole("heading", { name: "This inbox isn’t on this device" })).toBeVisible();
    await expect(phone.locator("main")).toContainText("same browser profile");
    await expect(phone.locator("main")).not.toContainText("example garage");
    await expect(phone.locator("main")).not.toContainText("Hawthorn");
    await expect(button(phone, "Start shopping inbox")).toHaveCount(0);
    await button(phone, "Open My garage").click();
    await expect(button(phone, "Import backup")).toBeVisible();
    await button(phone, "Close").click();
    await button(phone, "Start a separate inbox").click();
    await expect(button(phone, "Start shopping inbox")).toBeVisible();
  } finally {
    await profile.close();
  }
});

test("a browser without secure purchase IDs explains the fix before reading a mailbox or rendering broken controls", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => { if (new URL(request.url()).pathname.startsWith("/api/")) requests.push(request.url()); });
  await page.addInitScript(() => Object.defineProperty(crypto, "randomUUID", { value: undefined }));
  for (const path of ["/inbox", "/"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Open OutTheDoor in a secure browser" })).toBeVisible();
    await expect(page.locator("main")).toContainText("HTTPS");
    await expect(page.locator("main")).toContainText("localhost");
    await expect(page.locator("main")).toContainText("site data");
    await expect(button(page, "Check a quote")).toHaveCount(0);
    await expect(button(page, "Connect mailbox")).toHaveCount(0);
    await expectAccessible(page);
  }
  expect(requests).toEqual([]);
});


test("the inbox starts at a useful width, works by keyboard and has accessible names", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Shopping inbox", exact: true }).first().click();
  await expect(button(page, "Try a shopping week")).toBeVisible();
  await expectAccessible(page);
  await button(page, "Try a shopping week").click();
  await expect(button(page, "Review request")).toBeVisible();
  await expectAccessible(page);
  await button(page, "Review request").press("Enter");
  await expect(dialog(page)).toBeVisible();
  await expectAccessible(page);
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
