import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, printedText } from "./inspection";

const b = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
const d = (p: Page) => p.getByRole("dialog");
const row = (p: Page) => p.getByRole("button", { name: /Review Juniper/ });
const queue = (p: Page) => p.getByRole("region", { name: "Follow-ups" });
const visit = (p: Page) => p.getByRole("link", { name: /Dealer visit sheet/ });
const response = (p: Page, name: RegExp) => d(p).getByRole("button", { name });
const note = (p: Page) => d(p).getByRole("textbox", { name: /Private reply or note/ });
const active = "Yes, the blue one is in stock and those exact terms still stand. See you at noon.";

async function setup(page: Page) {
  const updated = "2026-01-01T00:00:00Z";
  const vehicle = "2026 Honda Civic Sport";
  const entries = Array.from({ length: 12 }, (_, i) => {
    const id = "id-" + i, dealer = i ? "Other " + i : "Juniper", reference = i ? "HH-" + i : "JH-101";
    const price = String(i ? 27800 + i : 26975);
    return {
      dealer, vehicle, updated, notes: "Private", url: "", history: [], color: "Blue", miles_away: 5,
      offer: { id, reference, advertised_price: "24900", quote: {
        selling_price: price, claimed_otd: price, terms: "cash", addons: "none", source: "",
        reviewed: true, expires_on: "2099-04-01", charges: [
          { name: "Doc", kind: "dealer", amount: "0" }, { name: "TTL", kind: "government", amount: "0" },
        ],
      } },
      messages: i ? [] : [{
        id: "aaf7c5fe-18a9-40cf-9d05-cfbf7de49d33", at: updated, basis: updated,
        dealer, vehicle, reference, goal: "confirm", body: "Are we still on?", basePrice: price, target: null,
        sentAt: updated, due: "2026-01-01", outcome: null,
      }],
    };
  });
  const plan = { id: "aaf7c5fe-18a9-40cf-9d05-cfbf7de49d21", revision: 1, updated,
    name: "Civic", budget: "27000", location: "", listings: entries };
  await page.goto("/");
  await b(page, "My garage").click();
  await d(page).locator("input[type=file]").setInputFiles({
    name: "practice.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ format: "out-the-door", version: 2, plan })),
  });
  await b(page, "Restore a copy").click();
  await expect(row(page)).toContainText("26,975");
  await expect(b(page, "1 follow-up due")).toBeInViewport();
  await expect(visit(page)).toBeInViewport();
  await b(page, "1 follow-up due").click();
  await expect(queue(page)).toBeInViewport();
  await queue(page).getByRole("button", { name: /Enter reply/ }).click();
  await expect(d(page)).toContainText("What did the dealer say?");
}

test("a confirmation keeps the original quote, expiry and visit with no disclosure of the response", async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (r) => { if (r.method() === "POST") sent.push(r.postData() ?? ""); });
  await setup(page);
  await expectAccessible(page);
  await response(page, /Same terms/).click();
  await expect(d(page)).toContainText("$26,975");
  await expect(d(page)).toContainText(/expiry/);
  await note(page).fill(active);
  await expectAccessible(page);
  const before = sent.length;
  await b(page, "Record confirmation").click();
  await expect(queue(page)).toHaveCount(0);
  await expect(row(page)).toContainText("26,975");
  await expect(visit(page)).toContainText("Juniper");
  expect(sent).toHaveLength(before);
  await page.reload();
  await row(page).click();
  await expect(d(page)).toContainText("Terms confirmed");
  await expect(d(page)).toContainText("2099");
  await expect(d(page).getByText("Previous quotes")).toHaveCount(0);
  await d(page).getByText("Message history (1)").click();
  await expect(d(page).getByText(active, { exact: false }).last()).toBeVisible();
  await b(page, "Close").click();
  await visit(page).click();
  await expect(page.locator("main")).toContainText("JH-101");
  const print = await printedText(page);
  expect(print).toContain("26,975");
  expect(print).not.toMatch(/noon|still stand|Private|27,000/);
  expect(sent.join("")).not.toMatch(/noon|still stand|Private|still on/);
});

test("marking the vehicle sold archives it with the message and pauses recommendations until restored", async ({ page }) => {
  await setup(page);
  await response(page, /Vehicle sold/).click();
  await note(page).fill("Sold at noon.");
  await b(page, "Archive sold vehicle").click();
  await expect(row(page)).toHaveCount(0);
  await expect(visit(page)).toHaveCount(0);
  await expect(queue(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /over budget/ })).toBeVisible();
  await page.reload();
  await b(page, "Archived offers (1)").click();
  await d(page).locator("summary").first().click();
  await expect(d(page)).toContainText("Sold at noon.");
  await b(page, "Restore offer").click();
  await expect(row(page)).toContainText("$26,975");
  await expect(queue(page)).toHaveCount(0);
});

test("a correction without figures retires a price and keeps the car and quote history", async ({ page }) => {
  await setup(page);
  await response(page, /Price withdrawn/).click();
  await b(page, "Withdraw price").click();
  await expect(row(page)).toContainText("Listing only");
  await expect(row(page)).not.toContainText("26,975");
  await expect(visit(page)).toHaveCount(0);
  await row(page).click();
  await expect(d(page)).toContainText("Previous quotes");
  await expect(d(page)).toContainText("26,975");
  await expect(b(page, "Request quote")).toBeVisible();
});

test("a message without a new price never silently replaces a quote", async ({ page }) => {
  await setup(page);
  await response(page, /New or revised quote/).click();
  await page.getByRole("textbox", { name: "Dealer text (optional)" }).fill(active);
  await expect(b(page, "Save reply")).toBeDisabled();
  await expect(d(page)).toContainText("No new price");
  page.once("dialog", (prompt) => void prompt.accept());
  await page.keyboard.press("Escape");
  await response(page, /Message only/).click();
  await note(page).fill("Sold signs go up at noon. See you later.");
  await b(page, "Save message").click();
  await expect(queue(page)).toHaveCount(0);
  await expect(row(page)).toContainText("26,975");
  await expect(visit(page)).toContainText("Juniper");
});
