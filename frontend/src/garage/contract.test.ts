import { describe, expect, it } from "vitest";

import {
  contractInput, contractQuestions, emptyContract, exampleContract, readContract,
} from "./contract";

const sample = {
  trade_equity: "-2000", months: 60, highest_payment: "2225", cash_outlay: "50000",
  borrowing: { expected: "37315", actual: "38210", difference: "895" },
  disclosure: { expected: "45000", actual: "45000", difference: "0" },
  schedule: { expected: "45000", actual: "45000", difference: "0" },
  periods: [
    { start: 1, end: 59, amount: "725", subtotal: "42775", change: null },
    { start: 60, end: 60, amount: "2225", subtotal: "2225", change: "1500" },
  ], terms: null,
};

describe("monthly installment disclosures", () => {
  it("sends only contract inputs and requires a written amount even when cash down is zero", () => {
    const view = { ...exampleContract, dealer: "Bayside", budget: "41000", name: "My personal plan", title: "Private" };
    const input = contractInput(view);
    expect(input).toEqual({
      price: "40315", down: "5000", trade_value: "12000", trade_payoff: "14000", additions: "0", credits: "0",
      amount_financed: "38210", finance_charge: "6790", total_of_payments: "45000",
      payments: [{ count: 59, amount: "725" }, { count: 1, amount: "2225" }], terms: null,
    });
    expect(() => contractInput(emptyContract)).toThrow(/price/i);
    expect(() => contractInput({ ...view, down: "" })).toThrow(/cash down/i);
    expect(contractInput({ ...view, down: "0" }).down).toBe("0");
  });

  it("does not count hidden trade or adjustment inputs and rejects incomplete terms", () => {
    const fields = { ...exampleContract, trade: false, additions: "123", credits: "560", adjustments: false };
    expect(contractInput(fields)).toMatchObject({ additions: "0", credits: "0", trade_value: "0", trade_payoff: "0" });
    const rate = { ...fields, compare: true, expected_apr: "4.050", expected_months: "60" };
    expect(() => contractInput(rate)).toThrow(/APR/);
    expect(contractInput({ ...rate, actual_apr: "4.125" }).terms).toEqual({
      expected_apr: "4.050", expected_months: 60, actual_apr: "4.125",
    });
    expect(() => contractInput({ ...rate, actual_apr: "5.1234" })).toThrow(/APR/);
    expect(() => contractInput({ ...exampleContract, trade_value: "" })).toThrow(/trade/i);
    expect(() => contractInput({ ...exampleContract, adjustments: true, additions: "0", credits: "" })).toThrow(/credits/i);
  });

  it("rejects too many payments, unsafe dollar amounts and fractional months", () => {
    for (const payments of [
      [], [{ count: "12.5", amount: "299" }], [{ count: "1e2", amount: "299" }],
      [{ count: "60", amount: "19.999" }], [{ count: "60", amount: "0" }],
      [{ count: "120", amount: "19" }, { count: "1", amount: "599" }],
      Array(13).fill({ count: "1", amount: "90" }),
    ]) expect(() => contractInput({ ...exampleContract, payments })).toThrow(/payment/i);
    expect(() => contractInput({ ...exampleContract, down: "42315.01" })).toThrow(/exceed/i);
  });

  it("checks the response against the exact schedule and amounts before showing a finding", () => {
    const input = contractInput(exampleContract);
    expect(readContract(sample, input)).toEqual(sample);
    for (const patch of [
      { highest_payment: "725" }, { trade_equity: "2000" }, { cash_outlay: "5000" },
      { months: 59 }, { periods: sample.periods.slice(0, 1) },
      { periods: [{ ...sample.periods[0], end: 60 }, sample.periods[1]] },
      { periods: [sample.periods[0], { ...sample.periods[1], amount: "2225.01" }] },
      { periods: [sample.periods[0], { ...sample.periods[1], change: "-1500" }] },
      { borrowing: { ...sample.borrowing, difference: "0" } },
      { schedule: { expected: "45000", actual: "45001", difference: "1" } },
      { terms: { apr_change: "0", month_change: 0 } },
    ]) expect(() => readContract({ ...sample, ...patch }, input)).toThrow(/verify/i);
    expect(() => readContract(sample, { ...input, price: "40315.01" })).toThrow(/verify/i);
  });

  it("asks about the precise differences without including the trade or buyer’s cash", () => {
    const input = contractInput(exampleContract);
    const report = readContract(sample, input);
    const text = contractQuestions(report, input).join(" ");
    expect(text).toContain("$895.00");
    expect(text).toContain("$2,225.00");
    expect(text).toContain("$725.00");
    expect(text).not.toMatch(/Baytown|40,315|12,000|14,000|5,000|budget/);
  });

  it("keeps a stepped schedule readable and calls out the largest jump", () => {
    const input = contractInput(exampleContract);
    const check = readContract(sample, input);
    const periods = Array.from({ length: 12 }, (_, i) => ({
      start: i + 1, end: i + 1,
      amount: String(400 + i + (i === 11 ? 1000 : 0)), subtotal: String(400 + i + (i === 11 ? 1000 : 0)),
      change: i === 11 ? "1001" : i ? "1" : null,
    }));
    const questions = contractQuestions({ ...check, periods }, input);
    expect(questions.length).toBeLessThan(5);
    expect(questions.join(" ")).toContain("$1,411.00");
    expect(questions.join(" ")).toMatch(/11 increases/);
  });

  it("verifies the APR estimate to the cent even without an expected rate or term", () => {
    const input = contractInput({
      ...emptyContract, price: "32000", down: "2000", amount_financed: "30000", actual_apr: "0.9",
      total_of_payments: "39000", finance_charge: "9000", payments: [{ count: "60", amount: "650" }],
    });
    expect(input.terms).toEqual({ actual_apr: "0.9" });
    const same = (value: string) => ({ expected: value, actual: value, difference: "0" });
    const estimate = {
      regular_payment: "511.52", expected: "30691.31", actual: "39000", difference: "8308.69", flagged: true,
    };
    const report = {
      ...sample, trade_equity: "0", highest_payment: "650", cash_outlay: "41000", borrowing: same("30000"),
      disclosure: same("39000"), schedule: same("39000"),
      periods: [{ start: 1, end: 60, amount: "650", subtotal: "39000", change: null }],
      rate_estimate: estimate,
    };
    const check = readContract(report, input);
    expect(contractQuestions(check, input)[0]).toMatch(/\$8,308.69.*higher.*0.9% APR/);
    for (const patch of [{ flagged: false }, { regular_payment: "511.53" }, { expected: "30691.30" },
      { actual: "39001" }, { difference: "8308.68" }]) {
      expect(() => readContract({ ...report, rate_estimate: { ...estimate, ...patch } }, input)).toThrow(/verify/);
    }
    expect(() => readContract({ ...report, rate_estimate: null }, input)).toThrow(/verify/);
    expect(() => readContract(report, { ...input, terms: null })).toThrow(/verify/);
    expect(() => readContract(report, { ...input, terms: { actual_apr: "0.91" } })).toThrow(/verify/);
  });

  it("requires agreement on rate warnings and includes a question when the APR is zero", () => {
    const terms = { expected_apr: "0", actual_apr: "0.000", expected_months: 60 };
    const input = { ...contractInput(exampleContract), terms };
    const result = { ...sample, terms: { apr_change: "0", month_change: 0 }, baseline: {
      source: "estimate",
      first_payment: { expected: "621.92", actual: "725", difference: "103.08" },
      payments: { expected: "37315", actual: "45000", difference: "7685" },
      outlay: { expected: "42315", actual: "50000", difference: "7685" },
    } };
    expect(() => readContract(result, input)).toThrow(/verify/i);
    expect(() => readContract({ ...result, rate_issue: "zero_charge" }, input)).toThrow(/verify/i);
    const report = readContract({ ...result, rate_issue: "zero_apr" }, input);
    const questions = contractQuestions(report, input);
    expect(questions[0]).toMatch(/0% APR/);
    expect(questions[0]).toContain("$6,790.00");
    expect(() => readContract({ ...sample, rate_issue: "zero_apr" }, contractInput(exampleContract))).toThrow(/verify/i);
  });

  it.each([[64800, true], [64350, true], [65650, true], [64349, false], [65651, false], [220000, false]])(
    "requires the same near-level decision for a final payment of %i cents", (last, level) => {
      const total = 59 * 65000 + last;
      const amount = (value: number) => (value / 100).toFixed(2);
      const same = (value: number) => ({ expected: amount(value), actual: amount(value), difference: "0" });
      const input = contractInput({
        ...emptyContract, price: "30000", down: "0", amount_financed: "30000", actual_apr: "0.9",
        total_of_payments: amount(total), finance_charge: amount(total - 3000000),
        payments: [{ count: "59", amount: "650" }, { count: "1", amount: amount(last) }],
      });
      const report = {
        ...sample, trade_equity: "0", highest_payment: amount(Math.max(last, 65000)), cash_outlay: amount(total),
        borrowing: same(3000000), disclosure: same(total), schedule: same(total),
        periods: [
          { start: 1, end: 59, amount: "650", subtotal: "38350", change: null },
          { start: 60, end: 60, amount: amount(last), subtotal: amount(last), change: amount(last - 65000) },
        ],
      };
      const estimate = {
        expected: "30691.31", regular_payment: "511.52", actual: amount(total),
        difference: amount(total - 3069131), flagged: true,
      };
      const validated = readContract({ ...report, rate_estimate: level ? estimate : null }, input);
      expect(() => readContract({ ...report, rate_estimate: level ? null : estimate }, input)).toThrow(/verify/);
      expect(contractQuestions(validated, input).join(" ")).toContain("0.9% APR");
    },
  );

  it("distinguishes a lower APR and a longer term without inventing a rate", () => {
    const terms = { expected_months: 48, expected_apr: "5.125", actual_apr: "5.1" };
    const input = { ...contractInput(exampleContract), terms };
    const result = { ...sample, terms: { apr_change: "-0.025", month_change: 12 }, baseline: {
      source: "estimate",
      first_payment: { expected: "861.45", actual: "725", difference: "-136.45" },
      payments: { expected: "41349.75", actual: "45000", difference: "3650.25" },
      outlay: { expected: "46349.75", actual: "50000", difference: "3650.25" },
    } };
    expect(() => readContract({ ...result, baseline: null }, input)).toThrow(/verify/i);
    const report = readContract(result, input);
    const text = contractQuestions(report, input).join(" ");
    expect(text).toMatch(/5\.125%/);
    expect(text).toMatch(/5\.1%/);
    expect(text).toMatch(/48/);
    expect(text).toMatch(/60/);
    expect(() => readContract(result, { ...input, terms: { ...terms, actual_apr: "6" } })).toThrow(/verify/i);
  });
});


