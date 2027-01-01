import { currentSource, changedApproval } from "./evidence";
import { cheaperUnresolved, productQuestion, registrationQuestion, requiredProducts, taxReversal } from "../garage/decision";
import { differentArea } from "../garage/registrationZip";
import { vehicleConflict } from "../garage/vehicleConflict";
import { usedMessages, waitingInGarage } from "../garage/outreach";
import { cents, type Plan } from "../garage/model";
import { filedReply } from "./requests";
import { priceGap } from "../garage/priceGap";
import { reconciledCosts, type Check } from "../garage/review";
import type { Entry } from "../garage/workspace";
import { checkTiming, decide, namesStock, replyBody, type Decision, type Reading, type Timing } from "./review";
import { pendingRestriction, quotedHold } from "./replyHistory";
import { missingApprovedFile, missingFile } from "./fileHint";
import { filesPending, separatePrices } from "./fileSections";
import { versionsPending } from "./versions";
import { otherConversation, uncheckedMail, type Thread } from "./schema";
import {
  alreadyAsked, awaiting, concerns, declined, draftFor, garageQuote, holdPrice, latest, mailbox, matchingCar, pending, sendBlock, unresolved,
} from "./workflow";

export function cashSummary(plan: Plan, checks: Check[] | undefined, affected: string[]) {
  const timing = new Map<string, Timing>();
  const unconfirmed = new Map<string, { detail: string; excerpt?: string; question: string }>();
  for (const check of checks ?? []) {
    if (!check.issues.length || affected.includes(check.id) || holdPrice(plan, check.id)) continue;
    const thread = plan.shopping?.threads.find((t) => t.listingId === check.id);
    const quote = thread && matchingCar(plan, thread)?.offer.quote;
    if (!thread || !quote?.reviewed || !currentSource(thread, quote.source)) continue;
    // An old approval proves which text was saved. It does not prove
    // that the dealer actually offered those terms. Check this before
    // the deadline, and keep the dealer's text out of the question.
    const issue = check.issues.find((i) => i.code === "unconfirmed");
    if (issue) {
      unconfirmed.set(check.id, {
        detail: issue.detail,
        excerpt: issue.excerpts?.find((s) => s.trim() && quote.source.includes(s)),
        question: "Is stock " + thread.reference + " still available? If so, please send your approved, itemized cash " +
          "out-the-door price for registration ZIP " + mailbox(plan).zip + ", including all required charges, conditions and the expiration date.",
      });
      continue;
    }
    const reminder = checkTiming(thread, check, quote.source);
    if (reminder) timing.set(check.id, reminder);
  }
  const ranked = (checks ?? []).flatMap((check) => {
    const car = plan.listings.find((item) => item.offer.id === check.id);
    if (!car?.offer.quote?.reviewed || !car.offer.quote.source.trim() || !check.rank || check.status !== "ready" || check.issues.length ||
      check.effective_terms !== "cash" || affected.includes(check.id) || holdPrice(plan, check.id) ||
      !reconciledCosts(car.offer.quote, check)) return [];
    return [{ ...car, check }];
  }).sort((a, b) => a.check.rank! - b.check.rank!);
  const best = ranked.find((entry) => entry.check.rank === 1);
  const gap = best ? priceGap(best, ranked[1]) : null;
  return { best, ranked, gap, timing, unconfirmed };
}
export type CashSummary = ReturnType<typeof cashSummary>;

// A lower number may justify a question. Never turn it into a savings claim
// or a counteroffer. Neither a subject line nor a quoted history proves stock.
export function leadFor(plan: Plan, thread: Thread, reading: Reading, best?: Entry) {
  const car = matchingCar(plan, thread);
  const mail = pending(thread);
  if (!mail || !car || !best) return null;
  const decision = decide(plan, thread, reading);
  if (decision.kind !== "clarify" || decision.timing) return null;
  const body = replyBody(mail, reading.section, thread);
  if (!body || !namesStock(body, thread.reference)) return null;
  const entry = { ...car, offer: { ...car.offer, quote: reading.quote }, check: reading.check };
  const lead = cheaperUnresolved(best, entry);
  return lead ? { ...lead, entry } : null;
}

export function priceChange(plan: Plan, thread: Thread, reading: Reading) {
  const previous = matchingCar(plan, thread)?.offer.quote;
  const total = reading.quote.claimed_otd;
  if (!previous?.reviewed || !previous.source.trim() || !previous.claimed_otd || previous.terms !== "cash" || !total ||
    decide(plan, thread, reading).kind !== "review") return null;
  return { prior: previous.claimed_otd, cents: cents(total) - cents(previous.claimed_otd) };
}

export function savedPrice(thread: Thread, summary: CashSummary) {
  const entry = summary.ranked.find((item) => item.offer.id === thread.listingId);
  if (!entry?.offer.quote || !currentSource(thread, entry.offer.quote.source)) return;
  const quote = entry.offer.quote;
  const products = requiredProducts(quote, entry.check);
  const gap = summary.gap;
  const tax = (gap?.higher === entry || gap?.lower === entry) && taxReversal(gap) ? gap : null;
  const question = tax ? registrationQuestion : products ? productQuestion : undefined;
  return { entry, products, tax, question };
}

