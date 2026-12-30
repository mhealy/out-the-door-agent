import { describe, expect, it } from "vitest";
import { auditOrder, visitFindings, orderQuestions, type Addition, type Mark } from "./order";
import { blankListing, blankQuote } from "./model";
import { carryVisit, assessVisit, linkedIncrease, sessionFor, updateVisits, type Visit } from "./visitSession";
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

describe("continuing a visit on a different screen", () => {
  const current: Visit = {
    plan: "p", offer: "a", basis: "version-one",
    inputs: { marks: same, additions: [extra], id: "PRIVATE-STOCK", amount: "25899.10" },
  };

  it("isolates visits by purchase and vehicle, clears only one and never mutates the previous entries", () => {
    const other = { ...current, plan: "q" };
    const visits = updateVisits([current], other);
    expect(sessionFor(visits, "p", "b")).toBeUndefined();
    expect(sessionFor(visits, "p", "a")).toBe(current);
    expect(sessionFor(visits, "q", "a")).toBe(other);
    expect(updateVisits(visits, { ...current, inputs: { marks: [null], additions: [], amount: "", id: "" } })).toEqual([other]);
    expect(visits).toHaveLength(2);
  });

  it("keeps the exact checked lines and a private budget delta with the current version", () => {
    const audit = assessVisit(sheet, "version-one", current, "25500");
    expect(audit.overBudget).toBe(39910);
    expect(audit.change).toBe(89900);
    expect(JSON.stringify(audit.findings)).toContain("1 changed item");
    expect(JSON.stringify(audit.findings)).not.toMatch(/PRIVATE|Seat protection|399|25,899/);
    expect(assessVisit(sheet, "version-one", current, "26000").overBudget).toBeNull();
    for (const old of [undefined, { ...current, basis: "version-zero" }]) {
      const result = assessVisit(sheet, "version-one", old, "23000");
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0].detail).toMatch(/No order checked|earlier quote/);
      expect(result.change).toBeNull();
      expect(result.overBudget).toBeNull();
    }
  });

  it("hands off only a reviewed, matching quote after a successful save", () => {
    const item = blankListing();
    item.offer.reference = sheet.reference;
    item.offer.quote = { ...blankQuote(), reviewed: true, claimed_otd: sheet.total };
    const original = { ...item.offer, quote: { ...item.offer.quote, reviewed: false } };
    expect(carryVisit("new", item, original, current.inputs)).toMatchObject({
      plan: "new", offer: item.offer.id, inputs: current.inputs,
    });
    expect(carryVisit("new", item, { ...original, reference: "AB124" }, current.inputs)).toBeNull();
    expect(carryVisit("new", item, { ...original, quote: { ...original.quote, claimed_otd: "25000.09" } }, current.inputs)).toBeNull();
    expect(carryVisit("new", item, { ...original, quote: { ...original.quote, charges: [] } }, current.inputs)).toBeNull();
    item.offer.quote.reviewed = false;
    expect(carryVisit("new", item, original, current.inputs)).toBeNull();
  });

  it("links matching changes in signed cents without claiming a second loss", () => {
    expect(linkedIncrease(89900, "899.00")).toContain("same change");
    expect(linkedIncrease(-89900, "-899.00")).toContain("same change");
    expect(linkedIncrease(89900, "-899.00")).toBeNull();
    expect(linkedIncrease(89900, "899.01")).toBeNull();
    expect(linkedIncrease(0, "0.00")).toBeNull();
    expect(linkedIncrease(null, "1.00")).toBeNull();
  });
});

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

  it("passes only differences and questions, never IDs or private order details, to the loan check", () => {
    const findings = visitFindings(sheet, auditOrder(sheet, same, [], "26000.10"), "PRIVATE-STOCK");
    const text = JSON.stringify(findings);
    expect(text).toMatch(/Vehicle ID differs/);
    expect(text).toContain("$1,000.00 above");
    expect(text).toMatch(/unexplained/);
    expect(text).not.toMatch(/PRIVATE|AB123|Civic|Test Motors|26,000/);
    expect(findings.every((finding) => finding.question.endsWith("?"))).toBe(true);
    const withoutTotal = visitFindings(sheet, auditOrder(sheet, [], [], ""), "PRIVATE-STOCK");
    expect(JSON.stringify(withoutTotal)).toContain("Vehicle ID differs");
    expect(JSON.stringify(withoutTotal)).toMatch(/total|order/i);
    expect(visitFindings(sheet, auditOrder(sheet, same, [], sheet.total), sheet.reference)).toEqual([]);
    const sampleVin = "KM8JCDD10SU000001";
    const invalid = visitFindings({ ...sheet, reference: sampleVin }, auditOrder(sheet, same, [], sheet.total), sampleVin);
    expect(JSON.stringify(invalid)).toContain("Check the VIN");
    expect(JSON.stringify(invalid)).not.toContain(sampleVin);
  });

  it("warns when changes cancel out, or when the order is still incomplete", () => {
    const item = { ...extra, name: "Private item", amount: "500" };
    const audit = auditOrder(sheet, [{ amount: "24000" }, ...same.slice(1)], [item], sheet.total);
    const text = JSON.stringify(visitFindings(sheet, audit, sheet.reference));
    expect(text).toContain("2 changed items");
    expect(text).not.toContain("Private item");
    const missing = JSON.stringify(visitFindings(sheet, auditOrder(sheet, ["same"], [], sheet.total), ""));
    expect(missing).toContain("3 unchecked");
    expect(missing).toContain("vehicle ID");
    const changed = JSON.stringify(visitFindings(sheet, auditOrder(sheet, same, [], "25000.09"), sheet.reference));
    expect(changed).toContain("$0.01 below");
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

  it("asks what changed in the tax basis and whether a new charge is required, without alleging an overcharge", () => {
    const isolated = { ...sheet, vehicle: "", lines: sheet.lines.map((line, i) => i === 2 ?
      { ...line, name: "Tax and registration" } : line) };
    const result = auditOrder(isolated, ["same", "same", { amount: "200" }, "same"],
      [{ ...extra, amount: "150" }], sheet.total);
    const reply = orderQuestions(isolated, result, false);
    expect(reply).toContain("this vehicle");
    expect(reply).toContain("same total");
    expect(reply).toContain("$350.00 to $200.00");
    expect(reply).toContain("registration address");
    expect(reply).toContain("Seat protection");
    expect(reply).toContain("required");
    expect(reply).not.toMatch(/overcharge|the \?|instead of \$0\.00/i);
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
