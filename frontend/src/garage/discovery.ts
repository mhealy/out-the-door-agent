import type { Check } from "./api";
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

export function referenceHint(reference: string) {
  const key = referenceKey(reference);
  return !/^(?:stock|stk)\b/i.test(reference.trim()) && /^[A-Z0-9]{17}$/.test(key) &&
    key.replace(/\D/g, "").length >= 4 ? "VIN · " + key.slice(-6) : key;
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

function search(entries: Entry[], text: string) {
  const tokens = text.trim().split(/\s+/).map(fold).filter(Boolean);
  if (!tokens.length) return entries;
  return entries.filter(({ dealer, vehicle, color, offer }) => {
    const ref = referenceKey(offer.reference);
    const fields = [dealer, vehicle, color, offer.reference, ref].map(fold);
    const vin = referenceHint(offer.reference).startsWith("VIN · ");
    return tokens.every((token) => fields.some((value) => value.includes(token)) ||
      (!!ref && (vin ? token === "vin" : token === "stock" || token === "stk")));
  });
}

export const offerFilters = {
  all: "All offers", comparable: "Comparable", budget: "Within budget", soon: "Ending soon",
  review: "Check details", conditional: "Conditional", listing: "Listings only", waiting: "Awaiting reply", expired: "Expired",
};

export type Filter = keyof typeof offerFilters;

function filtersFor(entry: Entry, day: string): Filter[] {
  const { check } = entry;
  const filters: Filter[] = ["all"];
  if (check.rank !== null) {
    filters.push("comparable");
    if (check.budget_remaining !== null && Number(check.budget_remaining) >= 0) filters.push("budget");
  } else if (check.status === "listing" || check.status === "conditional" || check.status === "expired") {
    filters.push(check.status);
  } else filters.push("review");
  if (deadline(check, day)) filters.push("soon");
  if (currentRequest(entry)) filters.push("waiting");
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

export function findOffers(entries: Entry[], day: string, { text, filter, sort }: View) {
  const counts = Object.fromEntries(Object.keys(offerFilters).map((key) => [key, 0])) as Record<Filter, number>;
  const visible = search(entries, text).filter((item) => {
    const keys = filtersFor(item, day);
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
  return { visible, counts };
}

export function nextOffers(entries: Entry[], day: string) {
  const available = entries.filter((entry) => !entry.draft && !currentRequest(entry));
  const soon = available.filter(({ check }) => deadline(check, day));
  const unresolved = available.filter(({ check }) => !deadline(check, day) && check.issues.length);
  const priority = { expired: 0, mismatch: 1, incomplete: 2, conditional: 3, listing: 4, ready: 5 };
  unresolved.sort((a, b) => priority[a.check.status] - priority[b.check.status]);
  return [...soon.sort((a, b) => byDeadline(a, b, day)), ...unresolved];
}
