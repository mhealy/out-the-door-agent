import { describe, expect, it } from "vitest";
import { auditOrder } from "./order";
import { capturePreview, orderAmounts, suggestedLines, unchangedLines, type Choice } from "./orderCapture";
import type { Sheet } from "./visit";

const sheet: Sheet = {
  dealer: "River City Motors", vehicle: "Civic", color: "Gray", reference: "AX201", sample: false,
  asOf: "2026-09-30", excluded: [], validity: "", total: "27000",
  lines: [
    { name: "Selling price", detail: "", amount: "24500", credit: false, cost: "$24,500.00" },
    { name: "Doc fee", detail: "", amount: "250", credit: false, cost: "$250.00" },
    { name: "Registration", detail: "", amount: "250", credit: false, cost: "$250.00" },
    { name: "Tax", detail: "", amount: "2100", credit: false, cost: "$2,100.00" },
    { name: "Discount", detail: "", amount: "100", credit: true, cost: "−$100.00" },
  ],
};
const document = [
  "Buyer: Private Person", "Selling price $24,000.00", "Registration $250.00",
  "Documentation fee 250.00", "Tax: $2,100", "Discount ($100)",
  "New security product $500.00", "OTD $27,000", "Loan amount $24,000",
].join("\n");
const choices = (...fields: string[]): Choice[] => fields.map((field) => ({
  field, name: field === "charge" ? "Security product" : "",
}));

describe("prices visible on an order", () => {
  it("keeps the exact number and line for repeated values and never takes a bare identifier", () => {
    const body = "VIN 2HGFC2F86TH000001\nStock #AB-24123\nDec 12 2026\n☎ (123) 555-0000\n" + document;
    const result = orderAmounts(body);
    expect(result.map((c) => c.amount)).toEqual(["24000.00", "250.00", "250.00", "2100", "100", "500.00", "27000", "24000"]);
    expect(result[4].negative).toBe(true);
    expect(result[1].before).toContain("Registration");
    expect(result[2].before).toContain("Documentation");
    expect(result[1].start).not.toBe(result[2].start);
    for (const match of result) {
      expect(body.slice(match.start, match.start + match.raw.length)).toBe(match.raw);
      expect(match.before + match.raw + match.after).not.toContain("Private Person");
    }
  });
  it("keeps credit signs and never truncates a malformed or non-dollar amount", () => {
    const amounts = orderAmounts("$ 1,234.50\n($300)\n−$10.00\n$-75.00\n$0\n75.21");
    expect(amounts.map((a) => [a.amount, a.negative])).toEqual([
      ["1234.50", false], ["300", true], ["10.00", true], ["75.00", true], ["0", false], ["75.21", false],
    ]);
    const invalid = [
      "$123,456,789.00", "$12,34", "$5,000.123", "1,2,3.00", "$1,000,000,000", "543210999.00", "$145,67.89",
      "APR 4.00%", "4.99 %", "$433.00/mo", "$3e3", "2.00X", "VIN86.70", "01/02/25", "99,00.99",
    ];
    for (const line of invalid) expect(orderAmounts(line + "\nDoc $45").map((a) => a.amount), line).toEqual(["45"]);
  });
  it("handles accounting signs, currency codes and percentages on copied worksheets", () => {
    const rows = orderAmounts("Discount −         $500.00\nDoc $45\n$25.00-\n8.00 APR\n€240.00\n£20.00\n3.25 percent");
    expect(rows.map((a) => [a.amount, a.negative])).toEqual([["500.00", true], ["45", false], ["25.00", true]]);
  });
  it("doesn’t split amounts across gaps or treat foreign currency or loan rates as dollars", () => {
    const invalid = [
      "$12 500.00", "12\u202f500.00", "44 , 999.00", "$27, 159.00", "$12 .70", "$12. 70",
      "$9.99.10", "33.99 % APR", "34.00％", "$40 per week", "$456 USD/month",
      "€ - 400.00", "JPY 1,000.00", "35.00 EUR", "¥ 99.00", "CAD $ 890", "A$300.00",
      "$99 CAD", "32.00 MXN", "$1,000–2,000.00", "Tax 8.25 pct.", "APR: 4.15",
    ];
    for (const line of invalid) expect(orderAmounts(line + "\nDoc $45").map((a) => a.amount), line).toEqual(["45"]);
    expect(orderAmounts("Total USD $28,999.00\nDoc fee 250.00 USD").map((a) => a.amount)).toEqual(["28999.00", "250.00"]);
  });
  it("stops on large or unreadable text without exposing a partial list", () => {
    expect(() => orderAmounts("Phone 512 555 1234")).toThrow(/dollar/i);
    expect(() => orderAmounts("$1\n".repeat(101))).toThrow(/100/);
    expect(() => orderAmounts("A".repeat(20000) + " $25")).toThrow(/20,000/);
    expect(() => orderAmounts("Doc $25\uFFFD")).toThrow(/readable/i);
    expect(orderAmounts(" ".repeat(19_000) + "$200")[0].amount).toBe("200");
    const [long] = orderAmounts("a".repeat(4000) + " $123.45 " + "z".repeat(4000));
    expect(long.before.length + long.after.length).toBeLessThanOrEqual(140);
  });
});

