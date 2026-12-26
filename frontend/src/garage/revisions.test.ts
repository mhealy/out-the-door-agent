import { describe, expect, it } from "vitest";
import { blankListing, blankQuote, updateListing, type Quote } from "./model";
import { changes, revisionMovement, sameVehicle, versions } from "./revisions";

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
    const timeline = versions(updated);
    expect(timeline.map((item) => item.reference)).toEqual(["VIN123", "VIN234"]);
    expect(sameVehicle(timeline[1], timeline[0])).toBe(false);
    expect(sameVehicle(timeline[0], { ...timeline[0], reference: undefined })).toBe(false);
    expect(sameVehicle(timeline[0], { ...timeline[0], dealer: undefined })).toBe(false);
  });

  it("clears equal repeated charges before matching the remaining changes", () => {
    const fee = (amount: string) => ({ kind: "dealer" as const, name: "Fee", amount });
    const original = { ...first, charges: [fee("200"), fee("100"), fee("300")] };
    expect(changes(original, { ...first, charges: [fee("300"), fee("200.00"), fee("100")] })).toEqual([]);
    expect(changes(original, { ...first, charges: [fee("300"), fee("200"), fee("125.01")] })).toEqual([
      { label: "Fee · Dealer fee", from: "$100.00", to: "$125.01", cents: 2501 },
    ]);
    const uncertain = changes(original, { ...first, charges: [fee("99"), fee("199")] });
    expect(uncertain).toHaveLength(5);
    expect(uncertain.every((d) => d.cents === null)).toBe(true);
  });

  it("calls out optional products becoming mandatory even at the same price", () => {
    const tint = { kind: "optional" as const, name: "Window tint", amount: "450" };
    const before = { ...first, charges: [...first.charges, tint] };
    const after: Quote = { ...first, addons: "listed", selling_price: "29549.99",
      charges: [...first.charges, { ...tint, name: "Window  tint", kind: "addon" }] };
    expect(changes(before, after)).toContainEqual({
      label: "Window tint", from: "Optional product · $450.00", to: "Required add-on · $450.00", cents: null,
    });
    expect(revisionMovement(before, after)).toEqual({ total: 0, selling: -45000, other: 45000 });
    const imported = changes(
      { ...before, charges: [{ ...tint, name: "Optional window tint" }] },
      { ...after, charges: [{ ...tint, kind: "addon", name: "Required window tint" }] },
    );
    expect(imported).toContainEqual({
      label: "Window tint", from: "Optional product · $450.00", to: "Required add-on · $450.00", cents: null,
    });
  });

  it("accounts for additional discounts in the direction of the cost to the buyer", () => {
    const credit = { kind: "credit" as const, name: "Coupon", amount: "100" };
    const before = { ...first, charges: [...first.charges, credit], claimed_otd: "31899.99" };
    const after = { ...first, charges: [...first.charges, { ...credit, amount: "250.01" }], claimed_otd: "31749.98" };
    expect(changes(before, after)).toContainEqual({
      label: "Coupon · Additional discount", from: "−$100.00", to: "−$250.01", cents: -15001,
    });
    expect(revisionMovement(before, after)).toEqual({ total: -15001, selling: 0, other: -15001 });
  });

  it("only explains a net change from two balanced, reviewed worksheets", () => {
    for (const patch of [{ claimed_otd: "31999.98" }, { reviewed: false }, { selling_price: null },
      { claimed_otd: null }, { charges: [] }, { addons: "unknown" as const }]) {
      expect(revisionMovement({ ...first, ...patch }, first)).toBeNull();
      expect(revisionMovement(first, { ...first, ...patch })).toBeNull();
    }
  });
});
