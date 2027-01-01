import { useEffect, useMemo, useState } from "react";
import { z } from "zod/mini";
import { portable } from "./edition";
import type { Incoming } from "./incoming";
import type { Plan } from "./model";
import { reviewState } from "./pendingReplies";
import { pendingReply } from "./replyIdentity";
import { holdPrice } from "../shopping/schema";

const key = "otd:interrupted-inbox";
const identifiers = z.array(z.tuple([z.uuid(), z.string().check(z.regex(/^[\w-]{1,64}$/))]));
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
    const pending = pendingReply(items);
    for (const p of plans) {
      for (const row of p.listings) {
        const { offer, checkLatest } = row;
        if (!checkLatest && (pending(row) ||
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
  const shopping = plan ? plan.listings.filter((item) => holdPrice(plan, item.offer.id)).map((v) => v.offer.id) : [];
  return { ...state, affected: [...new Set([...shopping, ...state.waiting, ...state.missing])], release };
}
