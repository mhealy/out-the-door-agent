import type { Listing, Plan } from "../garage/model";
import { referenceKey, vinWarning } from "../garage/vehicleReference";
import { fileSections } from "./fileSections";
import { savedCars } from "./priceHolds";
import { openSubmission } from "./contactLimits";
import { priceSubject, sameAddress } from "./requests";
import type { IncomingMail, Thread } from "./schema";
import { pairedKeys, reviewedIdentifiers, vinContext, writtenIdentifiers } from "./writtenIdentifiers";

type Pair = { kind: "pair"; stock: string; vin: string };
type SubjectCheck = { kind: "subject"; subject: string; id: string; reference: string; predatesLog?: true };
export type VehicleCheck = Pair | SubjectCheck;

export function confirmsVehicle(expected: VehicleCheck, checked?: VehicleCheck) {
  if (expected.kind === "pair") {
    return checked?.kind === "pair" && checked.stock === expected.stock && checked.vin === expected.vin;
  }
  return checked?.kind === "subject" && checked.id === expected.id && checked.reference === expected.reference &&
    checked.subject === expected.subject && checked.predatesLog === expected.predatesLog;
}

const fullVin = /^[A-HJ-NPR-Z0-9]{17}$/;
const otherCar = /\b(?:another|other|different|second|alternate|alternative|replacement|previous|original|old)\s+(?:\w+\s+)?(?:vin|vehicle|car|stock|unit|option|model)\b/i;
const unrelated = /\b(?:instead of|belongs to|replace[ds]? by|trade[ -]?in|your trade|not for|doesn.t match)\b[^.!?\n]{0,60}\b(?:vin|stock)\b/i;
const wrongVin = /\bvin\b[^.!?\n]{0,70}\b(?:for your|belongs to|your trade|for (?:the |a )?trade[ -]?in|instead|not this|wrong|incorrect)\b/i;
// The withdrawal decision below the identity check owns "sold". Only
// stop here when the VIN is introduced as a substitute.
const substitute = /\b(?:sold|gone|no longer available|not available)\b[.!?,;:\s-]{0,24}(?:(?:we (?:have|offer)|try|consider|here is) )?vin\b|\b(?:swapped|replaced)\b/i;
const otherHeading = /(?:^|\n)[ \t*]*(?:trade[ -]?in|your (?:current )?(?:trade|car|vehicle)|other (?:car|vehicle)|replacement|alternative)[ \t*:.-]*\r?\n\s*vin\b/i;
const unavailable = /\b(?:sold(?! with\b)|gone|no longer available|not available|swapped|replaced)\b/i;

function ambiguousVin(context: string) {
  return [otherCar, unrelated, wrongVin, substitute, otherHeading].some((r) => r.test(context));
}

// For display only. Compare the current saved quote to this one reply,
// never the ad, a different listing, or a VIN from an older revision.
export function changedVin(car: Listing, body: string) {
  const saved = car.offer.quote;
  const stock = referenceKey(car.offer.reference);
  if (!saved?.reviewed || !saved.source || !stock || fullVin.test(stock)) return;
  function single(source: string) {
    const { stocks, vins, loose, labeled } = writtenIdentifiers(source);
    const context = vinContext(source);
    if (!labeled || stocks.size !== 1 || !stocks.has(stock) || vins.size !== 1 || loose.size ||
      ambiguousVin(context) || unavailable.test(context)) return;
    const [vin] = vins;
    if (fullVin.test(vin) && !vinWarning("VIN " + vin, car.vehicle)) return vin;
  }
  const quoted = single(saved.source);
  const supplied = single(body);
  if (quoted && supplied && quoted !== supplied) return { quoted, supplied };
}

function contradicts(car: Listing, pair: Pick<Pair, "stock" | "vin">) {
  const { inventory } = car;
  if (inventory && (inventory.vin && inventory.vin.toUpperCase() !== pair.vin ||
    inventory.stock && inventory.stock.toUpperCase() !== pair.stock)) return true;
  return reviewedIdentifiers(car).some(({ stocks, vins, loose }) =>
    [...stocks].some((id) => id !== pair.stock) || [...vins, ...loose].some((id) => id !== pair.vin));
}