describe("down payment and previous schedule evidence", () => {
  const view = { ...emptyContract, price: "28000", down: "4000", compare: true,
    actual_apr: "8.9", expected_apr: "5.9", expected_months: "60", expected_payment: "462.87",
    amount_financed: "24000", finance_charge: "7062.24", total_of_payments: "31062.24",
    payments: [{ count: "72", amount: "431.42" }], changed_down: true, actual_down: "5500",
  };
  const row = (expected: string, actual = expected, difference = "0") => ({ expected, actual, difference });
  const baseline = {
    source: "written",
    first_payment: row("462.87", "431.42", "-31.45"), payments: row("27772.20", "31062.24", "3290.04"),
    outlay: row("31772.20", "36562.24", "4790.04"),
  };
  const contributions = { cash: row("4000", "5500", "1500"), before_interest: row("28000", "29500", "1500") };
  const report = {
    rate_estimate: { ...row("31062.51", "31062.24", "-0.27"), regular_payment: "431.42", flagged: false },
    trade_equity: "0", highest_payment: "431.42", cash_outlay: "36562.24", months: 72,
    borrowing: row("24000"), disclosure: row("31062.24"), schedule: row("31062.24"),
    periods: [{ start: 1, end: 72, amount: "431.42", subtotal: "31062.24", change: null }],
    terms: { apr_change: "3", month_change: 12 }, contributions, baseline,
  };

  it("only includes explicitly enabled cash and schedule inputs", () => {
    expect(contractInput(view)).toMatchObject({ actual_down: "5500", terms: { expected_payment: "462.87" } });
    expect(contractInput({ ...view, actual_down: "0" }).actual_down).toBe("0");
    expect(contractInput({ ...view, changed_down: false })).not.toHaveProperty("actual_down");
    expect(contractInput({ ...view, compare: false }).terms).toEqual({ actual_apr: "8.9" });
    expect(contractInput({ ...view, expected_final_payment: "462.80" }).terms).toMatchObject({ expected_final_payment: "462.80" });
    for (const patch of [
      { expected_payment: "0" }, { expected_payment: "399.99" }, { expected_payment: "", expected_final_payment: "461" },
      { actual_down: "" }, { actual_down: "10.001" }, { expected_final_payment: "12a" },
    ]) expect(() => contractInput({ ...view, ...patch })).toThrow(/payment|cash down/i);
  });

  it("refuses mixed or missing comparisons even when the other math reconciles", () => {
    const input = contractInput(view);
    const trusted = readContract(report, input);
    expect(trusted.baseline).toEqual(baseline);
    expect(trusted.contributions).toEqual(contributions);
    const text = contractQuestions(trusted, input).join(" ");
    expect(text).toMatch(/cash down/i);
    expect(text).not.toMatch(/4,000|5,500|1,500|4,790|0\.27/);
    for (const patch of [
      { baseline: null }, { contributions: undefined }, { cash_outlay: "35062.24" },
      { baseline: { ...baseline, source: "estimate" } },
      { baseline: { ...baseline, first_payment: row("462.87", "431.42", "31.45") } },
      { baseline: { ...baseline, outlay: baseline.payments } },
      { baseline: { ...baseline, payments: baseline.outlay } },
      { contributions: { ...contributions, cash: row("5500") } },
      { contributions: { ...contributions, before_interest: row("28000") } },
    ]) expect(() => readContract({ ...report, ...patch }, input)).toThrow(/verify/);
    expect(() => readContract(report, contractInput({ ...view, expected_final_payment: "462.86" }))).toThrow(/verify/);
    expect(() => readContract(report, contractInput({ ...view, expected_payment: "" }))).toThrow(/verify/);
  });
});
