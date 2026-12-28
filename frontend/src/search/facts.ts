import { cents } from "../garage/model";
import { money } from "../garage/ui";
import type { Ad, Candidate, Filters } from "./api";
import { vehicle } from "./listings";

export const availability = {
  sold: "Reported sold", removed: "Listing removed", in_transit: "In transit",
  listed: "Listed · confirm availability", unknown: "Availability unknown",
};
export const groupText = { match: "Matches", check: "Needs proof", outside: "Ruled out" };

export function distance(ad: Ad, radius: number) {
  const miles = ad.distance_miles;
  if (miles === null) return "Distance unknown";
  if (ad.distance_basis === "sample") return miles + " mi";
  if (miles === 0 && ad.distance_basis === "zip") return "Same ZIP area";
  if (miles < 0.1) return "<0.1 mi";
  const rounded = miles.toFixed(1);
  if (Number(rounded) === radius && miles !== radius) {
    return (miles > radius ? "Just over " : "Just under ") + radius + " mi";
  }
  return "≈ " + rounded + " mi";
}

export function identity(ad: Ad) {
  return [ad.certified ? "Certified pre-owned" : ad.condition === "used" ? "Used" : ad.condition === "new" ? "New" : "Condition unknown",
    ad.mileage === null ? "Mileage unknown" : ad.mileage.toLocaleString("en-US") + " mi", ad.exterior].filter(Boolean).join(" · ");
}

export function moneyGap(limit: string, amount: string, strict: boolean) {
  const diff = cents(limit) - cents(amount);
  if (!diff) return strict ? "at your strict limit" : "at your limit";
  return money(Math.abs(diff) / 100) + (diff < 0 ? " over your limit" : " below your limit");
}

export function adLabel(ad: Ad) {
  return [ad.dealer, ad.stock ?? ad.vin].filter(Boolean).join(" ") || vehicle(ad);
}

export function budgetPosition(filters: Filters, row: Candidate) {
  const { price_limit: limit, under_price: strict } = filters;
  if (!limit) return null;
  const final = filters.price_basis === "otd";
  const amount = final ? row.example_total : row.ad.price;
  if (!amount) return { label: final ? "Need written total" : "Need ad price", over: false };
  const gap = cents(limit) - cents(amount);
  const over = gap < 0 || (strict && gap === 0);
  if (!over && !final && row.ad.price_terms !== "unconditional") return { label: "Check price terms", over };
  return { label: moneyGap(limit, amount, strict), over };
}

// This is budget headroom, never a prediction of actual taxes or of the dealer's total.
export function feeRoom(filters: Filters, ad: Ad) {
  if (!filters.price_limit || filters.price_basis !== "otd" || !ad.price || ad.price_terms !== "unconditional") return null;
  const room = cents(filters.price_limit) - cents(ad.price);
  if (room <= 0) return "Ad is " + moneyGap(filters.price_limit, ad.price, filters.under_price) + " before taxes and fees.";
  return "If this price holds, " + (filters.under_price ? "less than " : "") + money(room / 100) + " is left for taxes and fees.";
}
