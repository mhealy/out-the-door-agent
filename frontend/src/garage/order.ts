import { amountSchema, cents } from "./model";
import { money } from "./ui";
import { orderDifference, type Sheet } from "./visit";

export type Mark = "same" | { amount: string } | null;
export type Addition = { id: string; name: string; amount: string; credit: boolean };

export function validAmount(input: string, positive: boolean) {
  return amountSchema.safeParse(input).success && (!positive || cents(input) > 0);
}

// Each figure is signed integer cents. A removed discount raises the cost.
// A missing decision is never a zero or an implicit match to the quote.
export function auditOrder(sheet: Sheet, marks: Mark[], additions: Addition[], total: string) {
  const quoted = sheet.lines.map(({ name, amount, credit }, i) => {
    const sign = credit ? -1 : 1;
    const original = sign * cents(amount);
    const mark = marks[i];
    const actual = mark === "same" ? original :
      mark && validAmount(mark.amount, i === 0) ? sign * cents(mark.amount) : null;
    return { name, original, actual };
  });
  const added = additions.map(({ name, amount, credit }) => ({
    name: name.trim(), original: 0,
    actual: name.trim() && validAmount(amount, true) ? (credit ? -1 : 1) * cents(amount) : null,
  }));
  const lines = [...quoted, ...added];
  const checked = quoted.filter((line) => line.actual !== null).length;
  const changes = lines.flatMap(({ name, original, actual }) =>
    actual !== null && actual !== original ? [{ name, original, actual, delta: actual - original }] : []);
  const incomplete = lines.filter((line) => line.actual === null).length;
  const itemTotal = incomplete ? null : lines.reduce((sum, line) => sum + line.actual!, 0);
  const totalChange = orderDifference(sheet.total, total);
  const remainder = totalChange !== null && itemTotal !== null ? cents(total) - itemTotal : null;
  return { checked, incomplete, itemTotal, changes, totalChange, remainder };
}

export type Audit = ReturnType<typeof auditOrder>;
export const dollars = (value: number) => money(value / 100, true);

export function orderQuestions(sheet: Sheet, audit: Audit, vehicleMismatch: boolean) {
  const questions = [
    `Could we go over the buyer’s order for the ${sheet.vehicle}?`,
    `My written cash quote is ${money(sheet.total, true)} before any trade, down payment or financing.`,
  ];
  if (vehicleMismatch) questions.push("The vehicle ID differs. Which vehicle does the order cover?");
  for (const { name, original, actual } of audit.changes) {
    const item = name.replace(/\s+/g, " ");
    questions.push(`Why does ${item} show ${dollars(actual)} on the order instead of ${dollars(original)}?`);
  }
  if (audit.remainder) {
    questions.push(`The entered line items are ${dollars(Math.abs(audit.remainder))} ${audit.remainder > 0 ? "below" : "above"} the order total. Can you reconcile them?`);
  } else if (audit.totalChange && audit.incomplete) {
    questions.push(`What accounts for the ${dollars(Math.abs(audit.totalChange))} difference in the total?`);
  }
  return [...questions, "Please confirm the full itemized cash price in writing."].join("\n\n");
}
