import { referenceHint } from "../garage/discovery";
import { sameDealer } from "../garage/identity";
import type { Listing, Plan } from "../garage/model";
import { referenceKey } from "../garage/vehicleReference";
import { referenceSchema, type IncomingMail } from "./schema";

// Garage references may be arbitrary prose. Show only an identifier that
// could appear on a shopping thread, even in a private brief.
export function shoppingReference(entry: Listing) {
  const reference = referenceSchema.safeParse(referenceKey(entry.offer.reference));
  return reference.success ? reference.data : "";
}

export function comparisonName(plan: Plan, entry: Listing) {
  // A retired conversation can still be open directly above this price.
  // Check the whole purchase, including cars outside today's ranking.
  const other = plan.listings.some((car) => car.offer.id !== entry.offer.id && sameDealer(car, entry))
    || plan.shopping?.threads.some((t) => t.listingId !== entry.offer.id && sameDealer(t, entry));
  if (!other) return entry.dealer;
  const reference = shoppingReference(entry);
  return entry.dealer + " · " + (reference ? referenceHint(reference) : "Check vehicle ID");
}

// The original car is retired. Only its separate links to live cars can
// still need a price decision. Reopening one restores its own reminder.
export function retiredReply(plan: Plan, mail: Pick<IncomingMail, "priceChecks">) {
  const active = mail.priceChecks?.flatMap(({ listingId, reviewed }) => {
    const car = plan.listings.find((item) => item.offer.id === listingId);
    return car ? [{ car, reviewed }] : [];
  });
  if (!active?.length) return "After retirement";
  if (active.length > 1) return active.filter((item) => item.reviewed).length + " of " + active.length + " cars checked";
  const { car, reviewed } = active[0];
  const reference = shoppingReference(car);
  return (reviewed ? "Checked for " : "Check ") + (reference ? referenceHint(reference) : "other car");
}
