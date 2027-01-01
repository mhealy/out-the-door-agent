import { z } from "zod/mini";
import { installment, ledger, rateFor } from "./loanProof";
import { amountSchema, cents } from "./model";
import { money } from "./ui";

export const emptyContract = {
  price: "", down: "", trade: false, trade_value: "", trade_payoff: "",
  changed_down: false, actual_down: "",
  adjustments: false, additions: "", credits: "",
  amount_financed: "", finance_charge: "", total_of_payments: "",
  compare: false, expected_apr: "", actual_apr: "", expected_months: "",
  expected_payment: "", expected_final_payment: "",
  payments: [{ count: "", amount: "" }],
};
export type ContractFields = typeof emptyContract;
export const exampleContract: ContractFields = {
  ...emptyContract, price: "40315", down: "5000", trade: true, trade_value: "12000", trade_payoff: "14000",
  amount_financed: "38210", finance_charge: "6790", total_of_payments: "45000",
  payments: [{ count: "59", amount: "725" }, { count: "1", amount: "2225" }],
};

function months(value: string, field: string) {
  if (!/^\d{1,3}$/.test(value) || Number(value) < 1 || Number(value) > 120) {
    throw new Error(`Use a whole number from 1 to 120 for ${field}.`);
  }
  return Number(value);
}

function amount(value: string, label: string, positive = false) {
  if (!amountSchema.safeParse(value).success || (positive && !cents(value))) {
    throw new Error(`Enter ${positive ? "a positive amount" : "an amount"} for ${label} with up to two decimal places.`);
  }
  return value;
}

function apr(value: string) {
  if (!/^\d{1,2}(\.\d{1,3})?$/.test(value)) throw new Error("Enter an APR below 100% with up to three decimal places.");
  return value;
}

function priorTerms(fields: ContractFields, principal: number) {
  const term = months(fields.expected_months, "the expected term");
  const payment = fields.expected_payment && amount(fields.expected_payment, "earlier payment", true);
  const final = fields.expected_final_payment && amount(fields.expected_final_payment, "earlier final payment", true);
  if (final && (!payment || term < 2)) {
    throw new Error("A different last payment needs an earlier monthly payment and a term of at least two months.");
  }
  if (payment && (!principal || cents(payment) * (term - 1) + cents(final || payment) < principal)) {
    throw new Error("Check the earlier payment amounts and term against the amount you expected to borrow.");
  }
  return {
    expected_apr: apr(fields.expected_apr), expected_months: term, actual_apr: apr(fields.actual_apr),
    ...(payment && { expected_payment: payment }), ...(final && { expected_final_payment: final }),
  };
}

type DisclosedOnly = {
  actual_apr: string;
  expected_months?: never;
  expected_apr?: never;
  expected_payment?: never;
  expected_final_payment?: never;
};

// Explicitly allow only the numeric inputs the calculation needs. Names,
// references, comments, source records and inactive fields stay out.
export function contractInput(fields: ContractFields) {
  const price = amount(fields.price, "out-the-door price", true);
  const down = amount(fields.down, "cash down");
  const trade_value = fields.trade ? amount(fields.trade_value, "trade allowance") : "0";
  const trade_payoff = fields.trade ? amount(fields.trade_payoff, "trade payoff") : "0";
  const additions = fields.adjustments ? amount(fields.additions, "additional costs") : "0";
  const credits = fields.adjustments ? amount(fields.credits, "additional credits") : "0";
  const planned = cents(price) + cents(trade_payoff) + cents(additions) - cents(down) - cents(trade_value) - cents(credits);
  if (planned < 0) {
    throw new Error("Your contributions exceed the price and outstanding balance. Check for a credit counted twice.");
  }
  const amount_financed = amount(fields.amount_financed, "amount financed", true);
  const finance_charge = amount(fields.finance_charge, "finance charge");
  const total_of_payments = amount(fields.total_of_payments, "total of payments", true);
  if (!fields.payments.length || fields.payments.length > 12) throw new Error("Enter 1 to 12 payment groups.");
  const payments = fields.payments.map((group, index) => ({
    count: months(group.count, `payment count ${index + 1}`), amount: amount(group.amount, `payment ${index + 1}`, true),
  }));
  if (payments.reduce((n, group) => n + group.count, 0) > 120) throw new Error("Use a monthly schedule of at most 120 payments.");
  const terms: ReturnType<typeof priorTerms> | DisclosedOnly | null = fields.compare ? priorTerms(fields, planned) :
    fields.actual_apr ? { actual_apr: apr(fields.actual_apr) } : null;
  return { price, down, trade_value, trade_payoff, additions, credits, amount_financed, finance_charge,
    ...(fields.changed_down && { actual_down: amount(fields.actual_down, "cash down on the contract") }),
    total_of_payments, payments, terms };
}
export type ContractInput = ReturnType<typeof contractInput>;

