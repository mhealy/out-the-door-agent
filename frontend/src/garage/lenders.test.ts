import { expect, it } from "vitest";
import { blankPlan } from "./model";
import { lenderInputs, lenderSavings, savePair, savedPair } from "./lenders";

const quote = {
  finance_price: "30000", months: 60, apr: "7.25", down: "3000",
  cash_price: "28500", early: { after: 1, fee: "200" }, dealer: "Private name",
};
const outside = { price: "32000", apr: "4.49", months: "48" };
const loans = lenderInputs(quote, outside).loans!;
const deal = { ...blankPlan(), name: "My next car", budget: "23456" };

it("uses a separate written outside price and the same down payment, excluding cash-only terms and personal data", () => {
  expect(loans).toEqual([
    { price: "30000", apr: "7.25", months: 60, down: "3000", extra: "0", trade_value: "0", trade_payoff: "0" },
    { price: "32000", apr: "4.49", months: 48, down: "3000", extra: "0", trade_value: "0", trade_payoff: "0" },
  ]);
  expect(lenderInputs(quote, { ...outside, price: "" }).loans).toBeNull();
});

it("checks down payment, principal, cent precision, term and rate for both loans", () => {
  for (const patch of [
    { down: "30000" }, { down: "-1" }, { down: "1.234" }, { finance_price: "0" },
    { finance_price: "2e6" }, { apr: "" }, { apr: "100" }, { months: 0 }, { months: 1.2 },
  ]) expect(lenderInputs({ ...quote, ...patch }, outside).loans).toBeNull();
  for (const patch of [
    { price: "2999.99" }, { price: "3000" }, { price: "3000.001" }, { price: "-5000" }, { apr: "-1" },
    { apr: "100" }, { apr: "" }, { apr: "0.0001" }, { months: "0" }, { months: "3.5" }, { months: "121" },
  ]) expect(lenderInputs(quote, { ...outside, ...patch }).loans).toBeNull();
  expect(lenderInputs(quote, { ...outside, apr: "0", months: "1" }).loans).toBeTruthy();
});

it("reconciles the price and interest changes without hiding a one-cent difference", () => {
  expect(lenderSavings(loans, ["5269.40", "2736.16"])).toEqual({ price: -200000, interest: 253324, total: 53324 });
  expect(lenderSavings(loans, ["2000", "0"])).toEqual({ price: -200000, interest: 200000, total: 0 });
  expect(lenderSavings(loans, ["1999.99", "0"]).total).toBe(-1);
  expect(lenderSavings(loans, ["2000.01", "0"]).total).toBe(1);
});

it("keeps distinct snapshots, avoids duplicate names and requires space for both", () => {
  const first = savePair(deal, loans);
  expect(first.scenarios.map((row) => row.name)).toEqual(["Dealer loan", "My lender"]);
  expect(first.scenarios.map((row) => row.loan)).toEqual(loans);
  expect(first.listings).toEqual([]);
  expect(first.budget).toBe("23456");
  expect(deal.scenarios).toEqual([]);
  expect(savedPair(first, loans)).toBe(true);
  expect(savedPair(first, [{ ...loans[0], price: "30000.00", apr: "7.250" }, loans[1]])).toBe(true);
  const second = savePair(first, [{ ...loans[0], apr: "5.5" }, loans[1]]);
  expect(second.scenarios.map((row) => row.name)).toEqual(["Dealer loan", "My lender", "Dealer loan 2", "My lender 2"]);
  expect(first.scenarios).toHaveLength(2);
  expect(() => savePair({ ...second, scenarios: second.scenarios.slice(0, 3) }, loans)).toThrow(/two/i);
  expect(() => savePair(second, loans)).toThrow(/two/i);
  const same = [loans[0], loans[0]] as typeof loans;
  expect(savedPair(first, same)).toBe(false);
  expect(savedPair(savePair(deal, same), same)).toBe(true);
});
