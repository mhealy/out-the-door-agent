import type { Entry } from "./workspace";
import type { LenderComparison } from "./review";
import { activeOption } from "./paymentOptions";

export function pairLink(planId: string, pairId: string) {
  return "/financing/discount?plan=" + encodeURIComponent(planId) + "&pair=" + encodeURIComponent(pairId);
}

export function availablePair(entry: Entry, pending: string[]) {
  const prices = entry.check.lender_comparison;
  if (!prices?.dealer_price || !prices.outside_price || prices.reason ||
      entry.checkLatest || pending.includes(entry.offer.id)) return;
  return activeOption(entry);
}

export const blockingReason: Record<NonNullable<LenderComparison["reason"]>, string> = {
  duplicate: "Another active quote may refer to this car. Resolve the duplicate before comparing lenders.",
  identity: "The vehicle IDs disagree. Check the stock number or VIN in both messages.",
  expiry: "One price is outside its validity dates. Ask for current quotes before comparing lenders.",
  scope: "Ask for separate, current US dollar offers in writing.",
  terms: "The terms may require another lender, qualification or loan agreement. Confirm each price first.",
  costs: "Ask for complete prices before any deposit, trade or down payment, including all required costs.",
  source: "Verify both out-the-door totals against separate written offers before using them.",
  math: "At least one quote doesn’t add up. Check the charges before comparing loan costs.",
};

export function optionCaution(entry: Entry) {
  const { check } = entry;
  const issues = [...check.issues, ...check.lender_comparison?.dealer_issues ?? []];
  const topics = new Set(issues.map(({ topic }) => topic));
  const flags = [];
  if (topics.has("film")) flags.push("whether the window film is required");
  if (topics.has("tax")) flags.push("the final tax");
  if (issues.some(({ code }) => ["price", "dealer", "government", "addons"].includes(code))) {
    flags.push("the full breakdown");
  }
  if (flags.length) return "Confirm " + new Intl.ListFormat("en-US").format(flags) + ".";
  return "Confirm each lender’s terms and the date both offers expire.";
}
