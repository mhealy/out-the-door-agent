import { cents } from "../garage/model";
import type { Ad, Candidate } from "./api";

export const orders = {
  best: "Best fit",
  nearest: "Closest first",
  price: "Lowest ad",
  mileage: "Fewest miles",
  recent: "Last updated",
} as const;
export type Sort = keyof typeof orders;
const priority = { match: 0, check: 1, outside: 2 };

function value(ad: Ad, sort: Exclude<Sort, "best">, observed: number) {
  switch (sort) {
    case "price": return ad.price ? cents(ad.price) : Infinity;
    case "mileage": return ad.mileage ?? Infinity;
    case "nearest": return ad.distance_miles ?? Infinity;
    case "recent": return ad.updated_at && Date.parse(ad.updated_at) <= observed ? -Date.parse(ad.updated_at) : Infinity;
  }
}

function conditional(ad: Ad) {
  return ad.price !== null && ad.price_terms === "unconditional" ? 0 : 1;
}

// Only reorder the cards we already have. Keep the server's ranking as the tiebreaker.
export function sortShown(rows: Candidate[], sort: Sort, at?: string): Candidate[] {
  if (sort === "best") return rows;
  const observed = at ? Date.parse(at) : Infinity;
  return [...rows].sort((a, b) =>
    priority[a.group] - priority[b.group] ||
    (sort === "price" && conditional(a.ad) - conditional(b.ad)) ||
    value(a.ad, sort, observed) - value(b.ad, sort, observed)
  );
}
