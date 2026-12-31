import type { Listing, Plan } from "../garage/model";
import { mentionedReferences, referenceKey } from "../garage/vehicleReference";
import { unverifiedHistory } from "./replyHistory";
import type { IncomingMail, Shopping, Thread } from "./schema";

export function uncheckedMail(box: Shopping) {
  return !!box.more || ((box.mode === "connected" || box.mode === "copy") && !box.cursor);
}

// A stock number is grounds to pause for review, never permission to file
// or send. Cache one scan per immutable message, not per saved vehicle.
const references = new WeakMap<IncomingMail, { parts: (string | undefined)[]; refs: string[] }>();

export function mailReferences(message: IncomingMail) {
  const cached = references.get(message);
  const parts = [message.subject, message.body, message.alternative, message.fileReview?.text];
  if (cached && parts.every((value, index) => value === cached.parts[index])) return cached.refs;
  const refs = mentionedReferences(parts.join("\n"));
  references.set(message, { parts, refs });
  return refs;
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

function target(plan: Plan, { offer }: Listing) {
  const thread = plan.shopping?.threads.find((t) => t.listingId === offer.id);
  return { id: offer.id, reference: thread?.reference ?? referenceKey(offer.reference) };
}

function mentions(source: Thread, mail: IncomingMail, { id, reference }: ReturnType<typeof target>) {
  return source.listingId !== id && source.reference !== reference && mailReferences(mail).includes(reference);
}

// Pin links on the detached copy at ingestion and when parsing a purchase.
// This also covers older backups and cars saved after the email arrived.
// A seller changing a subject, an edit to the listing or a later decision
// on the sender's own car must never clear an existing link.
export function retainPriceChecks(plan: Plan): Plan {
  const box = plan.shopping;
  if (!box?.threads.length) return plan;
  const cars = savedCars(plan);
  const ids = new Set(cars.map((car) => car.offer.id));
  const targets = cars.map((car) => target(plan, car));
  for (const source of box.threads) {
    for (const mail of source.messages) {
      const checks = mail.priceChecks?.filter(({ listingId }) => ids.has(listingId) && listingId !== source.listingId) ?? [];
      for (const car of targets) {
        if (mentions(source, mail, car) && !checks.some((item) => item.listingId === car.id)) {
          checks.push({ listingId: car.id, reviewed: false });
        }
      }
      if (checks.length) mail.priceChecks = checks;
      else delete mail.priceChecks;
    }
  }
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

export function holdPrice(plan: Plan, id: string) {
  const box = plan.shopping;
  if (!box) return false;
  const thread = box.threads.find((item) => item.listingId === id);
  if (!thread) {
    const car = savedCars(plan).find((item) => item.offer.id === id);
    if (!car?.offer.quote) return false;
    const reference = referenceKey(car.offer.reference);
    return uncheckedMail(box) || noticesFor(plan, id).some((item) => !item.reviewed) ||
      box.held.some(({ message, dismissed, reason }) => !dismissed &&
        (reason === "unreadable" || mailReferences(message).includes(reference)));
  }
  const active = thread.messages.find((item) => item.decision !== "ignored");
  return uncheckedMail(box) || !!thread.withdrawn || thread.messages.some((item) => item.decision === "pending") ||
    active?.decision === "applied" && unverifiedHistory(active, thread, box.address) ||
    !!otherConversation(plan, thread) ||
    box.held.some(({ message, dismissed, reason }) => !dismissed && (reason === "unreadable" || relatedMail(message, thread)));
}
