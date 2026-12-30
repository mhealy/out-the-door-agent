import { describe, expect, it } from "vitest";

import { backup, readBackup } from "../garage/library";
import { blankListing, blankPlan, blankQuote, updateListing, type Listing } from "../garage/model";
import { currentDraft } from "../garage/contact";
import { reviewOffers } from "../garage/paymentOptions";
import { candidateSchema, readDealerPage, readResults, type Candidate, type Review } from "./api";
import { addToPurchase, duplicates, importListing, priceTerms, questionChanges } from "./listings";
import { sortShown } from "./sort";
import { budgetPosition, distance, feeRoom } from "./facts";
import { initialSearch } from "./filters";

const now = "2026-12-23T11:45:00Z";
const vin = "1TEST2345T0000001";
const ad = {
  listing_id: "123", dealer_id: "sum", dealer: "Summit", city: "Houston", state: "TX", dealer_zip: "77005",
  vin, stock: "S-216", year: 2026, make: "Alder", model: "Cove", trim: "Touring", body: "SUV",
  condition: "new", certified: null, mileage: 7, exterior: "Pearl White", interior: "Gray",
  features: ["AWD"], absent_features: [], price: "29870.15", price_terms: "unconditional", price_note: null,
  msrp: "32400", distance_miles: 4.3654, distance_basis: "zip", availability: "listed",
  updated_at: "2026-12-23T11:42:12Z", url: "https://example.test/ad",
} as const;
function ready(changes: Partial<Candidate["ad"]> = {}): Review {
  return {
    state: "ready", can_save: true, observed_at: now, draft: "Check stock S-216 please.",
    candidate: candidateSchema.parse({
      ad: { ...ad, ...changes }, group: "check", confirmed: ["New"], preferences: [],
      conflicts: [], missing: ["Confirm heated seats."], conflicting_ads: false,
      reviewable: true, shared_vin: false, example_total: null,
    }),
  };
}
const original = () => ({ ...blankPlan(), name: "Our next car" });
const searched = () => importListing("dealer", ready(), "Check stock S-216 please.");

it("shows the difference from the chosen ceiling without crediting unverified ad prices", () => {
  const ad = { ...initialSearch("dealer").filters, price_limit: "31000" };
  const otd = { ...ad, price_basis: "otd" as const };
  const row = ready().candidate!;
  expect(budgetPosition(ad, row)).toEqual({ label: "$1,129.85 below your limit", over: false });
  expect(budgetPosition({ ...ad, price_limit: null }, row)).toBeNull();
  expect(budgetPosition(otd, row)).toEqual({ label: "Need written total", over: false });
  expect(budgetPosition(otd, { ...row, example_total: "32040" })).toEqual({ label: "$1,040 over your limit", over: true });
  expect(budgetPosition({ ...otd, under_price: true }, { ...row, example_total: "31000" }))
    .toEqual({ label: "at your strict limit", over: true });
  for (const price_terms of ["unknown", "conditional"] as const) {
    expect(budgetPosition(ad, ready({ price_terms }).candidate!)).toEqual({ label: "Check price terms", over: false });
    const higher = ready({ price_terms, price: "31000.01" }).candidate!;
    expect(budgetPosition(ad, higher)).toEqual({ label: "$0.01 over your limit", over: true });
    expect(budgetPosition(otd, higher)).toEqual({ label: "Need written total", over: false });
    const equal = ready({ price_terms, price: "31000" }).candidate!;
    expect(budgetPosition(ad, equal)).toEqual({ label: "Check price terms", over: false });
    expect(budgetPosition({ ...ad, under_price: true }, equal)).toEqual({ label: "at your strict limit", over: true });
  }
  expect(budgetPosition(ad, ready({ price: null }).candidate!)?.label).toBe("Need ad price");
});

it("keeps the direction of the radius test visible when a ZIP estimate rounds to the limit", () => {
  const measure = (miles: number | null) => distance(ready({ distance_miles: miles }).candidate!.ad, 25);
  expect(measure(25.00001)).toBe("Just over 25 mi");
  expect(measure(24.99999)).toBe("Just under 25 mi");
  expect(measure(25)).toBe("≈ 25.0 mi");
  expect(measure(24.93)).toBe("≈ 24.9 mi");
  expect(measure(0)).toBe("Same ZIP area");
  expect(measure(0.004)).toBe("<0.1 mi");
  expect(measure(null)).toBe("Distance unknown");
});

