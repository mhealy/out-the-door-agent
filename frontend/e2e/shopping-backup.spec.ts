import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { revisedPrice } from "./restoredPrice";
import { expectAccessible } from "./inspection";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const modal = (page: Page) => page.getByRole("dialog");
const file = (page: Page) => modal(page).locator("input[type=file]");
const jsonFile = (content: string) => ({ name: "private.json", mimeType: "application/json", buffer: Buffer.from(content) });

async function purchase(page: Page) {
  await page.goto("/inbox");
  await page.getByLabel("Purchase name", { exact: true }).fill("Sienna shopping");
  await page.getByLabel("Shopping email", { exact: true }).fill("private@shopping.example");
  await page.getByLabel("Registration ZIP", { exact: true }).fill("85004");
  await button(page, "Start shopping inbox").click();
  await expect(page).toHaveURL(/inbox\?plan=/);
}

async function download(page: Page) {
  await button(page, "Back up purchase").click();
  const pending = page.waitForEvent("download");
  await button(page, "Download private backup").click();
  const result = await pending;
  expect(result.suggestedFilename()).toMatch(/^outthedoor-.+\.json$/);
  return readFile(await result.path(), "utf8");
}

test("a downloaded purchase needs a file check to record a match, never uploads the file and ages after a change", async ({ page }) => {
  await purchase(page);
  const sent: string[] = [];
  page.on("request", (r) => { if (r.method() === "POST") sent.push(r.postData() ?? ""); });
  const text = await download(page);
  expect(JSON.parse(text).plan.shopping.address).toBe("private@shopping.example");
  await expect(modal(page)).toContainText("Check your downloads");
  await expect(modal(page)).not.toContainText("File matched");
  await file(page).setInputFiles(jsonFile(text.replace("85004", "85010")));
  await expect(modal(page)).toContainText("file differs");
  await file(page).setInputFiles(jsonFile("<html>Saved brief</html>"));
  await expect(modal(page)).toContainText("Choose a purchase JSON");
  await file(page).setInputFiles(jsonFile(text));
  await expect(modal(page)).toContainText("File matched this purchase");
  expect(sent.join(" ")).not.toMatch(/private@shopping|out-the-door|85010/);
  await expectAccessible(page);
  await button(page, "Done").click();
  await page.reload();
  await expect(page.locator("main")).toContainText("File matched this purchase");
  await button(page, "Pause outreach").click();
  await expect(page.locator("main")).toContainText("Changed since the file check");
  await button(page, "Back up purchase").click();
  await file(page).setInputFiles(jsonFile(text));
  await expect(modal(page)).toContainText("older version");
  await button(page, "Done").click();
  await expect(button(page, "Resume outreach")).toBeVisible();
  await expect(page.getByLabel("Inbox purchase").locator("option")).toHaveCount(2);
});

test("a fresh buyer can cancel a restore then open a separate copy in the shopping inbox", async ({ page, browser }) => {
  await purchase(page);
  const original = page.url();
  const text = await download(page);
  const profile = await browser.newContext({ viewport: page.viewportSize()! });
  try {
    const fresh = await profile.newPage();
    await fresh.goto(new URL("/", original).href);
    await button(fresh, "Restore a backup").click();
    await file(fresh).setInputFiles(jsonFile(text));
    await expect(button(fresh, "Restore a copy")).toBeVisible();
    await button(fresh, "Cancel restore").click();
    await expect(modal(fresh)).not.toContainText("Sienna shopping");
    await button(fresh, "Close").click();
    await fresh.goto(new URL("/inbox", original).href);
    await button(fresh, "Restore a backup").click();
    await file(fresh).setInputFiles(jsonFile(text));
    await button(fresh, "Restore a copy").click();
    await expect(fresh).toHaveURL(/inbox\?plan=/);
    expect(fresh.url()).not.toBe(original);
    await expect(fresh.locator(".mail-account")).toContainText("private@shopping.example");
    await expect(fresh.locator("main")).not.toContainText("File matched this purchase");
    await expect(fresh.getByLabel("Inbox purchase").locator("option")).toHaveCount(2);
    const changed = JSON.parse(text);
    changed.plan.id = crypto.randomUUID();
    await button(fresh, "Back up purchase").click();
    await file(fresh).setInputFiles(jsonFile(JSON.stringify(changed)));
    await expect(modal(fresh)).toContainText("different purchase");
  } finally {
    await profile.close();
  }
});

test("making room for a mixed page preserves the revision, held evidence and duplicate protection", async ({ page }) => {
  const original = JSON.parse(revisedPrice(10));
  const box = original.plan.shopping;
  box.held = Array.from({ length: 100 }, (_, i) => ({
    reason: "stranger", dismissed: true, message: { id: crypto.randomUUID(), receivedAt: original.plan.updated,
      subject: "Forecast " + i, sender: "weather@bulletin.example", messageId: "<letter" + i + "@bulletin.example>",
      body: i ? "Sunny." : "Your QT-17 offer has changed.", attachments: 0, decision: "pending" },
  }));
  await page.goto("/inbox");
  await button(page, "Restore a backup").click();
  await file(page).setInputFiles(jsonFile(JSON.stringify(original)));
  await button(page, "Restore a copy").click();
  await expect(page).toHaveURL(/inbox\?plan=/);
  const makeRoom = button(page, "Make room");
  await expect(page.getByRole("region", { name: "Inbox space" })).toContainText("100 of 100");
  await makeRoom.click();
  await expect(modal(page)).not.toContainText("Forecast 0");
  await expect(modal(page)).toContainText("99");
  const confirm = modal(page).getByRole("checkbox", { name: /I checked/ });
  const clear = button(page, "Clear selected copies");
  await expect(clear).toBeDisabled();
  await button(page, "Select all 99").click();
  await expect(clear).toBeDisabled();
  await confirm.check();
  await expect(clear).toBeEnabled();
  await expectAccessible(page);
  await button(page, "Cancel").click();
  await expect(page.getByRole("region", { name: "Inbox space" })).toContainText("100 of 100");
  await makeRoom.click();
  await expect(confirm).not.toBeChecked();
  await button(page, "Select all 99").click();
  await confirm.check();
  await clear.click();
  await expect(modal(page)).toHaveCount(0);
  await page.reload();
  await button(page, "Add reply").click();
  await file(page).setInputFiles([1, 101].map((i) => ({ name: "message" + i + ".eml", mimeType: "message/rfc822",
    buffer: Buffer.from("From: weather@bulletin.example\r\nTo: buyer@shop.example\r\nSubject: Forecast " + i +
      "\r\nMessage-ID: <letter" + i + "@bulletin.example>\r\n\r\nSunny.") })));
  await expect(page.getByText(/1 held for review.*1 duplicate skipped/)).toBeVisible();
  const restored = JSON.parse(await download(page));
  expect(restored.version).toBe(12);
  const saved = restored.plan.shopping;
  expect(saved.cleared.records).toHaveLength(99);
  expect(saved.held.map((item: { message: { subject: string } }) => item.message.subject)).toEqual(["Forecast 0", "Forecast 101"]);
  expect(saved.threads[0].messages).toEqual(box.threads[0].messages);
  expect(saved.threads[0].messages[0].decision).toBe("pending");
});
