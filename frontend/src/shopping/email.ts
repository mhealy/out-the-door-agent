import { mentionsFile } from "./fileHint";
import PostalMime, { addressParser } from "postal-mime";
import { draftEmail, pastedReply } from "../garage/incoming";
import { decodeMail } from "../garage/mailReader";
import { fileKey, stageFiles, type FileBatch } from "./documents";
import {
  addressSchema, controlText, draftSchema, incomingSchema, messageIdSchema, type Draft, type IncomingMail,
} from "./schema";

// Check joiners in context without changing the displayed emoji. A joiner
// between digits or letters is still a hidden character.
const emojiJoin = /(\p{Extended_Pictographic}\ufe0f?\p{Emoji_Modifier}?)\u200d(?=\p{Extended_Pictographic})/gu;

function safeText(input: string) {
  // Some phones prefix each quoted block with a byte order mark. Never
  // remove one inside a value, where it could splice two amounts together.
  const value = input.replace(/^([> \t]*)\ufeff+/gm, "$1");
  if (controlText.test(value.replace(emojiJoin, "$1")) || /[\uFFFD\uD800-\uDFFF]/u.test(value)) {
    throw new Error("Check the original email. It contains unreadable or hidden characters.");
  }
  return value;
}

// If MIME parsing or the text checks fail, find only the short identifying
// headers. Never render a body fragment, follow links or infer a recipient.
export async function unreadableHint(data: ArrayBuffer) {
  const head = new Uint8Array(data, 0, Math.min(data.byteLength, 8192));
  const separator = /\r?\n\r?\n/.exec(String.fromCharCode(...head));
  if (!separator) return;
  try {
    const mail = await PostalMime.parse(data.slice(0, separator.index + separator[0].length), {
      maxHeadersSize: 8192, maxPartCount: 1, forceRfc822Attachments: true,
    });
    const fields = (name: string) => mail.headers.filter((header) => header.key === name);
    const from = fields("from");
    const address = mail.from?.address;
    const sender = from.length === 1 && addressSchema.safeParse(address).success &&
      addressParser(from[0].value).length === 1 ? address : undefined;
    const text = mail.subject?.trim() || "";
    let subject = "";
    if (text.length <= 500 && !/[\n\t]/.test(text) && fields("subject").length === 1) {
      try { subject = safeText(text); } catch { /* Never display a hidden subject. */ }
    }
    const stamp = fields("date").length === 1 && mail.date ? Date.parse(mail.date) : NaN;
    return { sender, subject, date: Number.isFinite(stamp) ? new Date(stamp).toISOString() : undefined };
  } catch {
    return;
  }
}

export async function importMail(data: ArrayBuffer, owner: string, files?: FileBatch): Promise<IncomingMail> {
  if (data.byteLength > 8_000_000) throw new Error("Choose a saved email up to 8 MB or paste the reply.");
  const { email, text, html, htmlWarning, formatting } = await decodeMail(data, true);
  const headers = (key: string) => email.headers.filter((header) => header.key === key);
  const sender = email.from?.address ?? "";
  const replyTo = email.replyTo?.[0]?.address;
  const date = email.date ? Date.parse(email.date) : NaN;
  const messageId = messageIdSchema.safeParse(email.messageId);
  const parent = messageIdSchema.safeParse(email.inReplyTo);
  const ambiguous = !addressSchema.safeParse(sender).success || headers("from").length !== 1 ||
    addressParser(headers("from")[0].value).length !== 1 ||
    ["reply-to", "to", "date", "message-id", "in-reply-to", "subject"].some((k) => headers(k).length > 1) ||
    !!(headers("reply-to").length && (email.replyTo?.length !== 1 || !addressSchema.safeParse(replyTo).success)) ||
    !email.to?.some(({ address }) => address?.toLowerCase() === owner.toLowerCase());
  const subject = safeText(email.subject?.trim() ?? "");
  const auto = headers("auto-submitted");
  const autoReply = auto.length === 1 && /^\s*auto-replied\s*(?:;|$)/i.test(auto[0].value);
  const body = safeText(text || html || "");
  const other = text && html ? safeText(html) : undefined;
  const alternative = other && body.replace(/\s+/g, " ") !== other.replace(/\s+/g, " ")
    ? other : undefined;
  const parsed = incomingSchema.safeParse({
    sender, subject, body, alternative, htmlWarning, formatting, autoReply: autoReply || undefined,
    attachments: email.attachments.length, replyTo,
    fileKey: email.attachments.length ? await fileKey(data) : undefined,
    ambiguous: ambiguous || undefined, messageId: messageId.data, inReplyTo: parent.data,
    id: crypto.randomUUID(), receivedAt: new Date().toISOString(), decision: "pending",
    date: Number.isFinite(date) ? new Date(date).toISOString() : undefined,
  });
  if (!parsed.success || subject.length + body.length + 2 > 20_000) {
    throw new Error("This email won’t fit. Paste the current reply with its complete terms.");
  }
  if (files && email.attachments.length) stageFiles(parsed.data.fileKey ?? parsed.data.id, email.attachments, files);
  return parsed.data;
}

export function pasteMail(sender: string, input: string, count = 0): IncomingMail {
  const item = pastedReply(input);
  if (!Number.isInteger(count) || count < 0 || count > 12) throw new Error("Choose up to 12 files to check.");
  // For a by-hand reply, this is the number of reviews needed. There
  // are no actual MIME parts, mailbox position or file fingerprint.
  const attachments = count || Number(mentionsFile(item.text));
  return {
    id: item.id, sender, body: safeText(item.text), byHand: true, subject: "", attachments,
    receivedAt: new Date().toISOString(), decision: "pending",
  };
}

// RFC 2047 encoded words. Bound each by UTF-8 bytes, never split a character.
function encodedSubject(value: string) {
  const words: string[] = [];
  const encoder = new TextEncoder();
  let part = "";
  const encode = (s: string) => "=?UTF-8?B?" + btoa(String.fromCharCode(...encoder.encode(s))) + "?=";
  for (const char of value) {
    if (encoder.encode(part + char).length > 42) {
      words.push(encode(part));
      part = "";
    }
    part += char;
  }
  words.push(encode(part));
  return words.join("\r\n ");
}

export function emailDraft(from: string, to: string, draft: Draft) {
  const checked = draftSchema.parse(draft);
  const headers = "From: " + addressSchema.parse(from) + "\r\nTo: " + addressSchema.parse(to) +
    "\r\nSubject: " + encodedSubject(checked.subject);
  return draftEmail(checked.body).replace("Subject: Vehicle quote", () => headers);
}
