import { draftSnapshot } from "../garage/contact";
import { listingQuestions } from "../garage/listingQuestions";
import { amountSchema, blankListing, cents, exampleId, listingSchema, offerLimit, planSchema, type Plan } from "../garage/model";
import { money } from "../garage/ui";
import { referenceKey } from "../garage/vehicleReference";
import { vinPattern, type Ad } from "./api";
import { duplicates } from "./listings";

export type ManualFields = {
  url: string; dealer: string; vehicle: string; reference: string;
  price: string; terms: Ad["price_terms"]; note: string;
};
export const emptyFields: ManualFields = {
  url: "", dealer: "", vehicle: "", reference: "", price: "", terms: "unknown", note: "",
};

// Parse text on the device. No metadata, photo or web requests, even while typing.
export function listingLink(value: string) {
  const text = value.trim();
  if (!text) return "";
  const url = URL.canParse(text) ? new URL(text) : null;
  if (!url || !/^https:\/\//i.test(text) || /[\s\\]/.test(text) || url.username || url.password ||
    url.href.length > 2048) throw new Error("Enter a full HTTPS listing link without credentials, or leave it empty.");
  return url.href;
}

export function personalReview(fields: ManualFields) {
  const url = listingLink(fields.url);
  const dealer = fields.dealer.trim();
  const vehicle = fields.vehicle.trim();
  if (!dealer || !vehicle) throw new Error("Enter the dealer name and vehicle.");
  const reference = fields.reference.trim();
  const price = fields.price.trim() || null;
  const note = fields.note.trim();
  const unconditional = fields.terms === "unconditional";
  if (unconditional && note) throw new Error("Review the conditions or clear the qualification before marking this price unconditional.");
  if (price !== null && (!amountSchema.safeParse(price).success || cents(price) <= 0)) throw new Error("Enter a positive advertised price, or leave it empty.");
  const first = blankListing();
  const terms = fields.terms === "conditional" ? "Conditions apply" : "Eligibility unknown";
  const notes = !unconditional && (price || note || fields.terms === "conditional") ?
    [price && (money(price) + " advertised"), terms, note].filter(Boolean).join(" · ") : "";
  const listing = listingSchema.parse({
    ...first, url, dealer, vehicle, notes,
    offer: { ...first.offer, reference, advertised_price: unconditional ? price : null },
  });
  const id = referenceKey(reference);
  const vin = !/^(stock|stk|unit)\b/i.test(reference) && vinPattern.test(id) ? id : null;
  const identity = { listing_id: "", dealer_id: null, dealer, price, url, vin, stock: vin ? null : id || null };
  const draft = [
    "Hello " + dealer + ",",
    "Is the " + vehicle + (reference ? " (" + reference + ")" : "") + " still available at your location?",
    ...listingQuestions, "How long is the offer valid?", "Thank you!",
  ].join("\n\n");
  return { listing, draft, identity };
}
export type PersonalReview = ReturnType<typeof personalReview>;

export function filePersonal(plan: Plan, review: PersonalReview, draft: string | null) {
  if (plan.id === exampleId) throw new Error("Choose a personal purchase.");
  if (plan.listings.length >= offerLimit) throw new Error("Choose a purchase with room for another listing.");
  if (duplicates(plan, review.identity).some((d) => d.kind !== "shared")) {
    throw new Error("Check the existing listing before adding this vehicle.");
  }
  const item = review.listing;
  const next = draft === null ? item : { ...item, draft: draftSnapshot(item, null, "clarify", draft) };
  return planSchema.parse({ ...plan, listings: [...plan.listings, next] });
}
