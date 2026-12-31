import type { Plan } from "./model";
import type { Check } from "./api";
import { garageBlock } from "./outreach";
import { addDays, currentRequest } from "./contact";
import { sameDealer } from "./priceGap";
import { referenceKey } from "./vehicleReference";
import type { Entry } from "./workspace";

const shortDay = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

// The report's date controls quote validity. Local reminder dates are separate.
function writtenDeadline(check: Check) {
  return check.issues.some(({ code }) => code === "deadline") ? null : check.valid_through;
}

export function deadline(check: Check, today: string): string | null {
  const day = writtenDeadline(check);
  if (!day || day < today || day > addDays(today, 3)) return null;
  if (day === today) return "Ends today";
  if (day === addDays(today, 1)) return "Ends tomorrow";
  return "Ends " + shortDay.format(new Date(day + "T12:00:00Z"));
}

function looksLikeFullVin(reference: string, key: string) {
  return !/^(?:stock|stk)\b/i.test(reference.trim()) && /^[A-Z0-9]{17}$/.test(key)
    && key.replace(/\D/g, "").length >= 4;
}

export function referenceHint(reference: string) {
  const key = referenceKey(reference);
  return looksLikeFullVin(reference, key) ? "VIN · " + key.slice(-6) : key;
}

export function offerName(entry: Entry, all: Entry[]) {
  if (!all.some((e) => e.offer.id !== entry.offer.id && sameDealer(e, entry))) return entry.dealer;
  const code = referenceHint(entry.offer.reference);
  const detail = code || [entry.vehicle, entry.color].filter(Boolean).join(" · ");
  return entry.dealer + " · " + detail;
}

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

function byDeadline(a: Entry, b: Entry, day: string) {
  const left = writtenDeadline(a.check);
  const right = writtenDeadline(b.check);
  if (left === right) return 0;
  if (!left || !right) return left ? -1 : 1;
  if (left < day && right < day) return right.localeCompare(left);
  if (left < day || right < day) return left < day ? 1 : -1;
  return left.localeCompare(right);
}

type View = { text: string; filter: string; sort: string };

export function findOffers(entries: Entry[], day: string, { text, filter, sort }: View, plan?: Plan) {
  const counts = Object.fromEntries(Object.keys(offerFilters).map((key) => [key, 0])) as Record<Filter, number>;
  const visible = search(entries, text).filter((item) => {
    const keys = filtersFor(item, day, plan);
    for (const key of keys) counts[key]++;
    return keys.some((key) => key === filter);
  });
  visible.sort((a, b) => {
    switch (sort) {
      case "listed": return Number(a.offer.advertised_price ?? Infinity) - Number(b.offer.advertised_price ?? Infinity);
      case "dealer": return a.dealer.localeCompare(b.dealer);
      case "distance": return (a.miles_away ?? Infinity) - (b.miles_away ?? Infinity);
      case "updated": return b.updated.localeCompare(a.updated);
      case "deadline": return byDeadline(a, b, day);
      default: return (a.check.rank ?? Infinity) - (b.check.rank ?? Infinity);
    }
  });
  return { visible, counts, refinements: referenceOptions(visible, text.trim()) };
}

export function nextOffers(entries: Entry[], day: string) {
  const available = entries.filter((entry) => !entry.draft && !currentRequest(entry));
  const soon = available.filter(({ check }) => deadline(check, day));
  const unresolved = available.filter(({ check }) => !deadline(check, day) && check.issues.length);
  const priority = { expired: 0, mismatch: 1, incomplete: 2, conditional: 3, listing: 4, ready: 5 };
  unresolved.sort((a, b) => priority[a.check.status] - priority[b.check.status]);
  return [...soon.sort((a, b) => byDeadline(a, b, day)), ...unresolved];
}
