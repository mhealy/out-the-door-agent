import { z } from "zod/mini";
import { fileSections, separatePrices } from "./fileSections";
import { missingFile } from "./fileHint";
import { coverText, versionCandidate } from "./versions";

// One simple ASCII mailbox. Keep these boundaries aligned with Letter in FastAPI.
const domain = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?";
const addressPattern = new RegExp("^[a-zA-Z0-9_+'%-]+(?:\\.[a-zA-Z0-9_+'%-]+)*@(?:" + domain + "\\.)+" + domain + "$");
export const addressSchema = z.string().check(
  z.maxLength(254), z.regex(addressPattern), z.refine((address) => address.split("@")[0].length <= 64),
);
export const referenceSchema = z.string().check(z.trim(), z.regex(/^[a-zA-Z0-9][a-zA-Z0-9./_-]{0,39}$/));
export const messageIdSchema = z.string().check(z.maxLength(255), z.regex(/^<[A-Za-z0-9_+%./=-]+@[A-Za-z0-9.-]+>$/));
export const controlText = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/;
const plain = z.string().check(z.minLength(1), z.refine((value) => value.trim().length > 0 && !controlText.test(value)));
export const draftSchema = z.object({
  source: z.nullable(z.uuid()),
  subject: plain.check(z.maxLength(200), z.refine((s) => !s.includes("\n") && !s.includes("\t"))),
  body: plain.check(z.maxLength(6000)),
});
export const mailStatus = z.enum([
  "recorded", "simulated", "submitting", "unknown", "submitted", "refused",
  "verified_sent", "verified_not_sent", "discarded",
]);
const outgoing = z.extend(draftSchema, {
  id: z.uuid(), at: z.iso.datetime(), status: mailStatus,
  messageId: z.optional(messageIdSchema),
});

export const cursorSchema = z.object({
  validity: z.int().check(z.positive()), uid: z.int().check(z.nonnegative()),
});