const dollars = z.string().check(z.regex(/^-?\d{1,12}(\.\d{1,2})?$/));
const comparison = z.object({ expected: dollars, actual: dollars, difference: dollars });
const response = z.object({
  rate_issue: z.nullish(z.enum(["zero_apr", "zero_charge"])),
  rate_estimate: z.nullish(z.extend(comparison, { regular_payment: dollars, flagged: z.boolean() })),
  contributions: z.nullish(z.object({ cash: comparison, before_interest: comparison })),
  baseline: z.nullish(z.object({
    source: z.enum(["written", "estimate"]), first_payment: comparison, payments: comparison, outlay: comparison,
  })),
  trade_equity: dollars, borrowing: comparison, disclosure: comparison, schedule: comparison,
  periods: z.array(z.object({
    start: z.int(), end: z.int(), amount: dollars, subtotal: dollars, change: z.nullable(dollars),
  })).check(z.minLength(1), z.maxLength(12)),
  months: z.int(), highest_payment: dollars, cash_outlay: dollars,
  terms: z.nullable(z.object({ apr_change: z.string().check(z.regex(/^-?\d{1,2}(\.\d{1,3})?$/)), month_change: z.int() })),
});
export type ContractCheck = z.infer<typeof response>;

function invalid(): never {
  throw new Error("We couldn’t verify the check against these figures. Please try again.");
}

function matches(row: ContractCheck["borrowing"], expected: number, actual: number) {
  return cents(row.expected) === expected && cents(row.actual) === actual && cents(row.difference) === actual - expected;
}

function verifyBaseline(result: ContractCheck, input: ContractInput, planned: number, payments: number, cash: number) {
  const { terms } = input;
  const prior = result.baseline;
  if (!terms?.expected_months || !planned || payments !== cents(input.total_of_payments) ||
      payments !== cents(input.amount_financed) + cents(input.finance_charge)) {
    if (prior != null) invalid();
    return;
  }
  const count = terms.expected_months;
  let first: number, total: number;
  if (terms.expected_payment) {
    first = cents(terms.expected_payment);
    total = first * (count - 1) + cents(terms.expected_final_payment ?? terms.expected_payment);
  } else {
    const rate = rateFor(terms.expected_apr);
    const schedule = ledger(planned, rate, count, installment(planned, rate, count));
    first = schedule.first;
    total = planned + schedule.accrued;
  }
  if (!prior || prior.source !== (terms.expected_payment ? "written" : "estimate") ||
      !matches(prior.first_payment, first, cents(input.payments[0].amount)) ||
      !matches(prior.payments, total, payments) ||
      !matches(prior.outlay, total + cents(input.down), payments + cash)) invalid();
}

// Independent response integrity checks. Only show the service's report when
// it describes the loan, every payment group and any selected rate comparison.
export function readContract(raw: unknown, input: ContractInput): ContractCheck {
  const parsed = response.safeParse(raw);
  if (!parsed.success) invalid();
  const result = parsed.data;
  let count = 0, payments = 0;
  if (result.periods.length !== input.payments.length) invalid();
  for (const [i, period] of result.periods.entries()) {
    const group = input.payments[i];
    const payment = cents(group.amount);
    if (period.start !== count + 1 || period.end !== count + group.count ||
        cents(period.amount) !== payment || cents(period.subtotal) !== payment * group.count ||
        (period.change == null ? null : cents(period.change)) !==
          (i === 0 ? null : payment - cents(input.payments[i - 1].amount))) invalid();
    count += group.count;
    payments += group.count * payment;
  }
  const equity = cents(input.trade_value) - cents(input.trade_payoff);
  const financed = cents(input.amount_financed);
  const total = cents(input.total_of_payments);
  const planned = cents(input.price) + cents(input.additions) - cents(input.credits) - equity - cents(input.down);
  const cash = cents(input.actual_down ?? input.down);
  if (count !== result.months || payments + cash !== cents(result.cash_outlay) ||
      cents(result.highest_payment) !== Math.max(...input.payments.map((v) => cents(v.amount))) ||
      cents(result.trade_equity) !== equity || !matches(result.borrowing, planned, financed) ||
      !matches(result.disclosure, financed + cents(input.finance_charge), total) ||
      !matches(result.schedule, total, payments)) invalid();
  const contribution = result.contributions;
  if (input.actual_down == null ? contribution != null :
    !contribution || !matches(contribution.cash, cents(input.down), cash) ||
    !matches(contribution.before_interest, planned + cents(input.down), financed + cash)) invalid();
  verifyBaseline(result, input, planned, payments, cash);
  const terms = input.terms;
  const rateIssue = terms && Number(terms.actual_apr) === 0 && cents(input.finance_charge) > 0 ? "zero_apr"
    : terms && Number(terms.actual_apr) > 0 && !cents(input.finance_charge) ? "zero_charge" : null;
  if (rateIssue !== (result.rate_issue ?? null)) invalid();
  const thousandths = (rate: string) => Math.round(Number(rate) * 1000);
  if (terms?.expected_apr != null ? !result.terms || result.terms.month_change !== count - terms.expected_months ||
      thousandths(result.terms.apr_change) !== thousandths(terms.actual_apr) - thousandths(terms.expected_apr)
    : result.terms != null) invalid();
  const estimate = result.rate_estimate;
  const regular = input.payments.every(({ amount, count }, index, all) => {
    const first = cents(all[0].amount);
    const diff = Math.abs(cents(amount) - first);
    // Compare in whole cents. The allowance is $1 or 1% of the regular payment.
    return diff === 0 || (index === all.length - 1 && count === 1 && diff * 100 <= Math.max(10000, first));
  });
  if (terms && !rateIssue && Number(terms.actual_apr) > 0 && regular && count >= 2 &&
      total === payments && total === financed + cents(input.finance_charge)) {
    const rate = rateFor(terms.actual_apr);
    const payment = installment(financed, rate, count);
    const expected = financed + ledger(financed, rate, count, payment).accrued;
    const first = Math.min(payment, expected);
    if (!estimate || !matches(estimate, expected, payments) || first !== cents(estimate.regular_payment) ||
        estimate.flagged !== (Math.abs(payments - expected) >= first)) invalid();
  } else if (estimate != null) invalid();
  return result;
}

