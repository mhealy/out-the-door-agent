import { z } from "zod";
import { parseExample, type Plan } from "./model";
import { request } from "./transport";
import { reviewOffers } from "./paymentOptions";
import { possibleRevisions } from "./identity";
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
  // Limit the request to current figures and their written source. Personal notes,
  // bookmarks, quote history, dealer names and location stay in this browser.
  const offers = reviewOffers(plan);
  const conflicts = possibleRevisions(plan.listings);
  const body = { offers, budget: plan.budget, possible_revisions: conflicts.length ? conflicts : undefined };
  return readReport(await request("/buyer/compare", body, signal), offers, plan.budget, conflicts);
}
