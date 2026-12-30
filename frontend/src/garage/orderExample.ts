import { chargeLabels } from "./model";
import { orderAmounts } from "./orderCapture";
import { proposeOrder } from "./orderProposal";
import type { Sheet } from "./visit";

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

// Only the two fictional documents can demonstrate the result without a
// buyer's review. They use the same conservative proposal as the order reader.
export function readExampleOrder(sheet: Sheet, text: string) {
  if (!sheet.sample) return null;
  let tokens;
  try { tokens = orderAmounts(text); }
  catch { return null; }
  const proposal = proposeOrder(sheet, text, tokens);
  if (!proposal || proposal.audit.totalChange !== 0) return null;
  const { audit, groups, result } = proposal;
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
