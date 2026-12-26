import { describe, expect, it } from "vitest";
import { auditOrder, orderQuestions, type Addition, type Mark } from "./order";
import type { Sheet } from "./visit";

const sheet: Sheet = {
  dealer: "Test Motors", vehicle: "Civic", color: "Blue", reference: "AB123", sample: false,
  asOf: "2026-02-12", excluded: ["Optional key cover ($100.00)"], validity: "",
  total: "25000.10",
  lines: [
    { name: "Selling price", detail: "", amount: "24500", credit: false, cost: "$24,500.00" },
    { name: "Doc", detail: "", amount: "250.10", credit: false, cost: "$250.10" },
    { name: "Title", detail: "", amount: "350", credit: false, cost: "$350.00" },
    { name: "Loyalty", detail: "", amount: "100", credit: true, cost: "−$100.00" },
  ],
};
const same: Mark[] = ["same", "same", "same", "same"];
const extra: Addition = { id: "extra", name: "Seat protection", amount: "899", credit: false };

describe("checking the actual order against a written quote", () => {
  it("needs a decision on every quoted item and a complete description for each new cost", () => {
    expect(auditOrder(sheet, ["same"], [], sheet.total)).toMatchObject({
      checked: 1, itemTotal: null, remainder: null, changes: [], totalChange: 0,
    });
    for (const invalid of ["", "-1", "$1", "1.125", "unknown", "000000001"]) {
      expect(auditOrder(sheet, [{ amount: invalid }, ...same.slice(1)], [], sheet.total).itemTotal).toBeNull();
      expect(auditOrder(sheet, same, [{ ...extra, amount: invalid }], sheet.total).itemTotal).toBeNull();
    }
    expect(auditOrder(sheet, same, [{ ...extra, name: " " }], sheet.total).itemTotal).toBeNull();
    expect(auditOrder(sheet, same, [], "").remainder).toBeNull();
    expect(auditOrder(sheet, same, [], "1.234").remainder).toBeNull();
  });

  it("catches offsetting fees even when the bottom lines match exactly", () => {
    const result = auditOrder(sheet, [{ amount: "24000" }, { amount: "600.10" }, "same", "same"],
      [{ ...extra, amount: "150" }], sheet.total);
    expect(result).toMatchObject({ checked: 4, itemTotal: 2500010, totalChange: 0, remainder: 0 });
    expect(result.changes.map(line => line.delta)).toEqual([-50000, 35000, 15000]);
    const questions = orderQuestions(sheet, result, false);
    expect(questions).toContain("Seat protection");
    expect(questions).toContain("$600.10");
    expect(questions).not.toContain("Optional key cover");
  });

  it("accounts for missing discounts, new credits and a one-cent difference in either direction", () => {
    const marks: Mark[] = ["same", "same", "same", { amount: "0" }];
    const rebate = { ...extra, amount: "50.03", name: "Coupon", credit: true };
    const result = auditOrder(sheet, marks, [rebate], "25050.08");
    expect(result).toMatchObject({
      checked: 4, itemTotal: 2505007, totalChange: 4998, remainder: 1,
    });
    expect(result.changes.map(line => line.delta)).toEqual([10000, -5003]);
    expect(auditOrder(sheet, marks, [rebate], "25050.06").remainder).toBe(-1);
    expect(orderQuestions(sheet, result, true)).toMatch(/vehicle|VIN/);
    expect(orderQuestions(sheet, result, true)).toContain("$0.01");
  });

  it("totals only quoted and newly entered lines and distinguishes repeated names", () => {
    const result = auditOrder(sheet, same, [extra, { ...extra, id: "more", amount: "1" }], "25900.10");
    expect(result.itemTotal).toBe(2590010);
    expect(result.changes.map(change => change.delta)).toEqual([89900, 100]);
    expect(result.remainder).toBe(0);
    expect(auditOrder(sheet, same, [], sheet.total)).toMatchObject({
      itemTotal: 2500010, remainder: 0, totalChange: 0, changes: [],
    });
  });
});