// Stop on conflicts. One of each kind can go to the buyer for a check,
// never to auto-filing. The parser's guess cannot supply a missing number.
export function checkIdentifiers(plan: Plan, car: Listing, mail: IncomingMail, source: string,
  body: string, parsed: string): Pair | "conflict" | "unpaired" | undefined {
  const key = referenceKey(car.offer.reference);
  const { stocks, vins, loose, labeled } = writtenIdentifiers(source);
  const ids = new Set([...stocks, ...vins, ...loose]);
  if (parsed) ids.add(referenceKey(parsed));
  if (!vins.size) return [...ids].some((id) => id !== key) ? "conflict" : undefined;
  const [vin] = vins;
  if (vins.size !== 1 || !fullVin.test(vin) || vinWarning("VIN " + vin, car.vehicle)) return "conflict";
  if (!stocks.size && ids.size === 1 && vin === key) return;
  const [stock] = stocks;
  const context = vinContext(source);
  if (ambiguousVin(context)) return "conflict";
  if (!stocks.size && ids.size === 1 && !fullVin.test(key) && !unavailable.test(context) &&
    !contradicts(car, { stock: key, vin })) return "unpaired";
  if (stocks.size !== 1 || fullVin.test(stock) || ids.size !== 2 || !ids.has(key) ||
    (!labeled && stock !== key)) return "conflict";

  // A copied subject or a separate file cannot complete a pair.
  const file = mail.fileReview?.text;
  const files = mail.attachments > 1 ? fileSections(mail) : [file ?? ""];
  if (!files) return "conflict";
  const parts = file ? [body.slice(0, -file.length), ...files] : [body];
  if (!parts.some((part) => {
    const codes = writtenIdentifiers(part);
    return codes.stocks.has(stock) && codes.vins.has(vin) && (stock === key || codes.labeled);
  })) return "conflict";
  const pair = { kind: "pair", stock, vin } as const;
  if (contradicts(car, pair) || savedCars(plan).some((other) => other.offer.id !== car.offer.id &&
    (referenceKey(other.offer.reference) === vin || other.inventory?.vin?.toUpperCase() === vin ||
      pairedKeys(other).has(vin)))) return "conflict";
  return pair;
}

// The dealer may have copied the buyer's subject without reading it. Offer
// a per-reply check only with the original headers AND independent support.
// This never fills a missing reference in the quoted text.
export function subjectCheck(car: Listing, thread: Thread, mail: IncomingMail, body: string): SubjectCheck | undefined {
  const { reference, recipient } = thread;
  const title = priceSubject(reference);
  if (!/^re:/i.test(mail.subject) || mail.subject.replace(/^(?:re:\s*)+/i, "") !== title ||
    mail.byHand || mail.matchedAt || mail.ambiguous || mail.autoReply || !mail.messageId || !body ||
    mail.fileReview || mail.attachments || mail.alternative || mail.htmlWarning || openSubmission(thread) ||
    !sameAddress(recipient, mail.sender) || mail.replyTo && !sameAddress(recipient, mail.replyTo)) return;

  // A copied subject cannot establish which price came last.
  if (car.needsNewQuote || car.checkLatest || car.offer.quote &&
    (!mail.date || Date.parse(mail.date) <= Date.parse(car.quoteAt ?? car.updated))) return;
  const sent = thread.outgoing[0];
  if ((sent && mail.receivedAt < sent.at) || (mail.date && mail.date.slice(0, 10) > mail.receivedAt.slice(0, 10))) return;
  // "I sent it myself" records the time the buyer logged a letter, not
  // the time it left their mailbox. Never infer a link from an earlier
  // message or let this exception replace a price or bypass a lost update.
  const predatesLog = sent && mail.date && mail.date.slice(0, 19) < sent.at.slice(0, 19);
  if (predatesLog && (mail.inReplyTo || sent.status !== "recorded" || sent.source || thread.messages.length > 1 ||
    thread.outgoing.length > 1 || car.offer.quote || car.history.length)) return;
  const linked = mail.inReplyTo && sent?.messageId === mail.inReplyTo &&
    sent.subject.replace(/^(?:re:\s*)+/i, "") === title && ["submitted", "verified_sent", "recorded"].includes(sent.status);
  if (mail.inReplyTo && !linked) return;

  const vehicle = thread.vehicle.trim().toUpperCase();
  const describes = /^(?:19|20)\d\d\s+\S+\s+\S+/.test(vehicle) && body.toUpperCase().split("\n").some((row) => {
    const line = row.trim();
    return line.startsWith(vehicle) && /^(?:[.,;]|$)/.test(line.slice(vehicle.length));
  });
  if (!linked && !describes) return;

  // A different unlabeled unit or a replacement can still be described
  // beside the right model. Do not borrow a stock number in that case.
  const rest = body.toUpperCase().replaceAll(vehicle, "");
  if (otherCar.test(rest) || unavailable.test(rest) || /\b(?:VIN|STOCK|STK|UNIT|INSTEAD|OTHER|ANOTHER|DIFFERENT)\b/.test(rest) ||
    /\b(?:19|20)\d\d[ \t]+[A-Z-]+[ \t]+[A-Z0-9-]+\b/.test(rest) ||
    (rest.match(/[A-Z0-9][A-Z0-9._/-]{3,}/g) ?? []).some((s) => /[A-Z]/.test(s) && /\d/.test(s))) return;
  return { kind: "subject", subject: mail.subject, id: mail.id, reference, predatesLog: predatesLog ? true : undefined };
}
