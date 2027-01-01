import { cents, type Quote } from "./model";
import { pairCaution, sameDealer, type Gap } from "./priceGap";
import { reconciledCosts, type Check } from "./review";
import type { Entry } from "./workspace";

// A government subtotal is not necessarily tax. Subtract only a separately
// named sales-tax line. Reject mixed labels or evidence of tax folded into a fee.
function salesTax(entry: Entry) {
  const quote = entry.offer.quote;
  if (!quote || !reconciledCosts(quote, entry.check)) return null;
  const taxes = quote.charges.filter((c) => /\btax(?:es)?\b/i.test(c.name));
  if (taxes.length !== 1 || quote.charges.some((c) => /\b(?:ttl|tt&l|t&l)\b/i.test(c.name)) ||
    /\btax[ -]inclusive|\b(?:fee|price|charge)s? (?:already )?include(?:s)? (?:sales )?tax\b/i.test(quote.source)) return null;
  const tax = taxes[0];
  return tax.kind === "government" && tax.amount != null &&
    /^(?:estimated )?(?:(?:state|local) )?(?:sales )?tax(?:es)?$/i.test(tax.name.trim()) ? cents(tax.amount) : null;
}

export function taxReversal(gap: Gap | null) {
  if (!gap || gap.caution || !gap.difference) return null;
  const low = salesTax(gap.lower), high = salesTax(gap.higher);
  if (low == null || high == null) return null;
  const tax = high - low;
  const beforeTax = tax - gap.difference;
  return beforeTax > 0 ? { tax, beforeTax } : null;
}

export const registrationQuestion = "Please confirm the registration ZIP, taxable amount and rate used for sales tax. Can you send a revised itemization if anything changes?";
export const productQuestion = "Is there an equivalent vehicle without the required products? If so, please send its stock number and a separate itemized cash price.";

export function requiredProducts(quote: Quote | null, check: Check) {
  if (!quote || quote.addons !== "listed" || check.effective_terms !== "cash" ||
    check.issues.some((issue) => issue.code !== "review")) return null;
  const costs = reconciledCosts(quote, check);
  if (!costs || costs.amounts.addon <= 0) return null;
  return {
    amount: costs.amounts.addon,
    names: quote.charges.filter((c) => c.kind === "addon" && c.amount && cents(c.amount) > 0).map((c) => c.name),
  };
}

// Explain a lead separately. There is no promotion to a ranking and no
// comparison of a superseded, disputed or different vehicle's price.
export function cheaperUnresolved(current: Entry | undefined, lead: Entry) {
  const total = lead.offer.quote?.claimed_otd;
  const check = lead.check;
  if (!current || current.check.rank !== 1 || current.check.status !== "ready" || !current.offer.quote?.reviewed ||
    !reconciledCosts(current.offer.quote, current.check) || !total || check.rank ||
    check.id !== lead.offer.id || !["incomplete", "conditional"].includes(check.status) ||
    pairCaution(current, lead) || sameDealer(current, lead)) return null;
  const issues = check.issues.filter((issue) => issue.code !== "review");
  if (!issues.length || issues.some((issue) => issue.topic === "lender" || issue.topic === "trade_basis" ||
    !["conditional", "terms", "price", "selling_price", "dealer", "government", "addons", "finance_terms"].includes(issue.code))) return null;
  const reason = issues.find((issue) => issue.code === "conditional")?.detail ?? issues[0].detail;
  const difference = cents(current.check.calculated_total!) - cents(total);
  return difference > 0 ? { difference, total, reason } : null;
}

export function unresolvedLead(current: Entry | undefined, others: Entry[], excluded: string[]) {
  if (!current || excluded.includes(current.offer.id)) return null;
  const results = others.flatMap((entry) => {
    const price = !excluded.includes(entry.offer.id) && cheaperUnresolved(current, entry);
    return price ? [{ ...price, entry }] : [];
  });
  return results.sort((a, b) => b.difference - a.difference)[0] ?? null;
}
