import { z } from "zod";
import type { Plan } from "../garage/model";
import { fileSections, separatePrices } from "./fileSections";
import { coverText } from "./versions";
import { unverifiedHistory } from "./replyHistory";
import { mentionedReferences, referenceKey } from "../garage/vehicleReference";

// One simple ASCII mailbox. Keep these boundaries aligned with Letter in FastAPI.
const domain = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?";
const addressPattern = new RegExp("^[a-zA-Z0-9_+'%-]+(?:\\.[a-zA-Z0-9_+'%-]+)*@(?:" + domain + "\\.)+" + domain + "$");
export const addressSchema = z.string().max(254).regex(addressPattern)
  .refine((address) => address.split("@")[0].length <= 64);
export const referenceSchema = z.string().trim().regex(/^[a-zA-Z0-9][a-zA-Z0-9./_-]{0,39}$/);
export const messageIdSchema = z.string().max(255).regex(/^<[A-Za-z0-9_+%./=-]+@[A-Za-z0-9.-]+>$/);
export const controlText = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/;
const plain = z.string().min(1).refine((value) => value.trim().length > 0 && !controlText.test(value));
export const draftSchema = z.object({
  source: z.uuid().nullable(),
  subject: plain.max(200).refine((s) => !s.includes("\n") && !s.includes("\t")),
  body: plain.max(6000),
});
export const mailStatus = z.enum([
  "recorded", "simulated", "submitting", "unknown", "submitted", "refused",
  "verified_sent", "verified_not_sent", "discarded",
]);
const outgoing = draftSchema.extend({
  id: z.uuid(), at: z.iso.datetime(), status: mailStatus,
  messageId: messageIdSchema.optional(),
});

export const cursorSchema = z.object({
  validity: z.number().int().positive(), uid: z.number().int().nonnegative(),
});

export const incomingSchema = z.object({
  id: z.uuid(), receivedAt: z.iso.datetime(), date: z.iso.datetime().optional(),
  subject: z.string().max(500), body: z.string().max(20_000),
  sender: z.string().max(320), replyTo: z.string().max(320).optional(),
  matchedAt: z.iso.datetime().optional(), earlierCheckedAt: z.iso.datetime().optional(),
  byHand: z.literal(true).optional(), ambiguous: z.literal(true).optional(),
  messageId: messageIdSchema.optional(), inReplyTo: messageIdSchema.optional(),
  // Only the earlier worksheet supplies amounts. Keep the confirming
  // reply linked to that exact message across reload and restore.
  confirmationOf: z.uuid().optional(),
  versionsCheckedAt: z.iso.datetime().optional(),
  alternative: z.string().max(20_000).optional(),
  htmlWarning: z.enum(["struck", "image", "both"]).optional(),
  autoReply: z.literal(true).optional(),
  attachments: z.number().int().min(0).max(200),
  fileKey: z.string().length(44).optional(),
  position: cursorSchema.extend({ uid: z.number().int().positive() }).optional(),
  large: z.object({ size: z.number().int().gt(2_000_000), headerKey: z.string().length(44).optional() }).optional(),
  fileReview: z.object({
    text: z.string().max(20_000), at: z.iso.datetime(),
    lengths: z.array(z.number().int().min(0).max(20_000)).min(2).max(200).optional(),
  }).optional(),
  decision: z.enum(["pending", "applied", "ignored", "superseded", "withdrawn"]),
});
const heldSchema = z.object({
  message: incomingSchema,
  reason: z.enum(["stranger", "redirect", "older", "conflict", "headers", "bounce", "unreadable", "identity"]),
  dismissed: z.boolean().optional(),
});
const threadSchema = z.object({
  listingId: z.string().regex(/^[\w-]{1,64}$/), recipient: addressSchema,
  dealer: z.string().min(1).max(120), vehicle: z.string().min(1).max(120),
  reference: referenceSchema, closed: z.boolean(), withdrawn: z.boolean().optional(),
  optedOut: z.boolean().optional(),
  // The previous text has no reply ID and is never an active proposal.
  previousDraft: draftSchema.omit({ source: true }).optional(),
  draft: draftSchema.optional(), skipped: z.string().max(64).optional(),
  messages: z.array(incomingSchema).max(60), outgoing: z.array(outgoing).max(40),
});
export const shoppingSchema = z.object({
  mode: z.enum(["manual", "connected", "practice", "copy"]),
  address: addressSchema, zip: z.string().regex(/^\d{5}$/),
  phase: z.enum(["active", "paused", "stopped"]),
  cursor: cursorSchema.optional(), more: z.boolean().optional(), checkedAt: z.iso.datetime().optional(),
  threads: z.array(threadSchema).max(25), held: z.array(heldSchema).max(100),
}).refine((box) => {
  const contacts = new Set([box.address.toLowerCase()]);
  const ids = new Set<string>();
  const keys = new Set<string>();
  let characters = 0;
  for (const thread of box.threads) {
    if (ids.has(thread.listingId) || contacts.has(thread.recipient.toLowerCase())) return false;
    contacts.add(thread.recipient.toLowerCase());
    ids.add(thread.listingId);
    if (thread.previousDraft && (thread.draft || thread.closed || thread.optedOut ||
      thread.withdrawn || box.phase === "stopped" || !thread.messages.length)) return false;
    if (box.mode === "practice" && !thread.recipient.endsWith(".example")) return false;
    if (thread.messages.some((mail, i, list) => mail.confirmationOf &&
      (mail.decision !== "applied" || list[i + 1]?.decision !== "applied" ||
        list[i + 1].id !== mail.confirmationOf || list[i + 1].confirmationOf))) return false;
    if (thread.messages.some((mail) => mail.large || mail.ambiguous || (mail.matchedAt
      ? !!mail.byHand || !addressSchema.safeParse(mail.sender).success || box.mode === "practice"
      : mail.sender.toLowerCase() !== thread.recipient.toLowerCase() ||
        mail.replyTo && mail.replyTo.toLowerCase() !== thread.recipient.toLowerCase()))) return false;
  }
  if (box.held.some(({ message: m, reason }) => m.large &&
    (reason !== "unreadable" || !m.position || m.body || m.attachments))) return false;
  const records = [...box.held.map(({ message }) => message),
    ...box.threads.flatMap((thread) => [...thread.messages, ...thread.outgoing])];
  for (const record of records) {
    if (keys.has(record.id)) return false;
    keys.add(record.id);
    characters += record.body.length;
    if ("attachments" in record) {
      const text = record.fileReview?.text ?? "";
      characters += (record.alternative?.length ?? 0) + text.length;
      const cover = coverText(record);
      if (record.htmlWarning && (record.decision === "applied" || record.versionsCheckedAt || record.fileReview)) return false;
      if (record.versionsCheckedAt && !cover || record.alternative && !record.versionsCheckedAt &&
        (record.fileReview || record.decision === "applied")) return false;
      if (record.fileReview?.lengths && (!fileSections(record) ||
        record.decision === "applied" && separatePrices(record))) return false;
      if (record.decision === "applied" && (record.attachments && !record.fileReview || !cover.trim() && !text.trim())) return false;
      if (record.fileReview && (!record.attachments || !text && !cover.trim() || controlText.test(text))) return false;
      if ([record.subject, cover, text].filter(Boolean).join("\n\n").length > 20_000) return false;
    }
  }
  return characters <= 2_000_000 && (box.mode !== "copy" || box.phase === "stopped") &&
    (box.mode !== "practice" || box.address.endsWith(".example"));
}, "Check the mailbox, unique contacts and size of this purchase.");

