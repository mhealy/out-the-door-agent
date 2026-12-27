import { currentRequest } from "./contact";
import { revisionChoices } from "./identity";
import { exampleId, hasQuotePrice, type Listing, type Plan, type Sent } from "./model";

export type FollowUp = { plan: Plan; listing: Listing; request: Sent };

// Never let an email, an assistant or a stock number pick which request to close.
export function currentFollowUps(plans: Plan[]): FollowUp[] {
  return plans.flatMap((plan) => plan.id === exampleId ? [] : plan.listings.flatMap((listing) => {
    const request = currentRequest(listing);
    return request ? [{ plan, listing, request }] : [];
  }));
}

export function isCurrentMatch(match: FollowUp, plans: Plan[]) {
  const fresh = plans.find((plan) => plan.id === match.plan.id && plan.revision === match.plan.revision);
  const listing = fresh?.listings.find((item) => item.offer.id === match.listing.offer.id);
  return !!listing && currentRequest(listing)?.id === match.request.id;
}

// The buyer may have edited the text before checking it. Carry their
// selection only if this is still a compatible, price-bearing revision.
export function linkRevision(plan: Plan, item: Listing, selected?: string) {
  if (!selected || !hasQuotePrice(item.offer.quote)) return "";
  const target = revisionChoices(plan.listings, item.offer.reference)
    .find((listing) => listing.offer.id === selected);
  return target && currentRequest(target) ? selected : "";
}

// A repeat is a reason to double-check. Do not silently discard an identical
// reply from another dealer or alter a previously saved version.
export function evidenceAlreadySaved(plans: Plan[], text: string) {
  if (!text) return null;
  for (const plan of plans) {
    if (plan.id === exampleId) continue;
    const listings = [...plan.listings, ...(plan.archive ?? []).map(({ listing }) => listing)];
    for (const item of listings) {
      if (item.offer.quote?.source === text || item.history.some((row) => row.quote.source === text) ||
          item.messages?.some((message) => message.outcome?.note === text)) return item.dealer;
    }
  }
  return null;
}
