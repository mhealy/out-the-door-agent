import { z } from "zod/mini";

import { amountSchema, cents } from "./model";

const price = amountSchema.check(z.refine((amount) => cents(amount) > 0));
const inputs = z.object({
  no_trade_price: price, trade_price: price, trade_value: amountSchema,
  sale_offer: amountSchema, sale_costs: amountSchema, payoff: amountSchema,
});
export type TradeInput = z.infer<typeof inputs>;

const amount = z.string().check(z.regex(/^-?\d{1,9}(\.\d{1,2})?$/));
const path = z.object({ equity: amount, balance: amount, break_even_offer: z.nullable(amount) });
const report = z.object({
  trade: path, sale: path, trade_price_savings: amount, sale_premium: amount, sale_minus_trade: amount,
});
export type TradeReport = z.infer<typeof report>;

export function tradeProblem(input: TradeInput) {
  if (Object.values(input).some((value) => value === "")) {
    return "Enter both prices, both offers, selling costs and the loan payoff. Use 0 if there are no costs or debt.";
  }
  if (!inputs.safeParse(input).success) return "Use positive vehicle prices and nonnegative amounts with up to two decimal places.";
  return "";
}

function invalid(): never {
  throw new Error("Couldn’t verify the trade comparison. Recalculate before relying on it.");
}

function matchesTie(value: string | null, expected: number) {
  return expected < 0 ? value === null : value !== null && cents(value) === expected;
}

// Verify the actual cash flows and each possible tie independently in
// integer cents. A reported difference alone cannot authenticate the bids.
export function readTrade(raw: unknown, input: TradeInput): TradeReport {
  const parsed = report.safeParse(raw);
  if (!parsed.success || tradeProblem(input)) invalid();
  const value = parsed.data;
  const { trade, sale } = value;
  const price = cents(input.no_trade_price), withTrade = cents(input.trade_price);
  const dealer = cents(input.trade_value), outside = cents(input.sale_offer);
  const payoff = cents(input.payoff), costs = cents(input.sale_costs);
  const priceCut = price - withTrade;
  if (cents(trade.equity) !== dealer - payoff || cents(sale.equity) !== outside - costs - payoff ||
      cents(trade.balance) + cents(trade.equity) !== withTrade || cents(sale.balance) + cents(sale.equity) !== price ||
      cents(value.trade_price_savings) !== priceCut || cents(value.sale_premium) !== outside - dealer ||
      cents(value.sale_minus_trade) !== priceCut + dealer - outside + costs ||
      !matchesTie(sale.break_even_offer, dealer + priceCut + costs) ||
      !matchesTie(trade.break_even_offer, outside - priceCut - costs)) invalid();
  return value;
}

// Only this bid changes. A positive result means the trade costs less.
export function bidTest(input: TradeInput, report: TradeReport, side: "sale" | "trade", bid: string) {
  if (!amountSchema.safeParse(bid).success) return null;
  const difference = cents(report.sale_minus_trade);
  return difference + (side === "sale" ? cents(input.sale_offer) - cents(bid) : cents(bid) - cents(input.trade_value));
}
