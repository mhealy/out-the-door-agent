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

// Permanently removing a car must also remove its mail and matching held
// messages from this local copy. Archiving and restoring keep them intact.
export function forgetConversation(plan: Plan, id: string): Plan {
  const box = plan.shopping;
  const thread = box?.threads.find((item) => item.listingId === id);
  if (!box || !thread) return plan;
  const address = thread.recipient.toLowerCase();
  return { ...plan, shopping: {
    ...box,
    threads: box.threads.filter((item) => item !== thread),
    held: box.held.filter(({ message }) => message.sender.toLowerCase() !== address &&
      message.replyTo?.toLowerCase() !== address &&
      !(message.inReplyTo && thread.outgoing.some((sent) => sent.messageId === message.inReplyTo))),
  } };
}

export function removeOffer(plan: Plan, id: string): Plan {
  const listings = plan.listings.filter((item) => item.offer.id !== id);
  if (listings.length === plan.listings.length) throw new Error("This offer is no longer active.");
  return { ...forgetConversation(plan, id), listings };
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
