import { planSchema, type Listing, type Plan } from "./model";
import type { Check } from "./review";
import { referenceKey } from "./vehicleReference";

// A quick check never finds a saved listing by name or silently replaces
// another quote. Only a separate explicit action can store this offer.
export function keepQuote(destination: Plan, item: Listing, reviewed: boolean): Plan {
  if (!item.offer.quote) throw new Error("Check a quote before saving.");
  const saved = {
    ...item, updated: new Date().toISOString(),
    offer: { ...item.offer, quote: { ...item.offer.quote, reviewed } },
  };
  return planSchema.parse({
    ...destination, name: destination.name.trim() || saved.vehicle,
    listings: [...destination.listings, saved],
  });
}

export function otherDealer(destination: Plan, reference: string) {
  const key = referenceKey(reference);
  if (!key) return null;
  const items = [...destination.listings, ...(destination.archive ?? []).map((row) => row.listing)];
  return items.find((item) => referenceKey(item.offer.reference) === key)?.dealer ?? null;
}

export function questionsForDealer(issues: Check["issues"]) {
  return [...new Set(issues.flatMap(({ code, request }) => code !== "review" && request ? [request] : []))].join("\n\n");
}
