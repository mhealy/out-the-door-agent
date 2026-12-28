import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "../e2e/inspection";

const endpoint = "http://127.0.0.1:8189";
const reply = "Stock #PS415. Selling price $27,100. Doc fee $175 plus $2,225 for tax, title and registration. " +
  "No required add-ons. Cash out the door $29,500, no financing or trade required.";
const button = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
const field = (p: Page, name: string) => p.getByRole("textbox", { name, exact: true });
const dialog = (p: Page) => p.getByRole("dialog");

async function invite(page: Page) {
  await page.goto("/");
  await button(page, "Inbox").click();
  await button(page, "Receive from a local assistant").click();
  await expect(dialog(page)).toContainText("five minutes");
  await button(page, "Create invitation").click();
  const prompt = field(page, "Invitation for your assistant");
  await expect(prompt).toHaveValue(/stage_inbox_update/);
  const instructions = await prompt.inputValue();
  expect(instructions).not.toMatch(/Baytown|PS415|budget|receiver|127\.0\.0\.1/);
  const code = instructions.match(/invitation: ([A-Za-z0-9_-]{24})\b/);
  expect(code).not.toBeNull();
  return code![1];
}

async function deliver(page: Page, invitation: string, messages: string[]) {
  const response = await page.request.post(endpoint + "/mcp", {
    headers: { Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-11-25" },
    data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: {
      name: "stage_inbox_update", arguments: { invitation, messages },
    } },
  });
  expect(response.ok()).toBe(true);
  return (await response.json()).result.structuredContent;
}

test("an invitation receives selected evidence and only a buyer can file the quote", async ({ page }) => {
  const calls: string[] = [];
  page.on("request", (r) => { if (r.method() === "POST") calls.push(r.url() + " " + r.postData()); });
  const code = await invite(page);
  await expectAccessible(page);
  expect(await deliver(page, code, [reply, "Private note. Is Tuesday still good?"])).toEqual({
    status: "awaiting_review", count: 2,
  });
  await expect(dialog(page)).toContainText("2 replies received", { timeout: 8000 });
  expect((await deliver(page, code, ["Late message"])).status).toBe("unavailable");
  await expect(button(page, "Review quote")).toHaveCount(0);
  await expect(dialog(page)).toContainText("Private note");
  await expect(dialog(page)).not.toContainText("Late message");
  await expectAccessible(page);
  await button(page, "Add to inbox").click();
  await expect(dialog(page)).toContainText("2 messages to review");
  expect(calls.join("")).not.toMatch(/PS415|Private note|Baytown|stage_inbox_update/);
  expect(calls.some((call) => call.includes("/handoff/close"))).toBe(true);
  await button(page, "Review quote").first().click();
  await expect(field(page, "Dealer text")).toHaveValue(reply);
  await button(page, "Check quote").click();
  await button(page, "Save to garage").click();
  await field(page, "Dealer name").fill("Cumberland");
  await field(page, "Vehicle").fill("Civic");
  const reviewed = page.getByRole("checkbox", { name: /I reviewed/ });
  await expect(reviewed).not.toBeChecked();
  await reviewed.check();
  await button(page, "Save offer").click();
  await expect(page.getByRole("button", { name: /Review Cumberland/ })).toContainText("29,500");
  expect(calls.join("")).not.toContain("Private note");
  expect(page.url()).not.toContain(code);
});

test("cancel, disconnect and a second tab all leave the saved garage alone", async ({ page, context }) => {
  const first = await invite(page);
  const other = await context.newPage();
  const second = await invite(other);
  expect(first).not.toBe(second);
  await button(page, "Cancel invitation").click();
  await expect(button(page, "Create invitation")).toBeVisible();
  expect((await deliver(page, first, [reply])).status).toBe("unavailable");
  expect((await deliver(page, second, ["Only the second tab receives this"])).count).toBe(1);
  await expect(dialog(other)).toContainText("1 reply received", { timeout: 8000 });
  await expect(dialog(page)).not.toContainText("Only the second tab");
  await button(other, "Discard update").click();
  await expect(button(other, "Create invitation")).toBeVisible();
  await button(other, "Back to inbox").click();
  await expect(button(other, "Review quote")).toHaveCount(0);
  const opened = page.waitForResponse(endpoint + "/handoff/open");
  await button(page, "Create invitation").click();
  await opened;
  await expect(button(page, "Cancel invitation")).toBeVisible();
  const revoked = page.waitForResponse(endpoint + "/handoff/close");
  await button(page, "Close").click();
  expect((await revoked).status()).toBe(204);
  await expect(dialog(page)).toHaveCount(0);
  await expect(button(page, "Use my quotes")).toBeVisible();
});

test("a missing local helper points back to the normal inbox", async ({ page }) => {
  let calls = 0;
  await page.route(endpoint + "/**", (route) => { calls++; return route.abort("connectionrefused"); });
  await page.goto("/");
  await button(page, "Inbox").click();
  await button(page, "Receive from a local assistant").click();
  expect(calls).toBe(0);
  await button(page, "Create invitation").click();
  await expect(dialog(page).getByRole("alert")).toContainText("local helper");
  expect(calls).toBe(1);
  await button(page, "Back to inbox").click();
  await expect(button(page, "Paste update")).toBeVisible();
});

test("the official Python MCP client brings three complete messages into a private tab", async ({ page }) => {
  const code = await invite(page);
  const python = existsSync("../backend/.venv/bin/python") ? "../backend/.venv/bin/python" : "python";
  const run = spawnSync(python, ["../demo/inbox/propose.py"], {
    input: code + "\n", encoding: "utf8", timeout: 18000,
    env: { ...process.env, OPENAI_API_KEY: "", OTD_OPENAI_API_KEY: "" },
  });
  expect(run.status).toBe(0);
  expect(run.stdout).toContain("3 replies await review");
  expect(run.stdout + run.stderr).not.toContain(code);
  await expect(dialog(page)).toContainText("3 replies received");
  await button(page, "Add to inbox").click();
  await expect(dialog(page)).toContainText("Another message mentions PS415");
  await button(page, "Review quote").first().click();
  await expect(field(page, "Dealer text")).toHaveValue(reply);
  await button(page, "Check quote").click();
  await expect(dialog(page)).toContainText("Another reply mentions this vehicle");
  await expect(button(page, "Check buyer’s order")).toHaveCount(0);
});
