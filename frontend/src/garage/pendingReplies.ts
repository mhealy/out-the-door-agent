import { pendingVehicles } from "./inboxMatch";
import type { Incoming } from "./incoming";
import { exampleId, type Listing, type Plan } from "./model";
import { referenceKey } from "./vehicleReference";

// Unconfirmed mentions never change a price or confirm a vehicle. They
// affect the next suggested action while we show saved figures as such.
export function reviewState(plan: Plan, items: Incoming[], interrupted: string[] = []) {
  const waiting: string[] = [], missing: string[] = [];
  if (plan.id !== exampleId) {
    const refs = pendingVehicles(items, plan.listings.map(({ offer }) => offer.reference));
    for (const { offer, checkLatest } of plan.listings) {
      if (refs.includes(referenceKey(offer.reference))) waiting.push(offer.id);
      else if (checkLatest || interrupted.includes(offer.id)) missing.push(offer.id);
    }
  }
  return { waiting, missing, messages: items.length };
}

function withoutReminder({ checkLatest: _drop, ...item }: Listing) {
  return item;
}

export function clearReminder(plan: Plan, id: string) {
  return { ...plan, listings: plan.listings.map((row) => row.offer.id === id ? withoutReminder(row) : row) };
}

// The buyer has saved an inbox item. Save only a flag for another message
// that might supersede it. Clearing a flag requires a save for that specific
// listing, even if two dealers use the same stock number.
export function savedFromInbox(plan: Plan, previous: Plan | undefined, items: Incoming[], processed: string): Plan {
  const { waiting } = reviewState(plan, items.filter((item) => item.id !== processed));
  const consumed = reviewState(plan, items.filter((item) => item.id === processed)).waiting;
  const listings = plan.listings.map((row) => {
    const id = row.offer.id;
    if (waiting.includes(id)) return { ...row, checkLatest: true as const };
    const prior = previous?.listings.find((item) => item.offer.id === id);
    const saved = prior && (prior.updated !== row.updated || prior.history.length !== row.history.length);
    return consumed.includes(id) && saved ? withoutReminder(row) : row;
  });
  return { ...plan, listings };
}
