import type { Plan } from "../garage/model";
import type { IncomingMail, Thread } from "./schema";
import { fileEvidence } from "./fileHint";
import { byline, newestSection, quoteStart, sentDate, versionCandidate } from "./versions";

// A dated reply can be held away from newer prices without granting
// permission to contact that sender. Dismissing the price is independent.
export function pendingRestriction(plan: Plan, thread: Thread) {
  return thread.messages.find((message) => message.contactPause) ??
    plan.shopping?.held.find(({ message }) => message.contactPause &&
      message.sender.toLowerCase() === thread.recipient.toLowerCase())?.message;
}

export const submitted = (thread: Thread) => thread.outgoing.filter((item) =>
  ["submitted", "recorded", "simulated", "verified_sent"].includes(item.status));

// Only line wrapping can change. Keep punctuation, digits and word boundaries.
const flat = (text: string) => text.trim().replace(/\s+/g, " ");
const name = /^\p{Lu}[\p{L}'-]{0,39}(?: \p{Lu}[\p{L}'-]{0,39})?$/u;
const terms = /\b(?:loan|financ\w*|require\w*|fee|tint|sold|void|bank|only|plus|more|must|needs?|extra|due|add|trade|cash|tax|deposit|credit|rebate|pays?|price|withdrawn|purchase|includes?)\b/i;

// A header locates a boundary. It can never change the saved contact.
// The buyer's address is checked by the plan before offering a cut.
function participant(value: string, expected?: string, nameOnly = false) {
  const match = /^(?:(.{1,100}) )?<([^<>\s]+)>$/.exec(value);
  const address = match?.[2] ?? value;
  const label = match?.[1];
  const person = (s: string) => name.test(s) && !terms.test(s);
  if (!/^[^@<>\s]+@[^@<>\s]+\.[^@<>\s]+$/.test(address)) return nameOnly && person(value);
  return (!expected || address.toLowerCase() === expected.toLowerCase()) &&
    (!label || label === address || person(label));
}

const marker = /^(?:From: |On .{1,278} wrote:|Original Message:$)/i;
const rule = /^(?:-----Original Message-----|-------- Original message --------|_{8,80})$/;
const numeric = /^Date: \d{1,2}\/\d{1,2}\/\d{2} \d{1,2}:\d{2} [AP]M \(GMT[-+]\d\d:\d\d\)$/;
type Copy = { text: string; subject?: string };

function copies(tail: string, seller: string, buyer?: string) {
  const lines = tail.split("\n").map((s) => flat(s.trim().replace(/^>+(?:[ \t]|$)/, ""))).filter(Boolean);
  const blocks: Copy[] = [];
  let i = 0;
  while (i < lines.length) {
    const ours = blocks.length % 2 === 0;
    const from = ours ? buyer : seller;
    let subject: string | undefined;
    if (rule.test(lines[i])) i++;
    const first = lines[i] ?? "";
    if (first.startsWith("From: ")) {
      const date = lines[i + 1] ?? "", to = lines[i + 2] ?? "", title = lines[i + 3] ?? "";
      if (!participant(first.slice(6), from) || !(sentDate.test(date) || numeric.test(date)) ||
        !to.startsWith("To: ") || !participant(to.slice(4), ours ? seller : buyer) || !title.startsWith("Subject: ")) return;
      subject = title.slice(9);
      i += 4;
    } else if (first === "Original Message:") {
      if (!ours || lines[i + 1] !== "From: Web Customer" ||
        !/^Received: \d{1,2}\/\d{1,2}\/\d{4} \d{1,2}:\d{2} [AP]M$/.test(lines[i + 2] ?? "")) return;
      i += 3;
    } else if (/^On /i.test(first)) {
      const single = byline.exec(first);
      const author = single ?? byline.exec(first + " " + lines[i + 1]);
      if (!author || !participant(author[1], from, !blocks.length)) return;
      i += single ? 1 : 2;
    } else if (i || !tail.trimStart().startsWith(">")) return;
    const start = i;
    while (i < lines.length && !marker.test(lines[i]) && !rule.test(lines[i])) i++;
    if (i === start) return;
    blocks.push({ subject, text: lines.slice(start, i).join(" ") });
  }
  return blocks;
}

