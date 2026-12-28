import { describe, expect, it } from "vitest";
import { auditOrder, orderQuestions } from "./order";
import { capturePreview, orderAmounts } from "./orderCapture";
import { chargeLabels } from "./model";
import type { Sheet } from "./visit";

const taxes = { name: "tax, title and registration", detail: chargeLabels.government,
  amount: "2225", cost: "$2,225.00", credit: false };
const sheet: Sheet = {
  dealer: "Cumberland", vehicle: "2026 Civic Sport", color: "", reference: "PS415",
  sample: false, asOf: "2026-12-27", validity: "", total: "29500", excluded: [],
  lines: [
    { name: "Selling price", detail: "", amount: "27100", cost: "$27,100.00", credit: false },
    { name: "Doc fee", detail: chargeLabels.dealer, amount: "175", cost: "$175.00", credit: false },
    taxes,
  ],
};
const parts = "State sales tax $1,950\nTitle fee $100\nRegistration $175";
const group = "group:2";

function preview(lines: string, fields: string[], quote = sheet) {
  const tokens = orderAmounts(lines);
  expect(tokens).toHaveLength(fields.length);
  return capturePreview(quote, tokens, fields.map(field => ({
    field, name: field === "charge" ? "Protection package" : "",
  })));
}

describe("split government charges on the buyer’s order", () => {
  it("keeps the approved breakdown without inventing a change when separate amounts add up", () => {
    const check = preview("Selling price $27100\nDoc fee $175\n" + parts + "\nTotal $29500",
      ["0", "1", group, group, group, "total"]);
    expect(check.problem).toBe("");
    expect(check.count).toBe(6);
    const { marks, additions, amount } = check.result!;
    expect(marks[2]).toEqual({ amount: "2225.00", parts: [
      { name: "State sales tax", amount: "1950" },
      { name: "Title fee", amount: "100" },
      { name: "Registration", amount: "175" },
    ] });
    const audit = auditOrder(sheet, marks, additions, amount);
    expect(audit).toMatchObject({ checked: 3, changes: [], totalChange: 0, remainder: 0 });
    expect(audit.matchedGroups).toEqual([{ name: taxes.name, parts: ["1950", "100", "175"], amount: "2225.00" }]);
  });

  it("reports the full difference in cents even if a new product cancels it", () => {
    const check = preview("Selling price $27100\nDoc fee $175\nRegistration $175\n" +
      "Protection package $895.01\nTitle fee $100\nState sales tax $1054.99\nTotal $29500",
      ["0", "1", group, "charge", group, group, "total"]);
    expect(check.problem).toBe("");
    const { marks, additions, amount } = check.result!;
    const audit = auditOrder(sheet, marks, additions, amount);
    expect(audit).toMatchObject({ checked: 3, totalChange: 0, remainder: 0 });
    expect(audit.changes.map(({ delta }) => delta)).toEqual([-89501, 89501]);
    expect(audit.matchedGroups).toEqual([]);
    expect(orderQuestions(sheet, audit, false)).toContain("Protection package adds $895.01. Is it required?");
  });

  it.each([
    ["tax / registration", "Registration fee $20\nSALES TAX 2205.00"],
    ["Tax, title & license", "TAX $2,150\nTitle fee $75\nLicense plates $0"],
    ["TT&L", "License $25\nTitle $65\nSales tax $2135"],
    ["Tax, title, and registration", parts],
  ])("uses only named components of %s", (name, lines) => {
    const quote = { ...sheet, lines: [...sheet.lines.slice(0, 2), { ...taxes, name }] };
    expect(preview(lines, lines.split("\n").map(() => group), quote).result?.marks[2]).toMatchObject({ amount: "2225.00" });
  });

  it.each([
    [parts.replace("Title fee", "Protection package"), [group, group, group]],
    [parts.replace("Registration", "Registration service plan"), [group, group, group]],
    [parts.replace("Registration", "Dealer registration service"), [group, group, group]],
    [parts.replace("Registration", "Refund of registration"), [group, group, group]],
    [parts.replace("$100", "($100)"), [group, group, group]],
    [parts.replace("Title fee $100\n", ""), [group, group]],
    [parts + "\nLocal tax $50", [group, group, group, "skip"]],
    [parts + "\nRegistration $150", [group, group, group, "skip"]],
    [parts + "\nTax, title and registration $2225", [group, group, group, "skip"]],
    [parts + "\nSomething $500", [group, group, group, "2"]],
    [parts + "\nSomething $500", [group, group, group, group]],
    [parts.replace("$1,950", "$99999999"), [group, group, group]],
    [parts, [group, group, "skip"]],
  ] as [string, string[]][])("rejects incomplete, duplicate or incompatible assignments in %s", (lines, fields) => {
    expect(preview(lines, fields).result).toBeNull();
  });

  it.each([
    [{ ...taxes, detail: chargeLabels.dealer }],
    [{ ...taxes, credit: true }],
    [{ ...taxes, name: "Tax & title" }],
    [{ ...taxes, name: "Tax, title and registration plus protection" }],
    [taxes, { ...taxes, name: "State tax" }],
    [taxes, { ...taxes, name: "Title fee" }],
    [taxes, taxes],
  ])("declines ambiguous targets on the quote", (...otherLines) => {
    const quote = { ...sheet, lines: [...sheet.lines.slice(0, 2), ...otherLines] };
    expect(preview(parts, [group, group, group], quote).result).toBeNull();
  });

  it("doesn’t reconcile an inconsistent subtotal", () => {
    const changed = { amount: "2225", parts: [{ name: "Sales tax", amount: "2100" }, { name: "Title", amount: "120" }] };
    const audit = auditOrder(sheet, ["same", "same", changed], [], "29500");
    expect(audit.incomplete).toBe(1);
    expect(audit.matchedGroups).toEqual([]);
    expect(audit.itemTotal).toBeNull();
  });

  it("asks about newly listed tax components without asserting they used to cost zero", () => {
    const audit = auditOrder(sheet, ["same", "same", { amount: "1950" }], [
      { name: "Title fee", amount: "100", id: "1", credit: false },
      { name: "Registration", amount: "175", id: "2", credit: false },
    ], "29500");
    const question = orderQuestions(sheet, audit, false);
    expect(question).not.toMatch(/from \$0|Title fee adds/);
    expect(question).toContain("Registration is listed separately at $175.00");
  });
});
