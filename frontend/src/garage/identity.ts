import type { Listing } from "./model";
import { referenceKey } from "./vehicleReference";

function identity(text: string) {
  return text.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

export function sameDealer(a: Pick<Listing, "dealer">, b: Pick<Listing, "dealer">) {
  return identity(a.dealer) === identity(b.dealer);
}

export function sameDescription(a: Listing, b: Listing) {
  return identity(a.vehicle) === identity(b.vehicle);
}

// An ID collision is a reason to ask, never consent to replace a price.
// Short stock numbers belong to a dealer. A full VIN can appear anywhere.
export function possibleRevision(a: Listing, b: Listing) {
  const first = referenceKey(a.offer.reference);
  const second = referenceKey(b.offer.reference);
  if (first && second) {
    return first === second && (sameDealer(a, b) || /^[A-HJ-NPR-Z0-9]{17}$/.test(first));
  }
  return sameDealer(a, b) && sameDescription(a, b);
}

// Only active quotes can displace an earlier price. A bookmarked listing
// without a quote cannot, nor can a copy already moved to the archive.
export function possibleRevisions(listings: Listing[]) {
  const quotes = listings.filter((item) => item.offer.quote);
  return quotes.filter((item) => quotes.some((other) => item !== other && possibleRevision(item, other)))
    .map((item) => item.offer.id);
}

export function revisionChoices(listings: Listing[], reference: string) {
  const key = referenceKey(reference);
  if (!key) return listings;
  return [
    ...listings.filter((item) => referenceKey(item.offer.reference) === key),
    ...listings.filter((item) => !item.offer.reference),
  ];
}
