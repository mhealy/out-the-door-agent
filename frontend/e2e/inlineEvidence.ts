import { readFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";
import { suggestedDraft } from "../src/shopping/requests";
import { revisedPrice } from "./restoredPrice";

const header = "On Thu, Dec 31, 2026 at 5:00 AM Alex <buyer@shop.example> wrote:";
export const above = "I wrote my answers below. Let me know if you have questions.";
export const end = "Happy to keep this by email.";
const marked = (text: string) => text.replace(/^/gm, "> ");
export const condition = "If you're paying cash, it's 750 more.";

export function inlineCopy(edit?: string, form = false) {
  const backup = JSON.parse(revisedPrice(13));
  const { shopping } = backup.plan;
  const thread = shopping.threads[0];
  const [incoming, earlier] = thread.messages;
  earlier.subject = "";
  const sent = { ...suggestedDraft({ ...thread, messages: [] }, shopping.zip), id: crypto.randomUUID(),
    status: "recorded", messageId: "<request@shop.example>", at: "2026-12-31T11:59:00.000Z" };
  thread.outgoing.push(sent);
  const [hi, car, items, thanks] = sent.body.split("\n\n");
  const answers = [
    "Stock number:", "QT-17", "Selling price:", "$27,720", "Dealer fees:", "$225 doc fee",
    "Required add-ons:", "None", "Sales tax:", "$1,770", "Title and registration:", "$185",
    "Cash out-the-door total:", "$29,900", "Price good until:", "January 8, 2097",
    "Dealer financing, trade-in or special eligibility required (yes or no):", "No",
  ];
  if (edit?.startsWith("annotated")) {
    const field = edit === "annotated total" ? "Cash out-the-door total:" : "Selling price:";
    answers[answers.indexOf(field) + 1] += " [our price before tax and fees]";
    answers[answers.indexOf("Sales tax:") + 1] = "1,770.00 [Maricopa rate]";
    answers[answers.indexOf("Dealer fees:") + 1] = "225.00 [doc fee, same for every customer]";
    answers[answers.indexOf("Title and registration:") + 1] = "185.00 [DMV charges this, we just collect it]";
    answers[answers.length - 1] = "No, same price for everybody." +
      (edit === "annotated exception" ? "\n\nExcept cash buyers." : "");
  }
  if (edit?.startsWith("repeated")) {
    answers[answers.indexOf("Dealer fees:") + 1] = "$225.00. This is our documentation fee.";
    for (let i = 0; i < answers.length - 2; i += 2) {
      answers[i + 1] = answers[i].slice(0, -1) + "? " + answers[i + 1];
    }
    answers[answers.length - 1] =
      "Dealer financing required? No.\nTrade-in required? No.\nSpecial eligibility required? No." +
      (edit === "repeated conflict" ? "\nDealer financing required? Yes." : "");
    if (edit === "repeated title") answers[answers.length - 1] +=
      "\nIf you'd like to proceed, please reply with the full name that should be on the title.";
    if (edit === "repeated example") answers[answers.indexOf("Cash out-the-door total:") + 1] += ". Only an example.";
  }
  if (form) sent.body = [hi, car, ...answers.filter((_, i) => i % 2 === 0), thanks].join("\n");
  const sheet = form
    ? answers.filter((_, i) => i % 2 === 0).map((key, i) => key + "\n" + answers[2 * i + 1]).join("\n\n")
    : earlier.body.replace("28,320", "27,720").replace("30,500", "29,900");
  const body = [above, header, "", marked(hi), marked(car), "Yes. It's in stock.",
    ...(form ? answers.map((line, index) => index % 2 ? line : marked(line)) : [marked(items), sheet]),
    marked(thanks), end].join("\n");
  Object.assign(incoming, {
    body: edit === "insert" ? body.replace(marked(hi), marked(hi) + "\n> " + condition)
      : edit === "cash" ? body.replace(end, condition + "\n" + end)
      : edit === "sold" ? body.replace(end, "It sold this morning.") : body,
    receivedAt: "2026-12-31T12:10:00.000Z", date: "2026-12-31T12:08:00.000Z",
    subject: "Re: " + sent.subject, inReplyTo: sent.messageId, messageId: "<inline@dealer.example>",
  });
  return { backup, incoming, sent, sheet };
}

export async function savedInline(page: Page, offline: boolean, changed: boolean, form?: "annotated" | "repeated") {
  const edit = !changed ? form : form === "annotated" ? "annotated total" : form === "repeated" ? "repeated example" : "cash";
  const { backup, incoming, sent, sheet } = inlineCopy(edit, !!form);
  const car = backup.plan.listings[0];
  car.updated = incoming.receivedAt;
  Object.assign(incoming, { decision: "applied", copiedRequest: sent.id });
  Object.assign(car.offer.quote, { selling_price: "27720", claimed_otd: "29900",
    ...(form && { expires_on: "2097-01-08" }),
    source: [incoming.subject, above, "Yes. It's in stock.", sheet, end].join("\n\n") });
  const click = (name: string) => page.getByRole("button", { name, exact: true }).first().click();
  await click(offline ? "My garage" : "Restore a backup");
  await page.getByRole("dialog").last().locator("input[type=file]").setInputFiles({
    name: "answers.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)),
  });
  await click("Restore a copy");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  if (!offline) {
    await page.reload();
    const board = page.locator(".mail-comparison");
    if (changed) {
      await expect(board).toContainText("$31,000");
      await expect(board).not.toContainText(/30,500|29,900/);
      const focus = page.locator(".mail-focus");
      await expect(focus).toContainText("Check saved price");
      if (form === "repeated") {
        await expect(focus.getByRole("blockquote")).toContainText("Only an example.");
        await expect(page.getByRole("button", { name: /Open West.*Check saved price/ })).toHaveCount(1);
        await expect(page.getByRole("button", { name: "Review final ask" })).toHaveCount(0);
        await click("Review quote request");
        const request = page.getByRole("dialog").getByRole("textbox", { name: "Message", exact: true });
        await expect(request).toHaveValue(/QT-17.*available.*approved.*cash.*85004/);
        await expect(request).not.toHaveValue(/\$|example|29,900|30,500|budget/);
        await click("Close");
      }
    } else await expect(board).toContainText("$29,900");
  }
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Compare", exact: true }).click();
  await expect(page.getByRole("heading", { name: changed ? /East · \$31,000/ : /\$1,100 less at West/ })).toBeVisible();
  if (offline) {
    const download = page.waitForEvent("download");
    await click("Save copy");
    const saved = JSON.parse(await readFile(await (await download).path(), "utf8"));
    expect(saved.version).toBe(13);
    expect(saved.plan.shopping.threads[0].messages[0]).toMatchObject({
      decision: "applied", copiedRequest: sent.id, body: incoming.body,
    });
  }
}
