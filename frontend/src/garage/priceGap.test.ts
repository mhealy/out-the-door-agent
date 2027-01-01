import { describe, expect, it } from "vitest";
import { blankListing, blankPlan, blankQuote, type Charge } from "./model";
import { matchingTarget, priceGap, savedMatchCurrent } from "./priceGap";
import { draftSnapshot, logSent, saveDraft } from "./contact";
import { requiredProducts, taxReversal, cheaperUnresolved } from "./decision";
import { backup, readBackup } from "./library";
import type { Entry } from "./workspace";

function vehicle(id: string, price: string, dealer: string, tax: string, total: string,
                 extras: Charge[] = [], rank = 1): Entry {
  const addons = extras.filter((row) => row.kind === "addon");
  return {
    ...blankListing(), dealer: id, vehicle: "2026 Civic Sport",
    offer: {
      id, advertised_price: "20000", reference: "S-" + id,
      quote: {
        ...blankQuote(), terms: "cash", addons: addons.length ? "listed" : "none", reviewed: true,
        selling_price: price, claimed_otd: total,
        charges: [
          { kind: "dealer", name: "Doc", amount: dealer },
          { kind: "government", name: "Tax", amount: tax },
          ...extras,
        ],
      },
    },
    check: {
      id, rank, calculated_total: total, status: "ready", issues: [], evidence: {}, effective_terms: "cash",
      valid_through: null, difference: "0", delta_from_listing: null, budget_remaining: null,
      subtotals: { dealer, government: tax, addon: addons[0]?.amount ?? null,
        optional: extras.find((c) => c.kind === "optional")?.amount ?? null,
        credit: extras.find((c) => c.kind === "credit")?.amount ?? null },
    },
  };
}

const low = vehicle("Baytown", "37950", "225", "2140", "40315");
describe("facts that could change the buyer’s next decision", () => {
  const a = vehicle("Baytown", "34000", "225", "2121.90", "36346.90");
  const b = vehicle("Houston", "33550", "225", "2696.55", "36471.55", [], 2);
  it("explains the written order and the reversed order before separately stated tax", () => {
    expect(taxReversal(priceGap(b, a))).toEqual({ beforeTax: 45000, tax: 57465 });
    const one = vehicle("A", "10000.01", "225", "700", "10925.01");
    const two = vehicle("B", "10000", "225", "700.02", "10925.02", [], 2);
    expect(taxReversal(priceGap(one, two))).toEqual({ beforeTax: 1, tax: 2 });
    expect(taxReversal(priceGap(one, vehicle("B", "10000", "225", "700", "10925", [], 2)))).toBeNull();
  });

  it("doesn’t derive tax from a combined charge, a fee including tax or an unverified price", () => {
    for (const name of ["Tax, title and registration", "Estimated fees", "Tax + license"]) {
      const changed = structuredClone(a);
      changed.offer.quote!.charges[1].name = name;
      expect(taxReversal(priceGap(changed, b))).toBeNull();
    }
    const included = structuredClone(a);
    included.offer.quote!.charges[0].name = "Doc fee with tax";
    expect(taxReversal(priceGap(included, b))).toBeNull();
    expect(taxReversal(priceGap({ ...a, check: { ...a.check, rank: null } }, b))).toBeNull();
  });

  it("surfaces required products exactly once without confusing optional products or unpriced items", () => {
    const car = vehicle("North", "32000", "225", "2580", "36100", [
      { kind: "addon", amount: "1295", name: "Protection" },
      { kind: "optional", amount: "2099", name: "Maintenance" },
    ]);
    expect(requiredProducts(car.offer.quote, car.check)).toEqual({ amount: 129500, names: ["Protection"] });
    expect(requiredProducts(a.offer.quote, a.check)).toBeNull();
    car.offer.quote!.charges[2].amount = null;
    expect(requiredProducts(car.offer.quote, car.check)).toBeNull();
  });

  it("shows the cent gap for a cheaper incomplete update without ranking or reviving it", () => {
    const current = vehicle("North", "32000", "225", "2941.60", "35166.60");
    const lead = vehicle("South", "32000", "225", "2465", "34690");
    lead.offer.quote!.selling_price = null;
    lead.check = { ...lead.check, status: "incomplete", rank: null, calculated_total: null, difference: null,
      issues: [{ code: "selling_price", detail: "Please check the selling price.", request: null }] };
    expect(cheaperUnresolved(current, lead)).toEqual({ difference: 47660, total: "34690", reason: "Please check the selling price." });
    for (const code of ["identity", "currency", "expired", "history", "source", "duplicate", "unconfirmed", "review"]) {
      const invalid = { ...lead, check: { ...lead.check, issues: [{ code, detail: "Hold", request: null }] } };
      expect(cheaperUnresolved(current, invalid)).toBeNull();
    }
    const conditional = { code: "conditional", detail: "Ask about the lender.", request: null };
    lead.check = { ...lead.check, status: "conditional", issues: [conditional] };
    expect(cheaperUnresolved(current, lead)?.difference).toBe(47660);
    for (const topic of ["lender", "trade_basis"] as const) {
      // A lower, clearly identified loan amount is a lead. A dispute
      // about which price was quoted or what it includes isn't.
      lead.check.issues = [{ ...conditional, topic }];
      expect(cheaperUnresolved(current, lead)).toBeNull();
    }
    lead.check.issues = [conditional];
    expect(cheaperUnresolved(current, { ...lead, vehicle: "Other car" })).toBeNull();
    expect(cheaperUnresolved(current, { ...lead, dealer: current.dealer })).toBeNull();
  });
});
const high = vehicle("Houston", "37500", "225", "2160", "41780", [
  { kind: "addon", name: "Dealer protection", amount: "1895" },
  { kind: "optional", name: "Warranty", amount: "2999" },
], 2);

