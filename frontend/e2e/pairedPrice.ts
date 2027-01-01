import { expect, type Page } from "@playwright/test";
import { printedCashVisit } from "./inspection";
import { revisedPrice } from "./restoredPrice";

const notes = {
  sold: "That car has already sold.",
  change: "Original $31,500 still stands with your bank.",
  loan: "The sales desk hasn't approved these numbers yet.",
  valid: "Original $30,500 still stands with your bank.",
  waiver: "The delivery fee is waived only for members.",
};
export const loanExamples = ["sold", "change", "loan", "valid", "waiver"] as const;
type Example = typeof loanExamples[number];

export function pairedBackup(note: string) {
  const backup = JSON.parse(revisedPrice(10));
  delete backup.plan.shopping;
  backup.plan.budget = "30700";
  const west = backup.plan.listings[0];
  const { dealer, vehicle, color, updated, offer: { reference, quote } } = west;
  west.offer.advertised_price = "32000";
  west.dealerOption = {
    id: crypto.randomUUID(), at: "2026-12-31T13:00:00Z", basis: updated, reference, color, dealer, vehicle,
    quote: { ...quote, selling_price: "27820", claimed_otd: "30000", terms: "finance",
      source: quote.source.replace("28,320", "27,820").replace("30,500", "30,000")
        .replace("No dealer financing or trade-in required.", "Dealer financing required.") + "\n" + note },
  };
  return backup;
}

export async function loadPair(page: Page, offline: boolean, backup: ReturnType<typeof pairedBackup>) {
  const modal = page.getByRole("dialog").last();
  await page.getByRole("button", { name: offline ? "My garage" : "Restore a backup", exact: true }).first().click();
  await modal.locator("input[type=file]").setInputFiles({
    name: "prices.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)),
  });
  await modal.getByRole("button", { name: "Restore a copy" }).click();
  await expect(modal).toHaveCount(0);
}

export async function restoredPair(page: Page, offline: boolean, kind: Example) {
  const held = kind === "sold" || kind === "change";
  const note = notes[kind];
  const modal = page.getByRole("dialog").last();
  await loadPair(page, offline, pairedBackup(note));
  const heading = page.getByRole("heading", { name: held ? "$300 over budget" : /Price gap.*500/ });
  await expect(heading).toBeVisible();
  if (!offline) await page.reload();
  await expect(heading).toBeVisible();
  if (held) {
    await expect(page.locator(".brief")).not.toContainText(/30,500|30,000|[$]500|[$]200/);
    await expect(page.locator(".brief")).toContainText(/East has the lowest reviewed cash total at .*31,000/);
    await expect(page.getByText(/1 of 2 comparable/)).toBeVisible();
  }
  const west = page.getByRole("button", { name: /^Review West/ });
  if (held) {
    await expect(west).toContainText("Both prices on hold");
    await expect(west).not.toContainText(/30,500|30,000|My lender/);
  } else await expect(west).toContainText("$30,500");
  if (kind === "waiver" || kind === "loan") {
    await expect(west).toContainText("Dealer loan on hold");
    await expect(west).not.toContainText("$30,000");
  }
  await west.click();
  const options = modal.getByRole("region", { name: "Lender prices" });
  await expect(options).toBeVisible();
  await expect(options.getByRole("link", { name: "Compare both prices" })).toHaveCount(kind === "valid" ? 1 : 0);
  if (kind === "waiver" || kind === "loan") {
    await expect(options.locator(".payment-amounts")).toHaveCount(0);
  }
  if (kind === "waiver") {
    await expect(options.getByText(note, { exact: true })).toBeVisible();
    await expect(options).toContainText("Check the waiver");
    await expect(options).not.toContainText("Both prices on hold");
  }
  const visit = modal.getByRole("link", { name: "Dealer visit sheet" });
  if (held) {
    await expect(visit).toHaveCount(0);
    await expect(options.getByText(note, { exact: true })).toBeVisible();
    await expect(modal.getByRole("button", { name: "Review and confirm" })).toHaveCount(0);
    await modal.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("button", { name: /^Review East/ }).click();
  }
  await visit.click();
  const sheet = await printedCashVisit(page, held ? "QT-22" : "QT-17");
  expect(sheet).toContain(held ? "31,000" : "30,500");
  expect(sheet).not.toContain("30,000");
  if (held) expect(sheet).not.toMatch(/West|QT-17|30,500/);
}