export type Shopping = z.infer<typeof shoppingSchema>;
export type Thread = z.infer<typeof threadSchema>;
export type IncomingMail = z.infer<typeof incomingSchema>;
export type Outgoing = z.infer<typeof outgoing>;
export type Held = z.infer<typeof heldSchema>;
export type Draft = z.infer<typeof draftSchema>;

export function uncheckedMail(box: Shopping) {
  return !!box.more || ((box.mode === "connected" || box.mode === "copy") && !box.cursor);
}

// A stock number is grounds to pause for review, never permission to file
// or send. Cache one scan per immutable message, not per saved vehicle.
const references = new WeakMap<IncomingMail, string[]>();

export function mailReferences(message: IncomingMail) {
  const cached = references.get(message);
  if (cached) return cached;
  const refs = mentionedReferences([message.subject, message.body, message.alternative, message.fileReview?.text].join("\n"));
  references.set(message, refs);
  return refs;
}

export function relatedMail(message: IncomingMail, thread: Thread) {
  const address = thread.recipient.toLowerCase();
  return message.sender.toLowerCase() === address || message.replyTo?.toLowerCase() === address ||
    !!message.inReplyTo && thread.outgoing.some((sent) => sent.messageId === message.inReplyTo) ||
    mailReferences(message).includes(thread.reference);
}

// A known address identifies a conversation, not every stock named in it.
// Keep the message with its sender. Another price is held only for a
// different, explicitly labeled reference while that reply is outstanding.
export function mentionsOtherCar(source: Thread, other: Thread) {
  return source.reference !== other.reference && pendingReference(source, other.reference);
}

export function pendingReference(thread: Thread, reference: string) {
  return !!reference && thread.messages.some((mail) =>
    mail.decision === "pending" && mailReferences(mail).includes(reference));
}

export function otherConversation(box: Shopping, thread: Thread) {
  return box.threads.find((source) => mentionsOtherCar(source, thread));
}

export function holdPrice(plan: Plan, id: string) {
  const box = plan.shopping;
  if (!box) return false;
  const thread = box.threads.find((item) => item.listingId === id);
  // The garage can hold written quotes before any contact is entered.
  // Never turn a matching stock number into an address or a filed reply.
  if (!thread) {
    const car = plan.listings.find((item) => item.offer.id === id) ??
      plan.archive?.find((item) => item.listing.offer.id === id)?.listing;
    if (!car?.offer.quote) return false;
    const reference = referenceKey(car.offer.reference);
    return uncheckedMail(box) || box.threads.some((source) => pendingReference(source, reference)) ||
      box.held.some(({ message, dismissed, reason }) => !dismissed &&
        (reason === "unreadable" || mailReferences(message).includes(reference)));
  }
  const active = thread.messages.find((item) => item.decision !== "ignored");
  return uncheckedMail(box) || !!thread.withdrawn || thread.messages.some((item) => item.decision === "pending") ||
    active?.decision === "applied" && unverifiedHistory(active, thread, box.address) ||
    !!otherConversation(box, thread) ||
    box.held.some(({ message, dismissed, reason }) => !dismissed && (reason === "unreadable" || relatedMail(message, thread)));
}