function matches(block: Copy, record: { subject: string; body: string }) {
  const subject = (s: string) => flat(s).replace(/^re: /i, "Re: ");
  return (block.subject === undefined || subject(block.subject) === subject(record.subject)) && block.text === flat(record.body);
}

// Some web forms repeat the first letter without any quote marks. Use a
// distinctive paragraph only as a warning about a possible copy. To leave
// anything out we need the entire multi-paragraph request on its own lines.
function requestParagraphs(body: string) {
  // A long field label is still part of the answer on a filled form.
  return body.split("\n").map(flat).filter((row) => row.length >= 64 && !row.endsWith(":"));
}

function possibleLetter(body: string, thread: Thread) {
  const all = flat(body);
  return thread.outgoing.some((sent) => !sent.source &&
    requestParagraphs(sent.body).some((paragraph) => all.includes(paragraph)));
}

const otherHeader = /^[ \t]*(?:(?:from|to|cc|bcc|reply-to|subject|sent|date)[ \t]*:|(?:-+[ \t]*)?(?:begin )?(?:forwarded|original) (?:message|email)\b)/im;

function unmarkedCopy(body: string, thread: Thread) {
  const all = flat(body);
  const letters = submitted(thread).filter(({ body: text, source }) => !source &&
    requestParagraphs(text).length >= 2 &&
    all.endsWith(" " + flat(text)));
  if (letters.length !== 1) return;
  const request = flat(letters[0].body);
  // Locate the line boundary in the original, preserving the dealer's
  // whitespace and line breaks. A shared line cannot be split safely.
  const lines = body.split("\n");
  // Count one separator per non-empty line, including the first.
  let remaining = request.length + 1;
  while (lines.length && remaining > 0) {
    const line = flat(lines.pop()!);
    if (line) remaining -= line.length + 1;
  }
  const text = lines.join("\n").trim();
  if (remaining !== 0 || !text || otherHeader.test(text) || possibleLetter(text, thread)) return;
  return { text, blocks: [{ text: request }] };
}

// A bottom answer needs an attribution followed by a contiguous, explicitly
// quoted block. Never join pieces of an inline answer or trim a second quote.
function bottomAnswer(body: string, thread: Thread, buyer?: string) {
  const lines = body.split("\n");
  const author = byline.exec(flat(lines[0]));
  if (!author || !participant(author[1], buyer)) return;
  let end = 1;
  while (end < lines.length && (!lines[end].trim() || /^\s*>(?:\s|$)/.test(lines[end]))) end++;
  const text = lines.slice(end).join("\n").trim();
  if (!text || quoteStart.test(text) || otherHeader.test(text) || possibleLetter(text, thread)) return;
  const blocks = copies(lines.slice(0, end).join("\n"), thread.recipient, buyer);
  if (blocks?.length === 1) return { text, blocks };
}

export function replyPosition(mail: IncomingMail) {
  return quoteStart.exec(mail.body)?.index === 0 ? "bottom" : "top";
}

export function needsLayoutCheck(mail: IncomingMail, thread: Thread) {
  return !!mail.copiedRequest || replyPosition(mail) === "bottom" || !hasHistory(mail) &&
    (possibleLetter(mail.body, thread) || !!mail.alternative && possibleLetter(mail.alternative, thread));
}

function separateCopy(body: string, mail: IncomingMail, thread: Thread, buyer?: string) {
  const cut = quoteStart.exec(body)?.index;
  if (cut) {
    const blocks = copies(body.slice(cut), thread.recipient, buyer);
    if (blocks?.length) return { text: body.slice(0, cut).trim(), blocks, link: false };
    return;
  }
  if (mail.matchedAt || mail.ambiguous || mail.sender.toLowerCase() !== thread.recipient.toLowerCase() ||
    mail.replyTo && mail.replyTo.toLowerCase() !== mail.sender.toLowerCase()) return;
  const answer = cut === 0 ? bottomAnswer(body, thread, buyer) : unmarkedCopy(body, thread);
  if (answer) return { ...answer, link: true };
}

