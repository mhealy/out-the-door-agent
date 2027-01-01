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

export function looksLikeFullVin(reference: string, key: string) {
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

function byDeadline(a: Entry, b: Entry, day: string) {
  const left = writtenDeadline(a.check);
  const right = writtenDeadline(b.check);
  if (left === right) return 0;
  if (!left || !right) return left ? -1 : 1;
  if (left < day && right < day) return right.localeCompare(left);
  if (left < day || right < day) return left < day ? 1 : -1;
  return left.localeCompare(right);
}

// Call with a copy of the displayed entries, never the purchase's own list.
export function orderOffers(visible: Entry[], day: string, sort: string) {
  return visible.sort((a, b) => {
    switch (sort) {
      case "listed": return Number(a.offer.advertised_price ?? Infinity) - Number(b.offer.advertised_price ?? Infinity);
      case "dealer": return a.dealer.localeCompare(b.dealer);
      case "distance": return (a.miles_away ?? Infinity) - (b.miles_away ?? Infinity);
      case "updated": return b.updated.localeCompare(a.updated);
      case "deadline": return byDeadline(a, b, day);
      default: return (a.check.rank ?? Infinity) - (b.check.rank ?? Infinity);
    }
  });
}

export function nextOffers(entries: Entry[], day: string) {
  const available = entries.filter((entry) => !entry.draft && !currentRequest(entry));
  const soon = available.filter(({ check }) => deadline(check, day));
  const unresolved = available.filter(({ check }) => !deadline(check, day) && check.issues.length);
  const priority = { expired: 0, mismatch: 1, incomplete: 2, conditional: 3, listing: 4, ready: 5 };
  unresolved.sort((a, b) => priority[a.check.status] - priority[b.check.status]);
  return [...soon.sort((a, b) => byDeadline(a, b, day)), ...unresolved];
}
