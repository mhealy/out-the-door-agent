import { vehicleConflict } from "./vehicleConflict";
import { holdPrice } from "../shopping/schema";
import { cents, type Listing, type Plan, type Quote, type ReviewOffer } from "./model";

export type PaymentMethod = "outside" | "dealer";

// Show the actual clause to the buyer, without deciding which text came last.
export function replacementCue(quote: Quote) {
  return quote.source.match(/[^.\n!?]{0,45}\b(?:replac(?:es?|ing|ed)|supersed(?:es?|ing|ed)|voids?)\b[^.\n!?]{0,90}/i)?.[0].trim();
}

export function canPairQuotes(a: Quote, b: Quote) {
  return !!(a.claimed_otd && b.claimed_otd && cents(a.claimed_otd) !== cents(b.claimed_otd) &&
    (a.terms !== "finance" || b.terms !== "finance") && !replacementCue(a) && !replacementCue(b));
}

export function canPairWorksheet(prior: Listing, worksheet: Listing) {
  return !prior.needsNewQuote && prior.offer.id === worksheet.offer.id && prior.dealer === worksheet.dealer &&
    prior.vehicle === worksheet.vehicle && prior.color === worksheet.color &&
    (!prior.offer.reference || prior.offer.reference === worksheet.offer.reference) &&
    !!prior.offer.quote && !!worksheet.offer.quote && canPairQuotes(prior.offer.quote, worksheet.offer.quote);
}

function sameVehicle(row: Listing) {
  const option = row.dealerOption;
  return !row.needsNewQuote && !!option && !option.needsNewQuote && !!row.offer.quote?.claimed_otd && option.dealer === row.dealer &&
    option.vehicle === row.vehicle && option.color === row.color && option.reference === row.offer.reference &&
    !vehicleConflict(row, option.quote.source) && row.offer.quote.terms !== "finance" && canPairQuotes(row.offer.quote, option.quote);
}

export function activeOption(row: Listing) {
  const option = row.dealerOption;
  if (option && !option.detached && option.basis === (row.quoteAt ?? row.updated) && sameVehicle(row)) return option;
}

export function mayRecheck(row: Listing) {
  return !activeOption(row) && sameVehicle(row) && !!(row.dealerOption?.quote.source || row.dealerOption?.quote.reviewed);
}

// Never send a prior price from a different vehicle, or any personal
// information in the option snapshot. The cache and the API use this same list.
export function reviewOffers(plan: Plan): ReviewOffer[] {
  return plan.listings.map((row) => {
    // Keep the saved worksheet intact. Withhold its rank and linked loan
    // price until the buyer has dealt with the new dealer evidence.
    if (holdPrice(plan, row.offer.id)) {
      return { ...row.offer, quote: row.offer.quote && { ...row.offer.quote, reviewed: false } };
    }
    const option = activeOption(row);
    return option ? { ...row.offer, dealer_option: option.quote } : row.offer;
  });
}
