import { currentRequest } from "./contact";
import { revisionChoices } from "./identity";
import type { Incoming } from "./incoming";
import { mentionedReferences, referenceKey } from "./vehicleReference";
import { exampleId, hasQuotePrice, type Listing, type Plan, type Sent } from "./model";

export type ReplyTarget = { plan: Plan; listing: Listing; request?: Sent };

function parts(item: Incoming) {
  return item.alternative ? [item.text, item.alternative] : [item.text];
}

function identifiers(item: Incoming) {
  return new Set(parts(item).flatMap(mentionedReferences));
}

export function inboxClues(items: Incoming[]) {
  const rows = items.map((item) => ({ words: parts(item), ids: identifiers(item) }));
  return rows.map(({ words, ids }, i) => ({
    repeated: rows.some((other, j) => i !== j && words.some((word) => other.words.includes(word))),
    shared: [...ids].filter((id) => rows.some((other, j) => i !== j && other.ids.has(id))),
  }));
}

export function pendingVehicles(items: Incoming[], saved: string[]) {
  const mentions = new Set(items.flatMap((item) => [...identifiers(item)]));
  return [...new Set(saved.map(referenceKey))].filter((key) => mentions.has(key));
}

export function hasReplyTarget(plans: Plan[]) {
  return plans.some((plan) => plan.id !== exampleId && plan.listings.length > 0);
}

// Never let an email, an assistant or a stock number pick which request to close.
export function replyTargets(plans: Plan[]): ReplyTarget[] {
  return plans.flatMap((plan) => plan.id === exampleId ? [] : plan.listings.map((listing) =>
    ({ plan, listing, request: currentRequest(listing) })));
}

export function currentFollowUps(plans: Plan[]) {
  return replyTargets(plans).filter(({ request }) => request);
}

export function isCurrentMatch(match: ReplyTarget, plans: Plan[]) {
  const fresh = plans.find((plan) => plan.id === match.plan.id && plan.revision === match.plan.revision);
  const listing = fresh?.listings.find((item) => item.offer.id === match.listing.offer.id);
  return !!listing && currentRequest(listing)?.id === match.request?.id;
}

// The buyer may have edited the text before checking it. Carry their
// selection only if this is still a compatible, price-bearing revision.
export function linkRevision(plan: Plan, item: Listing, selected?: ReplyTarget) {
  if (!selected || !isCurrentMatch(selected, [plan]) || !hasQuotePrice(item.offer.quote)) return "";
  const target = revisionChoices(plan.listings, item.offer.reference)
    .find((listing) => listing.offer.id === selected.listing.offer.id);
  return target?.offer.id ?? "";
}

// A repeat is a reason to double-check. Do not silently discard an identical
// reply from another dealer or alter a previously saved version.
export function evidenceAlreadySaved(plans: Plan[], text: string) {
  if (!text) return null;
  for (const plan of plans) {
    if (plan.id === exampleId) continue;
    const listings = [...plan.listings, ...(plan.archive ?? []).map(({ listing }) => listing)];
    for (const item of listings) {
      if (item.offer.quote?.source === text || item.dealerOption?.quote.source === text ||
          item.history.some((row) => row.quote.source === text) ||
          item.messages?.some((message) => message.outcome?.note === text) ||
          item.replies?.some((reply) => reply.note === text.trim())) return item.dealer;
    }
  }
  return null;
}
