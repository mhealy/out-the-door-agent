import { describe, expect, it } from "vitest";
import type { Adjustment } from "./api";
import { initialSearch } from "./filters";
import { applyAdjustment } from "./tradeoffs";

const query = initialSearch("sample");
const f = { ...query.filters, reference: "S-216", price_basis: "otd" as const, avoided: ["Sunroof"], under_radius: true, under_price: true };
const meta = { example: null, example_group: null, matches: 1, checks: 2 };

describe("explore one change", () => {
  it("preserves exact identity, exclusions, price, strictness, and every other field", () => {
    expect(applyAdjustment(f, { kind: "radius", value: 29, ...meta })).toEqual({ ...f, radius: 29 });
    expect(applyAdjustment(f, { kind: "year", value: 2025, ...meta })).toEqual({
      ...f, choices: [{ ...f.choices[0], min_year: 2025 }],
    });
    expect(applyAdjustment(f, { kind: "prefer", value: "Heated seats", ...meta })).toEqual({
      ...f, required: [], preferred: ["Heated seats"],
    });
    expect(f.choices[0].min_year).toBe(2026);
    expect(f.required).toEqual(["Heated seats"]);
  });
  it.each([
    { kind: "radius", value: 10 }, { kind: "year", value: 2024 }, { kind: "prefer", value: "Sunroof" },
    { kind: "radius", value: 501 }, { kind: "prefer", value: "Leather seats" },
  ])("declines a stale or unsupported adjustment %o", (edit) => {
    expect(applyAdjustment(f, { ...edit, ...meta } as Adjustment)).toBeNull();
  });
  it("never unpairs alternatives with different years", () => {
    expect(applyAdjustment({ ...f, choices: [...f.choices, { ...f.choices[0], trim: "Sport" }] },
      { ...meta, kind: "year", value: 2025 })).toBeNull();
  });
});
