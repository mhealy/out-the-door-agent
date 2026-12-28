import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./inspection";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const dialog = (page: Page) => page.getByRole("dialog");
const listing = (page: Page, seller: string) => page.getByRole("article", { name: new RegExp(seller) });
const count = (page: Page, title: string) => page.getByRole("heading", { name: title, exact: true });

test("start with an ad ceiling, ask about a specific lead and change only the radius", async ({ page }) => {
  const posts: string[] = [];
  const providers: string[] = [];
  page.on("request", (req) => {
    if (req.method() !== "POST") return;
    const path = new URL(req.url()).pathname;
    posts.push(path);
    if (path.endsWith("/inventory/search")) providers.push(req.postDataJSON().source);
  });
  await page.goto("/");
  await page.getByRole("link", { name: "Find cars" }).click();
  await expect(page).toHaveTitle("Find cars · OutTheDoor");
  await expect(count(page, "1 match")).toBeVisible();
  await expect(page.getByText(/fictional listings/i).first()).toBeVisible();
  await expect(listing(page, "Brookside")).toContainText("Ad fits");
  await expect(listing(page, "Summit")).toContainText(/Confirm heated seats/i);
  await expect(listing(page, "Copper Hill")).toContainText("Trade-in required");
  await expectAccessible(page);
  await button(page, "Out the door").click();
  await expect(count(page, "No confirmed matches")).toBeVisible();
  await expect(listing(page, "Brookside")).toHaveCount(0);
  await expect(listing(page, "Summit")).toContainText("$30,970");
  await listing(page, "Summit").getByRole("button", { name: /review/i }).click();
  const text = dialog(page).getByRole("textbox", { name: "Unsent request" });
  await expect(text).toBeEditable();
  expect(await text.inputValue()).toMatch(/S-216[\s\S]*heated seats[\s\S]*out-the-door/i);
  expect(await text.inputValue()).not.toMatch(/77002|31,?000|budget|25 mi/i);
  await expect(dialog(page)).toContainText(/nothing (was |has been )?sent/i);
  await expect(dialog(page).getByRole("button", { name: /save to/i })).toHaveCount(0);
  await expectAccessible(page);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /extend to 28 mi/i }).click();
  await expect(count(page, "1 match")).toBeVisible();
  await expect(listing(page, "Willow")).toContainText("Written total fits");
  await button(page, "Undo radius change").click();
  await expect(count(page, "No confirmed matches")).toBeVisible();
  expect(providers.every((provider) => provider === "sample")).toBe(true);
  expect(posts.filter((path) => /purchase-runs|outreach|buyer\/read/.test(path))).toEqual([]);
});

test("two sellers side by side, then a preferred feature and saved filters with no automatic rerun", async ({ page }) => {
  const inventory: string[] = [];
  page.on("request", (r) => { if (r.url().endsWith("/inventory/search")) inventory.push(r.postData() ?? ""); });
  await page.goto("/search");
  await expect(count(page, "1 match")).toBeVisible();
  for (const name of ["Brookside", "Summit"]) {
    await listing(page, name).getByRole("button", { name: /compare/i }).click();
  }
  await button(page, "Compare 2 cars").click();
  for (const token of ["B-114", "S-216", "$32,040", "$30,970", "Heated seats"]) {
    await expect(dialog(page)).toContainText(token);
  }
  await expectAccessible(page);
  await page.keyboard.press("Escape");
  await button(page, "Edit filters").click();
  await dialog(page).getByLabel("Heated seats priority").selectOption("preferred");
  await button(page, "Search practice cars").click();
  await expect(count(page, "2 matches")).toBeVisible();
  await expect(button(page, "Compare 2 cars")).toHaveCount(0);
  await button(page, "Save search").click();
  await dialog(page).getByLabel("Search name").fill("School runs");
  await button(page, "Save filters").click();
  await expect(dialog(page)).toHaveCount(0);
  await page.reload();
  await expect(count(page, "1 match")).toBeVisible();
  const started = inventory.length;
  await button(page, "Saved searches").click();
  await dialog(page).getByRole("button", { name: /^School runs/ }).click();
  await expect(dialog(page).getByLabel("Heated seats priority")).toHaveValue("preferred");
  expect(inventory).toHaveLength(started);
  await button(page, "Search practice cars").click();
  await expect(count(page, "2 matches")).toBeVisible();
  await button(page, "Saved searches").click();
  await button(page, "Remove School runs").click();
  await expect(dialog(page)).toContainText(/no saved searches/i);
});

