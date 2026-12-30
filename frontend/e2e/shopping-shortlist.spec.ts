import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./inspection";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const list = "Western | stock #WT745 | sales@west.example\nHeights\tHE83\tcontact@heights.example\t2028 Vista";
const dialog = (page: Page) => page.getByRole("dialog");

async function start(page: Page) {
  await page.goto("/inbox");
  await page.getByLabel("Purchase name", { exact: true }).fill("Shortlist test");
  await page.getByLabel("Shopping email", { exact: true }).fill("buyer@inbox.example");
  await page.getByLabel("Registration ZIP", { exact: true }).fill("85004");
  await button(page, "Start shopping inbox").click();
  await expect(button(page, "Add several dealers")).toBeVisible();
}

test("paste multiple dealers, fix the bad row and check each exact match again before saving drafts", async ({ page }) => {
  const transmitted: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/shopping/") && r.method() === "POST" || /@(west|heights)\.example/.test(r.postData() || "")) {
      transmitted.push(r.url());
    }
  });
  await start(page);
  await button(page, "Add several dealers").press("Enter");
  const rows = dialog(page).getByRole("textbox", { name: "Dealer list", exact: true });
  const check = dialog(page).getByRole("checkbox");
  const save = button(page, "Save 2 contacts");
  await rows.fill(list.replace("contact@heights.example", "SALES@west.example"));
  await dialog(page).getByLabel("Shared vehicle", { exact: true }).fill("2027 Cove");
  await button(page, "Check contacts").click();
  await expect(dialog(page).getByRole("alert")).toContainText(/Line 2.*address/);
  await rows.fill(list);
  await button(page, "Check contacts").click();
  await expect(dialog(page)).toContainText("sales@west.example");
  await expect(dialog(page)).toContainText("2027 Cove");
  await expect(dialog(page)).toContainText("2028 Vista");
  await expect(save).toBeDisabled();
  await expectAccessible(page);
  await check.check();
  await button(page, "Edit list").click();
  await expect(rows).toHaveValue(list);
  await rows.fill(list.replace("sales@", "team@"));
  await button(page, "Check contacts").click();
  await expect(check).not.toBeChecked();
  await expect(save).toBeDisabled();
  await expect(dialog(page)).toContainText("team@west.example");
  await check.check();
  await save.click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(button(page, "Review 2 drafts")).toBeVisible();
  await page.reload();
  await button(page, "Review 2 drafts").click();
  await expect(dialog(page)).toContainText("team@west.example");
  await expect(dialog(page).getByRole("textbox", { name: "Message", exact: true })).toHaveValue(/WT745/);
  await page.keyboard.press("Escape");
  await button(page, "Add dealer").click();
  await button(page, "Add several dealers").click();
  await dialog(page).getByLabel("Dealer list", { exact: true }).fill(list);
  await dialog(page).getByLabel("Shared vehicle", { exact: true }).fill("2027 Cove");
  await button(page, "Check contacts").click();
  await expect(dialog(page).getByRole("alert")).toContainText(/Line 1.*WT745/);
  page.once("dialog", (event) => event.accept());
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  expect(transmitted).toEqual([]);
});

test("saved garage cars only need dealer emails, blanks stay out and existing listings are reused", async ({ page }) => {
  await page.goto("/");
  await button(page, "Use my quotes").click();
  await dialog(page).getByLabel("Purchase name", { exact: true }).fill("2027 Cove");
  await button(page, "Create purchase").click();
  for (const dealer of ["Central", "Northern", "Valley"]) {
    if (dealer !== "Central") await button(page, "Add offer").click();
    await dialog(page).getByLabel("Dealer name", { exact: true }).fill(dealer);
    await dialog(page).getByLabel("VIN or stock number (optional)", { exact: true }).fill(dealer[0] + "123");
    await dialog(page).getByLabel("Listed price (optional)", { exact: true }).fill("25500");
    await button(page, "Save listing").click();
    await expect(dialog(page)).toHaveCount(0);
  }
  await page.goto("/inbox");
  await expect(page.getByRole("heading", { name: "Start with 2027 Cove" })).toBeVisible();
  await page.getByLabel("Shopping email", { exact: true }).fill("buyer@inbox.example");
  await page.getByLabel("Registration ZIP", { exact: true }).fill("85004");
  await button(page, "Start shopping inbox").click();
  await button(page, "Add several dealers").click();
  await dialog(page).getByLabel(/Central.*C123/).fill("sales@central.example");
  await dialog(page).getByLabel(/Valley.*V123/).fill("sales@valley.example");
  await expectAccessible(page);
  await button(page, "Check contacts").click();
  await expect(dialog(page)).not.toContainText("Northern");
  await expect(dialog(page)).toContainText("sales@central.example");
  await expect(dialog(page)).toContainText("sales@valley.example");
  await dialog(page).getByRole("checkbox").check();
  await button(page, "Save 2 contacts").click();
  await expect(button(page, "Review 2 drafts")).toBeVisible();
  await button(page, "Add dealer").click();
  await expect(dialog(page).getByRole("option")).toHaveCount(2);
  await expect(dialog(page).getByRole("option").first()).toContainText("Northern");
});


test("a changed purchase cannot receive a list verified on an earlier version", async ({ page, context }) => {
  await start(page);
  await button(page, "Add several dealers").click();
  await dialog(page).getByLabel("Dealer list", { exact: true }).fill(list);
  await dialog(page).getByLabel("Shared vehicle", { exact: true }).fill("2027 Cove");
  await button(page, "Check contacts").click();
  await dialog(page).getByRole("checkbox").check();
  const other = await context.newPage();
  await other.goto(page.url());
  await button(other, "Pause outreach").click();
  await expect(button(other, "Resume outreach")).toBeVisible();
  await page.bringToFront();
  const save = button(page, "Save 2 contacts");
  if (await save.isEnabled()) await save.click();
  await expect(dialog(page).getByRole("alert")).toContainText(/changed|newer|updated|another tab/i);
  await other.reload();
  await expect(button(other, "Resume outreach")).toBeVisible();
  await expect(button(other, "Review 2 drafts")).toHaveCount(0);
});
