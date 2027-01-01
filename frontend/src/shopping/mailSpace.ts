import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { planSchema, type Plan } from "../garage/model";
import { fileEvidence } from "./fileHint";
import { affectsThread, mailReferences } from "./priceHolds";
import { contactRequest } from "./restrictions";
import { addressSchema, clearedLimit, heldLimit, replyLimit, textLimit, type Held, type IncomingMail, type Shopping } from "./schema";

// These codes only prevent a duplicate or a change of address. They never
// establish sender identity, file a message, or authorize a price or send.
function mark(salt: string, value: unknown) {
  return bytesToHex(sha256(utf8ToBytes(salt + "\n" + JSON.stringify(value))));
}

type Cleared = NonNullable<Shopping["cleared"]>;

function record(salt: string, mail: IncomingMail) {
  const sender = mark(salt, mail.sender.toLowerCase());
  const messageId = mail.messageId ? mark(salt, mail.messageId) : undefined;
  // Err on the side of showing a second copy. Missing IDs cannot join two
  // deliveries at different UIDs, even if the subject and text are identical.
  const position = mail.position;
  const content = mark(salt, [sender, messageId, mail.date, mail.subject, mail.body, mail.alternative,
    mail.replyTo, mail.inReplyTo, mail.ambiguous, mail.htmlWarning, mail.autoReply, mail.attachments,
    mail.byHand, !messageId && position ? [position.validity, position.uid] : null,
    ...(mail.formatting ? ["formatted"] : [])]);
  return { content, sender, messageId };
}

export function clearedMatch(cleared: Cleared | undefined, mail: IncomingMail) {
  if (!cleared) return;
  const { content, messageId } = record(cleared.salt, mail);
  if (cleared.records.some((item) => item.content === content)) return "duplicate";
  if (messageId && cleared.records.some((item) => item.messageId === messageId)) return "conflict";
}

export function clearedSender(cleared: Cleared | undefined, address: string) {
  if (!cleared) return false;
  const sender = mark(cleared.salt, address.toLowerCase());
  return cleared.records.some((item) => item.sender === sender);
}

const couldBeTerms = /[$€£]|\b(?:otd|out[\s-]+the[\s-]+door|vin|stock|quote|quoted|worksheet|deposit|sold|trade[\s-]?in|financing|msrp|rebate|surcharge|addendum)\b|\b(?:\d{1,3},\d{3}|\d{5,6}|(?!19|20)\d{4})\b/i;

function eligible(box: Shopping, { dismissed, reason, message: mail }: Held) {
  if (!dismissed || reason !== "stranger" || mail.decision !== "pending" || mail.byHand ||
    mail.large || mail.ambiguous || mail.htmlWarning || fileEvidence(mail) || mail.inReplyTo ||
    mail.matchedAt || mail.priceChecks?.length || mail.contactPause ||
    !mail.body.trim() || !addressSchema.safeParse(mail.sender).success ||
    mail.sender.toLowerCase() === box.address.toLowerCase() ||
    mail.replyTo && mail.replyTo.toLowerCase() !== mail.sender.toLowerCase()) return false;
  if (mail.messageId && (box.held.some((item) => item.message.id !== mail.id && item.message.messageId === mail.messageId) ||
    box.threads.some((t) => [...t.messages, ...t.outgoing].some((m) => m.messageId === mail.messageId)) ||
    clearedMatch(box.cleared, mail))) return false;
  return !box.threads.some((t) => affectsThread(mail, t)) && !mailReferences(mail).length &&
    !couldBeTerms.test([mail.subject, mail.body, mail.alternative].join("\n")) && !contactRequest(mail);
}

export function clearable(box: Shopping) {
  return box.mode === "manual" || box.mode === "connected" ? box.held.filter((h) => eligible(box, h)) : [];
}

export function clearAside(plan: Plan, ids: string[]) {
  const current = planSchema.parse(plan);
  const box = current.shopping;
  const selected = new Set(ids);
  const items = box && clearable(box).filter(({ message }) => selected.has(message.id));
  if (!box || !items?.length || items.length !== ids.length) {
    throw new Error("Review the selected mail again. Keep all possible dealer messages.");
  }
  const cleared = box.cleared ?? { salt: crypto.randomUUID(), records: [] };
  if (cleared.records.length + items.length > clearedLimit) {
    throw new Error("This purchase can remember 500 cleared messages. Keep the other copies.");
  }
  box.cleared = { salt: cleared.salt, records: [...cleared.records, ...items.map(({ message }) => record(cleared.salt, message))] };
  box.held = box.held.filter(({ message }) => !selected.has(message.id));
  return current;
}

export function textUsed(box: Shopping) {
  let size = 0;
  for (const item of [...box.held.map((h) => h.message), ...box.threads.flatMap((t) => [...t.messages, ...t.outgoing])]) {
    size += item.body.length;
    if ("attachments" in item) size += (item.alternative?.length ?? 0) + (item.fileReview?.text.length ?? 0);
  }
  return size;
}

export function capacityError(box: Shopping, previous: Shopping) {
  const noChange = " This batch wasn’t saved. Your existing mail is unchanged.";
  if (box.threads.some((t) => t.messages.length > replyLimit)) {
    return "One conversation has reached 60 replies." + noChange +
      " Read the rest in your mail app. Keep these prices on hold until you can verify all updates.";
  }
  const reason = box.held.length > heldLimit ? "The inbox can hold 100 held messages." :
    textUsed(box) > textLimit ? "Your inbox can store 2 million characters of mail." : "";
  if (!reason) return "This batch won’t fit in this inbox." + noChange + " Check your original mailbox.";
  const room = (previous.cleared?.records.length ?? 0) < clearedLimit;
  const action = room && clearable(previous).length ? "Choose Make room to review unrelated copies, then try again." :
    room && previous.held.some((item) => !item.dismissed) ? "Choose Review held mail. Keep all possible dealer messages." :
      "Read remaining mail in your mail app. Move only verified unrelated mail out of the Inbox before trying again.";
  return reason + noChange + " " + action;
}
