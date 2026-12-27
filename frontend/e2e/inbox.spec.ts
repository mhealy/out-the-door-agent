import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { expectAccessible } from "./inspection";

const b = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
const f = (p: Page, name: string) => p.getByRole("textbox", { name, exact: true });
const d = (p: Page) => p.getByRole("dialog");
const review = (p: Page) => p.getByRole("checkbox", { name: /I reviewed/ });
const first = "Stock #PS415. Selling price $27,100. Doc fee $175 plus $2,225 for tax, title and registration. No required add-ons. Cash out the door $29,500, no financing or trade required.";
const change = first.replace("27,100", "28,100").replace("29,500", "30,500");
const waiting = "Other dealer. Private message. Can you meet me at 5?";
const payload = (messages: string[]) => JSON.stringify({ format: "out-the-door-inbox", version: 1, messages });
const choose = async (p: Page, name: string, data: string) => {
  const next = p.waitForEvent("filechooser");
  await b(p, "Choose files").click();
  await (await next).setFiles({ name, mimeType: name.endsWith(".eml") ? "message/rfc822" : "application/json", buffer: Buffer.from(data) });
};

test("an ordinary chat can supply evidence and prepare an unsent reply without a connected account", async ({ page }) => {
  await page.goto("/");
  await expect(b(page, "Use my quotes")).toBeVisible();
  const posted: string[] = [];
  page.on("request", (r) => { if (r.method() === "POST") posted.push(r.postData() ?? ""); });
  await b(page, "Inbox").click();
  await d(page).getByText("Use ChatGPT or another assistant", { exact: true }).click();
  await expect(b(page, "Copy prompt")).toBeVisible();
  const guide = f(page, "Prompt for your assistant");
  await expect(guide).toHaveValue(/out-the-door-inbox/);
  await expect(guide).toHaveValue(/verbatim/);
  await expect(guide).not.toHaveValue(/PS415|Cumberland|29,500|Juniper|@/);
  await expectAccessible(page);
  const fixture = await readFile("../demo/inbox/assistant-update.json", "utf8");
  await b(page, "Paste update").click();
  await f(page, "Assistant update").fill("```json\n" + fixture + "\n```");
  await b(page, "Add to inbox").click();
  await expect(d(page)).toContainText("3 messages to review");
  await b(page, "Review quote").first().click();
  await expect(f(page, "Dealer text")).toHaveValue(first);
  expect(posted).toEqual([]);
  await b(page, "Check quote").click();
  const draft = "Can we check this in person?\nBcc: just an example";
  await f(page, "Reply to the dealer").fill(draft);
  const download = page.waitForEvent("download");
  await b(page, "Download email draft").click();
  const eml = await readFile(await (await download).path(), "utf8");
  expect(eml).toContain("X-Unsent: 1");
  expect(eml).not.toMatch(/^To:|^Cc:|^Bcc:|^From:/im);
  expect(Buffer.from(eml.split("\r\n\r\n")[1], "base64").toString().replace(/\r\n/g, "\n")).toBe(draft);
  expect(posted.join("")).not.toMatch(/28,100|30,500|30,100|check this in person/);
});

