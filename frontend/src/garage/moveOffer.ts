import { offerLimit, type ArchiveReason, type Plan } from "./model";

// Move the original listing intact. In particular, don't change its quote
// timestamp, fabricate a dealer response or reset a reminder's due date.
export function archiveOffer(plan: Plan, id: string, reason: ArchiveReason, at = new Date().toISOString()): Plan {
  const listing = plan.listings.find((item) => item.offer.id === id);
  if (!listing) throw new Error("This offer is no longer active.");
  const archive = plan.archive ?? [];
  if (archive.length >= offerLimit) throw new Error(`The archive holds up to ${offerLimit} offers.`);
  return {
    ...plan,
    listings: plan.listings.filter((item) => item !== listing),
    archive: [{ listing, at, reason }, ...archive],
  };
}
