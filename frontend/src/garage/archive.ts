import { holdPrice, mentionsOtherCar, relatedMail } from "../shopping/schema";
import { offerLimit, type ArchiveReason, type Listing, type Plan } from "./model";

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

// A message can refer to two contacts, e.g. a response with a different
// From address. Deleting it is never confirmation that a price still holds.
export function protectRemovedEvidence(original: Plan, copy: Plan): Plan {
  const kept = new Set(copy.shopping?.held.map((item) => item.message.id));
  const dropped = original.shopping?.held.filter(({ message, dismissed }) => !dismissed && !kept.has(message.id)) || [];
  const removed = original.shopping?.threads.filter((thread) =>
    !copy.shopping?.threads.some((t) => t.listingId === thread.listingId)) || [];
  function recheck(item: Listing): Listing {
    const id = item.offer.id;
    const thread = original.shopping?.threads.find((t) => t.listingId === id);
    if (!thread || !holdPrice(original, id)) return item;
    if (holdPrice(copy, id) && !dropped.some(({ message }) => relatedMail(message, thread)) &&
      !removed.some((source) => mentionsOtherCar(source, thread))) return item;
    const { quote } = item.offer;
    return {
      ...item,
      offer: { ...item.offer, quote: quote && { ...quote, reviewed: false } },
      ...(item.dealerOption && { dealerOption: { ...item.dealerOption, detached: true as const } }),
    };
  }
  return { ...copy, listings: copy.listings.map(recheck),
    ...(copy.archive && { archive: copy.archive.map((row) => ({ ...row, listing: recheck(row.listing) })) }) };
}

// Permanently removing a car must also remove its mail and matching held
// messages from this local copy. Archiving and restoring keep them intact.
export function forgetConversation(plan: Plan, id: string): Plan {
  const box = plan.shopping;
  const thread = box?.threads.find((item) => item.listingId === id);
  if (!box || !thread) return plan;
  return protectRemovedEvidence(plan, { ...plan, shopping: {
    ...box,
    threads: box.threads.filter((item) => item !== thread),
    held: box.held.filter(({ message }) => !relatedMail(message, thread)),
  } });
}

export function removeOffer(plan: Plan, id: string): Plan {
  const listings = plan.listings.filter((item) => item.offer.id !== id);
  if (listings.length === plan.listings.length) throw new Error("This offer is no longer active.");
  return forgetConversation({ ...plan, listings }, id);
}

function withoutArchiveEntry(plan: Plan, id: string): Plan {
  const { archive, ...rest } = plan;
  const next = archive?.filter((item) => item.listing.offer.id !== id);
  if (!next || next.length === archive?.length) throw new Error("This offer is no longer archived.");
  return next.length ? { ...rest, archive: next } : rest;
}

export function removeArchivedOffer(plan: Plan, id: string): Plan {
  return forgetConversation(withoutArchiveEntry(plan, id), id);
}

export function restoreOffer(plan: Plan, id: string): Plan {
  const archived = plan.archive?.find((item) => item.listing.offer.id === id);
  if (!archived) throw new Error("This offer is no longer archived.");
  if (plan.listings.length >= offerLimit) throw new Error(`A purchase holds up to ${offerLimit} active offers.`);
  return {
    ...withoutArchiveEntry(plan, id),
    listings: [...plan.listings, archived.listing],
  };
}
