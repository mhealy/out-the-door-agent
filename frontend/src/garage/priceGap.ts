import { currentRequest } from "./contact";
import { cents } from "./model";
import { reconciledCosts } from "./review";
import { referenceKey } from "./vehicleReference";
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

function identity(text: string) {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

export function sameDealer(a: Entry, b: Entry) {
  return identity(a.dealer) === identity(b.dealer);
}

export function pairCaution(a: Entry, b: Entry) {
  const reference = referenceKey(a.offer.reference);
  const sameReference = reference && reference === referenceKey(b.offer.reference);
  if (sameReference && (/^[A-HJ-NPR-Z0-9]{17}$/.test(reference) || sameDealer(a, b))) return "duplicate";
  if (identity(a.vehicle) !== identity(b.vehicle)) return "vehicles";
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
  return { lower, higher, difference, rows, caution, target: canMatch ? low.total : null } as const;
}

export type Gap = NonNullable<ReturnType<typeof priceGap>>;
