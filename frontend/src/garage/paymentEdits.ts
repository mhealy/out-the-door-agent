import { closeRequest, withMessage } from "./contact";
import { cents, exampleId, planSchema, type Listing, type Plan } from "./model";
import { canPairWorksheet, mayRecheck, replacementCue, type PaymentMethod } from "./paymentOptions";
import { revisionDestination } from "./quick";

// A direct reply has the selected row's ID and can include edits to a
// listing. The quick checker has no authority over those private details.
export function keepEnteredPrices(plan: Plan, item: Listing, incoming: PaymentMethod, answer = false) {
  const prior = plan.listings.find((row) => row.offer.id === item.offer.id);
  if (!prior || !canPairWorksheet(prior, item)) {
    throw new Error("Check both prices and keep the same dealer and vehicle before linking them.");
  }
  const updated = withMessage(plan, {
    ...prior, notes: item.notes, miles_away: item.miles_away, url: item.url,
    offer: { ...prior.offer, advertised_price: item.offer.advertised_price },
  });
  return keepBothPrices(updated, item.offer.id, item, incoming, !!item.offer.quote?.reviewed, answer);
}

export function recheckOption(plan: Plan, id: string) {
  const current = plan.listings.find((row) => row.offer.id === id);
  if (!current?.dealerOption || !mayRecheck(current) || plan.id === exampleId) {
    throw new Error("Check that both current prices refer to the same dealer and vehicle.");
  }
  return withMessage(plan, {
    ...current,
    dealerOption: {
      ...current.dealerOption, id: crypto.randomUUID(), detached: undefined, basis: current.quoteAt ?? current.updated,
    },
  });
}

function retire(row: Listing): Listing {
  if (!row.dealerOption) throw new Error("Choose an offer with a dealer financing price.");
  if (row.history.length >= 20) throw new Error("This offer’s history is full. Keep a backup before changing prices.");
  const { at, dealer, vehicle, reference, quote } = row.dealerOption;
  return { ...row, dealerOption: undefined, history: [
    { at, dealer, vehicle, reference, quote, filedEarlier: true, dealerFinance: true }, ...row.history,
  ] };
}

export function fileDealerOption(plan: Plan, id: string) {
  const current = plan.listings.find((row) => row.offer.id === id);
  if (!current || plan.id === exampleId) throw new Error("Choose an active vehicle.");
  return withMessage(plan, retire(current));
}

// The buyer supplies the role. Never decide it from the cheaper number,
// the received date or an apparent stock-number match.
export function keepBothPrices(
  plan: Plan, id: string, item: Listing, incoming: PaymentMethod, reviewed: boolean, answer = false,
): Plan {
  if (plan.id === exampleId) throw new Error("Choose an active vehicle.");
  const { previous, quote } = revisionDestination(plan, id, item);
  if (previous.needsNewQuote) throw new Error("Get a new written quote before linking two prices.");
  const original = previous.offer.quote;
  if (!original?.claimed_otd || !quote.claimed_otd || cents(original.claimed_otd) === cents(quote.claimed_otd)) {
    throw new Error("Use two different written out-the-door totals.");
  }
  if ((incoming === "outside" ? quote : original).terms === "finance") {
    throw new Error("That price requires dealer financing. Check which price applies with your lender.");
  }
  if (replacementCue(original) || replacementCue(quote)) {
    throw new Error("One message may replace another. Confirm the current price first.");
  }
  const row = previous.dealerOption ? retire(previous) : previous;
  const { dealer, vehicle, color, offer } = row;
  const reference = offer.reference || item.offer.reference;
  const learningId = reference !== offer.reference;
  const priorAt = row.quoteAt ?? row.updated;
  const time = new Date();
  if (time.toISOString() === priorAt) time.setMilliseconds(time.getMilliseconds() + 1);
  const now = time.toISOString();
  const first = learningId ? { ...original, reviewed: false } : original;
  const next = { ...quote, reviewed };
  const outside = incoming === "outside" ? next : first;
  const credit = incoming === "dealer" ? next : first;
  const basis = incoming === "outside" || learningId ? now : priorAt;
  const paired: Listing = {
    ...row,
    updated: now, quoteAt: basis,
    offer: { ...offer, reference, quote: outside },
    dealerOption: {
      id: crypto.randomUUID(), dealer, vehicle, color, reference, basis,
      at: incoming === "dealer" ? now : priorAt,
      quote: { ...credit, claimed_otd: credit.claimed_otd! },
    },
  };
  // A second payment method is not a cash counteroffer result.
  return planSchema.parse(withMessage(plan, answer ? closeRequest(paired, "closed", now) : paired));
}
