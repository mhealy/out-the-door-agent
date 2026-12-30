import { currentDraft, currentRequest, trackedTarget } from "./contact";
import { cents } from "./model";
import { reconciledCosts } from "./review";
import { possibleRevision, sameDealer, sameDescription } from "./identity";
export { sameDealer } from "./identity";
import { eligibleTotal, type Entry } from "./workspace";

const components = [
  { kind: "selling", label: "Selling price" },
  { kind: "dealer", label: "Dealer fees" },
  { kind: "addon", label: "Required add-ons" },
  { kind: "government", label: "Tax & registration" },
  { kind: "credit", label: "Extra discounts" },
] as const;

function breakdown(entry?: Entry) {
  if (!entry) return null;
  const { check, offer } = entry;
  const { quote } = offer;
  const total = eligibleTotal(check);
  if (check.id !== offer.id || !total || !quote?.reviewed ||
      check.effective_terms !== "cash" || check.issues.length) return null;
  const costs = reconciledCosts(quote, check);
  return costs && { entry, total, ...costs };
}

export function pairCaution(a: Entry, b: Entry) {
  if (possibleRevision(a, b)) return "duplicate";
  if (!sameDescription(a, b)) return "vehicles";
  return null;
}

export const cautionText = {
  duplicate: "Same vehicle ID. Confirm which quote applies before deciding.",
  vehicles: "Different vehicle descriptions. Compare the model year, trim, equipment and mileage.",
};

// Explain a selected pair using only reviewed cash rows. All changes are
// higher minus lower, in integer cents. Credits reduce cost on each side.
export function priceGap(a?: Entry, b?: Entry, budget: string | null = null) {
  const first = breakdown(a);
  const second = breakdown(b);
  if (!first || !second || first.entry.offer.id === second.entry.offer.id) return null;
  const [low, high] = first.sum <= second.sum ? [first, second] : [second, first];
  const lower = low.entry, higher = high.entry;
  const difference = high.sum - low.sum;
  const rows = components.map(({ kind, label }) => ({
    kind, label, lower: low.amounts[kind], higher: high.amounts[kind],
    change: high.amounts[kind] - low.amounts[kind],
  }));
  const caution = pairCaution(lower, higher);
  const canMatch = difference > 0 && !caution && !sameDealer(lower, higher) &&
    !higher.draft && !currentRequest(higher) && (!budget || low.sum <= cents(budget));
  return { lower, higher, difference, rows, caution, canMatch } as const;
}

export type Gap = NonNullable<ReturnType<typeof priceGap>>;

// Matching labels (often both defaulted from the purchase title) and a
// reconciled worksheet tell us nothing about mileage or registration scope.
export function matchingTarget(gap: Gap | null, buyerChecked: boolean) {
  return gap?.canMatch && buyerChecked ? eligibleTotal(gap.lower.check) : null;
}

// A saved target alone is never enough. Recheck the exact competing
// revision, its eligibility and the buyer's budget against today's report.
export function savedMatchCurrent(entry: Entry, entries: Entry[], budget: string | null) {
  const draft = currentDraft(entry, eligibleTotal(entry.check));
  const match = draft?.match;
  if (!match) return null;
  const source = entries.find((other) => other.offer.id === match.id);
  if (!source || (source.quoteAt ?? source.updated) !== match.basis) return false;
  const gap = priceGap(source, { ...entry, draft: undefined }, budget);
  const target = trackedTarget(draft);
  const total = eligibleTotal(source.check);
  return !!target && !!total && !!gap?.canMatch && gap.lower === source && cents(total) === cents(target);
}
