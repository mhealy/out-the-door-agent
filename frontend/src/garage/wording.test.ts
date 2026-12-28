import { describe, expect, it } from "vitest";
import { wording, type Passage } from "./wording";

const all = (parts: Passage[]) => parts.map((part) => part.text).join("");
const edits = (parts: Passage[]) => parts.flatMap((part) => part.change ? [[part.change, part.text]] : []);

describe("comparing dealer wording privately", () => {
  it("retains original text verbatim while finding changed dollars and conditions", () => {
    const first = "📋 Dealer's price $26,250.45.\nTint is optional. <a>  \n";
    const next = "📋 Dealer's price $25,250.50.\nTint is required. <a>  \n";
    const diff = wording(first, next);
    expect(diff.count).toBe(2);
    expect(all(diff.before)).toBe(first);
    expect(all(diff.after)).toBe(next);
    expect(edits(diff.before)).toEqual([[1, "$26,250.45"], [2, "optional"]]);
    expect(edits(diff.after)).toEqual([[1, "$25,250.50"], [2, "required"]]);
  });

  it("finds a removed restriction and appended condition without dropping any blank space", () => {
    const first = "Expires Tuesday.\nCash   only. Same. Same.";
    const next = "Cash   only. Same. Same.\nMust trade a car.";
    const diff = wording(first, next);
    expect(diff.count).toBe(2);
    expect(all(diff.before)).toBe(first);
    expect(all(diff.after)).toBe(next);
    expect(edits(diff.before)).toEqual([[1, "Expires Tuesday.\n"]]);
    expect(edits(diff.after)).toEqual([[2, "\nMust trade a car."]]);
    expect(diff.before.some((part) => part.gap === 2)).toBe(true);
    expect(diff.after.some((part) => part.gap === 1)).toBe(true);
    expect(wording(first, first).count).toBe(0);
    expect(wording("", "First text.").count).toBe(1);
    expect(wording("First text.", "").count).toBe(1);
    const pickup = wording("Pickup at either store.", "Pickup at our downtown store.");
    expect(edits(pickup.before)).toEqual([[1, "either"]]);
    expect(edits(pickup.after)).toEqual([[1, "our downtown"]]);
  });

  it("bounds work on a full rewrite and still exposes both 20,000 character originals", () => {
    const first = "a ".repeat(10_000);
    const next = "b_".repeat(10_000);
    const diff = wording(first, next);
    expect(diff.count).toBeNull();
    expect(all(diff.before)).toBe(first);
    expect(all(diff.after)).toBe(next);
    expect(edits(diff.before)).toEqual([]);
  });

  it("keeps the prior sentence boundary outside an appended condition", () => {
    const quote = "Cash OTD $27,125.";
    const change = wording(quote, quote + " Requires dealer financing.");
    expect(edits(change.before)).toEqual([]);
    expect(edits(change.after)).toEqual([[1, " Requires dealer financing."]]);
  });
});
