import { amountSchema, cents, chargeLabels } from "./model";
import type { PriceToken, Choice } from "./orderCapture";
import type { Sheet } from "./visit";

// A quote may print tax, title and registration on one line. Only offer
// to join a full, unambiguous set of those labels. A price coincidence
// is never evidence of a match. Keep dealer services and products apart.
export function components(label: string) {
  const words = label.toLowerCase().trim().replace(/[.:=]/g, " ").replace(/\s+/g, " ").trim();
  if (/^(?:ttl|tt\s*&\s*l)$/.test(words)) return ["tax", "title", "registration"];
  const roles = words.split(/\s*(?:,\s*(?:and |&\s*)?|\/|&| and )\s*/).map((part) => {
    if (/^(?:(?:state|local|county|city) )?(?:sales |vehicle sales )?tax(?:es)?$/.test(part)) return "tax";
    if (/^title(?: fee)?$/.test(part)) return "title";
    if (/^(?:vehicle registration|registration|license(?: plates?)?)(?: fee)?$/.test(part)) return "registration";
    return "";
  });
  return roles.includes("") || new Set(roles).size !== roles.length ? [] : roles;
}

export type Part = { name: string; amount: string };
export type Group = { field: string; line: number; indexes: number[]; parts: Part[]; amount: string };

export function subtotal(parts: Part[]) {
  if (parts.length < 2 || parts.some((p) => !amountSchema.safeParse(p.amount).success)) return null;
  const total = parts.reduce((sum, p) => sum + cents(p.amount), 0);
  return total <= 9999999999 ? (total / 100).toFixed(2) : null;
}

export function suggestedGroups(numbers: PriceToken[], sheet: Sheet): Group[] {
  const quoted = sheet.lines.map((line) => components(line.name));
  const printed = numbers.map((token) => components(token.label));
  return sheet.lines.flatMap(({ detail, credit }, line) => {
    const wanted = quoted[line];
    const overlaps = (roles: string[]) => roles.some((role) => wanted.includes(role));
    if (credit || detail !== chargeLabels.government || wanted.length < 2 ||
        quoted.some((roles, i) => i !== line && overlaps(roles))) return [];
    const indexes = printed.flatMap((roles, i) => overlaps(roles) ? [i] : []);
    if (indexes.length !== wanted.length || indexes.some((i) => numbers[i].negative || printed[i].length !== 1) ||
        !wanted.every((role) => indexes.some((i) => printed[i][0] === role))) return [];
    const parts = indexes.map((i) => {
      const { before, after, amount } = numbers[i];
      const name = (before + " " + after).trim().replace(/[.:=]/g, " ").replace(/\s+/g, " ").trim();
      return { name, amount };
    });
    const amount = subtotal(parts);
    return amount ? [{ field: "group:" + line, line, indexes, parts, amount }] : [];
  });
}

export function toggleGroup(choices: Choice[], group: Group) {
  const selected = group.indexes.every((i) => choices[i]?.field === group.field);
  if (!selected && (choices.some((c) => c.field === String(group.line)) ||
      group.indexes.some((i) => choices[i]?.field))) return choices;
  return choices.map((row, i) => group.indexes.includes(i) ? { field: selected ? "" : group.field, name: "" } : row);
}
