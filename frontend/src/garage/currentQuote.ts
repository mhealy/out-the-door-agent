import { cents, updateListing, type Listing, type Quote } from "./model";
import { referenceKey, referenceMentions } from "./vehicleReference";

// There is no excluded text to compare against. Require a new submission,
// a fresh buyer review and written support for the car and amount. The
// normal comparison still owns eligibility, arithmetic and dates.
const normalized = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

function supportsAmount(quote: Quote) {
  if (!quote.claimed_otd) return false;
  const total = cents(quote.claimed_otd);
  // A selling price or fee that happens to match the old total is insufficient.
  const amount = /(?:\b(?:otd|out[ -]the[ -]door)(?: price| total)?|^[ \t]*(?:grand )?total)(?: is)?[\s:=]*(?:USD\s*)?\$?[ \t]*(\d{1,3}(?:,\d{3})+|\d{1,8})(\.\d{1,2})?(?![\w%/]|[.,]\d|[ \t]+\d)/gim;
  const written = Array.from(quote.source.matchAll(amount), (m) =>
    cents(m[1].replaceAll(",", "") + (m[2] ?? "")));
  return written.length > 0 && written.every((value) => value === total);
}

function identifiesCar(text: string, key: string) {
  if (referenceMentions(text, "ad").some((mention) => mention.key === key)) return true;
  if (!/[A-Z]/.test(key) || !/\d/.test(key) || key.length < 4) return false;
  return text.toUpperCase().replace(/[‑‐–—−]/g, "-").split(/[^\p{L}\p{N}./_@-]+/u)
    .some((word) => referenceKey(word.replace(/\.$/, "")) === key);
}

function differentSource(prior: Listing, text: string) {
  const key = normalized(text);
  return ![prior.offer.quote, prior.dealerOption?.quote, ...prior.history.map((item) => item.quote)]
    .some((quote) => quote?.source && normalized(quote.source) === key);
}

export function hasNewWrittenTerms(previous: Listing, next: Listing) {
  const { quote } = next.offer;
  const key = referenceKey(previous.offer.reference || next.offer.reference);
  const sameCar = key && previous.dealer === next.dealer && previous.vehicle === next.vehicle &&
    key === referenceKey(next.offer.reference);
  return !!(quote?.reviewed && sameCar && supportsAmount(quote) && differentSource(previous, quote.source) &&
    identifiesCar(quote.source, key));
}

// Only call when the buyer is filing a new written revision. Editing a
// price, changing a note or checking the original worksheet cannot do this.
export function saveRevision(previous: Listing, next: Listing): Listing {
  if (!previous.needsNewQuote) return updateListing(previous, next);
  const { quote } = next.offer;
  if (!hasNewWrittenTerms(previous, next)) {
    throw new Error("Use a new written quote for this car. Include its stock number or VIN and a labeled out-the-door total, then review the dealer’s current terms.");
  }
  const { needsNewQuote, ...updated } = updateListing(previous, next);
  return { ...updated, offer: { ...updated.offer, quote } };
}
