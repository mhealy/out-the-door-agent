import { pendingRestriction, submitted } from "../shopping/replyHistory";
import type { Thread } from "../shopping/schema";
import type { Listing, Plan } from "./model";

// A garage entry records a buyer action. Never turn it into a mail receipt
// or assume it supplies a verified recipient or reply ID.
export function usedMessages(thread: Thread) {
  return (thread.garageCount ?? 0) + submitted(thread).length;
}

export function waitingInGarage(item: Listing | undefined, thread: Thread) {
  if (!item || !thread.garageCount || thread.messages.some((m) => m.decision !== "ignored")) return false;
  const last = item.messages?.[0];
  return !last || !last.outcome;
}

// Only the inbox knows the recipient, the latest reply and the approval
// state. Never offer a second, independent draft around those checks.
export function garageBlock(plan: Plan, item: Listing) {
  const box = plan.shopping;
  const thread = box?.threads.find((t) => t.listingId === item.offer.id);
  if (thread?.closed || thread?.optedOut || thread?.withdrawn) return "Contact stopped";
  const phase = box?.phase ?? plan.outreach;
  if (phase === "stopped") return "Outreach ended";
  if (phase === "paused") return "Outreach paused";
  if (thread && pendingRestriction(plan, thread)) return "Contact paused";
  if (thread?.readOnly || item.noOutreach) return "Review only";
  if (!thread) {
    // Without a recipient we cannot rule out a repeat contact. The inbox
    // can check a buyer-supplied address against earlier restrictions.
    if (plan.contactLimits || box?.threads.some((t) => t.closed || t.readOnly || t.outgoing.length || t.garageCount || pendingRestriction(plan, t))) {
      return "Check address in inbox";
    }
    return;
  }
  if (thread.outgoing.some((m) => m.status === "unknown" || m.status === "submitting")) return "Check submission";
  if (thread.messages.some((m) => m.decision === "pending")) return "Review reply";
  const last = thread.messages.find((m) => m.decision !== "ignored");
  if (waitingInGarage(item, thread) || submitted(thread).some((m) => m.source === (last?.id ?? null))) {
    return "Waiting for reply";
  }
  if (usedMessages(thread) >= 3) return "Message limit reached";
  if (thread.draft) return "Draft in inbox";
  if (thread.skipped) return "Draft set aside";
  if (thread.outgoing.length || thread.garageCount) return "Review in inbox";
}
