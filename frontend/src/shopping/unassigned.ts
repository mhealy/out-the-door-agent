import { amountSchema, cents, type Charge, type Quote } from "../garage/model";
import type { Check } from "../garage/review";
import { anchors } from "../garage/source";

// A shortcut for copying an exact quoted line into the editor. No summing,
// fee classification or promotion. A prose excerpt might be only one
// sentence of a longer line and cannot supply a stand-alone item.
const value = /(?:\$[ \t]*)?(?:\d{1,3}(?:,\d{3}){1,2}|\d{1,8})(?:\.\d{1,2})?/.source;
const label = /[\p{L}][\p{L}’'& -]{0,66}[\p{L}]/u.source;
const gap = /(?:[ \t]+|[ \t]*(?:[:=·…]|\n|\.{2,})[ \t]*)/.source;
const before = new RegExp("^(" + value + ")" + gap + "(" + label + ")\\.?$", "u");
const after = new RegExp("^(" + label + ")" + gap + "(" + value + ")\\.?$", "u");
const reserved = new Set((
  "price asking msrp cost vehicle car stock vin zip mile miles offer quote deal id value total subtotal sum otd drive out door due " +
  "balance paid pay payment payments down per monthly deposit hold reservation cash loan apr trade lease saving savings fees " +
  "credit bonus discount rebate less waived refund refundable allowance included includes incl excluded optional already without " +
  "after before only with if or at is was were not no starting from plus minus each extra example estimate estimated tip"
).split(" "));

function isolatedRow(excerpt: string) {
  if (!excerpt || excerpt.length > 140) return;
  const first = before.exec(excerpt);
  const last = first ? null : after.exec(excerpt);
  if (!first && !last) return;
  const token = first ? first[1] : last![2];
  const name = first ? first[2] : last![1];
  const words = name.toLowerCase().split(/[\s-]+/);
  if (words.length > 7 || words.some((word) => reserved.has(word) || word.startsWith("financ"))) return;
  if (!(token.startsWith("$") || /\.\d\d$/.test(token))) return;
  const amount = token.replace(/^\$\s*/, "").replaceAll(",", "");
  if (!amountSchema.safeParse(amount).success || cents(amount) <= 0) return;
  return { kind: "unknown" as const, name, amount };
}

function key(text: string) {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

export function unassignedRows(quote: Quote, check: Check, current: Charge[]) {
  const issue = check.issues.find((entry) => entry.code === "unassigned");
  const source = quote.source;
  if (!issue?.excerpts?.length || !source || check.written_lines ||
    check.issues.some((entry) => ["history", "currency", "split_amount", "unpriced_line", "identity", "unconfirmed"].includes(entry.code))) return [];
  const links = anchors(source, check.evidence, check.evidence_locations);
  if (!links) return [];
  const used = [...current, ...quote.charges];
  const amounts = [quote.selling_price, quote.claimed_otd, ...used.map((charge) => charge.amount)];
  const original = key(source);
  const entries = issue.excerpts.flatMap((text) => {
    const start = source.indexOf(text);
    const end = start + text.length;
    if (start < 0 || start !== source.lastIndexOf(text) ||
      source.slice(source.lastIndexOf("\n", start - 1) + 1, start).trim() ||
      source.slice(end).split("\n", 1)[0].trim() ||
      links.some((link) => link.start < end && link.end > start)) return [];
    const item = isolatedRow(text);
    if (!item) return [];
    const name = key(item.name);
    if (original.indexOf(name) !== original.lastIndexOf(name) || used.some((charge) => key(charge.name) === name) ||
      amounts.some((n) => n && amountSchema.safeParse(n).success && cents(n) === cents(item.amount))) return [];
    return [item];
  });
  return entries.filter((item) => entries.every((other) => item === other ||
    item.name.toLowerCase() !== other.name.toLowerCase() && cents(item.amount) !== cents(other.amount)));
}