export function sellerStatus(plan: Plan, thread: Thread, decision?: Decision, summary?: CashSummary) {
  if (unresolved(thread)) return "Check submission";
  if (thread.withdrawn) return "Retired";
  const car = matchingCar(plan, thread);
  if (!car) return "Check listing";
  if (thread.optedOut || thread.closed) return "Contact stopped";
  if (thread.readOnly) return "Review only";
  if (pendingRestriction(plan, thread)) return "Contact paused";
  const box = mailbox(plan);
  if (uncheckedMail(box)) return "Check remaining mail";
  if (concerns(box, thread).length) return "Review held mail";
  if (otherConversation(plan, thread)) return "Check stock number";
  if (missingApprovedFile(thread)) return "Missing attachment";
  if (quotedHold(thread, box.address)) return "Check quoted text";
  if (changedApproval(box, thread, car)) return "Check saved price";
  if (!pending(thread) && car.needsNewQuote) return "New quote needed";
  if (!pending(thread) && vehicleConflict(car)) return "Check car";
  if (!pending(thread) && differentArea(car, box.zip)) return "Check ZIP";
  if (waitingInGarage(car, thread) || awaiting(thread)) return "Waiting for reply";
  if (filedReply(thread) && !pending(thread) && !declined(thread)) {
    return thread.draft ? "Draft saved" : "Reply set aside";
  }
  if (decision?.kind === "withdrawn") return "Check availability";
  if (decision?.kind === "sequence") return "Check replies";
  if (decision?.top) return "Check latest reply";
  if (decision?.kind === "hold") return "Check terms";
  if (summary?.unconfirmed.has(thread.listingId)) return "Check saved price";
  if (decision?.timing || summary?.timing.has(thread.listingId)) return "Confirm deadline";
  if (decision?.kind === "review") return "Review price";
  if (decision?.cashNeeded) return "Cash price needed";
  const mail = pending(thread);
  if (mail?.htmlWarning) return "Check original email";
  if (mail && versionsPending(mail)) return "Check versions";
  if (mail && separatePrices(mail)) return "Check separate prices";
  if (mail && filesPending(mail)) return missingFile(mail) ? "Missing attachment" : "Check attachments";
  if (mail) return "Review reply";
  if (usedMessages(thread) >= 3) return "Message limit reached";
  if (car.draft) return "Draft in garage";
  if (thread.garageCount && !latest(thread) && !garageQuote(plan, thread)) return "Request recorded";
  if (declined(thread)) return "Draft set aside";
  if (latest(thread)?.decision === "applied") return "Price saved";
  if (garageQuote(plan, thread)) {
    if (thread.draft) return "Draft saved";
    return summary && savedPrice(thread, summary) ? "Price in garage" : "Check saved offer";
  }
  if (mailbox(plan).phase !== "active") return "No outreach";
  return thread.draft ? "Draft saved" : "Draft ready";
}

export function needsAttention(plan: Plan, thread: Thread, summary?: CashSummary) {
  const recheck = (summary?.timing.has(thread.listingId) || summary?.unconfirmed.has(thread.listingId)) &&
    !thread.closed && !declined(thread);
  return !!unresolved(thread) || !!(!thread.closed && !thread.readOnly && pendingRestriction(plan, thread)) || !!(!thread.withdrawn && matchingCar(plan, thread) &&
    (otherConversation(plan, thread) || missingApprovedFile(thread) || quotedHold(thread, mailbox(plan).address) ||
      changedApproval(mailbox(plan), thread, matchingCar(plan, thread)) || (pending(thread) || recheck) && !awaiting(thread)));
}

export type DraftItem = {
  listingId: string; source: string | null; question?: string;
};

// The buyer can consider initial requests and specific missing information
// together. Never queue speculative final asks, withdrawn cars or commitments.
export function draftQueue(plan: Plan, readings: (Reading | undefined)[]): DraftItem[] {
  const box = mailbox(plan);
  if (uncheckedMail(box) || box.threads.some(unresolved)) return [];
  return box.threads.flatMap((thread): DraftItem[] => {
    const { listingId } = thread;
    if (thread.messages[0]?.decision === "ignored" || sendBlock(plan, thread)) return [];
    const message = latest(thread);
    if (!message) return garageQuote(plan, thread) ? [] : [{ listingId, source: null }];
    if (message.decision !== "pending") return [];
    const reading = readings.find((r) => r?.id === message.id);
    if (!reading || reading.ai || reading.section) return [];
    const decision = decide(plan, thread, reading);
    if (decision.kind !== "clarify" || !decision.question) return [];
    if (alreadyAsked(thread, draftFor(plan, listingId, decision.question).body)) return [];
    return [{ listingId, source: message.id, question: decision.question }];
  });
}


export function nextDecision(plan: Plan, open: Thread, summary?: CashSummary) {
  const { threads } = mailbox(plan);
  const index = threads.findIndex((t) => t.listingId === open.listingId);
  const others = [...threads.slice(index + 1), ...threads.slice(0, index)];
  return others.find(unresolved) ?? others.find((t) => needsAttention(plan, t, summary)) ??
    others.find((t) => !sendBlock(plan, t) && (t.draft || (!latest(t) && !garageQuote(plan, t)))) ?? others[0];
}
