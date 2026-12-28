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

export function removeArchivedOffer(plan: Plan, id: string): Plan {
  const { archive, ...rest } = plan;
  const next = archive?.filter((item) => item.listing.offer.id !== id);
  if (!next || next.length === archive?.length) throw new Error("This offer is no longer archived.");
  return next.length ? { ...rest, archive: next } : rest;
}

export function restoreOffer(plan: Plan, id: string): Plan {
  const archived = plan.archive?.find((item) => item.listing.offer.id === id);
  if (!archived) throw new Error("This offer is no longer archived.");
  if (plan.listings.length >= offerLimit) throw new Error(`A purchase holds up to ${offerLimit} active offers.`);
  return {
    ...removeArchivedOffer(plan, id),
    listings: [...plan.listings, archived.listing],
  };
}
