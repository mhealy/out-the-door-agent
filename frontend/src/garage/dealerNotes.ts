import { archiveOffer } from "./moveOffer";
import { currentRequest, withMessage } from "./contact";
import {
  dealerReplySchema, exampleId, hasQuotePrice, noteLimit, replyLimit, updateListing,
  type Listing, type Plan, type RecordedReply,
} from "./model";

function active(plan: Plan, offerId: string) {
  const row = plan.listings.find(({ offer }) => offer.id === offerId);
  if (!row || plan.id === exampleId) throw new Error("Choose an active offer in your garage.");
  return row;
}

export function replyWarning(entry: Listing, kind: RecordedReply["kind"], text: string) {
  const note = text.trim();
  const records = entry.replies ?? [];
  if (kind === "withdrawn" && entry.history.length >= 20) {
    return "The quote history is full. Keep a backup and review earlier versions first.";
  }
  if (note.length > noteLimit) return "Shorten your private note to 2,000 characters.";
  if (kind === "note" && records.some((reply) => reply.note === note)) {
    return "This note is already saved on this offer. Include a date or context for a new update.";
  }
  if (records.length >= replyLimit) return "This offer has 20 replies. Remove an earlier note before saving.";
}

// Notes belong to the vehicle, independent of the outbound message log.
// Keep the existing quote timestamp so drafts, order checks and reminders
// do not become stale just because a buyer recorded a phone call.
export function recordDealerReply(
  plan: Plan, offerId: string, kind: RecordedReply["kind"], text: string, at = new Date().toISOString(),
): Plan {
  const entry = active(plan, offerId);
  if (kind !== "note" && currentRequest(entry)) {
    throw new Error("Review the current follow-up before changing this offer.");
  }
  const quote = entry.offer.quote;
  if (kind === "confirmed" && !quote?.claimed_otd || kind === "withdrawn" && !hasQuotePrice(quote)) {
    throw new Error("This offer has no current written price.");
  }
  const note = text.trim();
  if (kind === "note" && !note) throw new Error("Add a private note before saving.");
  const warning = replyWarning(entry, kind, text);
  if (warning) throw new Error(warning);
  const reply = dealerReplySchema.parse({
    id: crypto.randomUUID(), at, kind, note,
    dealer: entry.dealer, vehicle: entry.vehicle, reference: entry.offer.reference,
  });
  const saved = { ...entry, replies: [reply, ...(entry.replies ?? [])] };
  const updated = kind === "withdrawn"
    ? updateListing(saved, { ...saved, offer: { ...saved.offer, quote: null } }) : saved;
  const next = withMessage(plan, updated);
  return kind === "sold" ? archiveOffer(next, offerId, "sold", at) : next;
}

export function removeDealerReply(plan: Plan, offerId: string, replyId: string): Plan {
  const entry = active(plan, offerId);
  const replies = entry.replies?.filter((reply) => reply.id !== replyId);
  if (!replies || replies.length === entry.replies?.length) throw new Error("This reply is no longer on the offer.");
  return withMessage(plan, { ...entry, replies: replies.length ? replies : undefined });
}
