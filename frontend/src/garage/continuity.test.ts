import { describe, expect, it } from "vitest";

import { quoteBasis, reviewBasis } from "./continuity";
import { blankListing, blankPlan, blankQuote, updateListing, type Listing } from "./model";

const listing: Listing = {
  ...blankListing(), updated: "2026-03-01T00:00:00Z", dealer: "River", vehicle: "Civic",
  offer: { id: "river", reference: "STK-901", advertised_price: null, quote: {
    ...blankQuote(), reviewed: true, source: "Dealer text", selling_price: "30000", claimed_otd: "31500",
  } },
};
const plan = { ...blankPlan(), listings: [listing, blankListing()] };

describe("keeping the current review across private edits", () => {
  const original = reviewBasis(plan);
  it("rechecks when the same figures enter a shopping inbox, ignoring changes to its private address", () => {
    const shopping = { mode: "manual" as const, phase: "active" as const, address: "a@owner.example",
      zip: "85004", held: [], threads: [] };
    const enabled = reviewBasis({ ...plan, revision: 2, shopping }, original);
    expect(enabled).not.toBe(original);
    expect(reviewBasis({ ...plan, revision: 3, shopping: { ...shopping, address: "b@owner.example" } }, enabled)).toBe(enabled);
    expect(reviewBasis({ ...plan, revision: 3 }, enabled)).not.toBe(enabled);
    const elsewhere = reviewBasis({ ...plan, revision: 3, shopping: { ...shopping, zip: "97205" } }, enabled);
    expect(elsewhere).not.toBe(enabled);
    expect(JSON.stringify(elsewhere)).not.toMatch(/97205|85004/);
    expect(JSON.stringify(enabled)).not.toMatch(/owner\.example|85004/);
  });
  it("reuses a check when another tab changes private details or saves a scenario", () => {
    const next = structuredClone(plan);
    next.revision++;
    next.name = "Town car";
    next.listings[0].notes = "My private reminder";
    next.listings[0].updated = "2026-08-01T04:00:00Z";
    next.scenarios = [{ id: crypto.randomUUID(), name: "Loan", saved: next.updated,
      loan: { price: "32000", down: "5000", trade_value: "0", trade_payoff: "0", months: 60, apr: "0", extra: "0" } }];
    expect(reviewBasis(next, original)).toBe(original);
    expect(JSON.stringify(reviewBasis(next))).not.toMatch(/private reminder|Town car|Loan/);
  });
  it("rechecks when editing a dealer name introduces or resolves a revision conflict", () => {
    const other = { ...listing, dealer: "Bayside", offer: { ...listing.offer, id: "bay" } };
    const entries = { ...plan, listings: [listing, other] };
    const old = reviewBasis(entries);
    const conflict = { ...entries, revision: 2, listings: [listing, { ...other, dealer: "river" }] };
    const paused = reviewBasis(conflict, old);
    expect(paused).not.toBe(old);
    expect(JSON.stringify(paused)).not.toMatch(/Bayside|"River"/);
    expect(reviewBasis({ ...entries, revision: 3 }, paused)).not.toBe(paused);
  });
  it("never pairs new, missing or reordered quote data with prior results", () => {
    for (const edit of [
      { budget: "29500" }, { id: crypto.randomUUID() }, { listings: [listing] },
      { listings: [...plan.listings].reverse() }, { listings: [...plan.listings, blankListing()] },
      { listings: [{ ...listing, offer: { ...listing.offer, reference: "STK-888" } }, plan.listings[1]] },
      { listings: [{ ...listing, offer: { ...listing.offer, quote: {
        ...listing.offer.quote!, source: "Price requires a trade",
      } } }, plan.listings[1]] },
    ]) {
      const next = reviewBasis({ ...plan, revision: 2, ...edit }, original);
      expect(next).not.toBe(original);
      expect(next?.revision).toBe(2);
    }
    expect(reviewBasis(undefined, original)).toBeUndefined();
  });
});

describe("the quote behind a visit or calculation", () => {
  const before = quoteBasis(listing);
  it("keeps notes, contact and advertising changes separate from a written quote", () => {
    const changed = updateListing(listing, { ...listing, notes: "New note", offer: { ...listing.offer, advertised_price: "31750" } });
    expect(quoteBasis(changed)).toBe(before);
    expect(quoteBasis(structuredClone(changed))).toBe(before);
    expect(quoteBasis(undefined)).toBeUndefined();
  });
  it("detects a different car, seller or revision even when the price hasn’t moved", () => {
    for (const edit of [
      { dealer: "Bay" }, { vehicle: "Accord" }, { color: "Red" },
      { offer: { ...listing.offer, reference: "STK-902" } },
      { offer: { ...listing.offer, id: "bay" } },
      { offer: { ...listing.offer, quote: { ...listing.offer.quote!, source: "Revised terms" } } },
    ]) {
      expect(quoteBasis(updateListing(listing, { ...listing, ...edit }))).not.toBe(before);
    }
    expect(quoteBasis({ ...listing, quoteAt: "2026-03-01T18:00:00Z" })).not.toBe(before);
  });
});
