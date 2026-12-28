import { draftSnapshot } from "../garage/contact";
import {
  blankListing, cents, exampleId, listingSchema, offerLimit, planSchema, type Listing, type Plan,
} from "../garage/model";
import { dateTimeText, money } from "../garage/ui";
import { referenceKey } from "../garage/vehicleReference";
import type { Ad, Review, Source } from "./api";

export const vehicle = (ad: Ad) => [ad.year, ad.make, ad.model, ad.trim].filter(Boolean).join(" ") || "Vehicle details missing";

export function referenceLine(ad: Ad) {
  return [ad.stock && "Stock " + ad.stock, ad.vin && "VIN " + ad.vin].filter(Boolean).join(" · ");
}

export function priceTerms(ad: Ad) {
  const label = { conditional: "Conditions apply", unknown: "Conditions unknown", unconditional: "No conditions listed" };
  return [label[ad.price_terms], ad.price_note].filter(Boolean).join(" · ");
}

export function importListing(source: Source, review: Review, draft: string | null) {
  const ad = review.candidate?.ad;
  if (source !== "dealer" || !review.can_save || review.state !== "ready" || !review.candidate?.reviewable ||
    review.candidate.group === "outside" || review.candidate.conflicting_ads || review.candidate.example_total ||
    !ad || !ad.dealer_id || !ad.dealer || !ad.updated_at || (!ad.vin && !ad.stock) ||
    !ad.year || !ad.make || !ad.model || ad.availability !== "listed" || ad.distance_basis === "sample") {
    throw new Error("Check this listing again before saving.");
  }
  const item = blankListing();
  const listing = listingSchema.parse({
    ...item, dealer: ad.dealer, vehicle: vehicle(ad), color: ad.exterior ?? "", url: ad.url ?? "",
    miles_away: ad.distance_miles === null ? null : Math.ceil(ad.distance_miles * 10) / 10,
    offer: { ...item.offer, reference: ad.vin ?? ad.stock, advertised_price: ad.price_terms === "unconditional" ? ad.price : null },
    inventory: {
      source: "dealer", dealerId: ad.dealer_id, listingId: ad.listing_id, vin: ad.vin, stock: ad.stock,
      observed: new Date(review.observed_at).toISOString(), updated: new Date(ad.updated_at).toISOString(),
      terms: ad.price_terms, price: ad.price, note: ad.price_note,
    },
  });
  if (draft !== null) listing.draft = draftSnapshot(listing, null, "clarify", draft);
  return listing;
}

type Duplicate = {
  item: Listing; archived: boolean; kind: "same" | "shared" | "replaced"; priceChanged: boolean;
};
type Identity = Pick<Ad, "listing_id" | "dealer_id" | "vin" | "stock" | "dealer" | "price" | "url">;

function name(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export function duplicates(plan: Plan, ad: Identity): Duplicate[] {
  const entries = [
    ...plan.listings.map((item) => ({ item, archived: false })),
    ...(plan.archive ?? []).map(({ listing }) => ({ item: listing, archived: true })),
  ];
  return entries.flatMap<Duplicate>(({ item, archived }) => {
    const prior = item.inventory;
    const sameDealer = prior && ad.dealer_id ? prior.dealerId === ad.dealer_id : ad.dealer && name(item.dealer) === name(ad.dealer);
    const ref = referenceKey(item.offer.reference);
    const vin = ad.vin && (prior?.vin === ad.vin || ad.vin === ref);
    const stock = ad.stock && (prior?.stock?.toUpperCase() === ad.stock.toUpperCase() || ad.stock.toUpperCase() === ref);
    const sameUrl = !!item.url && item.url === ad.url;
    if (!sameDealer) return vin ? [{ item, archived, kind: "shared", priceChanged: false }] : [];
    if (!vin && !stock && !sameUrl && prior?.listingId !== ad.listing_id) return [];
    const oldPrice = prior ? prior.price : item.offer.advertised_price;
    const priceChanged = ad.price && oldPrice ? cents(ad.price) !== cents(oldPrice) : ad.price !== oldPrice;
    const replaced = prior && (ad.dealer_id ? prior.vin !== ad.vin || prior.stock !== ad.stock :
      (prior.vin && ad.vin && !vin) || (prior.stock && ad.stock && !stock));
    return [{ item, archived, kind: replaced ? "replaced" : "same", priceChanged }];
  });
}

export function addToPurchase(plan: Plan, listing: Listing) {
  const info = listing.inventory;
  if (plan.id === exampleId || !info || listing.offer.quote || listing.messages?.length) {
    throw new Error("Choose a personal purchase for this listing.");
  }
  const existing = duplicates(plan, {
    listing_id: info.listingId, dealer_id: info.dealerId, vin: info.vin, stock: info.stock,
    price: info.price, url: listing.url, dealer: listing.dealer,
  });
  if (existing.some((row) => row.kind !== "shared")) {
    throw new Error("Check the existing listing in this purchase.");
  }
  if (plan.listings.length >= offerLimit) throw new Error("Choose a purchase with room for another listing.");
  return planSchema.parse({ ...plan, listings: [...plan.listings, listing] });
}

export function questionChanges(before: Ad, after: Ad) {
  const changes: string[] = [];
  function delta(label: string, a: string, b: string) {
    if (a !== b) changes.push(label + " changed from " + (a || "unknown") + " to " + (b || "unknown") + ".");
  }
  delta("Ad price", money(before.price), money(after.price));
  delta("Terms", priceTerms(before), priceTerms(after));
  delta("Mileage", before.mileage?.toLocaleString() ?? "", after.mileage?.toLocaleString() ?? "");
  delta("Features", before.features.join(", "), after.features.join(", "));
  delta("Excluded equipment", before.absent_features.join(", "), after.absent_features.join(", "));
  delta("Color", [before.exterior, before.interior].filter(Boolean).join(" / "), [after.exterior, after.interior].filter(Boolean).join(" / "));
  if (before.updated_at !== after.updated_at) changes.push("Listing updated" + (after.updated_at ? " " + dateTimeText(after.updated_at) : "") + ".");
  if (before.url !== after.url) changes.push("The listing link changed.");
  if (before.dealer_zip !== after.dealer_zip || before.distance_miles !== after.distance_miles ||
      before.city !== after.city || before.state !== after.state) changes.push("The reported location changed.");
  if (before.certified !== after.certified) changes.push("Certification changed.");
  if (before.body !== after.body) changes.push("Body style changed.");
  delta("MSRP", money(before.msrp), money(after.msrp));
  return changes.length ? changes : ["The source record changed. Check the new details."];
}
