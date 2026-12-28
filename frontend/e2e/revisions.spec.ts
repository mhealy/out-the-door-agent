import { expect, test } from "@playwright/test";
import { expectAccessible } from "./inspection";

function practice() {
  const time = (day: number) => `2026-11-${day}T16:00:00Z`;
  const car = { dealer: "Sunnyvale Honda", vehicle: "2026 Civic Sport", reference: "NY-024" };
  function worksheet(first: boolean, text: string) {
    const product = first ? "Optional window tint" : "Required window tint";
    return {
      reviewed: true, terms: "cash", expires_on: null, addons: first ? "none" : "listed",
      claimed_otd: "27125", selling_price: first ? "24500" : "24050",
      charges: [
        { kind: "dealer", name: "Doc fee", amount: "225" },
        { kind: "government", name: "Tax", amount: "2400" },
        { kind: first ? "optional" : "addon", name: product, amount: "450" },
      ],
      source: [
        "Stock #NY-024. Selling price " + (first ? "$24,500." : "$24,050."),
        "Doc fee $225. Tax $2,400.", product + " $450.",
        "No financing or trade-in required.", "Your cash OTD is $27,125.", text,
      ].join("\n"),
    };
  }
  const old = "Pickup at either store.";
  const latest = worksheet(false, "Pickup at our downtown store.");
  const plan = {
    id: "57a92f3c-68d0-4c11-8cc6-1ba454b1fc69", revision: 1, location: "", updated: time(16),
    name: car.vehicle, budget: "28000", listings: [{
      dealer: car.dealer, vehicle: car.vehicle, color: "Blue", notes: "Buyer only.", miles_away: null, url: "", updated: time(16),
      offer: { id: "ny", reference: car.reference, quote: latest, advertised_price: "23499" },
      history: [
        { ...car, at: time(15), quote: worksheet(false, old) },
        { ...car, at: time(14), quote: worksheet(true, old) },
        { ...car, reference: "NY-015", vehicle: "2026 Civic LX", at: time(13), quote: {
          ...worksheet(true, ""), source: "Separate car <tag>.", claimed_otd: "23456",
        } },
      ],
    }],
  };
  return { format: "out-the-door", version: 1, plan };
}

test("history compares any pair, explains an offset and keeps older language private", async ({ page }) => {
  const posts: string[] = [];
  page.on("request", (r) => { if (r.method() === "POST") posts.push(r.postData() ?? ""); });
  await page.goto("/");
  await page.getByRole("button", { name: "My garage" }).click();
  await page.getByRole("dialog").locator("input[type=file]").setInputFiles({
    name: "revisions.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(practice())),
  });
  await page.getByRole("button", { name: "Restore a copy" }).click();
  await expect(page.getByText("1 of 1 comparable")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: /Review Sunnyvale/ }).click();
  const panel = page.getByRole("region", { name: "Quote changes" });
  await expect(panel).toContainText("Only the dealer text changed");
  const earlier = panel.getByRole("combobox", { name: "Earlier quote" });
  const later = panel.getByRole("combobox", { name: "Later quote" });
  await expect(earlier).toHaveValue("2");
  await expect(later).toHaveValue("3");
  const wording = panel.locator("summary").filter({ hasText: "Compare dealer wording" });
  await wording.click();
  await expect(panel.locator("mark")).toHaveText(["either", "our downtown"]);
  await earlier.selectOption("1");
  await expect(panel).toContainText("Written total unchanged");
  await expect(panel).toContainText("$450.00 lower");
  await expect(panel).toContainText("Optional product · $450.00");
  await expect(panel).toContainText("Required add-on · $450.00");
  await expect(panel).not.toContainText("saved $");
  await wording.click();
  await expect(panel).toContainText("Change 1 of 3");
  await expect(panel.locator("mark.active")).toHaveText(["$24,500", "$24,050"]);
  await panel.getByRole("button", { name: "Next wording change" }).click();
  await expect(panel.locator("mark.active")).toHaveText(["Optional", "Required"]);
  await panel.getByRole("button", { name: "Next wording change" }).click();
  await expect(panel.locator("mark.active")).toHaveText(["either", "our downtown"]);
  await expectAccessible(page);
  await later.selectOption("2");
  await expect(panel).toContainText("Written total unchanged");
  await wording.click();
  await expect(panel).toContainText("Change 1 of 2");
  await expect(panel).not.toContainText("downtown");
  await earlier.selectOption("0");
  await expect(panel).toContainText("Different vehicle");
  await expect(panel).toContainText("NY-015");
  await expect(panel).not.toContainText(/higher|lower|change 1 of/i);
  await expect(panel.locator("summary")).toHaveCount(0);
  await expectAccessible(page);
  expect(posts.join("\n")).not.toMatch(/NY-015|either store|Buyer only|Separate car|24,500/);
});
