import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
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