describe("why two cash prices differ", () => {
  it("shows the reversal in the example, excluding options and the listing", () => {
    const gap = priceGap(high, low)!;
    expect(gap.lower).toBe(low);
    expect(gap.higher).toBe(high);
    expect(gap.difference).toBe(146500);
    expect(gap.rows.map((row) => [row.kind, row.change])).toEqual([
      ["selling", -45000], ["dealer", 0], ["addon", 189500],
      ["government", 2000], ["credit", 0],
    ]);
    expect(gap.rows.reduce((sum, row) => sum + row.change, 0)).toBe(gap.difference);
    expect(matchingTarget(gap, false)).toBeNull();
    expect(matchingTarget(gap, true)).toBe("40315");
    expect(priceGap(low, high)).toEqual(gap);
  });

  it("separates credits from fees and preserves cent-level differences", () => {
    const first = vehicle("A", "999.99", "50.10", "20.01", "1060.09", [
      { kind: "credit", name: "Coupon", amount: "10.01" },
    ]);
    const other = vehicle("B", "1000", "60.10", "20.02", "1060.10", [
      { kind: "credit", name: "Coupon", amount: "20.02" },
    ], 2);
    const gap = priceGap(first, other)!;
    expect(gap.difference).toBe(1);
    expect(gap.rows.map((v) => v.change)).toEqual([1, 1000, 0, 1, -1001]);
    expect(matchingTarget(gap, true)).toBe("1060.09");
  });

  it("can explain a tie with different components and never suggests a price match", () => {
    const tie = vehicle("Two", "37925.00", "250", "2140", "40315");
    const gap = priceGap(low, tie)!;
    expect(gap.difference).toBe(0);
    expect(gap.rows.map((r) => r.change)).toEqual([-2500, 2500, 0, 0, 0]);
    expect(matchingTarget(gap, true)).toBeNull();
    expect(priceGap(low, { ...tie, offer: { ...low.offer, id: "different" } })).toBeNull();
  });

  it("requires distinct reconciled reviewed cash prices even when filtered or stale", () => {
    expect(priceGap(low, low)).toBeNull();
    expect(priceGap(undefined, high)).toBeNull();
    for (const changed of [
      { rank: null }, { status: "expired" as const }, { status: "conditional" as const },
      { calculated_total: "41780.01" }, { difference: "-0.01" }, { effective_terms: "trade" as const },
      { subtotals: { ...high.check.subtotals, dealer: null } },
      { subtotals: { ...high.check.subtotals, addon: "1894.99" } },
      { subtotals: { ...high.check.subtotals, dealer: "224.99", addon: "1895.01" } },
    ]) {
      expect(priceGap(low, { ...high, check: { ...high.check, ...changed } })).toBeNull();
    }
    for (const quote of [null, { ...high.offer.quote!, reviewed: false }, { ...high.offer.quote!, selling_price: null }]) {
      expect(priceGap(low, { ...high, offer: { ...high.offer, quote } })).toBeNull();
    }
  });

  it("keeps target offers within the buyer’s budget, without substituting it", () => {
    expect(matchingTarget(priceGap(low, high, "40314.99"), true)).toBeNull();
    expect(matchingTarget(priceGap(low, high, "40315.00"), true)).toBe("40315");
    expect(matchingTarget(priceGap(low, high, "42200"), true)).toBe("40315");
  });

  it("flags vehicle differences and possible duplicate quotes for the buyer", () => {
    const other = { ...high, vehicle: "2025 Civic LX" };
    expect(priceGap(low, other)?.caution).toBe("vehicles");
    expect(matchingTarget(priceGap(low, other), true)).toBeNull();
    expect(priceGap(low, { ...high, vehicle: "2026   CIVIC sport" })?.caution).toBeNull();
    const sameDealer = { ...high, dealer: "BAYTOWN " };
    expect(matchingTarget(priceGap(low, sameDealer), true)).toBeNull();
    expect(priceGap(low, { ...sameDealer, offer: { ...high.offer, reference: "s-baytown" } })?.caution).toBe("duplicate");
    const vin = "KM8JCDD10SU000001";
    const duplicate = priceGap({ ...low, offer: { ...low.offer, reference: vin } },
      { ...high, offer: { ...high.offer, reference: vin.toLowerCase() } });
    expect(duplicate?.caution).toBe("duplicate");
    expect(matchingTarget(duplicate, true)).toBeNull();
    const formatted = priceGap({ ...low, offer: { ...low.offer, reference: vin } },
      { ...high, offer: { ...high.offer, reference: "VIN: KM8 JCDD1 0SU000001" } });
    expect(formatted?.caution).toBe("duplicate");
    expect(matchingTarget(formatted, true)).toBeNull();
  });

  it("never suggests a price match from the purchase name or vehicle fields alone", () => {
    const gap = priceGap({ ...low, vehicle: "Family car" }, { ...high, vehicle: "Family car" });
    expect(matchingTarget(gap, false)).toBeNull();
    expect(matchingTarget(gap, true)).toBe("40315");
    expect(matchingTarget(null, true)).toBeNull();
  });

  it("keeps the matching quote reference private, round-trips it and detects changed or retired evidence", () => {
    const snapshot = draftSnapshot(high, "41780", "counter", "Would you take $40,315?", "40315");
    const match = { id: low.offer.id, basis: low.updated };
    const attached = { ...high, ...saveDraft(high, { ...snapshot, match }) };
    const plan = { ...blankPlan(), name: "Civic", listings: [low, attached] };
    const copy = backup(plan);
    expect(JSON.parse(copy).version).toBe(5);
    const draft = readBackup(copy).listings[1].draft!;
    expect(draft.match).toEqual(match);
    expect(savedMatchCurrent(attached, [low, attached], null)).toBe(true);
    expect(savedMatchCurrent(attached, [{ ...low, quoteAt: low.updated, updated: "2020-01-01T00:00:00Z" }], null)).toBe(true);
    for (const other of [
      { ...low, updated: "2000-01-01T00:00:00Z" },
      { ...low, check: { ...low.check, rank: null, status: "expired" as const } },
      { ...low, vehicle: "2025 Civic" },
      vehicle("Another", "37950", "225", "2140", "40315"),
      { ...vehicle("Baytown", "37949", "225", "2140", "40314"), updated: low.updated },
    ]) expect(savedMatchCurrent(attached, [other], null)).toBe(false);
    expect(savedMatchCurrent(attached, [low], "39500")).toBe(false);
    expect(savedMatchCurrent(attached, [], null)).toBe(false);
    expect(savedMatchCurrent({ ...high, draft: snapshot }, [], null)).toBeNull();
    const sent = logSent(attached, draft, "2099-01-01").messages![0];
    expect(sent).not.toHaveProperty("match");
    expect(JSON.stringify(sent)).not.toContain("Baytown");
  });

  it("never silently replaces a buyer’s draft with a new target", () => {
    const draft = {
      goal: "confirm" as const, body: "My own note.", at: high.updated, basis: high.updated,
      dealer: high.dealer, vehicle: high.vehicle, target: null, basePrice: "41780", reference: high.offer.reference,
    };
    expect(matchingTarget(priceGap(low, { ...high, draft }), true)).toBeNull();
    const sent = { ...draft, due: "2030-05-01", sentAt: draft.at, id: "M1", outcome: null };
    expect(matchingTarget(priceGap(low, { ...high, messages: [sent] }), true)).toBeNull();
  });
});
