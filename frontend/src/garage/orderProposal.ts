import { auditOrder } from "./order";
import { capturePreview, suggestedLines, type Choice, type PriceToken } from "./orderCapture";
import { components, suggestedGroups, toggleGroup } from "./orderGrouping";
import { orderIdentifiers } from "./vehicleReference";
import { orderReference, type Sheet } from "./visit";

const product = /^(?:protection package|key protection|paint protection|window tint|seat coating)$/;
const printedId = /^(?:stock|stk\.?|vin)[ \t]*[:#]?[ \t]*[a-z\d]+(?:[._/-][a-z\d]+)*$/i;
const terms = /\b(?:excl\w*|extra|tax\w*|due|deposit|down|lease|incentive|fees?|credit|rebate|cash\w*|loan|apr|financ\w*|payments?|hold|approval|trade|interest|discount|plus|additional|estimated|balance|installments?|price|total)\b/i;
const heading = /^(?:buyer['’]?s order|purchase order)$/i;

// Require a short header with a single labeled ID. Anything resembling
// payment terms, an additional figure or another vehicle needs manual review.
function simpleHeader(lines: string[], sheet: Sheet) {
  if (lines.length < 1 || lines.length > 2) return false;
  const { ids, incomplete } = orderIdentifiers(lines.join("\n"));
  if (incomplete || ids.length !== 1 || orderReference(sheet.reference, ids[0]) !== "same") return false;
  const parts = lines.flatMap(line => line.split("·")).map(part => part.trim());
  if (parts.length > 4 || parts.filter(part => heading.test(part)).length > 1) return false;
  const fields = parts.filter(part => !heading.test(part));
  const id = fields.findIndex(part => printedId.test(part));
  if (id < 0 || id > 1 || fields.length > id + 2) return false;
  if (id === 1) {
    const dealer = fields[0];
    if (terms.test(dealer) || !/^[A-Z][a-z]+(?: [A-Z][a-z]+){0,3}$/.test(dealer)) return false;
    if (sheet.dealer && dealer.toLowerCase() !== sheet.dealer.trim().toLowerCase()) return false;
  }
  const vehicle = fields[id + 1];
  if (vehicle === undefined) return true;
  if (terms.test(vehicle) || !/^20\d\d [A-Z][a-zA-Z0-9-]*(?: [A-Z][a-zA-Z0-9-]*){0,3}$/.test(vehicle)) return false;
  const year = sheet.vehicle.match(/^(?:19|20)\d\d\b/);
  return !year || vehicle.startsWith(year[0]);
}

// A shortcut is an editable proposal, never a change to a quote. Match
// every printed row, including the final total. A failed parse must not
// turn a missing price, installment or condition into a silently skipped row.
export function proposeOrder(sheet: Sheet, text: string, tokens: PriceToken[]) {
  if (!tokens.length || sheet.financingRequired || sheet.excluded.length ||
      sheet.lines.some(line => line.credit)) return null;
  const rows = text.split(/[\r\n]/).map(line => line.trim()).filter(Boolean);
  const header = rows.splice(0, rows.length - tokens.length);
  if (rows.length !== tokens.length || !simpleHeader(header, sheet)) return null;
  const labels = suggestedLines(tokens, sheet);
  const groups = suggestedGroups(tokens, sheet);
  const used = new Set<string>();
  let choices: Choice[] = [];
  for (const [i, token] of tokens.entries()) {
    const { label, before, raw, after, negative } = token;
    if (negative || !label || used.has(label) || after.trim() || rows[i] !== (before + raw).trim()) return null;
    used.add(label);
    const isProduct = product.test(label);
    const known = isProduct || ["selling price", "doc fee"].includes(label) || components(label).length > 0;
    let field = labels[i], name = "";
    if (i === tokens.length - 1) {
      if (label === "total" && !field) field = "total";
      if (field !== "total") return null;
    } else if (!known || field === "total") return null;
    else if (!field && isProduct) {
      field = "charge";
      name = before.trim().replace(/\s*[:=]$/, "");
    }
    choices.push({ field, name });
  }
  for (const group of groups) choices = toggleGroup(choices, group);
  const { result } = capturePreview(sheet, tokens, choices);
  if (!result || auditOrder(sheet, sheet.lines.map(() => "same"), [], sheet.total).remainder !== 0) return null;
  const audit = auditOrder(sheet, result.marks, result.additions, result.amount);
  if (audit.incomplete || audit.remainder !== 0) return null;
  return { choices, audit, groups, result };
}
