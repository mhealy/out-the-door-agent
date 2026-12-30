import { amountSchema, cents } from "./model";
import { subtotal, type Part } from "./orderGrouping";
import { money } from "./ui";
import { orderDifference, orderReference, type Sheet } from "./visit";
import { vinWarning } from "./vehicleReference";

export type Mark = "same" | { amount: string; parts?: Part[] } | null;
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
      mark && validAmount(mark.amount, i === 0) && (!mark.parts || subtotal(mark.parts) === mark.amount)
        ? sign * cents(mark.amount) : null;
    return { name, original, actual };
  });
  const added = additions.map(({ name, amount, credit }) => ({
    name: name.trim(), original: 0,
    actual: name.trim() && validAmount(amount, true) ? (credit ? -1 : 1) * cents(amount) : null,
  }));
  const lines = [...quoted, ...added];
  const checked = quoted.filter((line) => line.actual !== null).length;
  const changes = lines.flatMap(({ name, original, actual }, i) =>
    actual !== null && actual !== original
      ? [{ name, original, actual, delta: actual - original, separate: i >= quoted.length }] : []);
  const matchedGroups = quoted.flatMap(({ name, original, actual }, i) => {
    const mark = marks[i];
    if (actual !== original || !mark || mark === "same" || !mark.parts) return [];
    return [{ name, parts: mark.parts.map(part => part.amount), amount: mark.amount }];
  });
  const incomplete = lines.filter((line) => line.actual === null).length;
  const itemTotal = incomplete ? null : lines.reduce((sum, line) => sum + line.actual!, 0);
  const totalChange = orderDifference(sheet.total, total);
  const remainder = totalChange !== null && itemTotal !== null ? cents(total) - itemTotal : null;
  return { checked, incomplete, itemTotal, changes, totalChange, remainder, matchedGroups };
}

export type Audit = ReturnType<typeof auditOrder>;
export const dollars = (value: number) => money(value / 100, true);

export type VisitFinding = { detail: string; question: string };

// Only these differences travel from the local order check to the contract
// screen and its private printout. Never attach an entered ID or a line label.
export function visitFindings(sheet: Sheet, audit: Audit, entered: string): VisitFinding[] {
  const findings: VisitFinding[] = [];
  const id = orderReference(sheet.reference, entered);
  const warning = vinWarning(entered, sheet.vehicle);
  if (id !== "same" || warning) findings.push({
    detail: id === "different" ? "Vehicle ID differs between the order and quote."
      : warning ? "Check the VIN on the order against the car."
      : "The vehicle ID hasn’t been matched to the order.",
    question: "Can we match the vehicle ID on the quote, order and contract to the car?",
  });
  const { totalChange, changes, incomplete, remainder } = audit;
  if (totalChange) {
    const gap = dollars(Math.abs(totalChange));
    const direction = totalChange > 0 ? "above" : "below";
    findings.push({
      detail: `The order is ${gap} ${direction} the quote.${remainder === totalChange ? " The difference is unexplained by the checked lines." : ""}`,
      question: `Why is the order total ${gap} ${direction} the written quote?`,
    });
  } else if (totalChange == null) findings.push({
    detail: "The order total hasn’t been checked.",
    question: "What is the total on the order before down payment, trade and financing?",
  });
  if (remainder && remainder !== totalChange) findings.push({
    detail: `The order lines leave ${dollars(Math.abs(remainder))} unexplained.`,
    question: "Could you reconcile the itemized costs with the order total?",
  });
  if (changes.length) findings.push({
    detail: `${changes.length} changed item${changes.length === 1 ? "" : "s"}${totalChange === 0 ? " despite matching totals" : " on the order"}.`,
    question: "Could you explain every changed fee, product and credit on the order?",
  });
  if (incomplete) findings.push({
    detail: `${incomplete} unchecked order item${incomplete === 1 ? "" : "s"}.`,
    question: "Can we review the remaining order items against the quote?",
  });
  return findings;
}

export function orderQuestions(sheet: Sheet, audit: Audit, vehicleMismatch: boolean) {
  const questions = [
    "Could we review the buyer’s order for " + (sheet.vehicle ? "the " + sheet.vehicle : "this vehicle") + "?",
    audit.changes.length && audit.totalChange === 0 && audit.remainder === 0
      ? "The quote and order have the same total of " + money(sheet.total, true) + ", but the charges changed."
      : (sheet.financingRequired ? "My quote with dealer financing is " : "My cash quote is ") +
          money(sheet.total, true) + " before trade, down payment or loan interest.",
  ];
  if (vehicleMismatch) questions.push("The vehicle ID differs. Which vehicle does the order cover?");
  for (const { name, original, actual, separate } of audit.changes) {
    const item = name.replace(/\s+/g, " ");
    const nameForSentence = item.charAt(0).toUpperCase() + item.slice(1);
    const changed = nameForSentence + " changed from " + dollars(original) + " to " + dollars(actual) + ".";
    if (/\b(tax(?:es)?|title|registration|license plates?|ttl|tt&l|dmv)\b/i.test(item)) {
      questions.push(separate && actual > 0
        ? nameForSentence + " is listed separately at " + dollars(actual) + ". Was that included in the quoted fees?"
        : changed + " Which registration address and tax rate did you use?");
    } else if (original === 0 && actual > 0) {
      questions.push(nameForSentence + " adds " + dollars(actual) + ". Is it required? What would the total be without it?");
    } else if (original === 0 && actual < 0) {
      questions.push(nameForSentence + " reduces the total by " + dollars(-actual) + ". What conditions apply?");
    } else {
      questions.push(changed + " What accounts for that difference?");
    }
  }
  if (audit.remainder) {
    questions.push(`The entered line items are ${dollars(Math.abs(audit.remainder))} ${audit.remainder > 0 ? "below" : "above"} the order total. Can you reconcile them?`);
  } else if (audit.totalChange && audit.incomplete) {
    questions.push(`What accounts for the ${dollars(Math.abs(audit.totalChange))} difference in the total?`);
  }
  const confirm = sheet.financingRequired
    ? "Please confirm the itemized price with dealer financing, required loan terms and any early payoff costs in writing."
    : "Please confirm the final itemized cash price in writing.";
  return [...questions, confirm].join("\n\n");
}
