import { expect, test, type Page } from "@playwright/test";
import { above, condition, end, inlineCopy, savedInline } from "./inlineEvidence";
import { expectAccessible } from "./inspection";
import { click, dialog, review } from "./shoppingInbox";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function receive(page: Page, edit?: string, form = false) {
  const { backup, incoming } = inlineCopy(edit, form);
  await page.goto("/inbox");
  await click(page, "Restore a backup");
  await dialog(page).locator("input[type=file]").setInputFiles({
    name: "inline.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)),
  });
  await click(page, "Restore a copy");
  await expect(dialog(page)).toHaveCount(0);
  const board = page.locator(".mail-comparison");
  await expect(board).toContainText("$31,000");
  await expect(board).not.toContainText(/\$30,500|\$29,900/);
  return { board, focus: page.locator(".mail-focus"), original: incoming.body };
}

for (const form of [false, true]) test("review all inline answers before changing the winner" + (form ? " · form" : ""), async ({ page }) => {
  const { board, focus, original } = await receive(page, undefined, form);
  await expect(focus).toContainText("between lines");
  const answers = focus.getByRole("region", { name: "Inline answers to check" });
  await expect(answers).toContainText(above);
  await expect(answers).toContainText(end);
  await expect(answers).toBeVisible();
  expect(await answers.evaluate((box) => box.scrollHeight <= box.clientHeight + 1)).toBe(true);
  await expect(answers).toContainText("$29,900");
  await expect(answers).not.toContainText(/Hello|Please send a written|> /);
  if (form) {
    await expect(answers.getByRole("term")).toHaveCount(9);
    await expect(answers.getByRole("term").nth(6)).toHaveText("Cash out-the-door total:");
    await expect(answers.getByRole("definition").nth(6)).toHaveText("$29,900");
  } else await expect(answers.getByRole("term")).toHaveCount(0);
  await expect(answers).toContainText(/Email subject.*QT-17/);
  await expect(button(page, "Review price")).toHaveCount(0);
  await focus.getByText("Read the original reply", { exact: true }).click();
  await expect(focus.getByRole("region", { name: "Original email text" })).toHaveText(original);
  await expectAccessible(page);
  await click(page, "Check inline answers");
  await expect(focus).toContainText("Checking the inline answers");
  await expect(button(page, "Review price")).toBeVisible();
  await click(page, "Check the whole email");
  await expect(button(page, "Review price")).toHaveCount(0);
  await click(page, "Check inline answers");
  await expect(board).not.toContainText("$29,900");
  await review(page);
  await page.reload();
  await expect(board).toContainText("$29,900");
  await expect(board).not.toContainText("$30,500");
  await expect(page.locator(".mail-history")).toContainText("written cash out-the-door quote");
});

for (const edit of ["insert", "cash"]) test("a condition in the inline email blocks the old and new prices · " + edit, async ({ page }) => {
  const { board, focus } = await receive(page, edit);
  if (edit === "insert") {
    await expect(focus).toContainText("Check the quoted text");
    await expect(button(page, "Check inline answers")).toHaveCount(0);
  } else {
    const answers = focus.getByRole("region", { name: "Inline answers to check" });
    await expect(answers).toContainText(condition);
    expect(await answers.evaluate((box) => box.scrollHeight <= box.clientHeight + 1)).toBe(true);
    await click(page, "Check inline answers");
    await expect(focus).toContainText("conflicting instructions about required financing");
    await expect(focus.locator("blockquote:visible")).toHaveText([condition, "No dealer financing or trade-in required."]);
  }
  await expect(focus).toContainText(condition);
  await expect(button(page, "Review price")).toHaveCount(0);
  await page.reload();
  await expect(board).toContainText("$31,000");
  await expect(board).not.toContainText(/\$30,500|\$29,900/);
});

for (const changed of [true, false]) test("saved inline answers " + (changed ? "changed" : "intact"), async ({ page }) => {
  await page.goto("/inbox");
  await savedInline(page, false, changed);
});

test("a final sale notice after all inline prices keeps the other dealer ahead", async ({ page }) => {
  const { focus, board } = await receive(page, "sold");
  await expect(focus).toContainText("This offer may be gone");
  await expect(focus.locator("blockquote:visible")).toContainText("It sold this morning.");
  await expect(button(page, "Review price")).toHaveCount(0);
  await expect(button(page, "Review follow-up")).toHaveCount(0);
  await expect(button(page, "Correct figures")).toHaveCount(0);
  await click(page, "Retire offer");
  await expect(dialog(page)).toContainText("west@dealer.example");
  await click(page, "Retire and stop");
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Open West.*Retired/ })).toBeVisible();
  await page.reload();
  await expect(board).toContainText("$31,000");
  await expect(board).not.toContainText(/\$30,500|\$29,900/);
});

for (const example of ["annotated", "annotated total", "annotated exception"])
  test("check which field an inline note qualifies · " + example, async ({ page }) => {
    const { board, focus } = await receive(page, example, true);
    const answers = focus.getByRole("region", { name: "Inline answers to check" });
    await expect(answers).toContainText("our price before tax and fees");
    await expect(answers).toContainText("No, same price for everybody.");
    await click(page, "Check inline answers");
    await expect(board).not.toContainText(/\$30,500|\$29,900/);
    if (example === "annotated") {
      await expect(button(page, "Review price")).toBeVisible();
      await review(page);
      await expect(page.locator(".mail-toast")).toContainText("Price saved.");
      await page.reload();
      await expect(board).toContainText("$29,900");
      await expect(board).not.toContainText("$30,500");
      return;
    }
    const risk = example === "annotated total" ? /our price before tax and fees/ : /Except cash buyers/;
    await expect(focus.locator("blockquote:visible").first()).toContainText(risk);
    await expect(button(page, "Review price")).toHaveCount(0);
    await page.reload();
    await expect(board).toContainText("$31,000");
    await expect(board).not.toContainText(/\$30,500|\$29,900/);
  });

for (const example of ["repeated", "repeated title", "repeated example", "repeated conflict"])
  test("verify the whole reply even when the seller echoes the form · " + example, async ({ page }) => {
    const { board, focus } = await receive(page, example, true);
    const answers = focus.getByRole("region", { name: "Inline answers to check" });
    await expect(answers).toContainText("Dealer fees? $225.00");
    await expect(answers).toContainText("Cash out-the-door total? $29,900");
    await expect(answers).toContainText("Special eligibility required? No.");
    await click(page, "Check inline answers");
    await expect(board).not.toContainText(/\$30,500|\$29,900/);
    if (example === "repeated") {
      await review(page);
      await expect(board).toContainText("$29,900");
      await page.reload();
      await expect(board).toContainText("$29,900");
      await expect(board).not.toContainText("$30,500");
      return;
    }
    if (example === "repeated title") {
      await expect(focus).toContainText("personal details");
      await expect(button(page, "Review follow-up")).toHaveCount(0);
    } else if (example === "repeated example") {
      await expect(focus).toContainText("Check what was offered");
      await expect(focus.locator("blockquote:visible")).toContainText("Only an example.");
    } else {
      await expect(focus).toContainText("Dealer financing required? Yes.");
      await expect(focus).toContainText("Dealer financing required? No.");
    }
    await expect(button(page, "Review price")).toHaveCount(0);
    await page.reload();
    await expect(board).toContainText("$31,000");
    await expect(board).not.toContainText(/\$30,500|\$29,900/);
  });

for (const changed of [false, true]) test("repeated answers saved · " + (changed ? "example" : "confirmed"), async ({ page }) => {
  await page.goto("/inbox");
  await savedInline(page, false, changed, "repeated");
});
