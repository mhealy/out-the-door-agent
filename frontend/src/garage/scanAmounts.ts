import type { ScanNumber } from "./scanNumbers";

// Preview hints only. Work on the untouched image transcript, even when the
// engine couldn't align the word boxes. Never supply amounts to the reader.
const candidates = /\$[ \t]*(?:[−-][ \t]*)?[\dOoIl][\dOoIl,.]*|(?<![\w#])(?<!\d[,.])(?:S?\d|(?<!\.)\.\d)[\dOoIl,.]*/gu;
const dollars = /^(?:\d{1,3}(?:,\d{3}){1,2}|\d{1,8})(?:\.\d\d)?$/;
const notMoney = /^[ \t]*(?:[%％]|(?:apr|percent|pct|pts?|miles?|mi|km|months?|years?|days?|mos?|liters?|keys?|hours?|payments?)\b)/i;
const identifier = /(?:\b(?:stock|stk|vin|zip|odometer|mileage|apr|rate|page|tel|phone)\b[ #.:]*|[#\w][-/])$/i;
const label = /\b(?:amount|msrp|price|was|due|total|fee|otd|cash|pay|doc|tax|credit|title|tag|add|discount|rebate|bonus)\b/i;

function splitLength(raw: string, after: string) {
  // Check the adjoining group, never turn it into a numeric value. In
  // particular a comma before a phone number can be normal punctuation.
  const next = after.match(/^(\s{1,8})([.,]?)[ \t]{0,8}(\d{1,3})(\.\d{1,2})?(?![\w/]|[-.:,]\d)/);
  if (!next) return 0;
  const rest = after.slice(next[0].length);
  if (notMoney.test(rest) || /^\s*(?:doc(?:umentation)?|title|sales tax)\s+fee\b/i.test(rest)) return 0;
  const [, gap, separator, digits, cents] = next;
  if (digits.length === 3 && /^\$?\s*\d{1,3},?$/.test(raw) && separator !== "." &&
      (raw.endsWith(",") || separator === "," || !/[\r\n]/.test(gap))) return next[0].length;
  if (!cents && digits.length <= 2 && (raw.endsWith(".") || separator === "." ||
      /\.\d$/.test(raw) && digits.length === 1)) return next[0].length;
  return 0;
}

function classify(raw: string, before: string, after: string, split: number): ScanNumber["amount"] {
  const marked = raw.startsWith("$") || /\bUSD\s*$/i.test(before) || /^\s*USD\b/i.test(after);
  if (/(?:\b(?:CAD|EUR|GBP|AUD|JPY|MXN)|[€£¥])\s*$/i.test(before) ||
      /^\s*(?:CAD|EUR|GBP|AUD|JPY|MXN)\b/i.test(after)) return;
  if (notMoney.test(after) || /^[\w]|^[-/]\d/.test(after)) return;
  if (!marked && (identifier.test(before) || /^\d+(?:\.\d+){2,}\.?$/.test(raw))) return;
  const value = raw.replace(/^\$\s*[−-]?\s*/, "");
  const prefix = before.split("\n").at(-1) ?? "";
  const clue = label.test(prefix) || label.test(after.split("\n")[0]);
  const number = value.replace(/[.,]$/, "");
  if (!marked && !clue) {
    // A bare integer, odometer or engine size isn't necessarily a price.
    if (!/\.\d\d$/.test(number) || /^\d\./.test(number) && /\p{L}/u.test(prefix)) return;
  }
  if (split || (/,$/.test(value) && !after.trim()) ||
      (!marked && /^\d{1,3},\d{3}\.$/.test(value))) return "fragment";
  if (dollars.test(number)) {
    // Omit plain integers. They often identify vehicles, dates and terms.
    return marked || /[,.]/.test(number) ? "whole" : undefined;
  }
  if (marked || /[,.OoIlS]/.test(value)) return "fragment";
}

// A label without a figure can also mean the amount moved to another line.
// Ask the buyer to check the original. Don't try to pair the two by order.
function checkRows(text: string) {
  const checks = new Set<string>();
  for (const row of text.split("\n")) {
    if (row.length > 100) continue;
    const line = row.trim().replace(/[\s:.$]+$/, "");
    if (/^(?:(?:our|sale|selling|cash) )?price$|^(?:msrp|otd|total)$/i.test(line)) checks.add("price");
    if (/^(?:[a-z]{2} )?(?:(?:sales|state|tire|local) )?tax(?: \d+(?:\.\d+)?\s*%)?$/i.test(line) &&
        !/^no\b/i.test(line)) checks.add("tax");
    if (/^(?:(?:dealer|doc(?:ument(?:ation)?)?|admin) ){1,2}(?:fee|charge|prep)$/i.test(line)) checks.add("dealer fees");
    if (/^(?:title|plates?|registration|tags?)(?:\s*(?:\/|and|&)\s*(?:plates?|tags?|registration))?(?: xfer)?$/i.test(line)) {
      checks.add("registration");
    }
  }
  return [...checks];
}

export function scanAmounts(text: string, hits: ScanNumber[]) {
  const numbers = hits.map((hit) => ({ ...hit }));
  const amounts = { count: 0, fragments: 0, check: checkRows(text) };
  let link = 0, end = 0;
  for (const match of text.matchAll(candidates)) {
    const start = match.index;
    if (start < end) continue;
    const raw = match[0];
    const before = text.slice(Math.max(0, start - 48), start);
    const after = text.slice(start + raw.length, start + raw.length + 48);
    const split = splitLength(raw, after);
    const kind = classify(raw, before, after, split);
    if (!kind) continue;
    end = start + raw.length + split;
    if (kind === "fragment") amounts.fragments++;
    else amounts.count++;
    while (link < numbers.length && numbers[link].start + numbers[link].value.length <= start) link++;
    for (let i = link; i < numbers.length && numbers[i].start < end; i++) {
      const hit = numbers[i];
      hit.amount = kind;
      if (kind === "fragment") {
        hit.uncertain = true;
        // Keep the damaged decimal point in a single-box correction.
        if (!split && hit.start === start && raw.length === hit.value.length + 1 && raw.length <= 64) hit.value = raw;
      }
    }
  }
  return { numbers, amounts };
}
