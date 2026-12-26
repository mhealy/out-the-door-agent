import type { DiscountInput } from "./api";
import { amountSchema, cents, maxScenarios, type Loan, type Plan, type Scenario } from "./model";

export type OutsideTerms = { price: string; apr: string; months: string };
export type Pair = [Loan, Loan];

export function lenderInputs(dealer: DiscountInput, outside: OutsideTerms): { loans: Pair | null; message: string } {
  const invalid = (message: string) => ({ loans: null, message });
  if (!outside.price || !dealer.finance_price || !outside.apr || !dealer.apr) {
    return invalid("Enter both out-the-door prices and loan rates to compare costs.");
  }
  if (![dealer.finance_price, dealer.down, outside.price].every((value) => amountSchema.safeParse(value).success)) {
    return invalid("Use dollar amounts with up to two decimal places.");
  }
  if (cents(dealer.down) >= Math.min(cents(dealer.finance_price), cents(outside.price))) {
    return invalid("Cash down must leave a positive balance on both loans.");
  }
  if (![dealer.apr, outside.apr].every((apr) => /^\d{1,2}(\.\d{1,3})?$/.test(apr))) {
    return invalid("Enter both APRs below 100% with up to three decimal places.");
  }
  if (![dealer.months, Number(outside.months)].every((term) => Number.isInteger(term) && term > 0 && term <= 120)) {
    return invalid("Use a term of 1 to 120 months for each loan.");
  }
  // A cash-only total and early payoff terms are a different decision.
  const shared = { down: dealer.down, trade_value: "0", trade_payoff: "0", extra: "0" };
  return { message: "", loans: [
    { ...shared, price: dealer.finance_price, apr: dealer.apr, months: dealer.months },
    { ...shared, price: outside.price, apr: outside.apr, months: Number(outside.months) },
  ] };
}

// Positive differences mean the dealer loan costs more. Signed cents keep
// the total identical to the sum of the two displayed changes.
export function lenderSavings(loans: Pair, costs: [string, string]) {
  const price = cents(loans[0].price) - cents(loans[1].price);
  const interest = cents(costs[0]) - cents(costs[1]);
  return { price, interest, total: price + interest };
}

function sameTerms(a: Loan, b: Loan) {
  return a.months === b.months && Number(a.apr) === Number(b.apr) &&
    (["price", "down", "trade_payoff", "trade_value", "extra"] as const).every((key) => cents(a[key]) === cents(b[key]));
}

export function savedPair(plan: Plan, loans: Pair) {
  return plan.scenarios.some((a) => sameTerms(a.loan, loans[0]) &&
    plan.scenarios.some((b) => a.id !== b.id && sameTerms(b.loan, loans[1])));
}

export function savePair(plan: Plan, loans: Pair): Plan {
  if (plan.scenarios.length + 2 > maxScenarios) throw new Error("Saving both options needs two empty spaces.");
  const saved = new Date().toISOString();
  const names = new Set(plan.scenarios.map(({ name }) => name.toLowerCase()));
  function create(loan: Loan, label: string): Scenario {
    let name = label;
    for (let i = 2; names.has(name.toLowerCase()); i++) name = label + " " + i;
    return { id: crypto.randomUUID(), name, loan, saved };
  }
  return { ...plan, scenarios: [...plan.scenarios, create(loans[0], "Dealer loan"), create(loans[1], "My lender")] };
}
