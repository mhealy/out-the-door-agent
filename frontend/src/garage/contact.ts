import { archiveOffer } from "./archive";
import {
  cents, draftSchema, messageLimit, sentSchema, updateListing,
  type Draft, type Listing, type Plan, type Sent,
} from "./model";
import { referenceKey } from "./vehicleReference";

// Reminders follow the buyer's calendar. Do arithmetic on date-only strings to
// avoid skipping or duplicating a day at a daylight-saving transition.
export function dayHere(now = new Date()) {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

export function addDays(day: string, days: number) {
  const date = new Date(day + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function draftSnapshot(
  item: Listing, basePrice: string | null, goal: Draft["goal"], body: string,
  target: string | null = null, at = new Date().toISOString(),
): Draft {
  return draftSchema.parse({
    dealer: item.dealer, vehicle: item.vehicle, reference: item.offer.reference,
    at, basis: item.quoteAt ?? item.updated, goal, basePrice, body, target,
  });
}

function matches(item: Listing, message: Draft) {
  // A first request can precede learning the stock number.
  return item.dealer === message.dealer && item.vehicle === message.vehicle &&
    (!message.reference || referenceKey(item.offer.reference) === referenceKey(message.reference));
}

function fresh(item: Listing, draft: Draft, total: string | null) {
  return (item.quoteAt ?? item.updated) === draft.basis && matches(item, draft) &&
    (total === draft.basePrice || (total !== null && draft.basePrice !== null && cents(total) === cents(draft.basePrice)));
}

export function currentDraft(item: Listing, total: string | null) {
  return item.draft && fresh(item, item.draft, total) ? item.draft : undefined;
}

export function currentRequest(item: Listing) {
  const last = item.messages?.[0];
  if (last && !last.outcome && matches(item, last)) return last;
}

export function saveDraft(item: Listing, draft: Draft): Listing {
  if (!fresh(item, draft, draft.basePrice)) throw new Error("This draft refers to an earlier offer.");
  return { ...item, draft: draftSchema.parse(draft) };
}

function replaceLatest(item: Listing, message: Sent): Listing {
  return { ...item, messages: [sentSchema.parse(message), ...item.messages!.slice(1)] };
}

export function logSent(item: Listing, draft: Draft, due: string, sentAt = new Date().toISOString()): Listing {
  if ((item.messages?.length ?? 0) >= messageLimit) throw new Error("Message history is full.");
  if (!fresh(item, draft, draft.basePrice)) throw new Error("This draft refers to an earlier offer.");
  const recorded = sentSchema.parse({ ...draft, id: crypto.randomUUID(), sentAt, due, outcome: null });
  const [first, ...others] = item.messages ?? [];
  const prior = first && !first.outcome
    ? [{ ...first, outcome: { kind: "replaced" as const, at: sentAt, note: "" } }, ...others] : item.messages ?? [];
  return { ...item, draft: undefined, messages: [recorded, ...prior] };
}

export function moveReminder(item: Listing, due: string): Listing {
  const request = currentRequest(item);
  if (!request) throw new Error("No open request for this vehicle.");
  return replaceLatest(item, { ...request, due });
}

export function closeRequest(
  item: Listing, kind: "reply" | "closed", at = new Date().toISOString(), note = "",
): Listing {
  const request = currentRequest(item);
  if (!request) throw new Error("No open request for this vehicle.");
  const closed = replaceLatest(item, { ...request, outcome: { kind, at, note } });
  return kind === "reply" ? { ...closed, quoteAt: undefined } : closed;
}

export type ResponseKind = "confirmed" | "closed" | "withdrawn" | "sold";

export function canConfirm(item: Listing) {
  return !!item.offer.quote && currentRequest(item)?.basis === (item.quoteAt ?? item.updated);
}

// A note is private correspondence. Only the buyer's explicit classification
// can retire a price or move a car. A confirmation cannot renew an expiry,
// accept a proposed counteroffer, or promote an unreviewed quote.
export function recordResponse(plan: Plan, id: string, kind: ResponseKind, note: string, at = new Date().toISOString()) {
  const item = plan.listings.find(({ offer }) => offer.id === id);
  if (!item) throw new Error("Choose a current offer.");
  const message = currentRequest(item);
  if (!message) throw new Error("No open request for this vehicle.");
  if ((kind === "confirmed" || kind === "withdrawn") && !item.offer.quote) throw new Error("No current quote.");
  if (kind === "confirmed" && !canConfirm(item)) throw new Error("This quote changed since the request.");
  const closed = replaceLatest(item, { ...message, outcome: { kind, at, note: note.trim() } });
  const updated = kind === "withdrawn"
    ? updateListing(closed, { ...closed, offer: { ...closed.offer, quote: null } })
    : closed;
  const next = withMessage(plan, updated);
  return kind === "sold" ? archiveOffer(next, id, "sold", at) : next;
}

export function latestReply(item: Listing) {
  const last = item.messages?.[0];
  if (last?.outcome?.kind === "reply" && last.outcome.at === (item.quoteAt ?? item.updated) && matches(item, last)) return last;
}

export function replyResult(item: Listing, total: string | null) {
  const last = latestReply(item);
  if (!last?.basePrice || total === null) return null;
  return {
    priceChange: cents(total) - cents(last.basePrice),
    targetGap: last.target === null ? null : cents(total) - cents(last.target),
  };
}

export function withMessage(plan: Plan, item: Listing): Plan {
  return { ...plan, listings: plan.listings.map((v) => v.offer.id === item.offer.id ? item : v) };
}

const order = { overdue: 0, today: 1, draft: 2, waiting: 3 };
type FollowUp<T> = { item: T; kind: keyof typeof order; due: string };

export function collectFollowUps<T extends Listing>(items: T[], today: string): FollowUp<T>[] {
  return items.flatMap<FollowUp<T>>((item) => {
    const due = currentRequest(item)?.due;
    if (due && due <= today) return [{ item, kind: due < today ? "overdue" : "today", due }];
    if (item.draft) return [{ item, kind: "draft", due: item.draft.at }];
    return due ? [{ item, kind: "waiting", due }] : [];
  }).sort((a, b) => order[a.kind] - order[b.kind] || a.due.localeCompare(b.due));
}
