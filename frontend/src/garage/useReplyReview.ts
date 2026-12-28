import { useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { portable } from "./edition";
import type { Incoming } from "./incoming";
import { pendingVehicles } from "./inboxMatch";
import type { Plan } from "./model";
import { reviewState } from "./pendingReplies";
import { referenceKey } from "./vehicleReference";

const key = "otd:interrupted-inbox";
const identifiers = z.array(z.tuple([z.uuid(), z.string().regex(/^[\w-]{1,64}$/)]));
type RecordIds = z.infer<typeof identifiers>;

// For replies received after a save, a reload can interrupt the review.
// This tab remembers only the affected local record IDs. The portable
// edition never writes to browser storage, even when served over HTTP.
function interrupted(): RecordIds {
  if (portable) return [];
  try { return identifiers.parse(JSON.parse(sessionStorage.getItem(key) ?? "[]")); }
  catch { return []; }
}

export function useReplyReview(plans: Plan[] | undefined, plan: Plan | undefined, items: Incoming[]) {
  const [lost, setLost] = useState(interrupted);
  useEffect(() => {
    if (portable || !plans) return;
    const records: RecordIds = [];
    const refs = pendingVehicles(items, plans.flatMap((p) => p.listings.map((row) => row.offer.reference)));
    for (const p of plans) {
      for (const { offer, checkLatest } of p.listings) {
        if (!checkLatest && (refs.includes(referenceKey(offer.reference)) ||
            lost.some(([pid, oid]) => p.id === pid && offer.id === oid))) records.push([p.id, offer.id]);
      }
    }
    try {
      if (records.length) sessionStorage.setItem(key, JSON.stringify(records));
      else sessionStorage.removeItem(key);
    } catch { /* Storage may be disabled. Keep in-tab checks and the exit warning. */ }
  }, [items, lost, plans]);

  const state = useMemo(() => plan ?
    reviewState(plan, items, lost.flatMap(([pid, oid]) => pid === plan.id ? [oid] : [])) :
    { waiting: [], missing: [], messages: items.length }, [plan, items, lost]);
  const release = (planId: string, offerId: string) => setLost((previous) =>
    previous.filter(([pid, oid]) => pid !== planId || oid !== offerId));
  return { ...state, affected: [...state.waiting, ...state.missing], release };
}