test("quick fill asks for the price basis and never transmits the original text", async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (req) => { if (req.method() === "POST") sent.push(req.postData() ?? ""); });
  await page.goto("/search");
  await expect(count(page, "1 match")).toBeVisible();
  const before = sent.length;
  await button(page, "Describe a car").click();
  const phrase = dialog(page).getByLabel("Describe what you want");
  await phrase.fill("35 minutes drive");
  await button(page, "Review filters").click();
  await expect(dialog(page).getByRole("alert")).toContainText("miles");
  await phrase.fill("Used Briar Coast Sport, under $27k, prefer AWD");
  await button(page, "Review filters").click();
  await expect(dialog(page)).toContainText(/ad price or the out-the-door total/i);
  await button(page, "Use ad price").click();
  await expect(dialog(page).getByLabel("Price limit")).toHaveValue("27000");
  await expect(dialog(page).getByLabel("AWD priority")).toHaveValue("preferred");
  expect(sent.length).toBe(before);
  await expectAccessible(page);
  await button(page, "Search practice cars").click();
  await expect(count(page, "2 matches")).toBeVisible();
  await expect(listing(page, "Elm Park")).toContainText(/same VIN/i);
  await expect(listing(page, "Pine Ridge")).toContainText(/same VIN/i);
  expect(sent.join(" ")).not.toMatch(/35 minutes|prefer AWD|under \$27k/);
});

test("compare single changes against the same ads before acting, apply one, then undo", async ({ page }) => {
  let requests = 0;
  page.on("request", (r) => { if (r.url().endsWith("/inventory/search")) requests++; });
  await page.goto("/search");
  await expect(count(page, "1 match")).toBeVisible();
  await button(page, "Out the door").click();
  await expect(count(page, "No confirmed matches")).toBeVisible();
  const before = requests;
  await button(page, "Try one change").click();
  const seats = dialog(page).getByRole("article", { name: /heated seats/i });
  const radius = dialog(page).getByRole("article", { name: /28 mi/ });
  await expect(seats).toContainText(/1 match.*1 needs proof/);
  await expect(seats).toContainText(/Summit.*S-216/);
  await expect(radius).toContainText(/1 match.*2 need proof/);
  await expect(radius).toContainText(/Willow.*W-428/);
  await expect(dialog(page)).toContainText("$31,000 out the door");
  await expectAccessible(page);
  expect(requests).toBe(before);
  await seats.getByRole("button").click();
  await expect(count(page, "1 match")).toBeVisible();
  await expect(listing(page, "Summit")).toContainText("Written total fits");
  await expect(page.getByText("Heated seats preferred")).toBeVisible();
  await expect(page.getByText(/Within 25 mi of 77002/)).toBeVisible();
  await button(page, "Undo priority change").click();
  await expect(count(page, "No confirmed matches")).toBeVisible();
  await expect(page.getByText("Heated seats required")).toBeVisible();
  await expect(button(page, "Out the door")).toHaveAttribute("aria-pressed", "true");
});

test("clear empty and offline states preserve a manual path and the exact filters", async ({ page }) => {
  await page.goto("/search");
  await expect(count(page, "1 match")).toBeVisible();
  await button(page, "Edit filters").click();
  await dialog(page).getByLabel("Trim", { exact: true }).fill("Nonexistent");
  await button(page, "Search practice cars").click();
  await expect(count(page, "No confirmed matches")).toBeVisible();
  await expect(page.getByText(/no leads/i).first()).toBeVisible();
  await page.route("**/inventory/search", (route) => route.abort());
  await button(page, "Edit filters").click();
  await button(page, "Search practice cars").click();
  await expect(page.getByRole("alert")).toContainText(/reach|connection/i);
  await expect(count(page, "No confirmed matches")).toHaveCount(0);
  await button(page, "Edit filters").click();
  await expect(dialog(page).getByLabel("Trim", { exact: true })).toHaveValue("Nonexistent");
  await page.keyboard.press("Escape");
  await button(page, "Check an ad").click();
  await expect(dialog(page)).toBeVisible();
});
