import { readFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";
import { loadPair, pairedBackup } from "./pairedPrice";

export const losePair = ["file", "remove", "edit", "clean"] as const;
type Step = typeof losePair[number];

export async function lostPair(page: Page, offline: boolean, step: Step) {
  const clean = step === "clean";
  const note = clean ? "This offer is subject to manager approval." : "That car has already sold.";
  const backup = pairedBackup(note);
  const modal = page.getByRole("dialog").last();
  const button = (name: string) => page.getByRole("button", { name, exact: true }).first();
  const west = page.getByRole("button", { name: /^Review West/ });
  const gap = page.getByRole("heading", { name: /Price gap.*500/ });
  const check = async () => {
    await expect(west).toContainText("New quote needed");
    await expect(gap).toHaveCount(0);
    await expect(page.locator(".brief")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Review East/ })).toContainText(/31,000.*Over budget/);
    await expect(page.getByText("1 of 2 comparable")).toBeVisible();
    await expect(west).not.toContainText(/Lowest cash|My lender|30,000/);
    await west.click();
    await expect(modal).toContainText("New written quote needed");
    await expect(modal).not.toContainText(/Review and confirm|Dealer visit sheet|Compare both prices|Review both prices/);
    await button("Close").click();
  };
  const sent: string[] = [];
  page.on("request", (r) => { if (r.method() === "POST") sent.push(r.postData() ?? ""); });

  if (step === "remove" || step === "edit") {
    await button(offline ? "My garage" : "Restore a backup").click();
    await modal.locator("input[type=file]").setInputFiles({
      name: "redact.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)),
    });
    await button("Review active offers").click();
    const source = modal.getByRole("textbox", { name: "Financing text for West" });
    const text = await source.inputValue();
    expect(text).toContain(note);
    const warning = modal.getByText(/West will need a new written quote/);
    await source.fill("");
    await expect(warning).toBeVisible();
    await button("Undo edits").click();
    await expect(source).toHaveValue(text);
    await expect(warning).toHaveCount(0);
    await source.fill(step === "edit" ? text.replace(note, "Private note removed.") : "");
    await expect(warning).toBeVisible();
    await button("Restore a copy").click();
    await expect(modal).toHaveCount(0);
  } else {
    await loadPair(page, offline, backup);
    if (clean) await expect(gap).toBeVisible();
    else await expect(west).toContainText("Both prices on hold");
    await west.click();
    await button("File financing price in history").click();
    if (!clean) await expect(modal).toContainText("will still need a new written quote");
    await button("Move to history").click();
    await expect(modal).toHaveCount(0);
    if (clean) {
      if (!offline) await page.reload();
      await expect(gap).toBeVisible();
      await west.click();
      await expect(modal.getByRole("link", { name: "Dealer visit sheet" })).toBeVisible();
      return;
    }
  }
  await check();
  if (!offline) {
    await page.reload();
    await check();
    await button("My garage").click();
  }
  const download = page.waitForEvent("download");
  if (offline) await button("Save copy").click();
  else await modal.getByRole("button", { name: /^Download backup for / }).first().click();
  const file = await readFile(await (await download).path(), "utf8");
  const copy = JSON.parse(file);
  expect(copy.version).toBe(12);
  expect(copy.plan.listings[0].needsNewQuote).toBe(true);
  if (step !== "file") {
    expect(file).not.toContain(note);
    expect(sent.join()).not.toMatch(/already sold|Private note removed|dealer_option":\s*\{/);
  } else expect(file).toContain(note);

  await page.reload();
  await button("My garage").click();
  await modal.locator("input[type=file]").setInputFiles({
    name: "copy.json", mimeType: "application/json", buffer: Buffer.from(file),
  });
  await button("Restore a copy").click();
  await expect(modal).toHaveCount(0);
  await check();

  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "Financing", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Start with a price" })).not.toContainText("West");
  await nav.getByRole("link", { name: "Compare", exact: true }).click();
  await expect(page.getByRole("heading", { name: /East · \$31,000/ })).toBeVisible();
  await page.getByRole("region", { name: "Missing dealer update" }).getByRole("button", { name: "Add current quote" }).click();
  const text = modal.getByRole("textbox", { name: "Dealer text", exact: true });
  const old = backup.plan.listings[0].offer.quote.source;
  const current = old.replace("28,320", "29,320").replace("30,500", "31,500");
  for (const evidence of [old, current]) {
    await text.fill(evidence);
    await button("Find figures").click();
    await button("Use these figures").click();
    await expect(button("Save revision")).toBeDisabled();
    await modal.getByRole("checkbox", { name: /after the missing update/ }).check();
    await button("Save revision").click();
    if (evidence === old) await expect(modal.getByRole("alert")).toContainText("new written quote");
  }
  await expect(modal).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Price difference" })).toContainText("$500 less at East");
  await expect(page.getByRole("region", { name: "Missing dealer update" })).toHaveCount(0);
  if (step !== "file") expect(sent.join()).not.toMatch(/already sold|Private note removed/);
}
