import { hasNewWrittenTerms } from "./currentQuote";
import type { Plan } from "./model";
import { activeOption, missingOption } from "./paymentOptions";
import type { Report } from "./review";

// A check can clear only the exact payment option that was checked.
// Carry its ID to this save, never store a result or copy dealer text.
export function independentLoans(plan: Plan, report: Report) {
  return plan.listings.flatMap((row) => {
    const option = activeOption(row);
    if (!option) return [];
    const result = report.results.find(({ id }) => id === row.offer.id);
    return result?.lender_comparison && !result.issues.some(({ topic }) => topic === "linked_price")
      ? [option.id] : [];
  });
}

// Losing a second message cannot turn the first price into a winner.
// Shared by both storage adapters and unsaved recovery downloads. A
// missing check (e.g. other mail is pending) is not permission to clear.
export function retainLinkedHolds(previous: Plan, next: Plan, independent: readonly string[] = []): Plan {
  const listings = next.listings.map((car) => {
    const prior = previous.listings.find(({ offer }) => offer.id === car.offer.id);
    if (!prior || car.needsNewQuote) return car;
    const before = activeOption(prior);
    if (!before?.quote.source || independent.includes(before.id)) return car;
    const after = activeOption(car);
    if (after?.id === before.id && after.quote.source === before.quote.source) return car;
    if (hasNewWrittenTerms(prior, car)) return car;
    return missingOption(car);
  });
  return { ...next, listings };
}
