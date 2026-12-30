import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./inspection";

const dialog = (page: Page) => page.getByRole("dialog");
const click = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();

async function open(page: Page) {
  await page.goto("/inbox");
  await page.getByLabel("Purchase name", { exact: true }).fill("Family car");
  await page.getByLabel("Shopping email", { exact: true }).fill("buyer@inbox.example");
  await page.getByLabel("Registration ZIP", { exact: true }).fill("85004");
  await click(page, "Start shopping inbox");
  await click(page, "Connect mailbox");
}

test("a disabled mailbox explains private setup without asking for credentials or testing a mail account", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.includes("/api/shopping/")) requests.push(request.method() + " " + path);
  });
  await open(page);
  const modal = dialog(page);
  await expect(modal).toContainText("Mail access is off");
  await expect(modal.locator("input")).toHaveCount(0);
  await modal.getByText("Set up a private mailbox", { exact: true }).click();
  const guide = modal.getByRole("group", { name: "Set up a private mailbox" });
  await expect(guide).toContainText("993");
  await expect(guide).toContainText("OTD_SHOPPING_SEND_ENABLED=false");
  await expect(guide).toContainText("OTD_SHOPPING_IMAP_HOST=");
  await expect(guide).toContainText("OTD_SHOPPING_ADDRESS=\n");
  await expect(guide).not.toContainText("buyer@inbox.example");
  await expect(guide).toContainText("docker-compose.mail.yml");
  await expect(guide).toContainText("python -m app.shopping_admin doctor");
  await expectAccessible(page);
  expect(await modal.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await click(page, "Check setup again");
  await expect.poll(() => requests.length).toBe(2);
  expect(new Set(requests)).toEqual(new Set(["GET /api/shopping/capabilities"]));
  await click(page, "Done");
  await expect(page.getByText("Add your first dealer", { exact: true })).toBeVisible();
});

test("a failed capabilities check can recover without caching a stale key form or exposing server errors", async ({ page }) => {
  let tries = 0;
  await page.route("**/shopping/capabilities", async (route) => {
    tries++;
    if (tries === 1) return route.fulfill({ status: 503, body: "private provider details" });
    if (tries === 2) return route.fulfill({ json: { enabled: "true" } });
    await route.fulfill({ json: { enabled: tries === 3 } });
  });
  await open(page);
  const modal = dialog(page);
  const key = modal.getByLabel("Private inbox key", { exact: true });
  await expect(modal).toContainText("Couldn’t check mail access");
  await expect(modal).not.toContainText("private provider details");
  await expect(key).toHaveCount(0);
  await click(page, "Check setup again");
  await expect.poll(() => tries).toBe(2);
  await expect(modal).toContainText("Couldn’t check mail access");
  await expect(key).toHaveCount(0);
  await click(page, "Check setup again");
  await expect(key).toBeVisible();
  await expect(key).toHaveValue("");
  await expect(modal).toContainText("Never enter an email password here");
  await expect(modal).toContainText("attachments");
  await click(page, "Cancel");
  await click(page, "Connect mailbox");
  await expect(modal).toContainText("Mail access is off");
  await expect(key).toHaveCount(0);
  expect(tries).toBe(4);
});
