import { z } from "zod/mini";
import { mentionsFile } from "../shopping/fileHint";

// Inbox messages carry evidence only. A file can never set a purchase ID,
// supply figures, mark a quote reviewed or ask the app to take an action.
export const inboxLimit = 8;
export type Incoming = {
  id: string;
  origin: "email" | "assistant" | "paste";
  mailDate?: string;
  ordinal?: number;
  text: string;
  alternative?: string;
  html?: boolean;
  htmlWarning?: "image" | "struck" | "both";
  referenceOnly?: boolean;
  missingFile?: boolean;
  attachments?: number;
};

const packet = z.strictObject({
  format: z.literal("out-the-door-inbox"),
  version: z.literal(1),
  messages: z.array(z.string()).check(z.minLength(1), z.maxLength(inboxLimit)),
});
const formatProblem = "Use an OutTheDoor inbox file or paste the complete JSON update. Purchase backups belong in My garage.";

function readable(text: string) {
  const clean = text.replace(/\r\n?/g, "\n").trim();
  if (!clean || /[\x00\uFFFD\u202A-\u202E\u2066-\u2069\uD800-\uDFFF]/u.test(clean)) {
    throw new Error("A message is empty or contains unreadable text. Paste the original reply in Check a quote.");
  }
  if (clean.length > 20_000) throw new Error("A message is over 20,000 characters. Paste one complete reply with all its terms.");
  return clean;
}

export function pastedReply(input: string): Incoming {
  // A pasted backup or assistant packet can contain several private messages.
  // Keep it out of the plain-text checker, even if it is incomplete.
  const text = input.trim();
  if (/^(?:\{|```|\[\s*["{\[])/.test(text) || /"format"\s*:\s*"out-the-door/.test(text)) {
    throw new Error("For JSON, choose Paste update. Purchase backups belong in My garage.");
  }
  return { id: crypto.randomUUID(), origin: "paste", text: readable(text) };
}

export function inboxPacket(input: string): Incoming[] {
  if (input.length > 1_000_000) throw new Error(formatProblem);
  const text = input.trim();
  const fenced = /^```(?:json)?\s*\n([\s\S]+)\n```$/i.exec(text);
  let content: unknown;
  try { content = JSON.parse(fenced?.[1] ?? text); }
  catch { throw new Error(formatProblem); }
  const parsed = packet.safeParse(content);
  if (!parsed.success) throw new Error(formatProblem);
  return parsed.data.messages.map((raw) => ({ id: crypto.randomUUID(), origin: "assistant", text: readable(raw) }));
}

export function mergeInbox(previous: Incoming[], added: Incoming[]) {
  const result = [...previous];
  for (const item of added) {
    // A template might be used by several dealers. Only an already staged
    // occurrence (e.g. a repeated undo) has an identity we can trust here.
    if (result.some((existing) => existing.id === item.id)) continue;
    // The local tray cannot review files alongside a pasted cover.
    result.push(item.origin !== "email" && mentionsFile(item.text)
      ? { ...item, missingFile: true, referenceOnly: true } : item);
    if (result.length > inboxLimit) throw new Error("The inbox holds 8 messages. Review or remove some before adding more.");
  }
  return result;
}

type LocalFile = Pick<File, "name" | "size" | "arrayBuffer">;
export async function inboxFiles(files: LocalFile[]) {
  if (!files.length || files.length > inboxLimit || files.some((f) => f.size > 2_000_000 || !/\.(eml|json)$/i.test(f.name)) ||
      files.reduce((total, f) => total + f.size, 0) > 6_000_000) {
    throw new Error("Choose up to 8 .eml or inbox .json files, 2 MB each and 6 MB in total.");
  }
  let result: Incoming[] = [];
  for (const file of files) {
    const data = await file.arrayBuffer();
    if (/\.json$/i.test(file.name)) {
      result = mergeInbox(result, inboxPacket(new TextDecoder().decode(data)));
    } else {
      const { readEmail } = await import("./mailReader");
      const message = await readEmail(data);
      result = mergeInbox(result, [{
        ...message, text: readable(message.text),
        alternative: message.alternative ? readable(message.alternative) : undefined,
        origin: "email", id: crypto.randomUUID(),
      }]);
    }
  }
  return result;
}

// An optional, unsent RFC 822 file. Header names and values are fixed.
// Buyer-edited text, even a line starting with "To:", stays entirely in the body.
export function draftEmail(body: string) {
  const bytes = new TextEncoder().encode(body.replace(/\r\n?|\n/g, "\r\n"));
  const base64 = btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
  return [
    "X-Unsent: 1",
    "Subject: Vehicle quote",
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    ...(base64.match(/.{1,76}/g) ?? []),
    "",
  ].join("\r\n");
}
