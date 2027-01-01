import { fileEvidence } from "./fileHint";
import { money } from "../garage/money";
import { openSubmission } from "./contactLimits";
import { topReply } from "./replyHistory";
import type { IncomingMail, Outgoing, Thread } from "./schema";
import { printedQuestion, sameAddress, suggestedDraft } from "./requests";

export type Confirmation = {
  sheet: string; request: string; answer: string; amount: string;
};

// The *entire* answer has to be a restatement. Preserve every extra term
// as a reason to read the latest email on its own instead. No loose match
// for "yes", a partial stock number or an amount without a currency sign.
function restatedTotal(answer: string, reference: string) {
  if (answer.length > 240) return;
  const text = answer.trim().toLowerCase().replace(/\s+/g, " ")
    .replace(/^(?:yes|confirmed)[.,!]? /, "")
    .replace(/[.!]? all fees included[.!]?$/, "").replace(/[.!]$/, "")
    .replace(/\bout[ -]the[ -]door\b/, "otd");
  const token = /\$ *(?:\d{1,3},\d{3}|\d{1,8})(?:\.\d{1,2})?/.exec(text)?.[0];
  if (!token) return;
  const amount = token.replace(/[$, ]/g, "").replace(/\.00$/, "");
  if (Number(amount) <= 0) return;
  for (const prefix of ["stock ", "stock #", ""]) {
    const car = prefix + reference.toLowerCase();
    const price = "cash otd";
    if (text === token + " is the " + price + " price for " + car ||
      text === token + " " + price + " for " + car ||
      text === price + " for " + car + " is " + token ||
      text === car + ": " + price + " " + token) return amount;
  }
}

const subject = (value: string) => value.replace(/^(?:re:\s*)+/i, "");

// Find a candidate only. Re-read and independently check the original
// worksheet before offering it to the buyer. No amount comes from here.
export function confirmationFor(thread: Thread, zip: string, section = false): Confirmation | undefined {
  const [reply, sheet, ...older] = thread.messages;
  const sent = thread.outgoing[0];
  if (!reply || !sheet || !sent || reply.decision !== "pending" || sheet.decision !== "pending" ||
    older.some((m) => m.decision === "pending") || openSubmission(thread)) return;
  return confirm(thread, zip, reply, sheet, sent, section);
}

// A later question or an ignored message must not replace the specific
// question the buyer asked about this sheet. Revalidate all three records.
export function savedConfirmation(thread: Thread, zip: string, reply: IncomingMail) {
  if (reply.decision !== "applied" || !reply.confirmationOf) return;
  const index = thread.messages.indexOf(reply);
  if (index < 0) return;
  const sheet = thread.messages[index + 1];
  if (sheet?.id !== reply.confirmationOf || sheet.decision !== "applied") return;
  const sent = thread.outgoing.find((item) => Date.parse(item.at) <= Date.parse(reply.receivedAt));
  if (!sent) return;
  return confirm(thread, zip, reply, sheet, sent, false) ?? confirm(thread, zip, reply, sheet, sent, true);
}

function confirm(thread: Thread, zip: string, reply: IncomingMail, sheet: IncomingMail, sent: Outgoing,
  section: boolean): Confirmation | undefined {
  const asked = Date.parse(sent.at);
  const received = Date.parse(reply.receivedAt);
  if (sent.source !== sheet.id || received < asked || asked < Date.parse(sheet.receivedAt) ||
    // A later request or a tie within the same exchange makes it unsafe
    // to attach this reply, even if a backup lists those messages last.
    thread.outgoing.some((item) => item !== sent && Date.parse(item.at) >= asked && Date.parse(item.at) <= received) ||
    // Mail dates are often only accurate to the second. An earlier
    // timestamp rules out the link, a later date never proves it.
    reply.date && reply.date.slice(0, 19) < sent.at.slice(0, 19) ||
    [reply, sheet].some((m) => fileEvidence(m) || m.alternative || m.htmlWarning || m.matchedAt ||
      !sameAddress(m.sender, thread.recipient) || m.replyTo && !sameAddress(m.replyTo, thread.recipient))) return;

  if (sent.status === "recorded") {
    if (!reply.byHand || reply.subject) return;
  } else if (!["submitted", "verified_sent"].includes(sent.status) || !sent.messageId ||
    reply.inReplyTo !== sent.messageId || !reply.subject || subject(reply.subject) !== subject(sent.subject)) return;

  const top = section && topReply(reply, { ...thread, outgoing: [sent] });
  if (section && (!top || !top.own)) return;
  const answer = top ? top.text : reply.body;
  const amount = restatedTotal(answer, thread.reference);
  if (!amount) return;
  const question = printedQuestion(money(amount), thread.reference, zip);
  const expected = suggestedDraft({ ...thread, messages: [sheet] }, zip, question);
  if (sent.subject !== expected.subject || sent.body !== expected.body) return;
  return { sheet: sheet.id, request: sent.id, answer, amount };
}
