import { amountSchema, cents } from "./model";
import type { Addition, Mark } from "./order";
import { suggestedGroups } from "./orderGrouping";
import type { Sheet } from "./visit";

export type PriceToken = {
  start: number; raw: string; before: string; after: string;
  amount: string; negative: boolean; label: string;
};

export type Choice = { field: string; name: string };
export type CapturedOrder = { marks: Mark[]; additions: Addition[]; amount: string };

// This is a local transcribing aid for a document the buyer already has.
// Require a currency sign or an explicit cents column. Never convert an
// order number, a VIN fragment, a date or an APR into a suggested price.
const price = /(?<![\p{L}\p{N}\p{Sc}_.#\/])(?<!\d,)(?:\([ \t]{0,8})?(?:[-−][ \t]{0,8})?(?:\$[ \t]{0,8})?(?:[-−][ \t]{0,8})?((?:\d{1,3}(?:,\d{3}){1,2}|\d{1,8})(?:\.\d{1,2})?)\)?(?![\p{L}\p{N}_]|[,.]\d)/gu;

// PDF copying and OCR can insert spaces inside an amount or leave just
// the right half of a range. Prefer a missed token to a truncated price.
function ambiguousPrice(before: string, raw: string, after: string) {
  if (!raw.includes("$") && /\d\s*[,.\-−–—]?\s*$/.test(before)) return true;
  if (/^\s*(?:[.,\p{Pd}−]\s*)?\d/u.test(after)) return true;
  if (/(?:(?!\$)\p{Sc}|\b(?:cad|eur|gbp|aud|jpy|cny|inr|mxn|chf|nzd|hkd|apr))[\s:−()-]*$/iu.test(before)) return true;
  if (/^\s*(?:cad|eur|gbp|aud|jpy|cny|inr|mxn|chf|nzd|hkd)\b/i.test(after)) return true;
  return /^\s*(?:usd\s*)?(?:[%％/]|(?:percent|pct|apr)\b|(?:a |per )?(?:mo|month|week|monthly|weekly)\b)/i.test(after);
}

export function orderAmounts(text: string): PriceToken[] {
  if (text.length > 20_000) throw new Error("Use up to 20,000 characters. Paste just the itemized prices.");
  if (/[\0\uFFFD]/.test(text)) throw new Error("Use readable text or scan a clearer image.");
  const result: PriceToken[] = [];
  for (const line of text.matchAll(/[^\r\n]+/g)) {
    const row = line[0];
    const hits = [...row.matchAll(price)];
    for (const match of hits) {
      const raw = match[0];
      const amount = match[1].replaceAll(",", "");
      const start = match.index;
      const end = start + raw.length;
      if (!raw.includes("$") && !/\.\d{2}$/.test(amount)) continue;
      if (!amountSchema.safeParse(amount).success) continue;
      const after = row.slice(end, end + 70);
      const before = row.slice(Math.max(0, start - 70), start);
      if (ambiguousPrice(before, raw, after)) continue;
      // Never strip an accounting sign and then suggest a charge. The
      // buyer can fix the transcript if a dash was a separator.
      const negative = /[-−()]/.test(raw) || /[-−(]\s*$/.test(before) || /^\s*[-−](?:\s|$)/.test(after);
      const short = hits.length === 1 && start === before.length && row.length - end === after.length;
      result.push({
        amount, negative, start: line.index + start, raw, before, after,
        label: short ? normalizeLabel(before + " " + after) : "",
      });
      if (result.length > 100) throw new Error("More than 100 amounts found. Paste just the price breakdown.");
    }
  }
  if (!result.length) throw new Error("No clear dollar amounts found. Use a $ sign or two decimal places.");
  return result;
}

function normalizeLabel(text: string) {
  return text.trim().toLowerCase().replace(/[.:=]/g, " ").replace(/\s+/g, " ").trim()
    .replace(/^(dealer )?doc(?:umentation|ument|umentary)?( fee)?$/, "doc fee");
}

const total = /^(?:otd|out[ -]the[ -]door)(?: price| total)?$/;

export function allowedTarget(number: PriceToken, field: string, sheet: Sheet) {
  if (field === "skip") return true;
  if (field === "total" || field === "charge") return !number.negative && cents(number.amount) > 0;
  if (field === "credit") return cents(number.amount) > 0;
  const item = /^(?:0|[1-9]\d?)$/.test(field) && sheet.lines[Number(field)];
  return !!item && (!number.negative || item.credit) && (field !== "0" || cents(number.amount) > 0);
}

// Match unambiguous labels only. No inference from similarity of amounts.
export function suggestedLines(numbers: PriceToken[], sheet: Sheet) {
  const proposals = numbers.map((value) => {
    if (!value.label) return "";
    const labels = sheet.lines.flatMap((line, i) => normalizeLabel(line.name) === value.label ? [String(i)] : []);
    if (total.test(value.label)) labels.push("total");
    return labels.length === 1 ? labels[0] : "";
  });
  return proposals.map((key, i) => key && proposals.indexOf(key) === proposals.lastIndexOf(key)
    && allowedTarget(numbers[i], key, sheet) ? key : "");
}

// Only batch lines with a unique printed label and the same signed price.
// A changed value still needs its own decision, even with an exact label.
export function unchangedLines(numbers: PriceToken[], sheet: Sheet, choices: Choice[]) {
  const suggestions = suggestedLines(numbers, sheet);
  const used = new Set(choices.map((row) => row.field));
  let count = 0;
  const next = choices.map((choice, i) => {
    const field = suggestions[i];
    if (choice.field || !field || used.has(field)) return choice;
    const line = field === "total" ? { amount: sheet.total, credit: false } : sheet.lines[Number(field)];
    if (line.credit !== numbers[i].negative || cents(line.amount) !== cents(numbers[i].amount)) return choice;
    count++;
    return { field, name: "" };
  });
  return { choices: next, count };
}

export function capturePreview(sheet: Sheet, numbers: PriceToken[], choices: Choice[]) {
  const marks: Mark[] = sheet.lines.map(() => null);
  const additions: Addition[] = [];
  const groups = suggestedGroups(numbers, sheet);
  let amount = "", problem = "", remaining = 0, count = 0;
  for (const [i, token] of numbers.entries()) {
    const choice = choices[i];
    const field = choice?.field;
    if (!field) { remaining++; continue; }
    if (field === "skip") continue;
    count++;
    if (field.startsWith("group:")) {
      const group = groups.find((entry) => entry.field === field && entry.indexes.includes(i));
      if (!group || group.indexes.some((j) => choices[j]?.field !== field)) {
        problem ||= "Check each part of the subtotal together.";
      } else if (group.indexes[0] === i) {
        if (marks[group.line]) problem ||= "Use each quoted line only once.";
        marks[group.line] = { amount: group.amount, parts: group.parts };
      }
      continue;
    }
    if (!allowedTarget(token, field, sheet)) {
      problem ||= "Check the sign and amount for item " + (i + 1) + ".";
      continue;
    }
    if (field === "charge" || field === "credit") {
      const name = choice.name.trim();
      if (!name || name.length > 80) problem ||= "Name each new cost or discount.";
      additions.push({ id: "order-" + i, name, amount: token.amount, credit: field === "credit" });
    } else if (field === "total") {
      if (amount) problem ||= "Choose only one order total.";
      amount = token.amount;
    } else {
      const line = Number(field);
      if (marks[line]) problem ||= "Use each quoted line only once.";
      marks[line] = cents(sheet.lines[line].amount) === cents(token.amount) ? "same" : { amount: token.amount };
    }
  }
  if (additions.length > 32) problem ||= "Use up to 32 new items.";
  if (!remaining && !count) problem ||= "Choose at least one figure to use.";
  const result: CapturedOrder | null = remaining || problem ? null : { marks, additions, amount };
  return { count, remaining, problem, result };
}
