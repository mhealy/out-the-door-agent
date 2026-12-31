import type { IncomingMail, Thread } from "./schema";
import { attributed, newestSection, sentDate, versionCandidate } from "./versions";

export const submitted = (thread: Thread) => thread.outgoing.filter((item) =>
  ["submitted", "recorded", "simulated", "verified_sent"].includes(item.status));

// A mail client may add > and wrap lines. Preserve every word, number
// and punctuation mark. Never search for just a substring of a request.
const flat = (text: string) => text.trim().replace(/\s+/g, " ");
const history = /^(?:[ \t]*>|From: .+\n(?:Sent|Date):|-----Original Message-----|Original Message:|On .{1,280} wrote:)/im;
const terms = /\b(?:loan|financ\w*|required|fee|tint|sold|void|bank|only|plus|more|must|needs?|extra|due|add|trade)\b/i;

function header(line: string, buyer?: string) {
  const address = /<([^<> ]+)> wrote:$/i.exec(line)?.[1];
  return attributed(line) && !terms.test(line) &&
    (!address || !buyer || address.toLowerCase() === buyer.toLowerCase());
}

// A structured header block is useful only for finding a boundary. It
// cannot establish who sent a message or change the saved contact.
function recordedCopy(body: string, mail: IncomingMail, thread: Thread, buyer?: string) {
  const sent = submitted(thread).filter((item) => (!mail.inReplyTo || !item.messageId ||
    mail.inReplyTo === item.messageId) && flat(item.body).length >= 24);
  if (!sent.length) return;
  const lines = body.trimEnd().split("\n");
  const before = (n: number) => lines.slice(0, n).join("\n").trim();

  // Some clients use an unquoted copy after a fixed header block. Extra
  // lines, added conditions, unknown dates and forwarded subjects stay put.
  const marker = lines.lastIndexOf("-----Original Message-----");
  if (marker > 0) {
    const [from, when, to, subject, blank, ...rest] = lines.slice(marker + 1);
    const author = /^From: (?:[A-Za-z'-]{1,40} <([^<> ]+)>|([^<> ]+))$/.exec(from || "");
    const recipient = thread.recipient.toLowerCase();
    const expected = ["to: " + recipient, "to: " + thread.dealer.toLowerCase() + " <" + recipient + ">"];
    const address = author && (author[1] || author[2]);
    if (blank === "" && address && /^[^@ ]+@[^@ ]+\.[^@ ]+$/.test(address) &&
      (!buyer || address.toLowerCase() === buyer.toLowerCase()) &&
      sentDate.test(when) && expected.includes(to.toLowerCase())) {
      const text = flat(rest.join("\n"));
      if (sent.some((item) => "Subject: " + item.subject === subject && flat(item.body) === text)) return before(marker);
    }
    return;
  }

  let cut = lines.length;
  while (cut && (!lines[cut - 1].trim() || lines[cut - 1].trimStart().startsWith(">"))) cut--;
  if (!cut || cut === lines.length) return;
  const tail = lines.slice(cut).map((s) => s.trim().slice(1).trim()).filter(Boolean);
  if (header(tail[0] || "", buyer)) tail.shift();
  const text = flat(tail.join(" "));
  if (!sent.some((item) => flat(item.body) === text)) return;
  if (header(flat(lines[cut - 1]), buyer)) cut--;
  else if (cut > 1 && header(flat(lines[cut - 2] + " " + lines[cut - 1]), buyer)) cut -= 2;
  else if (/wrote:$/i.test(lines[cut - 1].trim())) return;
  return before(cut);
}

function hasHistory(mail: IncomingMail) {
  return history.test(mail.body) || history.test(mail.alternative ?? "");
}

export const needsCurrentReader = (mail: IncomingMail) => !!mail.htmlWarning || hasHistory(mail);

// Version selection and a buyer's old approval cannot establish that the
// omitted words were ours. Recheck both originals, including on restore.
export function unverifiedHistory(mail: IncomingMail, thread: Thread, buyer: string) {
  if (!hasHistory(mail)) return false;
  const first = recordedCopy(mail.body, mail, thread, buyer);
  if (!first || history.test(first)) return true;
  if (!mail.alternative) return false;
  const second = recordedCopy(mail.alternative, mail, thread, buyer);
  const candidate = versionCandidate(mail);
  return !second || flat(first) !== flat(second) || candidate?.kind !== "current" ||
    flat(candidate.text) !== flat(first);
}

export function quotedHold(thread: Thread, buyer: string) {
  const mail = thread.messages.find((m) => m.decision === "pending") ??
    thread.messages.find((m) => m.decision !== "ignored");
  if (mail && !mail.htmlWarning && unverifiedHistory(mail, thread, buyer)) return mail;
}

export function topReply(mail: IncomingMail, thread?: Thread) {
  if (mail.htmlWarning || mail.alternative) return;
  if (!thread) {
    // Standalone document preview only. Price checks always pass a thread.
    const text = newestSection(mail.body);
    if (text) return { text, own: false };
    return;
  }
  const text = recordedCopy(mail.body, mail, thread);
  if (text && !history.test(text)) return { text, own: true };
}
