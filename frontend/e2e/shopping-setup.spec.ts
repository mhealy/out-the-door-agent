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

test("return to the selected held email after unlock and leave it on hold when the original changed", async ({ page }) => {
  const reads: number[] = [];
  const hint = { sender: "west@dealer.example", subject: "Second sheet", date: null, size: 3_200_000, header_key: "B".repeat(43) + "=" };
  const status = { address: "buyer@inbox.example", phase: "active", send_enabled: false, receipts: [], closed: [], pinned: [] };
  await page.route("**/api/shopping/*", async (route) => {
    const op = new URL(route.request().url()).pathname.split("/").at(-1);
    if (op === "capabilities") return route.fulfill({ json: { enabled: true } });
    if (op === "connect" || op === "status") return route.fulfill({ json: status });
    if (op === "check") return route.fulfill({ json: {
      cursor: { uid: 4, validity: 20 }, more: false, messages: [
        { uid: 3, raw: null, large: { ...hint, subject: "Showroom photos", size: 9_000_000, header_key: null } },
        { uid: 4, raw: null, large: hint },
      ],
    } });
    if (op === "reopen") {
      reads.push(route.request().postDataJSON().position.uid);
      return route.fulfill({ status: 409, json: { detail: "original_unavailable" } });
    }
    throw new Error("Unexpected operation " + op);
  });
  const modal = dialog(page);
  const key = modal.getByLabel("Private inbox key", { exact: true });
  const fake = "local-private-test-owner-string-only";
  await open(page);
  await key.fill(fake);
  await modal.getByRole("checkbox").check();
  await click(page, "Pair mailbox");
  await click(page, "Check mail");
  await expect(page.getByText("2 messages need a closer look.")).toBeVisible();
  await page.reload();
  await click(page, "Review held mail");
  await expect(modal).toContainText("Showroom photos");
  await expect(modal).toContainText("exceeds 8 MB");
  await expect(modal.getByRole("button", { name: "Unlock to read" })).toHaveCount(0);
  await click(page, "Next held message");
  await expect(modal).toContainText("Second sheet");
  await click(page, "Unlock to read");
  await modal.getByRole("button", { name: "Cancel" }).click();
  await expect(modal).toContainText("Second sheet");
  await click(page, "Unlock to read");
  await key.fill(fake);
  await modal.getByRole("button", { name: "Unlock inbox" }).click();
  await expect(modal).toContainText("Second sheet");
  expect(reads).toEqual([]);
  await click(page, "Read this email");
  await expect(modal).toContainText("Couldn’t verify the original email");
  await expect(modal.getByRole("button", { name: "Keep aside" })).toBeDisabled();
  await expectAccessible(page);
  await click(page, "Decide later");
  await page.reload();
  await expect(page.getByText("2 messages need a closer look.")).toBeVisible();
  expect(reads).toEqual([4]);
});

test("a partial message survives reload, waits for an explicit retry and cannot be dismissed by accident", async ({ page }) => {
  const hint = { sender: "bulletin@tires.example", subject: "Your revised offer", date: "2027-01-04T13:10:57Z",
    problem: "incomplete", header_key: "B".repeat(43) + "=" };
  const status = { address: "buyer@inbox.example", phase: "active", send_enabled: false, receipts: [], closed: [], pinned: [] };
  let attempts = 0;
  await page.route("**/api/shopping/*", async (route) => {
    const op = new URL(route.request().url()).pathname.split("/").at(-1);
    if (op === "capabilities") return route.fulfill({ json: { enabled: true } });
    if (op === "connect" || op === "status") return route.fulfill({ json: status });
    if (op === "check") return route.fulfill({ json: { cursor: { uid: 4, validity: 20 }, more: false,
      messages: [{ uid: 3, raw: null, incomplete: hint }, { uid: 4, raw: null, incomplete: {
        ...hint, subject: "", sender: "", date: null, problem: "unavailable", header_key: null,
      } }] } });
    if (op === "reopen") {
      attempts++;
      expect(route.request().postDataJSON()).toMatchObject({ position: { uid: 3, validity: 20 }, retry: "incomplete", header_key: hint.header_key });
      if (attempts === 1) return route.fulfill({ status: 409, json: { detail: "original_unavailable" } });
      const raw = Buffer.from("From: bulletin@tires.example\r\nTo: buyer@inbox.example\r\nSubject: Your revised offer\r\n" +
        "Date: Mon, 04 Jan 2027 06:10:57 -0700\r\n\r\nWeekend shopping hours.").toString("base64");
      return route.fulfill({ json: { uid: 3, raw } });
    }
    throw new Error("Unexpected operation " + op);
  });
  const modal = dialog(page);
  const fake = "local-private-test-owner-string-only";
  const key = modal.getByLabel("Private inbox key", { exact: true });
  await open(page);
  await key.fill(fake);
  await modal.getByRole("checkbox").check();
  await click(page, "Pair mailbox");
  await click(page, "Check mail");
  await expect(page.getByText("2 messages need a closer look.")).toBeVisible();
  await page.reload();
  await click(page, "Review held mail");
  await expect(modal).toContainText("Your revised offer");
  await expect(modal).toContainText("bulletin@tires.example");
  await expect(modal).toContainText("incomplete");
  await expect(modal.getByRole("button", { name: "Keep aside" })).toBeDisabled();
  await click(page, "Unlock to read");
  await key.fill(fake);
  await modal.getByRole("button", { name: "Unlock inbox" }).click();
  await expect(modal).toContainText("Your revised offer");
  expect(attempts).toBe(0);
  await expect(modal.getByRole("button", { name: "Retry this email" })).toBeInViewport();
  await click(page, "Retry this email");
  await expect(modal).toContainText("Couldn’t verify the original email");
  await expectAccessible(page);
  await click(page, "Retry this email");
  await expect(modal).toHaveCount(0);
  await click(page, "Review held mail");
  await expect(modal).toContainText("couldn’t return this email");
  await expect(modal).toContainText("20 / 4");
  await expect(modal.getByRole("button", { name: "Retry this email" })).toHaveCount(0);
  await expect(modal.getByRole("button", { name: "Keep aside" })).toBeDisabled();
  await modal.getByRole("checkbox").check();
  await click(page, "Keep aside");
  await click(page, "Review held mail");
  await expect(modal).toContainText("Weekend shopping hours.");
  expect(attempts).toBe(2);
});
