import { describe, expect, it } from "vitest";

import { bidTest, readTrade, tradeProblem } from "./trade";

const example = {
  no_trade_price: "40315", trade_price: "39715", trade_value: "14000", sale_offer: "14500", sale_costs: "150", payoff: "16000",
};
const response = {
  trade: { equity: "-2000", balance: "41715", break_even_offer: "13750" },
  sale: { equity: "-1650", balance: "41965", break_even_offer: "14750" },
  trade_price_savings: "600", sale_premium: "500", sale_minus_trade: "250",
};

describe("which way to replace a car", () => {
  it("requires both prices and every payoff, fee and offer even if zero", () => {
    expect(tradeProblem(example)).toBe("");
    for (const field of Object.keys(example)) {
      for (const bad of ["", "1e4", "NaN", "-0", "0.000", "100000000"]) {
        expect(tradeProblem({ ...example, [field]: bad })).not.toBe("");
      }
    }
    expect(tradeProblem({ ...example, trade_price: "0" })).not.toBe("");
    expect(tradeProblem({ ...example, no_trade_price: "0.00" })).not.toBe("");
    expect(tradeProblem({ ...example, trade_value: "0", sale_offer: "0", payoff: "0", sale_costs: "0" })).toBe("");
  });

  it("accepts negative equity and different order prices after verifying both paths", () => {
    expect(readTrade(response, example)).toEqual(response);
    expect(readTrade({ ...response, trade_price_savings: "600.00" }, example)).toHaveProperty("trade_price_savings", "600.00");
  });

  it("rejects incorrect comparisons even if a difference cancels out", () => {
    for (const field of Object.keys(example)) {
      expect(() => readTrade(response, { ...example, [field]: "0.01" }), field).toThrow(/verify/);
    }
    for (const side of ["trade", "sale"] as const) {
      for (const field of Object.keys(response[side])) {
        for (const bad of ["42.00", null, "0.000", "12345678900", "1E2"]) {
          const next = { ...response, [side]: { ...response[side], [field]: bad } };
          expect(() => readTrade(next, example)).toThrow(/verify/);
        }
      }
    }
    for (const field of ["sale_premium", "trade_price_savings", "sale_minus_trade"]) {
      expect(() => readTrade({ ...response, [field]: "0" }, example)).toThrow(/verify/);
      expect(() => readTrade({ ...response, [field]: Number(response[field as keyof typeof response]) }, example)).toThrow(/verify/);
    }
    expect(() => readTrade(response, { ...example, payoff: "15000", sale_offer: "13500", trade_value: "13000" })).toThrow(/verify/);
  });

  it("keeps a zero break-even separate from an impossible negative bid", () => {
    const flat = { no_trade_price: "5000", trade_price: "10000", trade_value: "5000", sale_offer: "5000", payoff: "0", sale_costs: "0" };
    const tieAtZero = {
      trade: { equity: "5000", balance: "5000", break_even_offer: "10000" },
      sale: { equity: "5000", balance: "0", break_even_offer: "0" },
      trade_price_savings: "-5000", sale_premium: "0", sale_minus_trade: "-5000",
    };
    expect(readTrade(tieAtZero, flat)).toEqual(tieAtZero);
    const cheaper = { ...flat, no_trade_price: "4999.99" };
    const belowZero = {
      ...tieAtZero, trade_price_savings: "-5000.01", sale_minus_trade: "-5000.01",
      trade: { ...tieAtZero.trade, break_even_offer: "10000.01" },
      sale: { ...tieAtZero.sale, balance: "-0.01", break_even_offer: null },
    };
    expect(readTrade(belowZero, cheaper)).toEqual(belowZero);
    expect(() => readTrade({ ...belowZero, sale: { ...belowZero.sale, break_even_offer: "0" } }, cheaper)).toThrow(/verify/);
  });
});

it("tries a different bid locally without changing the verified quote", () => {
  const verified = readTrade(response, example);
  expect(bidTest(example, verified, "sale", "14750")).toBe(0);
  expect(bidTest(example, verified, "trade", "13750.00")).toBe(0);
  expect(bidTest(example, verified, "sale", "14750.01")).toBe(-1);
  expect(bidTest(example, verified, "sale", "14749.99")).toBe(1);
  expect(bidTest(example, verified, "trade", "13950.01")).toBe(20001);
  expect(bidTest(example, verified, "trade", "0")).toBe(-1375000);
  for (const bad of ["", "123.456", "-3", "100000000"]) expect(bidTest(example, verified, "trade", bad)).toBeNull();
  expect(verified).toEqual(response);
  expect(example.sale_offer).toBe("14500");
});
