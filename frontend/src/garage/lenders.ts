import type { DiscountInput } from "./financeApi";
import { holdPrice } from "../shopping/schema";
import { quoteSource } from "./estimateSource";
import { activeOption } from "./paymentOptions";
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

export function savedPair(plan: Plan, loans: Pair, pairId?: string, financeId?: string) {
  const candidates = plan.scenarios.filter((s) => s.pairId === pairId);
  const car = financeId && plan.listings.find((item) => item.offer.id === financeId);
  function matches(option: Scenario, index: 0 | 1) {
    if (!sameTerms(option.loan, loans[index])) return false;
    if (pairId) return true;
    const source = option.priceFrom;
    if (!financeId || index === 1) return source === "entered";
    return !!car && typeof source === "object" && source.listingId === financeId &&
      source.method === "finance" && source.quoteAt === (car.quoteAt ?? car.updated);
  }
  return candidates.some((a) => matches(a, 0) && candidates.some((b) => a.id !== b.id && matches(b, 1)));
}

export function savePair(plan: Plan, loans: Pair, pairId?: string, financeId?: string): Plan {
  const source = pairId ? plan.listings.find((row) => activeOption(row)?.id === pairId) : undefined;
  const financed = financeId ? plan.listings.find((row) => row.offer.id === financeId) : undefined;
  if (financeId && (pairId || !financed || !financed.offer.quote?.reviewed || !financed.offer.quote.claimed_otd ||
    financed.checkLatest || holdPrice(plan, financeId) || cents(financed.offer.quote.claimed_otd) !== cents(loans[0].price))) {
    throw new Error("Review the current dealer quote before saving.");
  }
  if (pairId && (!source || !source.offer.quote?.claimed_otd || !source.dealerOption ||
      source.checkLatest || holdPrice(plan, source.offer.id) ||
      cents(source.dealerOption.quote.claimed_otd) !== cents(loans[0].price) ||
      cents(source.offer.quote.claimed_otd) !== cents(loans[1].price))) {
    throw new Error("The linked prices have changed. Check both quotes before saving.");
  }
  if (plan.scenarios.length + 2 > maxScenarios) throw new Error("Saving both options needs two empty spaces.");
  const saved = new Date().toISOString();
  const names = new Set(plan.scenarios.map(({ name }) => name.toLowerCase()));
  function create(loan: Loan, label: string, method: "cash" | "finance"): Scenario {
    const short = (text: string, max: number) => text.length <= max ? text :
      text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, "") + "…";
    const base = source ? [label, short(source.dealer, 15), short(source.offer.reference || source.vehicle, 14)].join(" · ") : label;
    let name = base;
    for (let i = 2; names.has(name.toLowerCase()); i++) name = base + " " + i;
    const car = source || (method === "finance" && financed);
    const priceFrom = car ? quoteSource(car, method) : "entered";
    return { id: crypto.randomUUID(), name, loan, saved, priceFrom, ...(pairId && { pairId }) };
  }
  return { ...plan, scenarios: [...plan.scenarios, create(loans[0], "Dealer loan", "finance"), create(loans[1], "My lender", "cash")] };
}
