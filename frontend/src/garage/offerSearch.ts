import { currentRequest } from "./contact";
import { deadline, looksLikeFullVin, orderOffers } from "./discovery";
import type { Plan } from "./model";
import { garageBlock } from "./outreach";
import { referenceKey } from "./vehicleReference";
import type { Entry } from "./workspace";

// Searching is intentionally more forgiving than vehicle identity matching.
const fold = (value: string) => value.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "")
  .replace(/[^\p{L}\p{N}]/gu, "");

type ReferenceScope = "stock" | "VIN";
type SearchTerm = { value: string; scope?: ReferenceScope };

function searchTerms(text: string): SearchTerm[] {
  const words = text.trim().replace(/\b(vin|stock|stk)(?=[#:])/gi, "$1 ")
    .split(/\s+/).map(fold).filter(Boolean);
  const terms: SearchTerm[] = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (!["stock", "stk", "vin"].includes(word)) {
      terms.push({ value: word });
      continue;
    }
    const scope = word === "vin" ? "VIN" : "stock";
    if (words[i + 1] === "ending") {
      i++;
      if (words[i + 1] === "in") i++;
    } else if (["number", "no"].includes(words[i + 1])) i++;
    // Keep a separated prefix and digits together ("stock HH 202").
    // A later word like "Civic" must still be free to match the vehicle.
    let value = words[++i] ?? "";
    const next = words[i + 1] ?? "";
    const splitStock = scope === "stock" && /^[a-z]+$/.test(value) && /^\d+$/.test(next);
    const splitVin = scope === "VIN" && value.length + next.length === 17 && /\d/.test(next);
    if (splitStock || splitVin) value += words[++i];
    terms.push({ value, scope });
  }
  return terms;
}

function search(entries: Entry[], text: string) {
  const terms = searchTerms(text);
  if (!terms.length) return entries;
  return entries.filter(({ dealer, vehicle, color, offer, inventory }) => {
    const code = referenceKey(offer.reference);
    // An explicitly labeled VIN ending can help find a record. It never
    // becomes a full VIN for display, quote matching or comparison.
    const vin = /^\s*vin\b/i.test(offer.reference) || looksLikeFullVin(offer.reference, code);
    const kind = vin ? "VIN" : "stock";
    const ref = fold(vin ? code.replace(/^ending\b(?:\s+in\b)?/i, "") : code);
    const stock = fold(inventory?.stock ?? "");
    const fields = [dealer, vehicle, color, offer.reference].map(fold);
    return terms.every(({ scope, value }) => {
      if (scope !== "VIN" && stock && stock.includes(value)) return true;
      if (scope) return kind === scope && !!ref && ref.includes(value);
      if (/^gr[ae]y$/.test(value) && /\bgr[ae]y\b/i.test(color)) return true;
      return ref.includes(value) || fields.some((field) => field.includes(value));
    });
  });
}

function referenceOptions(visible: Entry[], digits: string): ReferenceScope[] {
  if (visible.length < 2 || !/^\d{2,17}$/.test(digits)) return [];
  const scopes: ReferenceScope[] = ["stock", "VIN"];
  return scopes.filter((scope) => {
    const found = search(visible, scope + " " + digits);
    return found.length > 0 && found.length < visible.length;
  });
}

export const offerFilters = {
  all: "All offers", comparable: "Comparable", budget: "Within budget", soon: "Ending soon",
  review: "Check details", conditional: "Conditional", listing: "Listings only", waiting: "Awaiting reply", expired: "Expired",
};

export type Filter = keyof typeof offerFilters;

function filtersFor(entry: Entry, day: string, plan?: Plan): Filter[] {
  const { check } = entry;
  const filters: Filter[] = ["all"];
  if (check.rank !== null) {
    filters.push("comparable");
    if (check.budget_remaining !== null && Number(check.budget_remaining) >= 0) filters.push("budget");
  } else if (check.status === "listing" || check.status === "conditional" || check.status === "expired") {
    filters.push(check.status);
  } else filters.push("review");
  if (deadline(check, day)) filters.push("soon");
  const contact = plan && garageBlock(plan, entry);
  if (contact ? contact === "Waiting for reply" : currentRequest(entry)) filters.push("waiting");
  return filters;
}

type View = { text: string; filter: string; sort: string };

export function findOffers(entries: Entry[], day: string, { text, filter, sort }: View, plan?: Plan) {
  const counts = Object.fromEntries(Object.keys(offerFilters).map((key) => [key, 0])) as Record<Filter, number>;
  const visible = search(entries, text).filter((item) => {
    const keys = filtersFor(item, day, plan);
    for (const key of keys) counts[key]++;
    return keys.some((key) => key === filter);
  });
  orderOffers(visible, day, sort);
  return { visible, counts, refinements: referenceOptions(visible, text.trim()) };
}
