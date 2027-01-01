import { cents, type Listing, type PriceFrom, type Scenario } from "./model";
import { availablePair } from "./pairedLoans";
import type { Entry } from "./workspace";

export function quoteSource(car: Listing, method: "cash" | "finance") {
  return { listingId: car.offer.id, quoteAt: car.quoteAt ?? car.updated, method };
}

export function currentPrice(priceFrom: PriceFrom, price: string, entries: Entry[], affected: string[]) {
  // A buyer can explicitly reopen an older estimate, but an unlinked
  // snapshot cannot stay open across an unresolved change to the purchase.
  if (!priceFrom) return !affected.length;
  if (typeof priceFrom === "string") return true;
  const { listingId, quoteAt, method } = priceFrom;
  const car = entries.find((row) => row.offer.id === listingId);
  if (!car || car.checkLatest || affected.includes(listingId) || (car.quoteAt ?? car.updated) !== quoteAt) return false;
  const amount = method === "finance" ? car.check.finance_price : car.check.rank && car.check.calculated_total;
  return !!amount && cents(amount) === cents(price);
}

// A held, expired, superseded or archived quote must not set the baseline
// for another option's cost. Independent estimates have no dealer link.
export function currentEstimate(estimate: Scenario, entries: Entry[], affected: string[]) {
  const { pairId, loan, priceFrom } = estimate;
  if (!pairId) return currentPrice(priceFrom, loan.price, entries, affected);
  const row = entries.find((entry) => availablePair(entry, affected)?.id === pairId);
  if (!row) return false;
  const comparison = row.check.lender_comparison!;
  const matches = (price: string) => cents(price) === cents(loan.price);
  if (typeof priceFrom !== "object") return matches(comparison.dealer_price!) || matches(comparison.outside_price!);
  return priceFrom.listingId === row.offer.id && priceFrom.quoteAt === (row.quoteAt ?? row.updated) &&
    matches(priceFrom.method === "finance" ? comparison.dealer_price! : comparison.outside_price!);
}
