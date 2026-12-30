import { expect, it } from "vitest";
import { blankQuote } from "./model";
import type { Check } from "./review";
import { printedChoice } from "./printedChoice";

const source = "Your price $21,750\nFees and tax $2,150\nGrand total $23,900";
const quote = { ...blankQuote(), source, selling_price: "21750" };
const check: Check = {
  id: "one", status: "incomplete", effective_terms: "unknown", valid_through: null,
  rank: null, calculated_total: null, difference: null, delta_from_listing: null, budget_remaining: null, finance_price: null,
  restrictions: [], subtotals: { dealer: null, government: null, addon: null, optional: null, credit: null },
  issues: [{ code: "total", detail: "Confirm the total", request: null }], evidence: {},
  written_lines: {
    printed: "23900", sum: "23900", difference: "0",
    lines: [
      { number: 1, kind: "price", text: source.split("\n")[0], token: "$21,750", amount: "21750" },
      { number: 2, kind: "charge", text: source.split("\n")[1], token: "$2,150", amount: "2150" },
      { number: 3, kind: "total", text: source.split("\n")[2], token: "$23,900", amount: "23900" },
    ],
  },
};

it("offers an exact row for each missing role, never fills a field silently or overwrites an edit", () => {
  expect(printedChoice(quote, check)).toMatchObject({ kind: "total", text: "Grand total $23,900", amount: "23900" });
  expect(printedChoice(quote, check, { ...quote, claimed_otd: "999" })).toBeUndefined();
  expect(printedChoice({ ...quote, claimed_otd: "23900" }, check)).toBeUndefined();
  expect(printedChoice({ ...quote, selling_price: null }, {
    ...check, issues: [{ code: "price", detail: "Confirm the vehicle price", request: null }],
  })).toMatchObject({ kind: "price", text: "Your price $21,750" });
  expect(quote.claimed_otd).toBeNull();
});

it("does not suggest a field from changed, contradictory, conditional or incomplete rows", () => {
  for (const code of ["identity", "expired", "math", "currency", "history", "conditional", "partial_total", "duplicate",
    "unpriced_line", "split_amount", "unconfirmed", "source", "deadline"]) {
    const issues = [...check.issues, { code, detail: "", request: null }];
    expect(printedChoice(quote, { ...check, issues }), code).toBeUndefined();
  }
  expect(printedChoice(quote, { ...check, restrictions: ["trade"] })).toBeUndefined();
  expect(printedChoice(quote, { ...check, written_lines: undefined })).toBeUndefined();
  expect(printedChoice(quote, { ...check, written_lines: { ...check.written_lines!, difference: "-1" } })).toBeUndefined();
  expect(printedChoice({ ...quote, source: "Old terms" }, check)).toBeUndefined();
  expect(printedChoice(quote, check, { ...quote, selling_price: "9" })).toBeUndefined();
});