test("inbox stages an email and assistant update privately, then revises exactly one car with approval", async ({ page }) => {
  const posted: string[] = [];
  const external: string[] = [];
  await page.goto("/");
  await expect(b(page, "Use my quotes")).toBeVisible();
  page.on("request", (request) => {
    if (request.method() === "POST") posted.push(request.postData() ?? "");
    if (request.url().includes("example.test")) external.push(request.url());
  });
  await b(page, "Inbox").click();
  await expect(d(page)).toContainText("this tab");
  await choose(page, "dealer.eml", [
    "From: Sender <private@example.test>", "To: Customer <other@example.test>",
    "Content-Type: text/html; charset=utf-8", "", "<img src=https://example.test/track><p>" + first + "</p>",
    "<script>fetch('https://example.test/other')</script>",
  ].join("\r\n"));
  await expect(d(page)).toContainText("PS415");
  await choose(page, "updates.json", payload([change, waiting]));
  await expect(d(page)).toContainText("3 messages");
  await expectAccessible(page);
  await d(page).getByRole("button", { name: "Review quote" }).first().click();
  await expect(f(page, "Dealer text")).toHaveValue(first);
  await expect(d(page)).not.toContainText("private@example.test");
  expect(posted).toEqual([]);
  expect(external).toEqual([]);
  await b(page, "Check quote").click();
  await b(page, "Save to garage").click();
  await expect(review(page)).not.toBeChecked();
  await f(page, "Dealer name").fill("Cumberland");
  await f(page, "Vehicle").fill("Civic");
  await review(page).check();
  await b(page, "Save offer").click();
  const row = page.getByRole("button", { name: /Review Cumberland/ });
  await expect(row).toContainText("$29,500");
  expect(posted.join("")).not.toMatch(/28,100|30,500|example.test|Private message|Sender|track/);

  await b(page, "Inbox").click();
  await expect(d(page)).toContainText("2 messages");
  await d(page).getByRole("button", { name: "Review quote" }).first().click();
  await expect(f(page, "Dealer text")).toHaveValue(change);
  await b(page, "Back to inbox").click();
  await expect(d(page)).toContainText("2 messages");
  await d(page).getByRole("button", { name: "Review quote" }).first().click();
  await b(page, "Check quote").click();
  await b(page, "Save to garage").click();
  await page.getByRole("button", { name: /Update Cumberland/ }).click();
  await expect(d(page)).toContainText("$1,000.00 higher");
  await expect(review(page)).not.toBeChecked();
  await review(page).check();
  await b(page, "Save revision").click();
  await expect(row).toContainText("$30,500");
  await b(page, "Inbox").click();
  await expect(d(page)).toContainText("1 message");
  await expect(d(page)).toContainText("Other dealer");
  await b(page, "Close").click();
  await page.reload();
  await expect(row).toContainText("$30,500");
  await b(page, "Inbox").click();
  await expect(d(page)).not.toContainText("Other dealer");
  await b(page, "Close").click();
  await row.click();
  await expect(d(page)).toContainText("$29,500");
  await b(page, "Draft message").click();
  const draft = "Hello! I’d like a written breakdown.\nTo: do not send anywhere.";
  await f(page, "Your draft").fill(draft);
  const download = page.waitForEvent("download");
  await b(page, "Download email draft").click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("outthedoor-draft.eml");
  const eml = await readFile(await file.path(), "utf8");
  expect(eml).toContain("X-Unsent: 1");
  expect(eml).not.toMatch(/^To:|^Cc:|^Bcc:|^From:/im);
  expect(Buffer.from(eml.split("\r\n\r\n")[1], "base64").toString().replace(/\r\n/g, "\n")).toBe(draft);
  expect(posted.join("")).not.toMatch(/Private message|do not send|example.test|<script|read with openai/i);
  expect(external).toEqual([]);
});

test("inbox rejects state, keeps both mail alternatives separate, and never checks a pasted message automatically", async ({ page }) => {
  await page.goto("/");
  await b(page, "Check a quote").click();
  await b(page, "Email or assistant update").click();
  await b(page, "Paste update").click();
  const text = f(page, "Assistant update");
  await text.fill(JSON.stringify({ ...JSON.parse(payload([change])), reviewed: true, account: "test" }));
  await b(page, "Add to inbox").click();
  await expect(d(page).getByRole("alert")).toBeVisible();
  await expect(text).toHaveValue(/account/);
  await text.fill(payload([first, first]));
  await b(page, "Add to inbox").click();
  await expect(d(page)).toContainText("1 message");
  await b(page, "Remove message").click();
  await expect(d(page)).not.toContainText("PS415");
  const raw = ["Content-type: multipart/alternative; boundary=sep", "", "--sep", "Content-Type: text/plain", "", first,
    "--sep", "Content-Type: text/html", "", "<p>" + change + "</p>", "--sep--"].join("\r\n");
  await choose(page, "versions.eml", raw);
  await expect(d(page)).toContainText("two versions");
  await expect(b(page, "Review quote")).toHaveCount(0);
  await expectAccessible(page);
  await b(page, "Review HTML as text").click();
  await expect(f(page, "Dealer text")).toHaveValue(change);
  await b(page, "Back to inbox").click();
  await b(page, "Review plain text").click();
  await expect(f(page, "Dealer text")).toHaveValue(first);
});
