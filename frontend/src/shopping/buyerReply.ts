import { decisionRequest, declineTopics } from "./buyerDecision";
import { checkZip } from "../garage/registrationZip";
import { findDetails } from "../garage/privacy";
import { referenceMentions } from "../garage/vehicleReference";
import { contactRequest } from "./restrictions";
import { submitted, unverifiedHistory } from "./replyHistory";
import { sameAddress } from "./requests";
import type { Draft, IncomingMail, Shopping, Thread } from "./schema";

export type ReplyPurpose = "decline" | "zip" | "stock" | "question";

// A button may insert only buyer-side text and the buyer's own reference
// and ZIP. Do not quote a request, adopt its price or use another car.
export function optionalReply(purpose: ReplyPurpose, thread: Thread, zip: string) {
  if (purpose === "question") return;
  const stock = thread.reference;
  if (purpose === "zip") return {
    label: "Insert a ZIP question",
    body: "Please use registration ZIP " + zip + " for stock " + stock +
      ". Could you confirm the sales tax, registration charges and updated cash out-the-door total for that ZIP?",
  };
  const car = /^[A-HJ-NPR-Z0-9]{17}$/.test(stock) ? "the vehicle with VIN " + stock : "stock " + stock;
  if (purpose === "stock") return {
    label: "Insert a stock question",
    body: "Is " + car + " still available? Please show the stock number and full VIN together on one " +
      "itemized cash out-the-door quote for registration ZIP " + zip + ".",
  };
  const mail = thread.messages[0];
  const topics = declineTopics(mail.subject + "\n" + mail.body);
  const answer = ["Thank you. I’d prefer to keep this by email."];
  if (topics.documents) answer.push("I’m keeping my documents and personal details private.");
  if (topics.credit) answer.push("I’m not applying for credit.");
  if (topics.payment) answer.push("I’m not ready to make a deposit.");
  answer.push("Could you send the written cash price for stock " + stock + "?");
  return { label: "Insert a polite decline", body: answer.join(" ") };
}

// Never use a price decision as permission to bypass the recipient check.
// These are conservative guardrails for a buyer-written reply. They cannot
// authenticate a seller, or detect every risky request in arbitrary prose.
const redirect = /(?:https?:\/\/|www\.|mailto:|(?:reply|write|send|email|forward)\b[^\n!?]{0,45}@)/i;
const risky = /\b(?:ssn|social security|bank (?:info(?:rmation)?|details|account)|routing number|(?:credit|debit) card|wire (?:transfer|the|a)|gift cards?|password|verification code|sign here|(?:reply|text) (?:yes|agree|i accept)|click here)\b/i;

export function personalReply(mail: IncomingMail, thread: Thread, zip: string): ReplyPurpose | undefined {
  const source = mail.subject + "\n" + mail.body;
  if (contactRequest(mail)) return;
  if (decisionRequest(source)) return "decline";
  if (checkZip(source, zip, thread.dealer).conflict) return "zip";
  if (referenceMentions(source).some(({ key, kind }) => kind === "stock" && key !== thread.reference)) return "stock";
}

export function privateReplyBlock(box: Shopping, thread: Thread, mail: IncomingMail) {
  if (mail.autoReply || mail.matchedAt || mail.ambiguous || mail.incomplete || mail.large ||
    !sameAddress(mail.sender, thread.recipient) || mail.replyTo && !sameAddress(mail.replyTo, thread.recipient)) {
    return "Verify this message directly with the dealer before writing.";
  }
  if (mail.attachments || mail.alternative || mail.fileReview || mail.htmlWarning ||
    unverifiedHistory(mail, thread, box.address)) return "Check the complete original email before writing.";
  const sent = submitted(thread);
  if (thread.messages[0]?.id !== mail.id || thread.messages.slice(1).some((m) =>
    m.decision === "pending" && !sent.some((item) => item.source === m.id))) {
    return "Check the latest reply and any earlier terms before writing.";
  }
  const source = mail.subject + "\n" + mail.body;
  if (risky.test(source) || redirect.test(source)) return "Check this request with the dealer independently. Don’t send sensitive details.";
  if (mail.inReplyTo && sent.length && mail.inReplyTo !== sent[0].messageId) {
    return "This reply points to a different message. Check the original conversation before writing.";
  }
  if (sent.some(({ at }) => Date.parse(at) > Date.parse(mail.receivedAt) ||
    mail.date && mail.date.slice(0, 19) < at.slice(0, 19))) {
    return "This reply predates your last message. Wait for a new reply.";
  }
}

const privateData = /\b(?:ssn|social security|(?:\d[ -]?){13,19}|\d{3}-\d{2}-\d{4})\b|\b(?:bank|account|routing|card|licen[cs]e)\s*(?:number\b|#)/i;
const commits = /\b(?:(?:i|we)(?:\s+(?:agree|accept|authori[sz]e|consent|approve)|(?:'ll| will) (?:pay|sign|wire|send a deposit))|(?:please|you (?:can|may)|go ahead and) (?:charge my card|(?:run|check|pull) my credit))\b/i;
export function unsafeReply(draft: Draft) {
  const text = (draft.subject + "\n" + draft.body).replaceAll("’", "'");
  if (privateData.test(text) || commits.test(text) || redirect.test(text) || findDetails(text).length) {
    return "Remove personal details, links and commitments. Use this reply to decline or ask a question.";
  }
}
