import { z } from "zod/mini";
import type { Plan } from "../garage/model";
import { apiBase } from "../garage/transport";
import type { FileBatch } from "./documents";
import { addressSchema, checkIssue, controlText, cursorSchema, messageIdSchema, type Draft, type IncomingMail } from "./schema";
import {
  alreadyAsked, capture, changeBox, getThread, logOutgoing, mailbox, now, pending, recordDraft, unresolved, updateReceipt,
} from "./workflow";

const ticket = z.object({ id: z.uuid(), message_id: messageIdSchema, expires_at: z.int() });
const receipt = z.extend(ticket, {
  listing_id: z.string(), updated_at: z.int(),
  status: z.enum(["prepared", "discarded", "submitting", "unknown", "submitted", "refused", "verified_sent", "verified_not_sent"]),
});
const status = z.object({
  address: addressSchema, send_enabled: z.boolean(), phase: z.enum(["active", "paused", "stopped"]),
  closed: z.array(z.string()), receipts: z.array(receipt),
  pinned: z.optional(z.array(z.string())), // Older servers can still read mail. Require this for edits.
});
const hint = z.object({
  sender: z.string().check(z.maxLength(254)), subject: z.string().check(z.maxLength(500)),
  date: z.nullable(z.iso.datetime()), header_key: z.nullable(z.string().check(z.regex(/^[a-zA-Z0-9+/]{43}=$/))),
});
const largeHint = z.extend(hint, { size: z.int().check(z.gt(2_000_000)) });
const incompleteHint = z.extend(hint, { problem: z.enum(["unavailable", "incomplete"]) });
const wireMail = z.object({
  uid: z.int().check(z.positive()), raw: z.nullable(z.string().check(z.maxLength(2_666_668))),
  large: z.nullish(largeHint), incomplete: z.nullish(incompleteHint),
});
const selectedMail = z.extend(wireMail, { raw: z.nullable(z.string().check(z.maxLength(10_666_668))) });

// Write into a single buffer rather than allocating an intermediate array
// of millions of individual characters on a phone.
function decoded(raw: string): ArrayBuffer {
  const bytes = atob(raw);
  const data = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) data[i] = bytes.charCodeAt(i);
  return data.buffer;
}

const page = z.object({
  cursor: cursorSchema, more: z.boolean(),
  messages: z.array(wireMail).check(z.maxLength(12)),
});
export type MailStatus = z.infer<typeof status>;
export type Save = (plan: Plan) => Promise<Plan>;
export type Command = "pause" | "resume" | "stop" | "close";
export type Resolution = "verified_not_sent" | "verified_sent";
export type PrivateMailbox = ReturnType<typeof privateMailbox>;
export type Preview = Awaited<ReturnType<PrivateMailbox["prepare"]>>;

const errors: Record<string, string> = {
  malformed: "Couldn’t verify the mailbox response. Check the private server and retry the mail check.",
  network: "Couldn’t verify the connection to your private server. Check that it’s running and try again.",
  disabled: "Dedicated mail is off on this server. You can still use saved emails.",
  owner_required: "Check the private mailbox key for this installation.",
  address_mismatch: "Use the dedicated address configured on this server.",
  invalid_mail: "Check the mailbox address, subject and plain text.",
  pairing_missing: "The server has no pairing record for this mailbox. Restore the original server database to recover stops and send history.",
  purchase_mismatch: "This mailbox is paired with a different purchase. Open the original in My garage.",
  contact_changed: "A contact changed or is closed. Check the original dealer address and car.",
  contact_limit: "This mailbox has reached its contact limit.",
  paused: "Outreach has been paused. Refresh your mailbox status.",
  stopped: "Outreach has ended for this purchase.",
  original_unavailable: "Couldn’t verify the original email. Check it in your mailbox or choose a saved copy.",
  mailbox_changed: "The provider reset the inbox index. Recheck this inbox from the beginning.",
  mail_sign_in: "The provider refused sign-in. Check that IMAP is enabled and the dedicated account accepts an app password.",
  mail_folder: "The provider denied read access to the Inbox. Check folder permissions for this account.",
  mail_host: "Couldn’t find the mail server name. Check the IMAP hostname and network.",
  mail_port: "The server refused the connection. Check the IMAP port for implicit TLS, usually 993.",
  mail_tls: "Couldn’t establish secure IMAP. Use the provider’s implicit TLS port. STARTTLS is unsupported.",
  mail_certificate: "Couldn’t verify the mail server certificate. Check the hostname and certificate with your provider.",
  mail_unavailable: "The mail service couldn’t be reached. Check the mailbox settings and connection.",
  check_mail: "New or unchecked mail may affect this conversation. Check mail before preparing another message.",
  submission_disabled: "This installation allows reading only. You can still save an unsent draft.",
  stale_preview: "This approval is no longer current. Check the latest status before continuing.",
  already_submitted: "A message was already submitted for this reply.",
  unknown: "The previous submission is unresolved. Check its status before writing again.",
};