// Keep all cent differences in the breakdown. A difference of a dollar or
// more across the schedule also earns a question about timing and fees.
export function showRateDifference(estimate: ContractCheck["rate_estimate"]) {
  return !!estimate && (estimate.flagged || Math.abs(cents(estimate.difference)) >= 100);
}

export function contractQuestions(result: ContractCheck, input: ContractInput) {
  const { borrowing, disclosure, schedule, periods, terms } = result;
  const lines: string[] = [];
  if (result.rate_issue === "zero_apr") {
    lines.push(`Could you explain the ${money(input.finance_charge, true)} finance charge on a contract showing 0% APR?`);
  } else if (result.rate_issue === "zero_charge") {
    lines.push(`How does the ${input.terms?.actual_apr}% APR fit with a zero finance charge?`);
  }
  const estimate = result.rate_estimate;
  if (estimate && showRateDifference(estimate) && input.terms) {
    const gap = cents(estimate.difference);
    lines.push(`The schedule is ${money(Math.abs(gap) / 100, true)} ${gap > 0 ? "higher" : "lower"} than a standard monthly estimate at ${input.terms.actual_apr}% APR. Could you walk me through the payment dates, fees and how the rate applies?`);
  }
  if (result.contributions && cents(result.contributions.cash.difference)) {
    lines.push("Why did the cash down change? Please show how deposits, the amount financed and the final purchase price reconcile.");
  }
  const delta = cents(borrowing.difference);
  if (delta) {
    lines.push(`The amount financed is ${money(Math.abs(delta) / 100, true)} ${delta > 0 ? "higher" : "lower"} than I expected. Could you show each fee, product, credit and adjustment in the itemization?`);
  }
  if (cents(disclosure.difference)) {
    lines.push(`The amount financed plus the finance charge comes to ${money(disclosure.expected, true)}. Why does the disclosure show ${money(disclosure.actual, true)} for total payments?`);
  }
  if (cents(schedule.difference)) {
    lines.push(`The scheduled payments add up to ${money(schedule.actual, true)}. Can you reconcile this with the stated ${money(schedule.expected, true)} total?`);
  }
  if (input.terms && terms && (Number(terms.apr_change) || terms.month_change)) {
    lines.push(`I expected ${input.terms.expected_apr}% APR over ${input.terms.expected_months} months. What changed to ${input.terms.actual_apr}% over ${result.months} months?`);
  }
  if (!estimate && !result.rate_issue && input.terms && Number(input.terms.actual_apr) > 0) {
    lines.push(`Can you show how the payment amounts, dates and fees relate to the disclosed ${input.terms.actual_apr}% APR?`);
  }
  const rises = periods.map((period, i) => ({ period, i }))
    .filter(({ period }) => period.change && cents(period.change) > 0)
    .sort((a, b) => cents(b.period.change!) - cents(a.period.change!));
  if (rises.length) {
    const { period, i } = rises[0];
    const change = `payment ${period.start} rises from ${money(periods[i - 1].amount, true)} to ${money(period.amount, true)}`;
    lines.push(rises.length > 1
      ? `Could you explain the ${rises.length} increases and confirm their due dates? In the largest change, ${change}.`
      : `Please explain why ${change} and confirm when it is due.`);
  }
  if (!lines.length) lines.push("Please confirm the itemization, first payment date, APR and any fees for paying early.");
  lines.push("Could I have the full written terms and payment schedule to review before signing?");
  return lines;
}
