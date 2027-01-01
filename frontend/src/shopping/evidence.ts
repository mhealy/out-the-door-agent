import type { Listing, Quote } from "../garage/model";
import { cents } from "../garage/money";
import { referenceKey } from "../garage/vehicleReference";
import { savedConfirmation } from "./confirmation";
import { missingApprovedFile } from "./fileHint";
import { filesPending, separatePrices } from "./fileSections";
import { topReply, unverifiedHistory } from "./replyHistory";
import { latest } from "./requests";
import type { IncomingMail, Shopping, Thread } from "./schema";
import { coverText, versionsPending } from "./versions";

export function replyBody(mail: IncomingMail, section = false, thread?: Thread) {
  const body = section ? topReply(mail, thread)?.text : coverText(mail);
  if (section && !body) return "";
  return [body, mail.fileReview?.text].filter(Boolean).join("\n\n");
}

export function evidence(mail: IncomingMail, section = false, thread?: Thread) {
  if (filesPending(mail)) throw new Error(separatePrices(mail)
    ? "Check separate prices before using this offer." : "Check the original attachments before using this offer.");
  const body = replyBody(mail, section, thread);
  if (!body) throw new Error("Review the complete dealer reply.");
  return (mail.subject ? mail.subject + "\n\n" : "") + body;
}

// Reconstruct the only texts that could have supported a price review.
// An attachment or a second version can prevent even a full-text reading.
function approvedSources(thread: Thread, mail: IncomingMail) {
  if (mail.decision !== "applied" || filesPending(mail) || versionsPending(mail)) return [];
  if (mail.confirmationOf) {
    const sheet = thread.messages.find((m) => m.id === mail.confirmationOf);
    return sheet?.decision === "applied" && !filesPending(sheet) && !versionsPending(sheet) &&
      replyBody(sheet) ? [evidence(sheet)] : [];
  }
  const excerpt = topReply(mail, thread);
  if (excerpt) return [evidence(mail, true, thread)];
  return replyBody(mail) ? [evidence(mail)] : [];
}

// Date attribution only. A newer pending reply can put this exact
// worksheet on hold without changing which message supplied it.
export function savedPriceMail(thread: Thread, source: string) {
  const applied = thread.messages.find((item) => item.decision === "applied");
  return applied && approvedSources(thread, applied).includes(source) ? applied : undefined;
}

export function currentSource(thread: Thread, source: string) {
  const mail = latest(thread);
  return mail ? approvedSources(thread, mail).includes(source) : !!source.trim();
}

export function sameListing(thread: Thread, car: Listing) {
  return thread.listingId === car.offer.id && thread.dealer === car.dealer && thread.vehicle === car.vehicle &&
    thread.reference === referenceKey(car.offer.reference);
}

// Use a loose match only to detect a repeated old filing, never to grant approval.
const folded = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();

// Recheck saved answers independently of the original decision flag. A
// matching copy of the buyer's request says nothing about a changed answer.
export function changedApproval(box: Shopping, thread: Thread, car: Listing | undefined) {
  const mail = latest(thread);
  const current = car?.offer.quote;
  if (!car || !current || mail?.decision !== "applied" || thread.withdrawn ||
    missingApprovedFile(thread) || unverifiedHistory(mail, thread, box.address)) return;
  if (!sameListing(thread, car)) return mail;
  const sources = approvedSources(thread, mail);
  const confirmation = mail.confirmationOf && savedConfirmation(thread, box.zip, mail);
  if (mail.confirmationOf && !confirmation) return mail;
  const matches = (quote: Quote) => sources.includes(quote.source) &&
    (!confirmation || !!quote.claimed_otd && cents(quote.claimed_otd) === cents(confirmation.amount));
  if (matches(current)) return;

  // A buyer can later save an independent quote in My garage. Its prior
  // approval moves to revision history. Filing a sheet as older is different.
  const prior = car.history.findIndex((item) => !item.filedEarlier && !item.dealerFinance &&
    item.dealer === thread.dealer && item.vehicle === thread.vehicle && referenceKey(item.reference ?? "") === thread.reference &&
    item.quote.reviewed && matches(item.quote));
  if (prior < 0) return mail;
  const source = folded(current.source);
  if (car.history.some((item, index) =>
    (item.filedEarlier || index > prior) && folded(item.quote.source) === source)) return mail;
}
