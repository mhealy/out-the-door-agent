import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { expectAccessible, printedText } from "./inspection";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const textbox = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });

async function download(page: Page, name: string, kind: "quote" | "questions") {
  const saved = page.waitForEvent("download");
  await page.getByRole("link", { name, exact: true }).click();
  const file = await saved;
  expect(file.suggestedFilename()).toMatch(new RegExp("^outthedoor-" + kind + "-[0-9-]+\\.(png|txt)$"));
  return readFile(await file.path());
}

async function checkCard(page: Page, kind: "quote" | "questions") {
  const png = await download(page, "Save image", kind);
  expect(png.slice(1, 4).toString()).toBe("PNG");
  expect(png.readUInt32BE(16)).toBeGreaterThanOrEqual(820);
  expect(png.readUInt32BE(20)).toBeGreaterThan(1000);
  expect(png.readUInt32BE(20)).toBeLessThanOrEqual(8192);
  expect(png.length).toBeLessThan(800000);
  return (await download(page, "Save text", kind)).toString("utf8");
}

test("a visit can save the reviewed quote after losing connectivity, without order details or a budget", async ({ page, context }) => {
  await page.goto("/");
  await page.getByRole("link", { name: /Dealer visit sheet/ }).first().click();
  await expect(button(page, "Save to phone")).toBeVisible();
  await textbox(page, "VIN or stock number on order").fill("DIFFERENT-123");
  await textbox(page, "Buyer’s order total").fill("41315");
  await expect(page.getByText(/Vehicle ID differs/).first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const calls: string[] = [];
  page.on("request", (r) => { if (/^https?:/i.test(r.url())) calls.push(r.url()); });
  await context.setOffline(true);
  try {
    await button(page, "Save to phone").click();
    await expect(page.getByRole("dialog")).toContainText("original quote");
    const text = await checkCard(page, "quote");
    expect(calls).toEqual([]);
    expect(text).toContain("Sample");
    expect(text).toContain("Baytown Hyundai");
    expect(text).toContain("$40,315.00");
    expect(text).not.toMatch(/41,315|Houston|Katy|DIFFERENT|42,000|1,685|budget/);
    await button(page, "Close").click();
    await expect(button(page, "Save to phone")).toBeFocused();
    await expect(textbox(page, "VIN or stock number on order")).toHaveValue("DIFFERENT-123");
    expect(await printedText(page, 1)).not.toMatch(/Save to phone|Save image|Save text|DIFFERENT/);
  } finally { await context.setOffline(false); }
});

test("all lines and the footer fit even on a maximum-size itemization", async ({ page }) => {
  const updated = "2026-01-01T00:00:00Z";
  const charges = Array.from({ length: 32 }, (_, i) => ({
    name: "W".repeat(116) + "-" + (i + 1), amount: "10", kind: i ? "dealer" : "government",
  }));
  const plan = {
    id: "11223344-0000-4001-8000-123456789012", revision: 1, name: "Practice", updated,
    budget: "22000", location: "Home", listings: [{
      dealer: "Long quotation", vehicle: "Car", color: "", miles_away: null, updated, history: [],
      notes: "Do not print", url: "", offer: { id: "a", advertised_price: null, reference: "MY-STOCK",
        quote: { source: "", reviewed: true, terms: "cash", addons: "none", expires_on: null,
          charges, selling_price: "20000", claimed_otd: "20320" } },
    }],
  };
  await page.setViewportSize({ width: 320, height: 650 });
  await page.goto("/");
  await button(page, "My garage").click();
  await page.getByRole("dialog").locator("input[type=file]").setInputFiles({
    name: "long.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ format: "out-the-door", version: 1, plan })),
  });
  await button(page, "Restore a copy").click();
  await page.getByRole("link", { name: /Dealer visit sheet/ }).click();
  await button(page, "Save to phone").click();
  const image = page.locator(".pocket-image");
  await expect(image).toBeVisible();
  const size = await image.evaluate(async (node: HTMLImageElement) => {
    await node.decode();
    const canvas = document.createElement("canvas");
    canvas.width = node.naturalWidth;
    canvas.height = 100;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(node, 0, 100 - node.naturalHeight);
    const pixels = ctx.getImageData(0, 0, canvas.width, 100).data;
    let ink = 0;
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i] < 140 && pixels[i + 3] > 0) ink++;
    return { height: node.naturalHeight, ink };
  });
  expect(size.height).toBeLessThanOrEqual(8192);
  expect(size.ink).toBeGreaterThan(100);
  const text = (await download(page, "Save text", "quote")).toString("utf8");
  for (const charge of charges) expect(text).toContain(charge.name);
  expect(text).toContain("This snapshot won’t update.");
  expect(text).not.toMatch(/22,000|budget|Do not print|Home/);
  await expectAccessible(page);
});

test("a saved conditional offer still has a text checklist if image generation is unavailable", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.toBlob = (cb) => cb(null);
  });
  await page.goto("/");
  await page.getByRole("button", { name: /Review Katy/ }).click();
  await page.getByText("Save questions for later", { exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("couldn’t create an image");
  await expect(page.getByRole("link", { name: "Save image" })).toHaveCount(0);
  const text = (await download(page, "Save text", "questions")).toString("utf8");
  expect(text).toContain("Sample");
  expect(text).toContain("without dealer financing");
  expect(text).not.toMatch(/Katy|\$/);
});

test("an unverified deposit pitch produces only questions and no raw content", async ({ page }) => {
  await page.goto("/");
  await button(page, "Check a quote").click();
  await textbox(page, "Dealer text").fill("Stock #PS415. Need a $500 deposit on a card to hold it until Saturday. Contact Alex.");
  await button(page, "Check quote").click();
  await expect(page.getByRole("region", { name: "Before paying a deposit" })).toBeVisible();
  await page.getByText("Save questions for later", { exact: true }).click();
  const text = await checkCard(page, "questions");
  expect(text).toMatch(/deposit.*refund/i);
  expect(text).not.toMatch(/\$|500|Alex|PS415|Saturday/);
  await expectAccessible(page);
});

test("the temporary reviewed quote can travel without the private order or a purchase", async ({ page }) => {
  await page.goto("/");
  await button(page, "Check a quote").click();
  await textbox(page, "Dealer text").fill("Stock #PS415. Selling price $27,100. Doc fee $175 plus $2,225 for tax, title and registration. No required add-ons. Cash out the door $29,500, no financing or trade required.");
  await button(page, "Check quote").click();
  await button(page, "Check buyer’s order").click();
  await page.getByRole("checkbox", { name: /I reviewed/ }).check();
  await button(page, "Continue to order").click();
  await textbox(page, "Buyer’s order total").fill("30000");
  await page.getByText("Save this quote for later", { exact: true }).click();
  const text = await checkCard(page, "quote");
  expect(text).toContain("PS415");
  expect(text).toContain("$29,500.00");
  expect(text).not.toMatch(/30,000|Sample|practice/i);
  await expectAccessible(page);
});
