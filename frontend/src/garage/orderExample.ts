import { chargeLabels } from "./model";
import { auditOrder } from "./order";
import { capturePreview, orderAmounts, suggestedLines } from "./orderCapture";
import { suggestedGroups, toggleGroup } from "./orderGrouping";
import { orderIdentifiers } from "./vehicleReference";
import { orderReference, type Sheet } from "./visit";

const vehicle = `Baytown Hyundai · Buyer’s order
VIN KM8JCDD10SU000001
Selling price $37,950
Documentation fee $225`;

export const exampleOrders = {
  first: `${vehicle}
Tax, title, and license $1,245
Protection package $895
Out-the-door total $40,315`,
  second: `${vehicle}
State sales tax $1,910
Title fee $85
Registration $145
Out-the-door total $40,315`,
};

// The example supplies the choices a buyer makes in the order reader.
// Keep those choices local to these two documents. Real orders always
// require a buyer to match and confirm the items and vehicle themselves.
export function readExampleOrder(sheet: Sheet, text: string) {
  if (!sheet.sample || sheet.financingRequired) return null;
  const { ids, incomplete } = orderIdentifiers(text);
  if (incomplete || ids.length !== 1 || orderReference(sheet.reference, ids[0]) !== "same") return null;
  let tokens;
  try { tokens = orderAmounts(text); }
  catch { return null; }
  let choices = suggestedLines(tokens, sheet).map((field, i) =>
    tokens[i].label === "protection package" ? { field: "charge", name: "Protection package" } : { field, name: "" });
  const groups = suggestedGroups(tokens, sheet);
  for (const group of groups) choices = toggleGroup(choices, group);
  const { result } = capturePreview(sheet, tokens, choices);
  if (!result) return null;
  const audit = auditOrder(sheet, result.marks, result.additions, result.amount);
  if (audit.incomplete || audit.remainder !== 0 || audit.totalChange !== 0) return null;
  // Don't narrate a different change if the fixtures or reader evolve.
  if (!audit.changes.length && groups.length === 1) {
    const group = groups[0];
    return {
      kind: "split" as const, audit, parts: group.parts,
      quoted: sheet.lines[group.line].amount, ordered: group.amount,
    };
  }
  const [fee, extra] = audit.changes;
  const government = sheet.lines.find((line) => line.detail === chargeLabels.government);
  if (groups.length || audit.changes.length !== 2 || !extra.separate || extra.name !== "Protection package" ||
      fee.name !== government?.name || fee.delta >= 0 || fee.delta !== -extra.delta) return null;
  return {
    kind: "swap" as const, audit, parts: [], extra: extra.delta,
    quoted: sheet.total, ordered: result.amount,
  };
}
