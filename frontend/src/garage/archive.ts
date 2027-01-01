import { keepContactLimits, openSubmission, removedLimit } from "../shopping/contactLimits";
import { savedPriceMail } from "../shopping/evidence";
import { affectsCar, noticesFor, ownPriceHold, savedCars } from "../shopping/priceHolds";
import { holdPrice } from "../shopping/schema";
import { offerLimit, type Listing, type Plan } from "./model";
import { activeOption } from "./paymentOptions";
import { itemizedStateTax } from "./registrationZip";

export { archiveOffer } from "./moveOffer";

// A message can refer to two contacts, e.g. a response with a different
// From address. Deleting it is never confirmation that a price still holds.
export function protectRemovedEvidence(original: Plan, copy: Plan): Plan {
  const kept = new Set(copy.shopping?.held.map((item) => item.message.id));
  const dropped = original.shopping?.held.filter(({ message, dismissed }) => !dismissed && !kept.has(message.id)) || [];
  const removed = original.shopping?.threads.filter((thread) =>
    !copy.shopping?.threads.some((t) => t.listingId === thread.listingId)) || [];
  const omitted = !!original.shopping && !copy.shopping;
  const phase = original.shopping?.phase;
  const contactLimits = keepContactLimits(original, removed);
  function recheck(item: Listing): Listing {
    const id = item.offer.id;
    const { quote } = item.offer;
    const option = item.dealerOption;
    // Dropping the entire inbox also drops its requirement for written terms.
    // Never turn that into approval of a typed price, even on an unlinked car.
    const noOutreach = removed.some((t) => t.listingId === id && removedLimit(original, t));
    const previous = savedCars(original).find((car) => car.offer.id === id);
    // A reviewed price can depend on two messages. Removing the answer
    // leaves a plausible worksheet that cannot stand on its own.
    const source = previous?.offer.quote?.source;
    const lostAnswer = !!source && removed.some((t) => t.listingId === id && savedPriceMail(t, source)?.confirmationOf);
    const lostRegistration = omitted && previous && (itemizedStateTax(source) ||
      itemizedStateTax(activeOption(previous)?.quote.source) ||
      (source !== quote?.source && itemizedStateTax(quote?.source)));
    const lost = lostRegistration || lostAnswer || holdPrice(original, id) && (omitted || !holdPrice(copy, id) ||
      removed.some((t) => t.listingId === id && ownPriceHold(original.shopping!, t, previous)) ||
      dropped.some(({ message, reason }) => reason === "unreadable" || affectsCar(original, message, item)) ||
      noticesFor(original, id).some(({ source, reviewed }) => !reviewed && removed.includes(source)));
    const recheckQuote = lost || (omitted && quote && !quote.source.trim());
    const recheckLoan = omitted && option && !option.quote.source.trim();
    if (!recheckQuote && !recheckLoan && !noOutreach) return item;
    return {
      ...item,
      ...(noOutreach && { noOutreach: true as const }),
      // A warning or clearing "reviewed" alone is reversible from the old
      // sheet. Preserve only the need for new evidence, never the omitted mail.
      ...(lost && { needsNewQuote: true as const }),
      ...(recheckQuote && quote && { offer: { ...item.offer, quote: { ...quote, reviewed: false } } }),
      ...(option && (recheckQuote || recheckLoan) && { dealerOption: { ...option, detached: true as const,
        ...(lost && { needsNewQuote: true as const }),
        quote: lost || recheckLoan ? { ...option.quote, reviewed: false } : option.quote } }),
    };
  }
  return { ...copy, listings: copy.listings.map(recheck),
    ...(contactLimits && { contactLimits }),
    ...(omitted && phase && phase !== "active" && { outreach: phase }),
    ...(copy.archive && { archive: copy.archive.map((row) => ({ ...row, listing: recheck(row.listing) })) }) };
}

// Permanently removing a car must also remove its mail and matching held
// messages from this local copy. Archiving and restoring keep them intact.
export function forgetConversations(original: Plan, copy: Plan, ids: Set<string>): Plan {
  const box = original.shopping;
  if (!box || !ids.size) return copy;
  // Evaluate all links on the untouched original, even when the buyer
  // excluded several listings or the car never had its own conversation.
  const cars = savedCars(original).filter((car) => ids.has(car.offer.id));
  return protectRemovedEvidence(original, { ...copy, shopping: {
    ...box,
    threads: box.threads.filter((item) => !ids.has(item.listingId)),
    held: box.held.filter(({ message }) => !cars.some((car) => affectsCar(original, message, car))),
  } });
}

function checkSubmission(plan: Plan, id: string) {
  if (plan.shopping?.mode === "connected" &&
    plan.shopping.threads.some((t) => t.listingId === id && openSubmission(t))) {
    throw new Error("Check the pending submission in Shopping inbox before deleting this offer. Archiving keeps its history.");
  }
}

export function removeOffer(plan: Plan, id: string): Plan {
  checkSubmission(plan, id);
  const listings = plan.listings.filter((item) => item.offer.id !== id);
  if (listings.length === plan.listings.length) throw new Error("This offer is no longer active.");
  return forgetConversations(plan, { ...plan, listings }, new Set([id]));
}

function withoutArchiveEntry(plan: Plan, id: string): Plan {
  const { archive, ...rest } = plan;
  const next = archive?.filter((item) => item.listing.offer.id !== id);
  if (!next || next.length === archive?.length) throw new Error("This offer is no longer archived.");
  return next.length ? { ...rest, archive: next } : rest;
}

export function removeArchivedOffer(plan: Plan, id: string): Plan {
  checkSubmission(plan, id);
  return forgetConversations(plan, withoutArchiveEntry(plan, id), new Set([id]));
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
