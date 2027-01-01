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
// quoted block. An interleaved answer has a separate proof below.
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

// Do not discard a single unmarked line. An answer must sit between
// *nonempty* marked runs. Whitespace inside each response stays intact.
function interleaved(body: string) {
  const cut = quoteStart.exec(body)?.index;
  if (cut === undefined) return;
  const [header, ...lines] = body.slice(cut).split("\n");
  const author = byline.exec(flat(header));
  if (!author || !/\b\d{4}\b/.test(header)) return;
  const pairs: { request: string[]; answer: string[] }[] = [];
  for (const line of lines) {
    const current = pairs.at(-1);
    if (!line.trim()) {
      if (current?.answer.length) current.answer.push(line);
      continue;
    }
    const marked = /^[ \t]*>(?:[ \t]|$)(.*)$/.exec(line);
    if (marked) {
      const text = marked[1].trim();
      if (!text) continue;
      if (text.startsWith(">")) return;
      if (current && !current.answer.length) current.request.push(text);
      else pairs.push({ request: [text], answer: [] });
    } else if (!current || quoteStart.test(line) || otherHeader.test(line)) return;
    else current.answer.push(line);
  }
  const answers = pairs.map((part) => part.answer.join("\n").trim());
  if (answers.filter(Boolean).length < 2) return;
  return { author: author[1], pairs, answers, above: body.slice(0, cut).trim() };
}

// A blank heading is useful context only if it is an entire line on
// the saved form and immediately precedes its own answer. Never take a
// value, an edited heading or the stock or ZIP in the buyer's opening.
const headings = [
  "Stock number:", "Selling price:", "Dealer fees:", "Required add-ons:", "Sales tax:", "Title and registration:",
  "Cash out-the-door total:", "Price good until:", "Dealer financing, trade-in or special eligibility required (yes or no):",
];

export type InlineAnswer = { field?: string; answer: string };

function checkedAnswers(inline: NonNullable<ReturnType<typeof interleaved>>, original: string) {
  const rows = original.split("\n").map(flat).filter((line) => headings.includes(line));
  const { above, answers, pairs } = inline;
  const replies: InlineAnswer[] = answers.map((answer) => ({ answer }));
  if (!rows.length) {
    if (!requestParagraphs(original).length) return;
  } else {
    if (rows.length !== headings.length || rows.some((row, i) => row !== headings[i])) return;
    let count = 0;
    for (const [index, pair] of pairs.entries()) {
      const question = flat(pair.request.join(" "));
      const next = headings[count];
      if (!next || !question.endsWith(next)) continue;
      if (!answers[index] || pair.request.at(-1) !== next) return;
      replies[index].field = next;
      count++;
    }
    if (count !== rows.length) return;
  }
  const parts: InlineAnswer[] = [{ answer: above }, ...replies].filter((part) => part.answer);
  // The buyer sees every part, in the same order as the price reader.
  const text = parts.map(({ answer, field }) => field ? field + "\n" + answer : answer).join("\n\n");
  return { text, inline: parts };
}

export function replyPosition(mail: IncomingMail) {
  if (interleaved(mail.body)) return "inline";
  return quoteStart.exec(mail.body)?.index === 0 ? "bottom" : "top";
}

export function needsLayoutCheck(mail: IncomingMail, thread: Thread) {
  return !!mail.copiedRequest || replyPosition(mail) !== "top" || !hasHistory(mail) &&
    (possibleLetter(mail.body, thread) || !!mail.alternative && possibleLetter(mail.alternative, thread));
}

type Section = { text: string; blocks: Copy[]; link: boolean; inline?: InlineAnswer[] };

function separateCopy(body: string, mail: IncomingMail, thread: Thread, buyer?: string): Section | undefined {
  const linked = !mail.matchedAt && !mail.ambiguous && mail.sender.toLowerCase() === thread.recipient.toLowerCase() &&
    (!mail.replyTo || mail.replyTo.toLowerCase() === mail.sender.toLowerCase());
  const inline = interleaved(body);
  if (inline) {
    // Only the first written request, with both its exact parent and
    // the complete marked copy. Never infer a thread from a stock code.
    if (!linked || !mail.messageId || !mail.inReplyTo || mail.byHand || mail.autoReply || mail.large || mail.incomplete ||
      mail.alternative || mail.htmlWarning || fileEvidence(mail) || !participant(inline.author, buyer)) return;
    const sent = submitted(thread);
    const original = sent.filter((item) => item.messageId === mail.inReplyTo);
    if (original.length !== 1 || original[0].source || sent.some((item) =>
      item !== original[0] && Date.parse(item.at) <= Date.parse(mail.receivedAt))) return;
    const request = flat(inline.pairs.flatMap((part) => part.request).join(" "));
    const result = checkedAnswers(inline, original[0].body);
    if (!result || otherHeader.test(result.text) || possibleLetter(result.text, thread)) return;
    return { ...result, blocks: [{ text: request, subject: mail.subject.replace(/^re: /i, "") }], link: true };
  }
  const cut = quoteStart.exec(body)?.index;
  if (cut) {
    const blocks = copies(body.slice(cut), thread.recipient, buyer);
    if (blocks?.length) return { text: body.slice(0, cut).trim(), blocks, link: false };
    return;
  }
  if (!linked) return;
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
      Date.parse(item.at) <= Date.parse(mail.receivedAt) && blocks[i].text.length >= 24 && matches(blocks[i], item);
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
  return { text, inline: section.inline, chain: chain.join("/"), copiedRequest: link ? chain[0] : undefined };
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

type Reply = { text: string; own: boolean; copiedRequest?: string; inline?: InlineAnswer[] };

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
  return { text: section.text, own: true, copiedRequest: section.copiedRequest, inline: section.inline };
}