describe("matching is a buyer decision", () => {
  const numbers = orderAmounts(document);
  it("suggests a quoted label even when the number changed and leaves unsupported lines alone", () => {
    expect(suggestedLines(numbers, sheet)).toEqual(["0", "2", "1", "3", "4", "", "total", ""]);
    const ambiguous = orderAmounts("Tax $250\nTax $220\n$250.00\n$25,000.00 total\nOTD $24,500 less down\nBuyer cash $27,000");
    expect(suggestedLines(ambiguous, sheet)).toEqual(["", "", "", "", "", ""]);
    const doubled = { ...sheet, lines: [...sheet.lines, sheet.lines[2]] };
    expect(suggestedLines(numbers, doubled)[1]).toBe("");
    expect(suggestedLines(orderAmounts("Tax $250 and other $90\nAmount financed $27,000"), sheet)).toEqual(["", "", ""]);
    expect(suggestedLines(orderAmounts("Tax -$250\nSelling price $0\nOTD $0"), sheet)).toEqual(["", "", ""]);
  });
  it("doesn’t suggest a one-sided match for repeated or mixed-sign labels", () => {
    const duplicated = orderAmounts("Tax $20\nTax -$8\nDiscount $10\nDiscount ($6)\nOTD $22,000\nOTD $0");
    expect(suggestedLines(duplicated, sheet)).toEqual(["", "", "", "", "", ""]);
  });
  it("groups only undecided rows with one matching label, sign and exact amount", () => {
    const empty = choices(...numbers.map(() => ""));
    const group = unchangedLines(numbers, sheet, empty);
    expect(group.count).toBe(5);
    expect(group.choices).toEqual(choices("", "2", "1", "3", "4", "", "total", ""));
    expect(empty.every((item) => item.field === "")).toBe(true);
    expect(capturePreview(sheet, numbers, group.choices).remaining).toBe(3);
    const manual = choices("1", "", "", "skip", "credit", "charge", "", "");
    manual[4].name = "My discount";
    const more = unchangedLines(numbers, sheet, manual);
    expect(more.count).toBe(2);
    expect(more.choices).toEqual(manual.map((c, i) => i === 1 ? { field: "2", name: "" } :
      i === 6 ? { field: "total", name: "" } : c));
  });

  it("withholds changed cents, duplicate labels, credits without a sign and ambiguous entries from a batch", () => {
    const candidates = orderAmounts([
      "Discount $100", "OTD $27,000.01", "Doc fee $250", "Documentation fee $250",
      "Tax $2,100.01", "Registration ($250)", "Selling price $24500.00", "Monthly payment $250",
    ].join("\n"));
    const group = unchangedLines(candidates, sheet, choices(...candidates.map(() => "")));
    expect(group.count).toBe(1);
    expect(group.choices.filter((row) => row.field)).toEqual([{ field: "0", name: "" }]);
  });

  it("requires a choice for every number before preparing a new check", () => {
    const review = capturePreview(sheet, numbers, choices("0", "2", "1"));
    expect(review.remaining).toBe(5);
    expect(review.result).toBeNull();
    expect(capturePreview(sheet, numbers, numbers.map(() => ({ field: "skip", name: "" }))).result).toBeNull();
  });
  it("keeps additions separate and hands only the confirmed figures to the temporary check", () => {
    const review = capturePreview(sheet, numbers, choices("0", "2", "1", "3", "4", "charge", "total", "skip"));
    expect(review.remaining).toBe(0);
    expect(review.count).toBe(7);
    const result = review.result!;
    expect(result).toMatchObject({
      marks: [{ amount: "24000.00" }, "same", "same", "same", "same"],
      additions: [{ amount: "500.00", name: "Security product", credit: false }], amount: "27000",
    });
    expect(JSON.stringify(result)).not.toMatch(/Private|Loan|Documentation|New security|\\n/);
    const audit = auditOrder(sheet, result.marks, result.additions, result.amount);
    expect(audit.remainder).toBe(0);
    expect(audit.totalChange).toBe(0);
    expect(audit.changes.map((c) => c.delta)).toEqual([-50000, 50000]);
  });
  it("leaves unchecked lines open and never drops a negative sign onto a charge", () => {
    const vals = orderAmounts("$250.00\n-$25.00\n$0");
    const assigned = choices("2", "credit", "1");
    assigned[1].name = "Other discount";
    const partial = capturePreview(sheet, vals, assigned);
    expect(partial.result).toMatchObject({
      amount: "", marks: [null, { amount: "0" }, "same", null, null],
      additions: [{ name: "Other discount", credit: true, amount: "25.00" }],
    });
    for (const target of ["charge", "3", "total", "0"]) {
      expect(capturePreview(sheet, vals, choices("1", target, "skip")).result).toBeNull();
    }
  });
  it("rejects duplicate uses, nonpositive totals and unnamed new items", () => {
    const vals = orderAmounts("$250.00\n$5.00\n$0");
    for (const decisions of [
      choices("1", "1", "skip"), choices("total", "total", "skip"), choices("3", "skip", "total"),
      choices("1", "skip", "charge"), choices("1", "skip", "0"), choices("1", "credit", "skip"),
      choices("81", "skip", "skip"),
    ]) {
      const result = capturePreview(sheet, vals, decisions);
      expect(result.result).toBeNull();
      expect(result.problem).toBeTruthy();
    }
    const tooMany = orderAmounts("$250.00\n".repeat(33));
    expect(capturePreview(sheet, tooMany, tooMany.map(() => ({ field: "charge", name: "Fee" }))).result).toBeNull();
  });
});

it("doesn’t offer a label match when part of its line is outside the snippet", () => {
  const long = "Refund for Dealer services".padEnd(100, " ") + "Tax $2100";
  const reverse = "$250 Doc fee".padEnd(80, " ") + "reimbursed";
  const numbers = orderAmounts(long + "\n" + reverse);
  expect(numbers).toHaveLength(2);
  expect(suggestedLines(numbers, sheet)).toEqual(["", ""]);
});
