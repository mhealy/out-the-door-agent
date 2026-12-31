import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./inspection";

const b = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
const check = (p: Page, name: RegExp) => p.getByRole("checkbox", { name });
const stage = (p: Page) => p.getByRole("region", { name: "Review backup" });
const updated = "2026-02-04T10:00:00Z";
const vehicle = "Civic Sport";
const plan = {
  name: "Private purchase", id: "57a92f3c-68d0-4c11-8cc6-1ba454b1fc69", updated, revision: 1, budget: "34567",
  location: "Private location", listings: ["North", "East"].map((dealer, i) => ({
    vehicle, dealer, notes: "No cold calls", updated, url: "", miles_away: null, color: "Blue",
    history: [], offer: {
      id: "car" + i, reference: i ? "EW-202" : "ND-101", advertised_price: "28500",
      quote: {
        source: (i ? "Exclude this quote." : "Contact buyer@example.org.") +
          " Selling price $28,000. Doc $250. Tax $1,850. Cash OTD $30,100. No required add-ons, financing or trade.",
        reviewed: true, terms: "cash", addons: "none", expires_on: null, selling_price: "28000", claimed_otd: "30100",
        charges: [{ kind: "dealer", name: "Doc", amount: "250" }, { kind: "government", name: "Tax", amount: "1850" }],
      },
    },
  })),
};
const backup = { name: "private.json", mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify({ format: "out-the-door", version: 1, plan })) };

async function open(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Review Houston/ })).toBeVisible();
  const bodies: string[] = [];
  page.on("request", (r) => { if (r.method() === "POST") bodies.push(r.postData() || ""); });
  await b(page, "My garage").click();
  await page.getByRole("dialog").locator("input[type=file]").setInputFiles(backup);
  await expect(stage(page)).toContainText("app server");
  await expect(stage(page)).toContainText("OpenAI");
  await expect(stage(page)).toContainText("1 possible personal detail");
  return bodies;
}

test("a lost backup editor can be retried without reloading, releasing private text or importing a purchase", async ({ page }) => {
  const module = /\/(?:assets\/RestoreCopy-[a-zA-Z0-9_-]+\.js|src\/garage\/RestoreCopy\.tsx)(?:\?.*)?$/;
  await page.route(module, (route) => route.abort("failed"));
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Review Houston/ })).toBeVisible();
  const sent: string[] = [];
  page.on("request", (r) => { if (r.method() === "POST") sent.push(r.postData() || ""); });
  await b(page, "My garage").click();
  await page.getByRole("dialog").locator("input[type=file]").setInputFiles(backup);
  await expect(page.getByRole("dialog")).toContainText("Couldn’t open backup review");
  await expect(b(page, "Restore a copy")).toHaveCount(0);
  await page.unroute(module);
  await b(page, "Try again").click();
  await expect(stage(page)).toContainText("1 possible personal detail");
  await b(page, "Cancel restore").click();
  await expect(b(page, "Import backup")).toBeVisible();
  expect(sent.join(" ")).not.toContain("buyer@example.org");
});


test("canceling a backup review neither sends its contents nor creates a purchase", async ({ page }) => {
  const calls = await open(page);
  await expectAccessible(page);
  await b(page, "Review active offers").click();
  await expect(stage(page)).toContainText("North");
  await expect(stage(page)).toContainText("East");
  await b(page, "Cancel restore").click();
  await expect(stage(page)).toHaveCount(0);
  await expect(page.getByRole("dialog")).not.toContainText("Private purchase");
  await b(page, "Close").click();
  expect(calls).toEqual([]);
});

test("only selected quotes, redacted text and explicitly included budget reach the comparison", async ({ page }) => {
  const calls = await open(page);
  await b(page, "Review active offers").click();
  await check(page, /Include East/).uncheck();
  await check(page, /Include my budget/).uncheck();
  await stage(page).getByText("Review 1 possible personal detail", { exact: true }).click();
  await b(page, "Remove 1 selected").click();
  const text = page.getByRole("textbox", { name: /Dealer text for North/ });
  await expect(text).toHaveValue(/\[email removed\]/);
  await expect(text).not.toHaveValue(/buyer@/);
  await expect(stage(page)).toContainText("review again");
  await expectAccessible(page);
  expect(calls).toEqual([]);
  await b(page, "Restore a copy").click();
  await expect(page.getByText("0 of 1 comparable")).toBeVisible();
  await expect(page.getByRole("button", { name: /Review East/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Review North/ })).toContainText("30,100");
  await page.reload();
  await page.getByRole("button", { name: /Review North/ }).click();
  await expect(page.getByRole("dialog")).toContainText("[email removed]");
  await expect(page.getByRole("dialog")).not.toContainText("buyer@");
  expect(calls.length).toBeGreaterThan(0);
  for (const body of calls) {
    expect(body).not.toMatch(/Private|No cold|Civic|North|East|buyer@|34567|Exclude|EW-202/);
    expect(body).toContain("[email removed]");
    expect(JSON.parse(body)).toMatchObject({
      budget: null, offers: [{ id: "car0", reference: "ND-101", quote: { reviewed: false } }],
    });
  }
});
