import { afterEach, describe, expect, it, vi } from "vitest";
import { compareLoans, discountCheck, estimate, priceLimits } from "./financeApi";

afterEach(() => vi.unstubAllGlobals());

function supply(value: unknown) {
  vi.stubGlobal("fetch", async () => Response.json(value));
}

const terms = [36, 48, 60, 72, 84];
const loan = { price: "1200", apr: "0.000", extra: "300", months: 2, down: "20", trade_value: "10", trade_payoff: "30" };
const plan = {
  financed: "1200.00", trade_equity: "-20", minimum: "600", interest: "0", total_cost: "1200",
  interest_saved: "0", months_saved: 0, schedule: [
    { number: 1, interest: "0.00", principal: "900.00", payment: "900.00", balance: "300.00" },
    { number: 2, interest: "0.00", principal: "300.00", payment: "300.00", balance: "0.00" },
  ],
  alternatives: terms.map((months) => ({ months, minimum: (1200 / months).toFixed(2), interest: "0" })),
};

describe("verifying the figures before displaying an estimate", () => {
  it("accepts the exact last bill and signed trade equity", async () => {
    supply(plan);
    expect(await estimate(loan)).toEqual(plan);
  });

  it("allows a cash purchase with no payments or interest", async () => {
    const paid = { ...plan, financed: "0", minimum: "0", schedule: [],
      alternatives: terms.map((months) => ({ months, minimum: "0", interest: "0" })) };
    supply(paid);
    expect(await estimate({ ...loan, down: "1220" })).toEqual(paid);
  });

  it.each([
    { financed: "1199.99" }, { trade_equity: "20" }, { total_cost: "1200.01" }, { minimum: "599.99" },
    { schedule: [] }, { schedule: plan.schedule.slice(0, 1) }, { schedule: [...plan.schedule].reverse() },
    { interest: "0.01" }, { interest_saved: "0.01" }, { months_saved: 1 },
    { alternatives: plan.alternatives.slice(1) },
    { alternatives: [...plan.alternatives].reverse() },
    { alternatives: plan.alternatives.map((row) => ({ ...row, interest: "0.01" })) },
    { alternatives: plan.alternatives.map((row) => ({ ...row, minimum: "0.01" })) },
    { schedule: [{ ...plan.schedule[0], number: 2 }, plan.schedule[1]] },
    { schedule: [{ ...plan.schedule[0], balance: "299.99" }, plan.schedule[1]] },
    { schedule: [plan.schedule[0], { ...plan.schedule[1], payment: "300.01" }] },
    { schedule: [plan.schedule[0], { ...plan.schedule[1], interest: "1" }] },
    { schedule: [plan.schedule[0], { ...plan.schedule[1], principal: "299.99" }] },
    { schedule: [plan.schedule[0], { ...plan.schedule[1], payment: "=BAD()" }] },
    { schedule: [plan.schedule[0], { ...plan.schedule[1], payment: 300 }] },
  ])("drops the entire estimate on an inconsistent result (%#)", async (changes) => {
    supply({ ...plan, ...changes });
    await expect(estimate(loan)).rejects.toThrow(/verify/i);
  });

  it("does not attach valid numbers from a different rate to this loan", async () => {
    supply(plan);
    await expect(estimate({ ...loan, apr: "0.5" })).rejects.toThrow(/verify/i);
  });
});

const dual = { cash_price: "203.00", finance_price: "200.00", down: "0", apr: "12", months: 2,
  early: { after: 1, fee: "0.75" } };
const sale = {
  financed: "200", discount: "3", first_payment: "101.50", last_payment: "101.51",
  interest: "3.01", total_cost: "203.01", difference: "0.01", offset_month: 2, last_lower_month: 1,
  schedule: [
    { month: 1, interest_paid: "2", payments: "101.50", balance: "100.50",
      payoff: { fee: "0.75", total_cost: "202.75", difference: "-0.25" } },
    { month: 2, interest_paid: "3.01", payments: "203.01", balance: "0.00",
      payoff: { fee: "0", total_cost: "203.01", difference: "0.01" } },
  ],
};

