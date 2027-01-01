import { fileEvidence } from "./fileHint";
import { cents, money } from "../garage/money";
import type { Quote } from "../garage/model";
import { openSubmission } from "./contactLimits";
import { topReply } from "./replyHistory";
import type { IncomingMail, Outgoing, Thread } from "./schema";
import { confirmedTerms, restatedTotal } from "./confirmationAnswers";
import { cashQuestion, printedQuestion, sameAddress, suggestedDraft } from "./requests";

export type Confirmation = {
  sheet: string; request: string; answer: string; amount: string;
  // Only a terms question for an already dated OTD can supply this.
  through?: string;
};

export function confirmsQuote(proof: Confirmation, quote: Quote) {
  return !!quote.claimed_otd && cents(quote.claimed_otd) === cents(proof.amount) &&
    (!proof.through || quote.terms === "cash" && quote.expires_on === proof.through);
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
  const issued = Date.parse(sheet.receivedAt);
  const between = (at: string) => issued <= Date.parse(at) && Date.parse(at) <= received;
  if (sent.source !== sheet.id || received < asked || asked < issued ||
    // One question about this sheet. Count interruptions even if a
    // backup lists them out of order or their timestamps are tied.
    thread.outgoing.some((item) => item !== sent && between(item.at)) ||
    thread.messages.some((item) => item !== reply && item !== sheet && between(item.receivedAt)) ||
    // Mail dates are often only accurate to the second. An earlier
    // timestamp rules out the link, a later date never proves it.
    reply.date && reply.date.slice(0, 19) < sent.at.slice(0, 19) ||
    [reply, sheet].some((m) => fileEvidence(m) || m.alternative || m.htmlWarning || m.matchedAt || m.autoReply ||
      m.ambiguous || m.large || m.incomplete ||
      !sameAddress(m.sender, thread.recipient) || m.replyTo && !sameAddress(m.replyTo, thread.recipient))) return;

  if (sent.status === "recorded") {
    if (!reply.byHand || reply.subject) return;
  } else if (!["submitted", "verified_sent"].includes(sent.status) || !sent.messageId ||
    reply.inReplyTo !== sent.messageId || !reply.subject || subject(reply.subject) !== subject(sent.subject)) return;

  const top = section && topReply(reply, { ...thread, outgoing: [sent] });
  if (section && (!top || !top.own)) return;
  const answer = top ? top.text : reply.body;
  const terms = confirmedTerms(answer, sent.body, zip, thread);
  const amount = terms?.amount ?? restatedTotal(answer, thread);
  if (!amount) return;
  const question = terms ? cashQuestion(money(amount), thread.reference, zip, terms.through)
    : printedQuestion(money(amount), thread.reference, zip);
  const expected = suggestedDraft({ ...thread, messages: [sheet] }, zip, question);
  if (sent.subject !== expected.subject || sent.body !== expected.body) return;
  return { sheet: sheet.id, request: sent.id, answer, amount, ...terms };
}
