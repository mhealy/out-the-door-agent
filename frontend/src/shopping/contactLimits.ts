import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import type { Plan } from "../garage/model";
import { pendingRestriction, submitted } from "./replyHistory";
import type { Thread } from "./schema";

// Compare like the mailbox, without preserving the address or a reusable
// directory. Someone who knows a likely address can still test a guess.
function marker(salt: string, address: string) {
  return bytesToHex(sha256(utf8ToBytes(salt + "\n" + address.trim().toLowerCase())));
}

export function openSubmission(thread: Thread) {
  return thread.outgoing.find((item) => item.status === "submitting" || item.status === "unknown");
}

export function contactLimit(plan: Plan, address: string) {
  const limits = plan.contactLimits;
  if (!limits) return;
  const key = marker(limits.salt, address);
  if (limits.stopped.includes(key)) return "stopped";
  if (limits.limited.includes(key) || limits.stopped.length + limits.limited.length >= 500) return "limited";
}

export function removedLimit(plan: Plan, thread: Thread) {
  if (thread.closed || thread.optedOut || thread.withdrawn) return "stopped";
  if (thread.readOnly || thread.garageCount || openSubmission(thread) || submitted(thread).length ||
    pendingRestriction(plan, thread)) return "limited";
}

// Keep only addresses with an actual restriction. Never evict an earlier
// restriction to make room. At capacity all newly added contacts are read-only.
export function keepContactLimits(plan: Plan, removed: Thread[]) {
  const previous = plan.contactLimits;
  if (!removed.some((thread) => removedLimit(plan, thread))) return previous;
  const salt = previous?.salt ?? crypto.randomUUID();
  const stopped = new Set(previous?.stopped);
  const limited = new Set(previous?.limited);
  for (const thread of removed) {
    const restriction = removedLimit(plan, thread);
    if (!restriction) continue;
    const key = marker(salt, thread.recipient);
    if (stopped.has(key) || (!limited.has(key) && stopped.size + limited.size >= 500)) continue;
    if (restriction === "stopped") {
      limited.delete(key);
      stopped.add(key);
    } else limited.add(key);
  }
  return { salt, stopped: [...stopped], limited: [...limited] };
}

export const markerPrivacy = "A private code in this purchase and its backups can match a guessed email address. Keep backups private.";

export function removalNotice(plan: Plan, id: string) {
  const thread = plan.shopping?.threads.find((t) => t.listingId === id);
  if (!thread) return;
  if (plan.shopping?.mode === "connected" && openSubmission(thread)) {
    return "Check the pending submission in Shopping inbox before deleting this offer.";
  }
  const limit = removedLimit(plan, thread);
  if (!limit) return;
  return (limit === "stopped" ? "Contact stays stopped for this address. " :
    "Adding this address again will allow review only. Archive instead to keep its history. ") + markerPrivacy;
}