export class MailError extends Error {
  constructor(public code: string) {
    super(Object.hasOwn(errors, code) ? errors[code] : "Couldn’t verify the mailbox connection. Check your settings and try again.");
  }
}

export function failedCheck(plan: Plan, error: unknown) {
  if (!(error instanceof MailError)) return plan;
  const box = mailbox(plan);
  if (box.mode !== "connected") return plan;
  if (error.code === "check_mail") return changeBox(plan, { more: true });
  const issue = checkIssue.safeParse(error.code).data;
  if (!issue || box.checkIssue === issue) return plan;
  return changeBox(plan, { more: true, checkIssue: issue });
}

export function mailAllowed() {
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  return new URL(apiBase || "/", location.href).origin === location.origin && (location.protocol === "https:" || local);
}

export async function hasConnector() {
  if (!mailAllowed()) return false;
  const response = await fetch(apiBase + "/shopping/capabilities", {
    redirect: "error", cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new MailError("network");
  const result = await response.json();
  if (typeof result?.enabled !== "boolean") throw new MailError("malformed");
  return result.enabled;
}

export function withControls(plan: Plan, current: MailStatus) {
  const box = mailbox(plan);
  if (box.address !== current.address || box.mode !== "connected") throw new MailError("address_mismatch");
  const phase = box.phase === "stopped" || current.phase === "stopped" ? "stopped" :
    box.phase === "paused" ? "paused" : current.phase;
  const threads = box.threads.map((thread) => {
    const closed = thread.closed || current.closed.includes(thread.listingId);
    if (!closed && phase !== "stopped") return thread;
    if (closed === thread.closed && !thread.draft && !thread.previousDraft) return thread;
    return { ...thread, closed, draft: undefined, previousDraft: undefined };
  });
  return phase === box.phase && threads.every((thread, i) => thread === box.threads[i])
    ? plan : changeBox(plan, { phase, threads });
}

// The key lives in this closure for the open page only. Never put it in
// React Query, browser storage, purchase backups, URLs or an error message.
export function privateMailbox(original: Plan, key: string) {
  const box = mailbox(original);
  if (box.mode !== "connected" || !mailAllowed()) throw new MailError("disabled");
  if (!/^[!-~]{32,}$/.test(key)) throw new MailError("owner_required");
  const account = { purchase_id: original.id, address: box.address };

  function assertBound(plan: Plan) {
    if (plan.id !== account.purchase_id || plan.shopping?.mode !== "connected" ||
      plan.shopping.address !== account.address) throw new MailError("purchase_mismatch");
  }

  async function post<T>(path: string, payload: unknown, schema: z.ZodMiniType<T>): Promise<T> {
    const response = await fetch(apiBase + "/shopping/" + path, {
      method: "POST", redirect: "error", cache: "no-store", credentials: "omit",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(60_000),
    }).catch(() => { throw new MailError("network"); });
    const value = await response.json().catch(() => null);
    if (!response.ok) throw new MailError(typeof value?.detail === "string" && Object.hasOwn(errors, value.detail) ? value.detail : "network");
    const result = schema.safeParse(value);
    if (!result.success) throw new MailError("malformed");
    return result.data;
  }

  function control(action: Command, listing_id?: string, recipient?: string) {
    return post("control", { ...account, action, listing_id, recipient }, status);
  }

  // A purchase can already be paused or have closed sellers when a buyer
  // connects. Only propagate restrictions. Never reactivate anyone on sync.
  async function syncStops(plan: Plan, current: MailStatus) {
    assertBound(plan);
    if (current.address !== account.address) throw new MailError("address_mismatch");
    const { phase, threads } = mailbox(plan);
    if (phase === "stopped" && current.phase !== "stopped") current = await control("stop");
    if (current.phase === "stopped") return current;
    if (phase === "paused" && current.phase === "active") current = await control("pause");
    for (const thread of threads) {
      if (thread.closed && !current.closed.includes(thread.listingId)) {
        current = await control("close", thread.listingId, thread.recipient);
        if (!current.closed.includes(thread.listingId)) throw new MailError("malformed");
      }
    }
    return current;
  }

  async function check(plan: Plan, restart = false) {
    assertBound(plan);
    const current = restart ? undefined : mailbox(plan).cursor;
    const result = await post("check", { ...account, cursor: current }, page);
    if (current && current.validity !== result.cursor.validity) throw new MailError("mailbox_changed");
    let last = current?.uid ?? 0;
    const incoming: IncomingMail[] = [];
    const files: FileBatch = new Map();
    const { importMail, unreadableHint } = await import("./email");
    for (const item of result.messages) {
      if (item.uid <= last || item.uid > result.cursor.uid) throw new MailError("malformed");
      last = item.uid;
      const position = { validity: result.cursor.validity, uid: item.uid };
      const partial = item.large ?? item.incomplete;
      if (partial) {
        if (item.raw !== null || item.large && item.incomplete) throw new MailError("malformed");
        const sender = addressSchema.safeParse(partial.sender).success ? partial.sender : "";
        const subject = controlText.test(partial.subject) || /[\n\t\uFFFD\uD800-\uDFFF]/u.test(partial.subject)
          ? "" : partial.subject;
        const headerKey = (sender || subject) && sender === partial.sender && subject === partial.subject
          ? partial.header_key ?? undefined : undefined;
        const date = partial.date;
        incoming.push({
          id: crypto.randomUUID(), receivedAt: now(), sender, subject, position, date: date ?? undefined,
          body: "", attachments: 0, decision: "pending",
          ...("size" in partial ? { large: { size: partial.size, headerKey } } :
            { incomplete: { problem: partial.problem, headerKey } }),
        });
        continue;
      }
      let data: ArrayBuffer | undefined;
      if (item.raw) {
        try {
          data = decoded(item.raw);
          if (data.byteLength > 2_000_000) throw new MailError("malformed");
          const message = await importMail(data, account.address, files);
          incoming.push({ ...message, position });
          continue;
        } catch { /* Keep a visible hold without storing unparsed email or attachments. */ }
      }
      const header = data && await unreadableHint(data);
      incoming.push({
        id: crypto.randomUUID(), receivedAt: now(), sender: header?.sender ?? "", body: "", attachments: 0,
        decision: "pending", position, date: header?.date, incomplete: { problem: "format" },
        subject: header?.subject || "Message " + result.cursor.validity + " / " + item.uid + " · Check in your mail app",
      });
    }
    if (result.cursor.uid < last || (result.more && result.cursor.uid === (current?.uid ?? 0))) {
      throw new MailError("malformed");
    }
    const batch = capture(plan, incoming);
    return { ...batch, files, plan: changeBox(batch.plan, {
      cursor: result.cursor, more: result.more, checkIssue: undefined,
      checkedAt: result.more ? mailbox(plan).checkedAt : now(),
    }) };
  }

  async function readHeld(plan: Plan, source: string) {
    assertBound(plan);
    const box = mailbox(plan);
    const held = box.held.find((h) => !h.dismissed && h.reason === "unreadable" && h.message.id === source);
    const mail = held?.message;
    const position = mail?.position;
    const headerKey = mail?.large?.headerKey ?? mail?.incomplete?.headerKey;
    const size = mail?.large?.size;
    if (!mail || !headerKey || size && size > 8_000_000 || !position || box.more ||
      !box.cursor || position.validity !== box.cursor.validity || position.uid > box.cursor.uid) {
      throw new MailError("original_unavailable");
    }
    const request = { ...account, position, header_key: headerKey, ...(size ? { size } : { retry: "incomplete" }) };
    const item = await post("reopen", request, size ? selectedMail : wireMail);
    if (item.large || item.incomplete || !item.raw || item.uid !== position.uid) throw new MailError("original_unavailable");
    const data = decoded(item.raw);
    if (size ? data.byteLength !== size : data.byteLength > 2_000_000) throw new MailError("original_unavailable");
    const files: FileBatch = new Map();
    const { importMail } = await import("./email");
    const full = await importMail(data, account.address, files);
    if (mail.sender && mail.sender !== full.sender || mail.subject && mail.subject !== full.subject ||
      mail.date && (!full.date || Date.parse(mail.date) !== Date.parse(full.date))) {
      throw new MailError("original_unavailable");
    }
    // Remove the placeholder only in the same save that files or re-holds
    // the complete email. Never assign the sender based on a partial header.
    const next = changeBox(plan, { held: box.held.filter((h) => h !== held) });
    const batch = capture(next, [{ ...full, receivedAt: mail.receivedAt, position }]);
    return { ...batch, files, listing: batch.plan.shopping!.threads.find((t) => t.messages[0]?.id === full.id)?.listingId };
  }

  async function reopen(plan: Plan, listing: string, source: string) {
    assertBound(plan);
    const mail = pending(getThread(plan, listing));
    const cursor = mailbox(plan).cursor;
    if (!mail?.fileKey || !mail.position || mail.id !== source || !mail.attachments || !cursor ||
      mail.position.validity !== cursor.validity || mail.position.uid > cursor.uid) throw new MailError("original_unavailable");
    const item = await post("reopen", { ...account, position: mail.position, file_key: mail.fileKey }, selectedMail);
    if (!item.raw || item.incomplete || item.large || item.uid !== mail.position.uid) throw new MailError("original_unavailable");

    // Parse into a temporary batch only. Re-fetching must never insert
    // messages, advance the cursor, or display bytes from another email.
    const files: FileBatch = new Map();
    try {
      const { importMail } = await import("./email");
      const current = await importMail(decoded(item.raw), account.address, files);
      if (current.fileKey === mail.fileKey && current.attachments === mail.attachments) {
        return files.get(mail.fileKey) ?? [];
      }
    } catch { /* Fall back to a local copy if parsing or verification failed. */ }
    throw new MailError("original_unavailable");
  }

  function envelope(plan: Plan, listing: string, draft: Draft) {
    assertBound(plan);
    const current = mailbox(plan);
    if (!current.cursor || current.more) throw new MailError("check_mail");
    const thread = getThread(recordDraft(plan, listing, draft), listing);
    if (alreadyAsked(thread, draft.body)) throw new Error("You already used this message with this dealer. Write a new question.");
    const reply = thread.messages.find((mail) => mail.id === draft.source);
    return {
      ...account, listing_id: listing, recipient: thread.recipient, subject: draft.subject, body: draft.body,
      source_id: draft.source, in_reply_to: reply?.matchedAt ? null : reply?.messageId ?? null, cursor: current.cursor,
    };
  }

  async function prepare(plan: Plan, listing: string, draft: Draft) {
    const mail = envelope(plan, listing, draft);
    const token = await post("prepare", mail, ticket);
    return { ...token, mail, revision: plan.revision };
  }

  async function submit(plan: Plan, preview: Awaited<ReturnType<typeof prepare>>, save: Save) {
    const { listing_id: listing, source_id: source, subject, body } = preview.mail;
    const draft = { source, subject, body };
    if (preview.expires_at * 1000 <= Date.now()) throw new MailError("stale_preview");
    if (plan.revision !== preview.revision || JSON.stringify(preview.mail) !== JSON.stringify(envelope(plan, listing, draft))) {
      throw new Error("The conversation changed. Review the new version before sending.");
    }
    // A conflict here prevents the HTTP request entirely. A crash after the
    // save can be reconciled by id, even if the network request never began.
    const claimed = await save(logOutgoing(plan, listing, {
      ...draft, at: now(), id: preview.id, messageId: preview.message_id, status: "submitting",
    }));
    let result: "unknown" | "refused" | "submitted" = "unknown";
    try {
      const answer = await post("approve", { id: preview.id, approved: true, mail: preview.mail }, receipt);
      if (answer.id === preview.id && answer.listing_id === listing && answer.message_id === preview.message_id &&
        (answer.status === "refused" || answer.status === "submitted")) result = answer.status;
    } catch (error) {
      // A stale approval can mean the provider was never contacted, or a
      // previous request already succeeded. Only cancel a verified preview.
      // Network loss stays held until the buyer asks to refresh the receipt.
      if (error instanceof MailError && error.code !== "network") {
        const held = failedCheck(claimed, error);
        if (held !== claimed || ["stale_preview", "submission_disabled", "paused", "stopped"].includes(error.code)) {
          const current = await reconcile(held, listing).catch(() => null);
          return save(current ?? updateReceipt(held, preview.id, "unknown"));
        }
      }
    }
    return save(updateReceipt(claimed, preview.id, result));
  }

  async function reconcile(plan: Plan, listing: string, decision?: Resolution) {
    assertBound(plan);
    const entry = unresolved(getThread(plan, listing));
    if (!entry) throw new MailError("stale_preview");
    const query = { ...account, id: entry.id };
    const current = decision ? await post("resolve", { ...query, decision }, receipt) : await post("receipt", query, receipt);
    const match = (item: z.infer<typeof receipt>) => {
      if (item.id !== entry.id || item.listing_id !== listing || item.message_id !== entry.messageId) {
        throw new MailError("stale_preview");
      }
    };
    match(current);
    // An interrupted preview must be revoked before another can take its
    // place. The server serializes discard with concurrent approvals.
    const result = current.status === "prepared" ? await post("resolve", { ...query, decision: "discard" }, receipt) : current;
    match(result);
    if (result.status === "prepared") throw new MailError("stale_preview");
    return updateReceipt(plan, entry.id, result.status === "submitting" ? "unknown" : result.status);
  }

  return {
    connect: () => post("connect", account, status),
    status: () => post("status", account, status),
    control, syncStops, check, reopen, readHeld, prepare, submit, reconcile,
  };
}

export const maxBatches = 5;

type CheckOptions = {
  save: (next: Plan, files?: FileBatch, previous?: Plan) => Promise<Plan>;
  progress: (pages: number) => void;
  signal: AbortSignal;
};

// Place the price hold before *any* requests, even a server status check.
// A retry must resume at the last complete page persisted on this device.
export async function refreshMailbox(plan: Plan, { api, save, progress, signal, access }: CheckOptions & {
  api: PrivateMailbox;
  access: (status: MailStatus) => void;
}) {
  let current = plan;
  let page = 0;
  async function rememberControls(status: MailStatus) {
    const next = withControls(current, status);
    // These stops are already on the server. Save them before the next
    // request, even if it fails with exactly the same error as last time.
    if (next !== current) current = await save(next, undefined, next);
  }
  try {
    return await checkBatches(plan, {
      signal, restart: mailbox(plan).checkIssue === "mailbox_changed",
      async begin() {
        const initial = await api.status();
        await rememberControls(initial);
        const status = await api.syncStops(current, initial);
        if (status !== initial) await rememberControls(status);
        access(status);
        return current;
      },
      save: async (...args) => (current = await save(...args)),
      read: (next, restart) => {
        progress(++page);
        return api.check(next, restart);
      },
    });
  } catch (error) {
    const held = failedCheck(current, error);
    if (held !== current) await save(held);
    throw error;
  }
}

export async function checkBatches(plan: Plan, { read, begin, restart, save, progress, signal }: Omit<CheckOptions, "progress"> & {
  read: PrivateMailbox["check"];
  restart: boolean;
  begin?: () => Promise<Plan>;
  progress?: (pages: number) => void;
}) {
  // Persist an unfinished check *before* reading. If a tab is closed, the
  // last durable cursor survives and prices stay on hold until caught up.
  const box = mailbox(plan);
  if (!signal.aborted && box.cursor && !box.more) {
    plan = await save(changeBox(plan, { more: true }));
  }
  if (begin && !signal.aborted) plan = await begin();
  const counts = { added: 0, duplicates: 0, held: 0, pages: 0 };
  while (!signal.aborted && counts.pages < maxBatches) {
    const batch = await read(plan, restart && !counts.pages);
    // Commit each whole batch before asking for more. This also lets a
    // local opt-out reach the server before the next read.
    plan = await save(batch.plan, batch.files, plan);
    counts.added += batch.added;
    counts.held += batch.held;
    counts.duplicates += batch.duplicates;
    counts.pages++;
    progress?.(counts.pages);
    if (!mailbox(plan).more) break;
  }
  return { ...counts, more: !!mailbox(plan).more };
}
