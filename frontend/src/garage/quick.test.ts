import { expect, it } from "vitest";
import { archiveOffer } from "./archive";
import { blankListing, blankPlan, blankQuote } from "./model";
import { keepQuote, otherDealer, questionsForDealer } from "./quick";

function quote() {
  const draft = blankListing();
  draft.vehicle = "Civic Sport";
  draft.dealer = "Silver Honda";
  draft.offer.reference = "Stock #SS-345";
  draft.offer.quote = { ...blankQuote(), claimed_otd: "27125", source: "My reply" };
  return draft;
}

it("uses the actual car to name a new purchase and never inherits review", () => {
  const original = blankPlan();
  const candidate = quote();
  candidate.offer.quote!.reviewed = true;
  const saved = keepQuote(original, candidate, false);
  expect(saved.name).toBe("Civic Sport");
  expect(saved.listings[0].offer.quote).toMatchObject({ reviewed: false, source: "My reply" });
  expect(original.listings).toHaveLength(0);
  expect(saved.budget).toBeNull();
  expect(keepQuote(original, candidate, true).listings[0].offer.quote?.reviewed).toBe(true);
});

it("never silently replaces a quote or activates an archived car with the same ID", () => {
  const candidate = quote();
  const other = quote();
  const plan = { ...blankPlan(), name: "Something small", budget: "27500", listings: [other] };
  expect(otherDealer(plan, "ss-345")).toBe("Silver Honda");
  expect(otherDealer(plan, "")).toBeNull();
  expect(otherDealer(plan, "SS-34")).toBeNull();
  const closed = archiveOffer(plan, other.offer.id, "sold");
  expect(otherDealer(closed, "ss-345")).toBe("Silver Honda");
  const kept = keepQuote(closed, candidate, true);
  expect(kept.listings).toHaveLength(1);
  expect(kept.listings[0].offer.id).toBe(candidate.offer.id);
  expect(kept.archive).toEqual(closed.archive);
  expect(kept.name).toBe(plan.name);
  expect(kept.budget).toBe(plan.budget);
});

it("only uses clarification requests, leaving out private notes, source, and the buyer's review step", () => {
  const request = "Please clarify taxes.";
  const issue = { code: "government", detail: "Private note", request, excerpts: ["Dealer wrote"] };
  expect(questionsForDealer([issue, { ...issue }, { ...issue, code: "review", request: "Review step" }])).toBe(request);
  expect(questionsForDealer([{ ...issue, request: null }])).toBe("");
});
