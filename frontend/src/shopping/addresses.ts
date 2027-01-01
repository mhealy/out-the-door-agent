import type { Plan } from "../garage/model";
import { clearedSender } from "./mailSpace";
import { contactLimit } from "./contactLimits";
import type { MailStatus } from "./connector";
import { affectsThread } from "./priceHolds";
import { addressSchema, type Thread } from "./schema";
import { changeBox, changeThread, getThread, mailbox, matchingCar, sameAddress } from "./workflow";

function unused(thread: Thread) {
  return !thread.readOnly && !thread.garageCount && !thread.withdrawn && !thread.closed && !thread.optedOut &&
    !thread.messages.length && !thread.outgoing.length;
}

export function canCorrectEmail(plan: Plan, id?: string) {
  const box = mailbox(plan);
  if (box.phase !== "active" || box.more || (box.mode !== "manual" && box.mode !== "connected")) return false;
  if (id === undefined) {
    return box.mode === "manual" && !box.cursor && !box.held.length && !box.cleared && box.threads.every(unused);
  }
  const thread = getThread(plan, id);
  return unused(thread) && !!matchingCar(plan, thread) &&
    !clearedSender(box.cleared, thread.recipient) && !box.held.some(({ message }) => affectsThread(message, thread));
}

export async function correctEmail(plan: Plan, input: string, id?: string, status?: () => Promise<MailStatus>) {
  if (!canCorrectEmail(plan, id)) throw new Error("This address is in use. Keep its original conversation.");
  const box = mailbox(plan);
  const next = input.trim();
  if (!addressSchema.safeParse(next).success) throw new Error("Enter a single email address.");
  const old = id === undefined ? box.address : getThread(plan, id).recipient;
  if (next === old) throw new Error("Enter the corrected address.");
  if (id !== undefined && sameAddress(next, box.address) ||
    box.threads.some((t) => t.listingId !== id && sameAddress(next, t.recipient))) {
    throw new Error("This address already belongs to someone in the purchase.");
  }
  if (contactLimit(plan, next)) throw new Error("This address has an earlier contact restriction in this purchase.");
  if (id === undefined) return changeBox(plan, { address: next });
  if (clearedSender(box.cleared, next) || box.held.some(({ message }) =>
    sameAddress(next, message.sender) || !!message.replyTo && sameAddress(next, message.replyTo))) {
    throw new Error("This address appears in held mail. Check the original sender and keep the saved contact.");
  }
  if (box.mode === "connected") {
    // Cancelled previews can leave a contact pinned without a receipt.
    // An older server may not report this. Never assume it is safe to edit.
    const current = await status?.();
    if (!current?.pinned || current.address !== box.address || current.phase !== "active") {
      throw new Error("Couldn’t confirm this address is unused. Check your mailbox connection and outreach status.");
    }
    if (current.pinned.includes(id) || current.closed.includes(id) ||
      current.receipts.some((receipt) => receipt.listing_id === id)) {
      throw new Error("The server has locked this contact. A send preview or a stop makes the address permanent.");
    }
  }
  return changeThread(plan, id, { recipient: next });
}