// Each nested dealer message must be the specific one that the previous
// request answered. Walk backwards through this thread, never a bag of lines.
function recordedCopy(body: string, mail: IncomingMail, thread: Thread, buyer?: string) {
  const section = separateCopy(body, mail, thread, buyer);
  if (!section) return;
  const { blocks, text, link } = section;
  let sent = submitted(thread);
  let parent = mail.inReplyTo;
  const chain: string[] = [];
  for (let i = 0; i < blocks.length; i += 2) {
    const linked = parent && (link || sent.some((item) => item.messageId));
    const eligible = (item: Thread["outgoing"][number]) => (!linked || parent === item.messageId) &&
      item.at <= mail.receivedAt && blocks[i].text.length >= 24 && matches(blocks[i], item);
    const index = sent.findIndex(eligible);
    if (index < 0 || link && sent.slice(index + 1).some(eligible)) return;
    const request = sent[index];
    // The Date header can disqualify a match. It cannot prove one.
    if (link && mail.date && mail.date.slice(0, 19) < request.at.slice(0, 19)) return;
    chain.push(request.id);
    if (!blocks[i + 1]) break;
    const previous = thread.messages.find((m) => m.id === request.source);
    if (!previous || previous.id === mail.id || previous.sender.toLowerCase() !== thread.recipient.toLowerCase() ||
      fileEvidence(previous) || previous.alternative || previous.matchedAt || previous.htmlWarning ||
      previous.receivedAt > request.at || !matches(blocks[i + 1], previous)) return;
    chain.push(previous.id);
    parent = previous.inReplyTo;
    sent = sent.slice(index + 1);
  }
  return { text, chain: chain.join("/"), copiedRequest: link ? chain[0] : undefined };
}

function hasHistory(mail: IncomingMail) {
  return quoteStart.test(mail.body) || quoteStart.test(mail.alternative ?? "");
}

export const needsCurrentReader = (mail: IncomingMail) => !!mail.htmlWarning || !!mail.autoReply || hasHistory(mail);

// Version selection and a buyer's old approval cannot establish that the
// omitted words were ours. Recheck both originals, including on restore.
export function unverifiedHistory(mail: IncomingMail, thread: Thread, buyer: string) {
  if (!hasHistory(mail) && !needsLayoutCheck(mail, thread)) return false;
  const first = recordedCopy(mail.body, mail, thread, buyer);
  if (!first?.text) return true;
  if ((mail.copiedRequest || mail.decision === "applied") && first.copiedRequest !== mail.copiedRequest) return true;
  if (!mail.alternative) return false;
  const second = recordedCopy(mail.alternative, mail, thread, buyer);
  if (!second || first.chain !== second.chain || flat(first.text) !== flat(second.text)) return true;
  const candidate = versionCandidate(mail);
  return candidate?.kind !== "wrapped" && (candidate?.kind !== "current" || flat(candidate.text) !== flat(first.text));
}

export function quotedHold(thread: Thread, buyer: string) {
  const mail = thread.messages.find((m) => m.decision === "pending") ??
    thread.messages.find((m) => m.decision !== "ignored");
  if (mail && !mail.htmlWarning && unverifiedHistory(mail, thread, buyer)) return mail;
}

type Reply = { text: string; own: boolean; copiedRequest?: string };

export function topReply(mail: IncomingMail, thread?: Thread): Reply | undefined {
  if (mail.htmlWarning || mail.alternative && (!mail.versionsCheckedAt || versionCandidate(mail)?.kind !== "wrapped")) return;
  if (!thread) {
    // Standalone document preview only. Price checks always pass a thread.
    const text = newestSection(mail.body);
    if (text) return { text, own: false };
    return;
  }
  const section = recordedCopy(mail.body, mail, thread);
  if (!section?.text) return;
  return { text: section.text, own: true, copiedRequest: section.copiedRequest };
}
