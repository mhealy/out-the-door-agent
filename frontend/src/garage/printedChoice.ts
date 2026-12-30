import { amountSchema, type Quote } from "./model";
import type { Check } from "./review";
import { matchesWrittenLines } from "./writtenLines";

export type PrintedChoice = { claimed_otd: string } | { selling_price: string };

// A printed equation can identify a row. Only the buyer can confirm what
// it covers. Never suggest a row after a contradictory edit or restriction.
const routine = new Set(["review", "price", "total", "terms", "addons", "dealer", "government", "unassigned"]);

export function printedChoice(original: Quote, check: Check, draft: Quote = original) {
  const table = check.written_lines;
  if (!table || Number(table.difference) !== 0 || check.payment_pitch || check.deposit_request ||
    check.restrictions?.length || check.issues.some((i) => i.topic || !routine.has(i.code)) ||
    draft.source !== original.source || [draft.selling_price, draft.claimed_otd].some((n) => n && !amountSchema.safeParse(n).success) ||
    !matchesWrittenLines(original, table) || !matchesWrittenLines(draft, table)) return;

  for (const [role, field] of [["price", "selling_price"], ["total", "claimed_otd"]] as const) {
    if (original[field] || draft[field] || !check.issues.some((i) => i.code === role)) continue;
    return table.lines.find((line) => line.kind === role);
  }
}

export function printedQuestion(amount: string, stock: string, zip?: string) {
  const car = stock ? " for stock " + stock : "";
  const location = zip ? " for ZIP " + zip : "";
  return "Does the printed " + amount + " include all required fees, products, taxes and registration" + location +
    ", before any deposit, trade or down payment? Can I pay that cash price" + car +
    " without dealer financing or special eligibility?";
}
