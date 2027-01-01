import { z } from "zod/mini";
import { parseExample, type Plan, type ReviewOffer } from "./model";
import { request } from "./transport";
import { reviewBasis } from "./continuity";
import { readReport } from "./review";
export type { Check, Report } from "./review";

const capabilities = z.object({ demo_mode: z.enum(["sample", "live"]), ai_available: z.boolean() });
export type Capabilities = z.infer<typeof capabilities>;

export async function getCapabilities() {
  return capabilities.parse(await request("/capabilities"));
}
export async function getExample() {
  return parseExample(await request("/buyer/example"));
}

export async function compare(plan: Plan, signal?: AbortSignal) {
  const { offers, conflicts, budget } = reviewBasis(plan);
  return checkOffers(offers, plan.shopping?.zip, signal, budget, conflicts);
}

// Manual edits, saved offers and inbox readings use the same registration
// evidence. Keep the ZIP and the free-form purchase location on the device.
export async function checkOffers(
  offers: ReviewOffer[], zip?: string, signal?: AbortSignal, budget: string | null = null, conflicts: string[] = [],
) {
  let state: string | undefined;
  let places: import("./registration").TaxPlaceMatch[] | undefined;
  if (zip && offers.some((offer) => offer.quote)) {
    // A missing lookup leaves the area unconfirmed.
    const areas = await import("./registration").catch(() => undefined);
    state = areas?.taxArea(zip, offers);
    places = await areas?.taxPlaces(zip, offers);
  }
  const body = { offers, budget, possible_revisions: conflicts.length ? conflicts : undefined,
    require_source: zip ? true : undefined, registration_state: state,
    tax_place_matches: places?.length ? places : undefined };
  return readReport(await request("/buyer/compare", body, signal), offers, budget, conflicts, !!zip);
}