describe("permissioned search handoff", () => {
  it("creates a fresh attributed listing with an editable, unsent request and no quote", () => {
    const item = searched();
    expect(item.offer).toEqual({ id: expect.any(String), reference: vin, advertised_price: "29870.15", quote: null });
    expect(item.offer.id).not.toBe(ad.listing_id);
    expect(item.vehicle).toBe("2026 Alder Cove Touring");
    expect(item.notes).toBe("");
    expect(item.url).toBe(ad.url);
    expect(item.messages).toBeUndefined();
    expect(currentDraft(item, null)?.body).toBe("Check stock S-216 please.");
    expect(item.inventory).toMatchObject({
      source: "dealer", dealerId: "sum", listingId: "123", vin, stock: "S-216", price: "29870.15",
      terms: "unconditional", observed: "2026-12-23T11:45:00.000Z", updated: "2026-12-23T11:42:12.000Z",
    });
    const plan = addToPurchase(original(), item);
    const text = backup(plan);
    expect(JSON.parse(text).version).toBe(9);
    expect(readBackup(text).listings[0]).toEqual(item);
    for (const omitted of ["32400", "features", "AWD", "77005", "Confirm heated seats"]) {
      expect(text).not.toContain(omitted);
    }
    const compare = JSON.stringify(reviewOffers(plan));
    for (const omitted of ["inventory", "Summit", "example.test", "S-216", "Pearl"]) expect(compare).not.toContain(omitted);
  });

  it("preserves conditional ad evidence without inserting it into calculations or free-text notes", () => {
    const item = importListing("dealer", ready({
      price_terms: "conditional", price_note: "With a trade", vin: null,
    }), null);
    expect(item.offer.reference).toBe("S-216");
    expect(item.draft).toBeUndefined();
    expect(item.offer.advertised_price).toBeNull();
    expect(item.inventory?.terms).toBe("conditional");
    expect(item.inventory?.note).toBe("With a trade");
    expect(item.notes).toBe("");
    expect(item.inventory?.price).toBe("29870.15");
    expect(reviewOffers(addToPurchase(original(), item))[0].advertised_price).toBeNull();
    const edited = updateListing(item, { ...item, dealer: "Different seller" });
    expect(edited.inventory).toBeUndefined();
    expect(currentDraft(edited, null)).toBeUndefined();
  });

  it("keeps a saved written quote and its history intact on a duplicate or changed ad", () => {
    const plan = addToPurchase(original(), searched());
    const item = plan.listings[0];
    item.offer.quote = { ...blankQuote(), claimed_otd: "30970", reviewed: true };
    const before = JSON.stringify(plan);
    const latest = ready({ price: "30400" });
    const updated = importListing("dealer", latest, null);
    expect(duplicates(plan, latest.candidate!.ad)).toMatchObject([{ kind: "same", archived: false, priceChanged: true }]);
    expect(() => addToPurchase(plan, updated)).toThrow(/already|existing/i);
    expect(JSON.stringify(plan)).toBe(before);
    const revised = updateListing(item, { ...item, notes: "Local change" });
    expect(revised.inventory).toEqual(item.inventory);
    const archived = { ...original(), archive: [{ listing: item, reason: "sold" as const, at: now }] };
    expect(duplicates(archived, latest.candidate!.ad)[0].archived).toBe(true);
    expect(() => addToPurchase(archived, updated)).toThrow();
  });

  it("flags the same car at another seller but allows an unrelated dealer's stock number", () => {
    const plan = addToPurchase(original(), searched());
    const other = ready({ dealer_id: "east", dealer: "Summit East", url: null });
    expect(duplicates(plan, other.candidate!.ad)[0].kind).toBe("shared");
    expect(addToPurchase(plan, importListing("dealer", other, null)).listings).toHaveLength(2);
    const different = ready({ dealer_id: "east", dealer: "East", vin: "1TEST2345T0000002", url: null });
    expect(duplicates(plan, different.candidate!.ad)).toEqual([]);
    const changed = ready({ vin: "1TEST2345T0000002", stock: "S-789" });
    expect(duplicates(plan, changed.candidate!.ad)[0].kind).toBe("replaced");
    expect(() => addToPurchase(plan, importListing("dealer", changed, null))).toThrow();
  });

  it("also spots manually added units without matching a year or VIN suffix", () => {
    const manual: Listing = { ...blankListing(), dealer: "SUMMIT ", vehicle: "My test car" };
    manual.offer.reference = "Stock #S-216";
    const plan = { ...original(), listings: [manual] };
    expect(duplicates(plan, ready().candidate!.ad)[0].kind).toBe("same");
    manual.offer.reference = "VIN " + vin;
    expect(duplicates(plan, ready().candidate!.ad)[0].kind).toBe("same");
    for (const reference of ["2026", "216", "000001", ""]) {
      manual.offer.reference = reference;
      expect(duplicates(plan, ready().candidate!.ad)).toEqual([]);
    }
  });

  it("recognizes a personal ad by seller and just one exact identifier after a feed save", () => {
    const plan = addToPurchase(original(), searched());
    const own = { ...ready().candidate!.ad, url: null, listing_id: "", dealer: "  SUMMIT", dealer_id: null };
    expect(duplicates(plan, { ...own, stock: null })[0]?.kind).toBe("same");
    expect(duplicates(plan, { ...own, vin: null })[0]?.kind).toBe("same");
    expect(duplicates(plan, { ...own, vin: null, stock: "S-123" })).toEqual([]);
    expect(duplicates(plan, { ...own, vin: "1TEST2345T0000002" })[0]?.kind).toBe("replaced");
  });

  it("requires a fresh, permitted, identifiable car and a real destination", () => {
    for (const source of ["sample", "autodev"] as const) {
      expect(() => importListing(source, ready(), null)).toThrow();
    }
    for (const review of [
      { ...ready(), state: "changed" as const }, { ...ready(), can_save: false },
      ready({ dealer_id: null }), ready({ vin: null, stock: null }), ready({ availability: "sold" }),
    ]) expect(() => importListing("dealer", review, null)).toThrow();
    expect(() => addToPurchase({ ...original(), id: "sample" }, searched())).toThrow();
    expect(() => addToPurchase(original(), blankListing())).toThrow();
  });

  it("shows price, conditions, time and equipment changes without collapsing a VIN substitution", () => {
    const before = ready().candidate!.ad;
    const after = ready({ price: "30299", price_terms: "conditional", price_note: "Must finance",
      features: ["AWD", "heated seats"], updated_at: "2026-12-23T11:44:00Z" }).candidate!.ad;
    expect(questionChanges(before, after).join(" ")).toMatch(/28|29,870/);
    for (const term of ["30,299", "Must finance", "heated seats", "updated"]) {
      expect(questionChanges(before, after).join(" ").toLowerCase()).toContain(term.toLowerCase());
    }
  });
});

