import { z } from "zod/mini";
import { installment, ledger, rateFor, requireMatch } from "./loanProof";
import { amountSchema, cents, maxScenarios, type Loan } from "./model";

export type DiscountInput = {
  cash_price: string; finance_price: string; down: string; apr: string; months: number;
  early: { after: number; fee: string } | null;
};
export type MonthlyLimit = Omit<Loan, "price" | "extra"> & { monthly: string };

const terms = [36, 48, 60, 72, 84];
const term = z.int().check(z.gte(1), z.lte(120));
const amount = z.string().check(z.regex(/^\d{1,12}(?:\.\d{1,2})?$/));
const signed = z.string().check(z.regex(/^-?\d{1,12}(?:\.\d{1,2})?$/));
const payment = z.object({
  number: term, payment: amount, principal: amount, interest: amount, balance: amount,
});
const plan = z.object({
  financed: amount, trade_equity: signed, minimum: amount, interest: amount, total_cost: amount,
  interest_saved: amount, months_saved: z.int().check(z.gte(0), z.lte(120)),
  schedule: z.array(payment).check(z.maxLength(120)),
  alternatives: z.array(z.object({ months: term, minimum: amount, interest: amount })).check(z.length(terms.length)),
});
const summary = z.object({
  trade_equity: signed, interest: amount, first_payment: amount, payoff_months: z.int().check(z.gte(0), z.lte(120)),
  total_cash: amount, total_cost: amount, premium: amount, cash_premium: amount, trade_basis_differs: z.boolean(),
});
const comparison = z.array(summary).check(z.minLength(1), z.maxLength(maxScenarios));
const termLimit = z.object({
  months: term, price: z.nullable(amountSchema), financed: amount, debt_shortfall: amount, extra: amount,
  interest: z.nullable(amount), first_payment: z.nullable(amount), last_payment: z.nullable(amount), at_price_limit: z.boolean(),
});
const limits = z.object({
  selected: termLimit, alternatives: z.array(termLimit).check(z.length(terms.length)), trade_equity: signed,
});
const discount = z.object({
  financed: amount, discount: signed, first_payment: amount, last_payment: amount,
  interest: amount, total_cost: amount, difference: signed,
  offset_month: z.nullable(term), last_lower_month: z.nullable(term),
  schedule: z.array(z.object({
    month: term, interest_paid: amount, payments: amount, balance: amount,
    payoff: z.nullable(z.object({ total_cost: amount, difference: signed, fee: amount })),
  })).check(z.minLength(1), z.maxLength(120)),
});

export type PaymentPlan = z.infer<typeof plan>;
export type LoanSummary = z.infer<typeof summary>;
export type TermLimit = z.infer<typeof termLimit>;
export type PriceLimits = z.infer<typeof limits>;
export type DiscountResult = z.infer<typeof discount>;

function read<S extends z.ZodMiniType>(schema: S, value: unknown) {
  const result = schema.safeParse(value);
  requireMatch(result.success);
  return result.data;
}

function loanTerms(input: Loan) {
  const rate = rateFor(input.apr);
  const equity = cents(input.trade_value) - cents(input.trade_payoff);
  const financed = cents(input.price) - cents(input.down) - equity;
  const minimum = installment(financed, rate, input.months);
  const actual = ledger(financed, rate, input.months, minimum + cents(input.extra));
  return { rate, equity, financed, minimum, actual, cost: cents(input.price) + actual.accrued };
}

export function readPayments(data: unknown, input: Loan) {
  const result = read(plan, data);
  const { rate, equity, financed, minimum, actual, cost } = loanTerms(input);
  requireMatch(cents(result.trade_equity) === equity && cents(result.financed) === financed &&
    cents(result.minimum) === minimum && cents(result.total_cost) === cost &&
    cents(result.interest) === actual.accrued && result.schedule.length === actual.rows.length);
  result.schedule.forEach((item, i) => {
    const due = actual.rows[i];
    requireMatch(item.number === due.month && cents(item.principal) === due.principal &&
      cents(item.interest) === due.interest && cents(item.payment) === due.payment &&
      cents(item.balance) === due.balance);
  });
  const baseline = ledger(financed, rate, input.months, minimum);
  requireMatch(cents(result.interest_saved) === baseline.accrued - actual.accrued &&
    result.months_saved === baseline.rows.length - actual.rows.length);
  result.alternatives.forEach((item, i) => {
    const amount = installment(financed, rate, terms[i]);
    requireMatch(item.months === terms[i] && cents(item.minimum) === amount &&
      cents(item.interest) === ledger(financed, rate, terms[i], amount).accrued);
  });
  return result;
}

