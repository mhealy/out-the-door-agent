import { replaceEqualDeep } from "@tanstack/react-query";
import { reviewOffers } from "./paymentOptions";
import { possibleRevisions } from "./identity";
import type { Listing, Plan, ReviewOffer } from "./model";

type ReviewBasis = Pick<Plan, "id" | "revision" | "budget"> & { offers: ReviewOffer[]; conflicts: string[]; requireSource: boolean };

// A different registration area can change tax coverage. Keep the ZIP
// private, including when serializing the review or inspecting a cache key.
const registration = new WeakMap<ReviewBasis, string | undefined>();

// The revision is a cache key, not a reason to send the same private
// correspondence again. Compare exactly the ordered inputs to /compare,
// including source text, even when another tab has reloaded the objects.
export function reviewBasis(plan: Plan, previous?: ReviewBasis): ReviewBasis;
export function reviewBasis(plan?: Plan, previous?: ReviewBasis): ReviewBasis | undefined;
export function reviewBasis(plan?: Plan, previous?: ReviewBasis): ReviewBasis | undefined {
  if (!plan) return undefined;
  const { id, revision, budget } = plan;
  const offers = reviewOffers(plan);
  const conflicts = possibleRevisions(plan.listings);
  const requireSource = !!plan.shopping;
  if (previous?.id === id && previous.budget === budget && previous.requireSource === requireSource &&
      registration.get(previous) === plan.shopping?.zip &&
      replaceEqualDeep(previous.conflicts, conflicts) === previous.conflicts &&
      replaceEqualDeep(previous.offers, offers) === previous.offers) return previous;
  const next = { id, revision, budget, offers, conflicts, requireSource };
  registration.set(next, plan.shopping?.zip);
  return next;
}

// A form belongs to one revision of one vehicle's written quote. A new
// rank, budget, private note or saved loan doesn't change that identity.
// Keep this token inside React state, out of URLs, HTML and server payloads.
export function quoteBasis(entry?: Listing) {
  if (!entry) return undefined;
  return JSON.stringify([
    entry.offer.id, entry.dealer, entry.vehicle, entry.color, entry.offer.reference, entry.quoteAt ?? entry.updated,
  ]);
}
