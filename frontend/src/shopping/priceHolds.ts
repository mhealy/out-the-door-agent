import type { Listing, Plan } from "../garage/model";
import { vehicleConflict } from "../garage/vehicleConflict";
import { sameDealer } from "../garage/identity";
import { mentionedReferences, referenceKey, referenceMentions } from "../garage/vehicleReference";
import { changedApproval } from "./evidence";
import { missingApprovedFile } from "./fileHint";
import { unverifiedHistory } from "./replyHistory";
import type { IncomingMail, Shopping, Thread } from "./schema";

export function uncheckedMail(box: Shopping) {
  return !!box.more || ((box.mode === "connected" || box.mode === "copy") && !box.cursor);
}

// Filing uses only the original, labeled clues. For *pausing* prices
// also index whole mixed codes. Keep punctuation inside a code intact,
// skip addresses, and never guess from a price, ZIP or short word.
const references = new WeakMap<IncomingMail, {
  parts: (string | undefined)[]; labeled: string[]; codes: Set<string>;
}>();

function clues(message: IncomingMail) {
  const cached = references.get(message);
  const parts = [message.subject, message.body, message.alternative, message.fileReview?.text];
  if (cached && parts.every((value, index) => value === cached.parts[index])) return cached;
  const text = parts.join("\n");
  const labeled = mentionedReferences(text);
  const codes = new Set(labeled);
  for (const token of text.toUpperCase().replace(/[‑‐–—−]/g, "-").split(/[^\p{L}\p{N}._@/-]+/u)) {
    const code = token.replace(/\.$/, "");
    if (code.length >= 4 && code.length <= 40 && /[A-Z]/.test(code) && /\d/.test(code) && !code.includes("@")) {
      codes.add(code);
    }
  }
  const result = { parts, labeled, codes };
  references.set(message, result);
  return result;
}

export function mailReferences(message: IncomingMail) {
  return clues(message).labeled;
}

export function relatedMail(message: IncomingMail, thread: Thread) {
  const address = thread.recipient.toLowerCase();
  return message.sender.toLowerCase() === address || message.replyTo?.toLowerCase() === address ||
    !!message.inReplyTo && thread.outgoing.some((sent) => sent.messageId === message.inReplyTo) ||
    mailReferences(message).includes(thread.reference);
}

export type PriceNotice = { source: Thread; mail: IncomingMail; reviewed: boolean };

export function savedCars(plan: Plan) {
  return [...plan.listings, ...plan.archive?.map((row) => row.listing) ?? []];
}

const vin = /^[A-HJ-NPR-Z0-9]{17}$/;
const pairs = new WeakMap<Listing, { text: string; keys: string[] }>();

// Only one VIN and one stock number, tied to this reviewed worksheet.
// Competing cars in correspondence cannot create persistent aliases.
function pairedKeys(car: Listing) {
  const text = car.offer.quote?.reviewed && car.offer.quote.source;
  if (!text) return [];
  const cached = pairs.get(car);
  if (cached?.text === text) return cached.keys;
  const labels = referenceMentions(text);
  const stocks = new Set(labels.filter((item) => item.kind === "stock").map((item) => item.key));
  const vins = new Set(labels.filter((item) => item.kind === "vin").map((item) => item.key));
  const keys = stocks.size === 1 && vins.size === 1 && vin.test([...vins][0]) ? [...stocks, ...vins] : [];
  pairs.set(car, { text, keys });
  return keys;
}

function target(plan: Plan, car: Listing) {
  const { offer, inventory } = car;
  const thread = plan.shopping?.threads.find((t) => t.listingId === offer.id);
  const reference = referenceKey(offer.reference);
  const keys = new Set([reference]);
  if (thread) keys.add(thread.reference);
  const pair = pairedKeys(car);
  if (pair.includes(reference)) pair.forEach((code) => keys.add(code));
  if (inventory && (inventory.vin ?? inventory.stock) === offer.reference && inventory.stock) {
    keys.add(inventory.stock.toUpperCase());
  }
  keys.delete("");
  return { id: offer.id, keys, thread, dealer: thread?.dealer ?? car.dealer };
}

type Target = ReturnType<typeof target>;

function mentions(source: Thread | undefined, mail: IncomingMail, car: Target) {
  if (source?.listingId === car.id) return false;
  const { thread } = car;
  // A previous manual filing can raise concern, never change the recipient
  // or authorize a later message to be filed without the same checks.
  if (thread?.messages.some((prior) => prior.matchedAt &&
    (prior.sender.toLowerCase() === mail.sender.toLowerCase() ||
      !!mail.inReplyTo && mail.inReplyTo === prior.messageId))) return true;
  const { codes } = clues(mail);
  for (const key of car.keys) {
    if (source?.reference === key) {
      // A dealer's local stock is not unique to that store. The same
      // dealer/stock or the same VIN can describe a duplicate listing.
      if (sameDealer(source, car) || vin.test(key)) return true;
    } else if (codes.has(key)) return true;
  }
  return false;
}