describe("sort the ads in view", () => {
  it("never infers an out-the-door amount or eligibility for a conditional price", () => {
    const { filters } = initialSearch("sample");
    const otd = { ...filters, price_basis: "otd" as const, price_limit: "31000" };
    const ad = ready().candidate!.ad;
    expect(feeRoom(filters, ad)).toBeNull();
    expect(feeRoom(otd, ad)).toBe("If this price holds, $1,129.85 is left for taxes and fees.");
    expect(feeRoom({ ...otd, under_price: true }, ad)).toContain("less than $1,129.85");
    expect(feeRoom({ ...otd, price_limit: ad.price }, ad)).toBe("Ad is at your limit before taxes and fees.");
    expect(feeRoom(otd, { ...ad, price: "31000.01" })).toContain("$0.01 over");
    expect(feeRoom(otd, { ...ad, price: null })).toBeNull();
    for (const price_terms of ["conditional", "unknown"] as const) {
      const offer = { ...ad, price_terms, price_note: "See sales team" };
      expect(feeRoom(otd, offer)).toBeNull();
      expect(priceTerms(offer)).toBe(price_terms === "conditional" ?
        "Conditions apply · See sales team" : "Conditions unknown · See sales team");
    }
  });
  function row(price: string | null, changes: Partial<Candidate["ad"]> = {}, match = false): Candidate {
    const base = ready({ ...changes, price }).candidate!;
    return match ? { ...base, group: "match", missing: [] } : base;
  }
  it("keeps confirmed matches together and unconditional ads first within each group", () => {
    const noPrice = row(null);
    const trade = row("15000", { price_terms: "conditional" });
    const unknown = row("16500", { price_terms: "unknown" });
    const high = row("20100.50");
    const low = row("20100.49");
    const confirmed = row("29800", {}, true);
    const list = [noPrice, trade, unknown, high, low, confirmed];
    expect(sortShown(list, "price")).toEqual([confirmed, low, high, trade, unknown, noPrice]);
    expect(sortShown(list, "best")).toEqual([noPrice, trade, unknown, high, low, confirmed]);
  });
  it("puts unknown values last, distinguishes zero and leaves ties in their original order", () => {
    const empty = row(null, { updated_at: null, mileage: null, distance_miles: null, distance_basis: null });
    const middle = row("19800", { distance_miles: 4.311, mileage: 0, updated_at: "2026-12-19T05:00:00-07:00" });
    const near = row("25000", { distance_miles: 0, mileage: 105, updated_at: "2026-12-19T11:59:59Z" });
    const tie = row("24000", { distance_miles: 0, mileage: 4, updated_at: "2026-12-19T12:00:00Z" });
    const list = [empty, middle, near, tie];
    expect(sortShown(list, "nearest")).toEqual([near, tie, middle, empty]);
    expect(sortShown(list, "mileage")).toEqual([middle, tie, near, empty]);
    expect(sortShown(list, "recent")).toEqual([middle, tie, near, empty]);
    const future = row("25000", { updated_at: "2035-01-01T00:00:00Z" });
    expect(sortShown([future, middle, near], "recent", now)).toEqual([middle, near, future]);
  });
});