export function readLoanComparison(data: unknown, inputs: Loan[]) {
  const results = read(comparison, data);
  requireMatch(results.length === inputs.length);
  const loans = inputs.map(loanTerms);
  const cheapest = Math.min(...loans.map(({ cost }) => cost));
  const leastCash = Math.min(...loans.map(({ cost, equity }) => cost - equity));
  const differentTrade = inputs.some((loan) =>
    cents(loan.trade_value) !== cents(inputs[0].trade_value) || cents(loan.trade_payoff) !== cents(inputs[0].trade_payoff));
  results.forEach((row, i) => {
    const { actual, equity, cost } = loans[i];
    requireMatch(cents(row.first_payment) === actual.first && row.payoff_months === actual.rows.length &&
      cents(row.trade_equity) === equity && cents(row.interest) === actual.accrued &&
      cents(row.total_cost) === cost && cents(row.total_cash) === cost - equity &&
      cents(row.premium) === cost - cheapest && cents(row.cash_premium) === cost - equity - leastCash &&
      row.trade_basis_differs === differentTrade);
  });
  return results;
}

export function readDiscount(data: unknown, input: DiscountInput) {
  const result = read(discount, data);
  const cash = cents(input.cash_price);
  const price = cents(input.finance_price);
  const savings = cash - price;
  const { actual, cost, financed } = loanTerms({
    price: input.finance_price, apr: input.apr, months: input.months, down: input.down,
    trade_value: "0", trade_payoff: "0", extra: "0",
  });
  requireMatch(cents(result.discount) === savings && cents(result.financed) === financed &&
    cents(result.interest) === actual.accrued && cents(result.total_cost) === cost && cents(result.difference) === cost - cash &&
    cents(result.first_payment) === actual.first && cents(result.last_payment) === actual.last &&
    result.schedule.length === actual.rows.length);
  let offset = null;
  let lastLower = null;
  for (const [i, item] of result.schedule.entries()) {
    const { month, accrued, paid, balance } = actual.rows[i];
    requireMatch(item.month === month && cents(item.interest_paid) === accrued &&
      cents(item.payments) === paid && cents(item.balance) === balance);
    if (!offset && savings > 0 && accrued >= savings) offset = month;
    if (balance && (!input.early || month < input.early.after)) {
      requireMatch(!item.payoff);
      continue;
    }
    const fee = balance && input.early ? cents(input.early.fee) : 0;
    const total = cents(input.down) + paid + balance + fee;
    requireMatch(item.payoff && cents(item.payoff.fee) === fee && cents(item.payoff.total_cost) === total &&
      cents(item.payoff.difference) === total - cash);
    if (balance && total < cash) lastLower = month;
  }
  requireMatch(result.offset_month === offset && result.last_lower_month === lastLower);
  return result;
}

const largest = cents("99999999.99");
export function readLimits(data: unknown, input: MonthlyLimit) {
  const result = read(limits, data);
  const equity = cents(input.trade_value) - cents(input.trade_payoff);
  const rate = rateFor(input.apr);
  const cap = cents(input.monthly);
  requireMatch(cents(result.trade_equity) === equity);

  // Prove the boundary directly. The stated balance must be payable within
  // the monthly cap, and one more cent must exceed it or the price ceiling.
  function check(row: TermLimit, months: number) {
    const principal = cents(row.financed);
    const price = principal + cents(input.down) + equity;
    requireMatch(row.months === months && price <= largest && row.at_price_limit === (price === largest) &&
      (price > 0 ? row.price !== null && cents(row.price) === price : row.price === null) &&
      cents(row.debt_shortfall) === Math.max(0, -price));

    const minimum = installment(principal, rate, months);
    requireMatch(minimum <= cap);
    const standard = ledger(principal, rate, months, minimum);
    const extra = standard.last > cap ? cap - minimum : 0;
    const actual = extra ? ledger(principal, rate, months, cap) : standard;
    requireMatch(cents(row.extra) === extra && actual.first <= cap && actual.last <= cap);
    if (price > 0) {
      requireMatch(row.first_payment && cents(row.first_payment) === actual.first &&
        row.last_payment && cents(row.last_payment) === actual.last &&
        row.interest && cents(row.interest) === actual.accrued);
    } else {
      requireMatch(row.first_payment === null && row.last_payment === null && row.interest === null);
    }
    if (price < largest && installment(principal + 1, rate, months) <= cap) {
      requireMatch(ledger(principal + 1, rate, months, cap).last > cap);
    }
  }

  check(result.selected, input.months);
  result.alternatives.forEach((row, i) => check(row, terms[i]));
  return result;
}
