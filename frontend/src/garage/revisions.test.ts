import { describe, expect, it } from "vitest";
import { blankListing, blankQuote, updateListing, type Quote } from "./model";
import { changes, sameVehicle } from "./revisions";

const first: Quote = {
  ...blankQuote(), terms: "cash", reviewed: true,
  selling_price: "29999.99", claimed_otd: "31999.99", addons: "none",
  charges: [
    { kind: "dealer", name: "Doc fee", amount: "225" },
    { kind: "government", name: "Taxes", amount: "1775" },
  ],
};

describe("dealer replies", () => {
  it("compares like prices down to the cent, with new conditions and products kept visible", () => {
    const diffs = changes(first, {
      ...first, selling_price: "29000.00", claimed_otd: "31899.98", terms: "finance",
      addons: "listed", charges: [...first.charges, { kind: "addon", name: "Tint", amount: "899.98" }],
    });
    expect(diffs).toContainEqual({ label: "Written total", from: "$31,999.99", to: "$31,899.98", cents: -10001 });
    expect(diffs).toContainEqual({ label: "Selling price", from: "$29,999.99", to: "$29,000.00", cents: -99999 });
    expect(diffs).toContainEqual({ label: "Purchase conditions", from: "No special conditions", to: "Dealer financing required", cents: null });
    expect(diffs).toContainEqual({ label: "Tint · Required add-on", from: "Not listed", to: "$899.98", cents: null });
  });

  it("does not treat missing amounts as zero or silence a change in a repeated fee", () => {
    const fee = { kind: "dealer" as const, name: "Dealer fee", amount: "100" };
    const prior = { ...first, charges: [fee, fee, { ...fee, name: "Tax", amount: null }] };
    const next = { ...first, charges: [fee, { ...fee, amount: "250" }, { ...fee, name: "Tax", amount: "0" }] };
    expect(changes(prior, next)).toEqual([
      { label: "Dealer fee · Dealer fee", from: "$100.00", to: "$250.00", cents: 15000 },
      { label: "Tax · Dealer fee", from: "Unknown", to: "$0.00", cents: null },
    ]);
    expect(changes(first, { ...first, claimed_otd: "31999.99", source: "Another email", reviewed: false,
      charges: [...first.charges].reverse().map((line) => ({ ...line, amount: line.amount + ".00" })) })).toEqual([]);
  });

  it("keeps identity with the archived offer to avoid comparing the wrong vehicle", () => {
    const v = blankListing();
    v.vehicle = "2025 Standard";
    v.dealer = "Corner";
    v.offer = { ...v.offer, reference: "VIN123", quote: first };
    const updated = updateListing(v, {
      ...v, vehicle: "2026 Limited", offer: { ...v.offer, reference: "VIN234", quote: { ...first, reviewed: false } },
    });
    expect(updated.history[0].reference).toBe("VIN123");
    expect(sameVehicle(v, updated.history[0])).toBe(true);
    expect(sameVehicle(v, { ...updated.history[0], reference: "Stock #VIN123" })).toBe(true);
    expect(sameVehicle(updated, updated.history[0])).toBe(false);
  });
});