// A bare code on another saved car must not suggest retiring this one.
// Even when the buyer already checked the other price, keep identities separate.
export function namesAnotherCar(plan: Plan, source: Thread, mail: IncomingMail) {
  if (!mail.priceChecks?.length) return false;
  const { codes } = clues(mail);
  return savedCars(plan).some((car) => {
    if (!mail.priceChecks!.some((item) => item.listingId === car.offer.id)) return false;
    const { keys } = target(plan, car);
    return !keys.has(source.reference) && [...keys].some((key) => codes.has(key));
  });
}

// The wider match may stop a filing or a send. It cannot propose one.
export function affectsThread(mail: IncomingMail, thread: Thread) {
  return relatedMail(mail, thread) || !!mail.priceChecks?.some((item) => item.listingId === thread.listingId);
}

export function affectsCar(plan: Plan, mail: IncomingMail, car: Listing) {
  const thread = plan.shopping?.threads.find((t) => t.listingId === car.offer.id);
  return thread ? affectsThread(mail, thread) :
    !!mail.priceChecks?.some((item) => item.listingId === car.offer.id) || mentions(undefined, mail, target(plan, car));
}

// Pin links on the detached copy at ingestion and when parsing a purchase.
// This also covers older backups and cars saved after the email arrived.
// A seller changing a subject, an edit to the listing or a later decision
// on the sender's own car must never clear an existing link.
export function retainPriceChecks(plan: Plan): Plan {
  const box = plan.shopping;
  if (!box) return plan;
  const cars = savedCars(plan);
  const ids = new Set(cars.map((car) => car.offer.id));
  const targets = cars.map((car) => target(plan, car));
  function retain(mail: IncomingMail, source?: Thread) {
    const checks = mail.priceChecks?.filter(({ listingId }) => ids.has(listingId) && listingId !== source?.listingId) ?? [];
    for (const car of targets) {
      if (!source && car.thread && relatedMail(mail, car.thread)) continue;
      if (!checks.some((item) => item.listingId === car.id) && mentions(source, mail, car)) {
        checks.push({ listingId: car.id, reviewed: false });
      }
    }
    if (checks.length) mail.priceChecks = checks;
    else delete mail.priceChecks;
  }
  for (const source of box.threads) {
    for (const mail of source.messages) retain(mail, source);
  }
  for (const item of box.held) retain(item.message);
  return plan;
}

export function noticesFor(plan: Plan, id: string) {
  const result: PriceNotice[] = [];
  const listing = savedCars(plan).find((car) => car.offer.id === id);
  if (!listing) return result;
  const car = target(plan, listing);
  for (const source of plan.shopping?.threads ?? []) {
    for (const mail of source.messages) {
      const check = mail.priceChecks?.find((item) => item.listingId === id);
      if (check || mentions(source, mail, car)) result.push({ source, mail, reviewed: !!check?.reviewed });
    }
  }
  return result;
}

export function otherConversation(plan: Plan, thread: Thread) {
  return noticesFor(plan, thread.listingId).find((item) => !item.reviewed)?.source;
}

export function ownPriceHold(box: Shopping, thread: Thread, car: Listing | undefined) {
  const active = thread.messages.find((item) => item.decision !== "ignored");
  return !!thread.withdrawn || thread.messages.some((item) => item.decision === "pending") ||
    !!(active?.decision === "applied" && (unverifiedHistory(active, thread, box.address) ||
      missingApprovedFile(thread) || changedApproval(box, thread, car)));
}

export function holdPrice(plan: Plan, id: string) {
  const car = savedCars(plan).find((item) => item.offer.id === id);
  if (car && (car.needsNewQuote || vehicleConflict(car))) return true;
  const box = plan.shopping;
  if (!box) return false;
  const thread = box.threads.find((item) => item.listingId === id);
  if (!thread) {
    if (!car?.offer.quote) return false;
    return uncheckedMail(box) || noticesFor(plan, id).some((item) => !item.reviewed) ||
      box.held.some(({ message, dismissed, reason }) => !dismissed &&
        (reason === "unreadable" || affectsCar(plan, message, car)));
  }
  return uncheckedMail(box) || ownPriceHold(box, thread, car) ||
    !!otherConversation(plan, thread) ||
    box.held.some(({ message, dismissed, reason }) => !dismissed && (reason === "unreadable" || affectsThread(message, thread)));
}