export const incomingSchema = z.object({
  id: z.uuid(), receivedAt: z.iso.datetime(), date: z.optional(z.iso.datetime()),
  subject: z.string().check(z.maxLength(500)), body: z.string().check(z.maxLength(20_000)),
  sender: z.string().check(z.maxLength(320)), replyTo: z.optional(z.string().check(z.maxLength(320))),
  matchedAt: z.optional(z.iso.datetime()), earlierCheckedAt: z.optional(z.iso.datetime()),
  byHand: z.optional(z.literal(true)), ambiguous: z.optional(z.literal(true)),
  messageId: z.optional(messageIdSchema), inReplyTo: z.optional(messageIdSchema),
  // Only the earlier worksheet supplies amounts. Keep the confirming
  // reply linked to that exact message across reload and restore.
  confirmationOf: z.optional(z.uuid()),
  // An answer below the request or above an unmarked copy is valid
  // only while that exact outgoing record still explains the omission.
  copiedRequest: z.optional(z.uuid()),
  contactPause: z.optional(z.literal(true)),
  versionsCheckedAt: z.optional(z.iso.datetime()),
  alternative: z.optional(z.string().check(z.maxLength(20_000))),
  formatting: z.optional(z.literal(true)),
  htmlWarning: z.optional(z.enum(["struck", "image", "both"])),
  autoReply: z.optional(z.literal(true)),
  attachments: z.int().check(z.gte(0), z.lte(200)),
  fileKey: z.optional(z.string().check(z.length(44))),
  position: z.optional(z.extend(cursorSchema, { uid: z.int().check(z.positive()) })),
  large: z.optional(z.object({ size: z.int().check(z.gt(2_000_000)), headerKey: z.optional(z.string().check(z.length(44))) })),
  incomplete: z.optional(z.object({
    problem: z.enum(["unavailable", "incomplete", "format"]), headerKey: z.optional(z.string().check(z.length(44))),
  })),
  fileReview: z.optional(z.object({
    // Earlier readers could miss annotations or add the search layer twice.
    checkedPages: z.optional(z.literal(true)), recheckingPrice: z.optional(z.literal(true)),
    text: z.string().check(z.maxLength(20_000)), at: z.iso.datetime(),
    lengths: z.optional(z.array(z.int().check(z.gte(0), z.lte(20_000))).check(z.minLength(2), z.maxLength(200))),
  })),
  // Reviews of *other* cars are independent of the source conversation.
  priceChecks: z.optional(z.array(z.object({
    listingId: z.string().check(z.regex(/^[\w-]{1,64}$/)), reviewed: z.boolean(),
  })).check(z.maxLength(50), z.refine((items) => new Set(items.map((item) => item.listingId)).size === items.length))),
  decision: z.enum(["pending", "applied", "ignored", "superseded", "withdrawn"]),
});
export const heldLimit = 100;
export const clearedLimit = 500;
export const replyLimit = 60;
export const textLimit = 2_000_000;
const heldSchema = z.object({
  message: incomingSchema,
  reason: z.enum(["stranger", "redirect", "older", "conflict", "headers", "bounce", "unreadable", "identity"]),
  dismissed: z.optional(z.boolean()),
});
const threadSchema = z.object({
  listingId: z.string().check(z.regex(/^[\w-]{1,64}$/)), recipient: addressSchema,
  dealer: z.string().check(z.minLength(1), z.maxLength(120)), vehicle: z.string().check(z.minLength(1), z.maxLength(120)),
  reference: referenceSchema, closed: z.boolean(), withdrawn: z.optional(z.boolean()),
  optedOut: z.optional(z.boolean()),
  readOnly: z.optional(z.literal(true)),
  garageCount: z.optional(z.int().check(z.gte(1), z.lte(3))),
  // The previous text has no reply ID and is never an active proposal.
  previousDraft: z.optional(z.omit(draftSchema, { source: true })),
  draft: z.optional(draftSchema), skipped: z.optional(z.string().check(z.maxLength(64))),
  messages: z.array(incomingSchema).check(z.maxLength(replyLimit)), outgoing: z.array(outgoing).check(z.maxLength(40)),
});
const marker = z.string().check(z.regex(/^[a-f0-9]{64}$/));
// Only diagnoses from the local allow-list may enter storage. An incomplete
// check also sets "more", which older readers already use to hold prices.
export const checkIssue = z.enum([
  "network", "malformed", "disabled", "owner_required", "address_mismatch", "purchase_mismatch", "pairing_missing",
  "mailbox_changed", "mail_sign_in", "mail_folder", "mail_host", "mail_port", "mail_certificate", "mail_tls", "mail_unavailable",
]);
export const shoppingSchema = z.object({
  mode: z.enum(["manual", "connected", "practice", "copy"]),
  address: addressSchema, zip: z.string().check(z.regex(/^\d{5}$/)),
  phase: z.enum(["active", "paused", "stopped"]),
  checkIssue: z.optional(checkIssue),
  cursor: z.optional(cursorSchema), more: z.optional(z.boolean()), checkedAt: z.optional(z.iso.datetime()),
  threads: z.array(threadSchema).check(z.maxLength(25)), held: z.array(heldSchema).check(z.maxLength(heldLimit)),
  cleared: z.optional(z.object({
    salt: z.uuid(), records: z.array(z.object({
      content: marker, sender: marker, messageId: z.optional(marker),
    })).check(z.minLength(1), z.maxLength(clearedLimit)),
  })),
}).check(z.refine((box) => {
  if (box.checkIssue && (!box.more || (box.mode !== "connected" && box.mode !== "copy"))) return false;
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
      (mail.attachments || mail.fileReview || list[i + 1]?.attachments || list[i + 1]?.fileReview ||
       mail.decision !== "applied" || list[i + 1]?.decision !== "applied" ||
        list[i + 1].id !== mail.confirmationOf || list[i + 1].confirmationOf))) return false;
    if (thread.messages.some((mail) => mail.large || mail.incomplete || mail.ambiguous || (mail.matchedAt
      ? !!mail.byHand || !addressSchema.safeParse(mail.sender).success || box.mode === "practice"
      : mail.sender.toLowerCase() !== thread.recipient.toLowerCase() ||
        mail.replyTo && mail.replyTo.toLowerCase() !== thread.recipient.toLowerCase()))) return false;
  }
  if (box.held.some(({ message: m, reason }) => (m.large || m.incomplete) &&
    (reason !== "unreadable" || !m.position || m.body || m.attachments || m.alternative ||
      m.large && m.incomplete || m.decision !== "pending" || m.incomplete?.problem === "format" && m.incomplete.headerKey))) return false;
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
      if (record.formatting && versionCandidate(record)?.kind !== "formatted") return false;
      if (record.htmlWarning && (record.decision === "applied" || record.versionsCheckedAt || record.fileReview)) return false;
      if (record.versionsCheckedAt && !cover || record.alternative && !record.versionsCheckedAt &&
        (record.fileReview || record.decision === "applied")) return false;
      if (record.fileReview?.checkedPages && record.attachments > 1 && !record.fileReview.lengths) return false;
      if (record.fileReview?.lengths && (!fileSections(record) ||
        record.decision === "applied" && record.fileReview.checkedPages && separatePrices(record))) return false;
      if (record.decision === "applied" && (record.attachments && !record.fileReview || !cover.trim() && !text.trim())) return false;
      if (record.fileReview && (!text && !cover.trim() || controlText.test(text))) return false;
      if (record.fileReview && !record.attachments &&
        (!missingFile(record) || !text.trim() || !record.fileReview.checkedPages || record.fileReview.lengths)) return false;
      if ([record.subject, cover, text].filter(Boolean).join("\n\n").length > 20_000) return false;
    }
  }
  return characters <= textLimit && (box.mode !== "copy" || box.phase === "stopped") &&
    (box.mode !== "practice" || box.address.endsWith(".example"));
}, "Check the mailbox, unique contacts and size of this purchase.")).check(z.overwrite((box) => {
  // Only the current reply can back a live price. Preserve every transcript
  // and historical decision. A stale approval must never become a fallback
  // winner, even if a more recent message is later set aside.
  for (const thread of box.threads) {
    const mail = thread.messages.find((item) => item.decision !== "ignored");
    if (!mail?.fileReview || mail.fileReview.checkedPages || thread.withdrawn ||
        mail.decision !== "pending" && mail.decision !== "applied") continue;
    if (mail.decision === "applied") {
      mail.decision = "pending";
      mail.fileReview.recheckingPrice = true;
    }
    if (thread.draft && !thread.closed && box.phase !== "stopped") {
      const { subject, body } = thread.draft;
      thread.previousDraft = { subject, body };
    }
    delete thread.draft;
    delete thread.skipped;
  }
  return box;
}));

export type Shopping = z.infer<typeof shoppingSchema>;
export type Thread = z.infer<typeof threadSchema>;
export type IncomingMail = z.infer<typeof incomingSchema>;
export type Outgoing = z.infer<typeof outgoing>;
export type Held = z.infer<typeof heldSchema>;
export type Draft = z.infer<typeof draftSchema>;

export { holdPrice, mailReferences, otherConversation, relatedMail, uncheckedMail } from "./priceHolds";