describe("inventory response boundary", () => {
  const report = () => ({
    source: "dealer", status: "ok", can_save: true, pages: 1, skipped: 0,
    total: 1, observed_at: now, interrupted: null,
    results: { rows: [ready().candidate!], counts: { match: 0, check: 1, outside: 0 },
      repeated: 0, distinct_vins: 1, extend_to: null, extend_count: 0 },
  });
  it("requires the right page, group, total and snapshot before accepting any new cards", () => {
    const revision = "7".repeat(64);
    const view = { section: "leads" as const, order: "price" as const, page: 2, revision };
    const f = { ...initialSearch("dealer").filters, zip_code: "77002" };
    const row = ready().candidate!;
    const response = { state: "ok", ...view, total: 61, rows: [row] };
    expect(readDealerPage(response, view, f, 61)).toEqual([row]);
    expect(readDealerPage({ state: "changed", rows: [] }, view, f, 61)).toBeNull();
    for (const patch of [
      { state: "unavailable" }, { page: 1 }, { revision: "e".repeat(64) }, { section: "outside" },
      { order: "best" }, { total: 62 }, { rows: [] }, { rows: [row, row] },
      { rows: [{ ...row, example_total: "30300" }] }, { rows: [ready({ distance_basis: "sample" }).candidate] },
      { rows: [{ ...row, group: "outside", reviewable: false, conflicts: ["Over limit"] }] },
    ]) expect(() => readDealerPage({ ...response, ...patch }, view, f, 61)).toThrow();
    expect(() => readDealerPage({ ...response, total: 62, rows: [row, row] }, view, f, 62)).toThrow();
    const exact = { ...view, section: "exact" as const };
    const byId = { ...response, ...exact, rows: [{ ...row, reference_fit: "exact" }] };
    expect(readDealerPage(byId, exact, { ...f, reference: vin }, 61)).toHaveLength(1);
    expect(() => readDealerPage(byId, exact, { ...f, reference: "S-217" }, 61)).toThrow();
    expect(() => readDealerPage(byId, exact, f, 61)).toThrow();
    expect(() => readResults({ ...report(), revision }, "dealer")).toThrow();
    expect(() => readResults({ ...report(), source: "autodev", can_save: false, revision }, "autodev")).toThrow();
  });

  it("pairs the second budget view only with the same complete set of ad records", () => {
    const base = report();
    const original = base.results.rows[0];
    const decision = { slot: 0, group: "check", missing: ["Ask for a written total."], confirmed: [], conflicts: [], reviewable: true };
    const alternate = { ...base.results, basis: "otd", rows: [decision] };
    const f = { ...initialSearch("dealer").filters, price_limit: "31000" };
    const parsed = readResults({ ...base, alternate }, "dealer", f);
    expect(parsed.alternate?.rows[0].ad).toBe(parsed.results.rows[0].ad);
    expect(parsed.alternate?.rows[0].ad).toEqual(original.ad);
    expect(parsed.alternate?.rows[0].missing).toEqual(decision.missing);
    for (const change of [
      { basis: "ad" }, { repeated: 4 }, { distinct_vins: 9 },
      { rows: [{ ...decision, slot: 1 }] }, { rows: [] }, { rows: [decision, decision] },
      { rows: [{ ...decision, ad: { ...original.ad, price: "1" } }] },
      { rows: [{ ...decision, missing: [] }] }, { counts: { match: 1, check: 0, outside: 0 } },
    ]) {
      expect(() => readResults({ ...base, alternate: { ...alternate, ...change } }, "dealer", f)).toThrow();
    }
    expect(() => readResults({ ...base, alternate }, "dealer", { ...f, price_limit: null })).toThrow();
  });
  it("validates each equipment count against the number of leads and the supported options", () => {
    const base = report();
    const item = { name: "AWD", listed: 1, absent: 0, unknown: 0 };
    const parse = (coverage: unknown[]) => readResults({ ...base, results: { ...base.results, coverage } }, "dealer");
    expect(parse([item]).results.coverage).toEqual([item]);
    expect(() => parse([item, item])).toThrow();
    for (const change of [{ listed: 0 }, { absent: 1 }, { unknown: -1 }, { name: "Dealer sales text" }]) {
      expect(() => parse([{ ...item, ...change }])).toThrow();
    }
  });
  it("checks the actual VIN or stock against an exact hit and validates the full group counts", () => {
    const f = { ...initialSearch("dealer").filters, reference: vin };
    const base = report();
    const original = base.results.rows[0];
    const counts = base.results.counts;
    const reference = { counts, kind: "vin", sellers: 1, inactive: 0, unreported: 0 };
    const payload = { ...base, results: { ...base.results, reference, rows: [{ ...original, reference_fit: "exact" }] } };
    expect(readResults(payload, "dealer", f).results.reference?.sellers).toBe(1);
    expect(() => readResults(payload, "dealer", { ...f, reference_kind: "stock" })).toThrow();
    expect(() => readResults(payload, "dealer", { ...f, reference: "1TEST2345T0000002" })).toThrow();
    expect(() => readResults(payload, "dealer", { ...f, reference: null })).toThrow();
    expect(() => readResults(base, "dealer", f)).toThrow();
    for (const bad of [{ sellers: 2 }, { unreported: 1 }, { inactive: 1 }, { counts: { ...counts, check: 0 } }]) {
      expect(() => readResults({ ...payload, results: { ...payload.results, reference: { ...reference, ...bad } } }, "dealer", f)).toThrow();
    }
  });
  it("refuses crossed sources, hidden conflicts, unsafe links, fake totals and off-by-one counts", () => {
    expect(readResults(report(), "dealer").results.rows).toHaveLength(1);
    expect(() => readResults(report(), "sample")).toThrow();
    expect(() => readResults({ ...report(), source: "autodev" }, "autodev")).toThrow();
    for (const url of ["javascript:alert(1)", "http://example.test", "https://a:b@example.test", "https://["]) {
      const bad = report();
      bad.results.rows[0].ad.url = url;
      expect(() => readResults(bad, "dealer")).toThrow();
    }
    const wrong = report();
    wrong.results.counts.check = 0;
    expect(() => readResults(wrong, "dealer")).toThrow();
    for (const edit of [
      { kind: "radius", value: 501, matches: 1, checks: 0 },
      { kind: "prefer", value: "Heated seats", matches: 1, checks: 1 },
      { kind: "year", value: 2025, matches: 1, checks: 0, example: 1, example_group: "match" },
      { kind: "budget", value: 30000, matches: 1, checks: 0 },
    ]) {
      const bad = report();
      const alternatives = [{ example: null, example_group: null, ...edit }];
      expect(() => readResults({ ...bad, results: { ...bad.results, alternatives } }, "dealer")).toThrow();
    }
    const unconfirmed = report();
    unconfirmed.results.rows[0].group = "match";
    unconfirmed.results.counts = { match: 1, check: 0, outside: 0 };
    expect(() => readResults(unconfirmed, "dealer")).toThrow();
    const fake = report();
    fake.results.rows[0].example_total = "1000";
    expect(() => readResults(fake, "dealer")).toThrow();
  });
});
