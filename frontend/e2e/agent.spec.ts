import { expect, test, type Page, type Locator } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const byName = (scope: Page | Locator, name: string) => scope.getByRole("button", { name, exact: true });
const dealer = (page: Page, name: string) =>
  page.locator(".purchase-dealer-grid > article").filter({ hasText: name });

async function assess(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.map((v) => [v.id, v.nodes.slice(0, 4).map((n) => n.target)])).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test("guided agent persists individual approvals, compares replies and investigates an add-on", async ({ page }) => {
  const deliveries: string[] = [];
  let allowResume!: () => void;
  const waiting = new Promise<void>((resolve) => { allowResume = resolve; });
  await page.route("**/agent-runs/*/resume", async (route) => {
    await waiting;
    await route.continue();
  }, { times: 1 });
  page.on("request", (req) => {
    if (req.method() === "POST" && req.url().endsWith("/approve")) deliveries.push(req.url());
  });
  await page.goto("/agent");
  await expect(page.getByText("Sample mode", { exact: true })).toBeVisible();
  await byName(page, "Search inventory").click();
  for (const name of ["Baytown Hyundai", "Houston Hyundai", "Katy Hyundai"]) {
    await page.getByRole("checkbox", { name: "Select " + name }).check();
  }
  await assess(page);
  await byName(page, "Start buying agent").click();
  await expect(page.getByRole("heading", { name: "Buying agent", exact: true })).toBeVisible();
  await expect(page).toHaveURL(/agent\?purchase=.+/);
  const url = page.url();
  const first = dealer(page, "Baytown Hyundai");
  await byName(first, "Review approval").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Exact message");
  await expect(dialog).toContainText("KM8JCDD10SU000001");
  await byName(dialog, "Close").click();
  expect(deliveries).toHaveLength(0);

  for (const name of ["Baytown Hyundai", "Houston Hyundai", "Katy Hyundai"]) {
    const card = dealer(page, name);
    await byName(card, "Review approval").click();
    await expect(dialog).toContainText(name);
    await byName(dialog, "Approve & send").click();
    if (name.startsWith("Baytown")) {
      try {
        await expect(byName(dialog, "Release dealer response")).toBeDisabled();
      } finally { allowResume(); }
    }
    await expect(byName(dialog, "Release dealer response")).toBeEnabled();
    if (name.startsWith("Baytown")) {
      await page.reload();
      await byName(card, "View dealer interaction").click();
    }
    await byName(dialog, "Release dealer response").click();
    if (name.startsWith("Katy")) {
      // This dealer needs a new review. The previous action is now obsolete.
      await expect(card).toContainText("Follow-up ready for review");
      await expect(dialog).toHaveCount(0);
    } else {
      await expect(dialog).toContainText("Dealer response analyzed");
      await byName(dialog, "Close").click();
    }
  }

  await expect(page.getByText("2 verified offers")).toBeVisible();
  await expect(page.getByText("1 incomplete offer")).toBeVisible();
  await expect(page.getByText("$40,315.00 written OTD", { exact: true })).toBeVisible();
  await byName(dealer(page, "Katy Hyundai"), "Review approval").click();
  await expect(dialog).toContainText("Review dealer follow-up");
  await byName(dialog, "Close").click();
  expect(new Set(deliveries).size).toBe(3);
  expect(deliveries).toHaveLength(3);
  await byName(page, "Investigate Ceramic Shield").click();
  await expect(page.getByText("INDEPENDENT RESEARCH", { exact: true })).toBeVisible();
  await assess(page);
  await page.getByRole("link", { name: "Overview" }).click();
  await expect(page.getByText("Sample purchase", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Agent demo" }).click();
  await page.getByRole("link", { name: "Resume latest demo" }).click();
  await expect(page).toHaveURL(url);
  await expect(page.getByText("INDEPENDENT RESEARCH", { exact: true })).toBeVisible();
  expect(deliveries).toHaveLength(3);
});

test("the quote lab analyzes sample replies without a model key", async ({ page }) => {
  await page.goto("/agent");
  await page.getByRole("link", { name: "Quote lab" }).click();
  await byName(page, "Analyze response").click();
  await expect(page.getByRole("heading", { name: "Dealer-stated quote facts" })).toBeVisible();
  await expect(page.getByText("$40,415.00", { exact: true }).first()).toBeVisible();
  await assess(page);
});