describe("payoff terms, cumulative interest and who saves money", () => {
  it("verifies half-cent interest on the last month, including an early payoff fee", async () => {
    supply(sale);
    expect(await discountCheck(dual)).toEqual(sale);
  });

  it.each([
    { financed: "200.01" }, { discount: "-3" }, { difference: "-0.01" }, { last_payment: "101.5" },
    { interest: "3" }, { offset_month: 1 }, { last_lower_month: 2 }, { schedule: [] },
    { schedule: [{ ...sale.schedule[0], interest_paid: "1.99" }, sale.schedule[1]] },
    { schedule: [{ ...sale.schedule[0], balance: "100" }, sale.schedule[1]] },
    { schedule: [{ ...sale.schedule[0], payoff: null }, sale.schedule[1]] },
    { schedule: [{ ...sale.schedule[0], payoff: { fee: "0", total_cost: "202", difference: "-1" } }, sale.schedule[1]] },
    { schedule: [sale.schedule[0], { ...sale.schedule[1], payoff: sale.schedule[0].payoff }] },
  ])("rejects an unsupported payoff or saving (%#)", async (changes) => {
    supply({ ...sale, ...changes });
    await expect(discountCheck(dual)).rejects.toThrow(/verify/i);
  });

  it("cannot imply an early payoff when the buyer never supplied permission and terms", async () => {
    supply(sale);
    await expect(discountCheck({ ...dual, early: null })).rejects.toThrow(/verify/i);
  });
});

const cap = { apr: "0", monthly: "100", months: 48, trade_value: "500", trade_payoff: "600", down: "100" };
const choices = terms.map((months) => ({
  months, price: String(months * 100), financed: String(months * 100), interest: "0",
  first_payment: "100", last_payment: "100", extra: "0", debt_shortfall: "0", at_price_limit: false,
}));
const limit = { selected: choices[1], trade_equity: "-100", alternatives: choices };

describe("the price ceiling used for a purchase budget", () => {
  it("binds the current ceiling to the selected term and the monthly cap", async () => {
    supply(limit);
    expect(await priceLimits(cap)).toEqual(limit);
    await expect(priceLimits({ ...cap, monthly: "99.99" })).rejects.toThrow(/verify/i);
    await expect(priceLimits({ ...cap, monthly: "100.01" })).rejects.toThrow(/verify/i);
    await expect(priceLimits({ ...cap, months: 60 })).rejects.toThrow(/verify/i);
    await expect(priceLimits({ ...cap, down: "101" })).rejects.toThrow(/verify/i);
  });
  it.each([
    { price: "4800.01" }, { price: null }, { interest: "-1" }, { first_payment: "100.01" },
    { last_payment: "100.01" }, { debt_shortfall: "0.01" }, { financed: "4799.99" },
    { at_price_limit: true }, { interest: null }, { price: "4799", financed: "4799", last_payment: "99" },
  ])("does not suggest an unsupported budget (%#)", async (patch) => {
    supply({ ...limit, selected: { ...limit.selected, ...patch } });
    await expect(priceLimits(cap)).rejects.toThrow(/verify/i);
  });
});

const options = [loan, { ...loan, price: "1500" }];
const first = { trade_equity: "-20", total_cash: "1220", total_cost: "1200", interest: "0",
  premium: "0", cash_premium: "0", trade_basis_differs: false, first_payment: "900", payoff_months: 2 };
const second = { ...first, premium: "300", cash_premium: "300", total_cost: "1500", total_cash: "1520", first_payment: "1050" };

describe("loan option order and cost", () => {
  it("checks cash differences separately from price when the allowance changes", async () => {
    const secondChoice = { ...options[1], trade_value: "510" };
    const a = { ...first, cash_premium: "200", trade_basis_differs: true };
    const b = { ...second, trade_equity: "480", total_cash: "1020", first_payment: "800",
      cash_premium: "0", trade_basis_differs: true };
    supply([a, b]);
    expect(await compareLoans([loan, secondChoice])).toEqual([a, b]);
    supply([{ ...a, cash_premium: "0" }, b]);
    await expect(compareLoans([loan, secondChoice])).rejects.toThrow(/verify/i);
    supply([{ ...a, trade_basis_differs: false }, b]);
    await expect(compareLoans([loan, secondChoice])).rejects.toThrow(/verify/i);
  });
  it("compares actual car costs while retaining prior debt in cash paid", async () => {
    supply([first, second]);
    expect(await compareLoans(options)).toEqual([first, second]);
  });
  it.each([
    [[first, { ...second, cash_premium: "299.99" }]], [[{ ...first, trade_basis_differs: true }, second]],
    [[first]], [[first, first]], [[second, first]], [[first, { ...second, premium: "0" }]],
    [[{ ...first, first_payment: "900.01" }, second]], [[{ ...first, total_cash: "1200" }, second]], [[first, { ...second, payoff_months: 1 }]],
  ])("rejects a mismatched loan comparison (%#)", async (rows) => {
    supply(rows);
    await expect(compareLoans(options)).rejects.toThrow(/verify/i);
  });
});
