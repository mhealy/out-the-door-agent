import { filedReply } from "./requests";
import { requiredProducts, taxReversal } from "../garage/decision";
import { waitingInGarage } from "../garage/outreach";
import type { Plan } from "../garage/model";
import { dateOfPrice, priceAge } from "../garage/priceDate";
import { referenceKey } from "../garage/vehicleReference";
import type { Entry } from "../garage/workspace";
import { dateText, dateTimeText, money } from "../garage/ui";
import { areaWarning, differentArea, missingTerms } from "../garage/registrationZip";
import { vehicleConflict } from "../garage/vehicleConflict";
import { leadFor, priceChange, type CashSummary } from "./attention";
import { decide, type Reading } from "./review";
import { changedApproval } from "./evidence";
import { missingApprovedFile, missingFile } from "./fileHint";
import { filesPending, separatePrices } from "./fileSections";
import { versionsPending } from "./versions";
import { pendingRestriction, quotedHold } from "./replyHistory";
import { otherConversation, referenceSchema, uncheckedMail, type Thread } from "./schema";
import {
  actionableHolds, alreadyAsked, awaiting, concerns, declined, draftFor, garageQuote, latest, mailbox, matchingCar, needsDealerText, pending, sendBlock, unresolved,
} from "./workflow";

type Focus = "check" | "write" | "current" | "waiting" | "closed";
type DecisionLine = {
  focus: Focus; action: string; detail: string; amount?: string; through?: string | null;
  date?: string; rank?: number;
};
type Row = DecisionLine & { id: string; dealer: string; vehicle: string; reference: string; garage?: boolean };
const priority: Record<Focus, number> = { check: 1, current: 2, write: 3, waiting: 4, closed: 5 };

function replyLine(plan: Plan, thread: Thread, reading: Reading | undefined, cash: CashSummary): DecisionLine {
  const check = (action: string, detail: string): DecisionLine => ({ focus: "check", action, detail });
  if (!reading || reading.id !== pending(thread)?.id || reading.section || reading.ai) {
    return check("Check reply", "Open this conversation to verify the latest terms.");
  }
  const result = decide(plan, thread, reading);
  if (result.kind === "clarify" && result.question &&
    alreadyAsked(thread, draftFor(plan, thread.listingId, result.question).body)) {
    return check("Already asked", "This question is still open. Check the reply before writing again.");
  }
  if (result.timing) return timingLine(result.timing.end);
  if (result.kind === "withdrawn") return check("Check availability", "The vehicle may be sold or the price withdrawn.");
  if (result.kind === "correction") return check(result.title, "Check the figures against the original before writing back.");
  if (result.kind === "sequence") return check(result.title, "Verify all outstanding terms before using the latest reply.");
  if (result.kind === "hold") return check(result.title, "Read the original before responding. Price on hold.");
  if (result.kind === "note") return check("Check the update", "Verify that the terms are unchanged. No follow-up drafted.");
  if (result.kind === "review") {
    const change = priceChange(plan, thread, reading);
    const difference = change?.cents ? money(Math.abs(change.cents) / 100) +
      (change.cents > 0 ? " higher." : " lower.") : "";
    return {
      ...check("Review price", (difference && difference + " ") + "Check the written terms before comparing."),
      amount: reading.quote.claimed_otd ?? undefined, through: reading.check.valid_through,
    };
  }
  const lead = leadFor(plan, thread, reading, cash.best);
  const printed = reading.check.written_lines;
  if (printed && Number(printed.difference)) {
    return check("Check the printed total", money(Math.abs(Number(printed.difference))) +
      " difference between the printed total and listed items. Confirm which lines apply.");
  }
  const reason = result.cashNeeded ? "Confirm the cash price without conditions." :
    reading.check.issues.some((item) => item.code === "math") ? "Ask for the difference to be itemized." :
      "Ask for a current itemized cash total.";
  if (lead) {
    return {
      ...check("Outside the ranking", money(lead.difference / 100) + " lower on paper. " + reason),
      amount: lead.total,
    };
  }
  return check(result.title, reason);
}

// Only the structured date can enter the brief. Cutoff excerpts and
// other parts of the dealer's original email stay in the inbox.
function timingLine(end: string | null): DecisionLine {
  return { focus: "check", action: "Confirm deadline", detail: (end ? "End date " + end + ". " : "") +
    "On hold by UTC day. Verify the dealer’s cutoff time and time zone." };
}

function quoteFacts(plan: Plan, entry: Entry) {
  return {
    rank: entry.check.rank ?? undefined,
    amount: entry.check.calculated_total ?? undefined,
    through: entry.check.valid_through,
    date: entry.check.valid_through ? undefined : priceAge(dateOfPrice(plan, entry)),
  };
}

function reviewedLine(plan: Plan, cash: CashSummary, entry: Entry, waiting = false): DecisionLine {
  const products = requiredProducts(entry.offer.quote, entry.check);
  const tax = cash.gap && [cash.gap.lower, cash.gap.higher].includes(entry) && taxReversal(cash.gap);
  const detail = tax ? "Sales tax reverses the order. Confirm the registration basis." :
    products ? money(products.amount / 100) + " in required products included." :
    waiting ? "A follow-up is on record. Check for new terms." : "Reconfirm availability and the written total.";
  return { focus: "current", action: "Reviewed cash quote", detail, ...quoteFacts(plan, entry) };
}

function decisionLine(plan: Plan, thread: Thread, reading: Reading | undefined, cash: CashSummary): DecisionLine {
  const box = mailbox(plan);
  if (unresolved(thread)) return { focus: "check", action: "Verify submission",
    detail: "Check the receipt before sending anything else. Do not send another copy." };
  if (thread.withdrawn) return { focus: "closed", action: "Retired", detail: "Out of comparison. Contact ended." };
  const current = matchingCar(plan, thread);
  if (!current) return { focus: "closed", action: "Listing changed",
    detail: "Check the original car in My garage before using these messages." };
  if (thread.closed || thread.readOnly || box.phase === "stopped") {
    const action = thread.closed ? "Contact stopped" : thread.readOnly ? "Review only" : "Outreach ended";
    return pending(thread) ? { focus: "check", action, detail: "Check the latest terms. No further outreach." } :
      { focus: "closed", action, detail: "No further outreach." };
  }
  if (pendingRestriction(plan, thread)) return { focus: "check", action: "Contact paused",
    detail: "Review the dealer’s limits in the inbox. Nothing resumes automatically." };
  if (uncheckedMail(box)) return { focus: "check", action: "Check remaining mail",
    detail: "Finish checking the original mailbox before relying on this price." };
  if (otherConversation(plan, thread)) return { focus: "check", action: "Check stock number",
    detail: "A different dealer’s message mentions this car. Verify both conversations." };
  if (concerns(box, thread).length) return { focus: "check", action: "Review held mail",
    detail: "Verify the sender and message independently before relying on this offer." };
  const mail = pending(thread);
  if (mail?.htmlWarning) return { focus: "check", action: "Check original email",
    detail: "Formatting or a picture could change the offer. Get a complete price in plain text." };
  if (missingApprovedFile(thread) || mail && missingFile(mail) && !mail.fileReview) return {
    focus: "check", action: "Check missing attachment", detail: "This price is on hold. Get the complete written terms." };
  if (quotedHold(thread, box.address)) return { focus: "check", action: "Check quoted text",
    detail: "Terms inside earlier messages could affect this price. Verify the complete offer." };
  if (changedApproval(box, thread, current)) return { focus: "check", action: "Check saved price",
    detail: "The saved price is on hold. Verify the full current offer in the original inbox." };
  if (mail && versionsPending(mail)) return { focus: "check", action: "Check email versions",
    detail: "The plain text and HTML versions differ. Check the complete terms." };
  if (mail && separatePrices(mail)) return { focus: "check", action: "Check separate prices",
    detail: "Multiple attachments may quote prices. Ask for one current itemized offer." };
  if (mail && filesPending(mail)) return { focus: "check", action: "Check attachments",
    detail: "Review every file and the cover message for changes to the offer." };
  if (mail) {
    if (awaiting(thread)) return { focus: "waiting", action: "Waiting for clarification",
      detail: "A follow-up is on record. The prior price remains on hold." };
    const line = replyLine(plan, thread, reading, cash);
    if (box.phase !== "active") return {
      ...line, detail: "Outreach is paused. Check the written terms.",
    };
    return line;
  }
  if (current.needsNewQuote) return { focus: "check", action: "New quote needed",
    detail: missingTerms(current) + " Get new written terms before comparing." };
  if (vehicleConflict(current)) return { focus: "check", action: "Check the car",
    detail: "The written quote appears to describe a different car. Check the original worksheet." };
  if (differentArea(current, box.zip)) return { focus: "check", action: "Check the ZIP", detail: areaWarning };
  if (cash.unconfirmed.has(thread.listingId)) return { focus: "check", action: "Check saved price",
    detail: "The saved price is on hold. Get a current written offer from the dealer." };
  const timing = cash.timing.get(thread.listingId);
  if (timing) return timingLine(timing.end);
  const saved = cash.ranked.find((entry) => entry.offer.id === thread.listingId);
  if (saved) return reviewedLine(plan, cash, saved, awaiting(thread));
  if (needsDealerText(current)) return {
    focus: "check", action: "Get written terms", detail: "Add the original dealer text to check the saved price and conditions.",
  };
  if (garageQuote(plan, thread)) return { focus: "check", action: "Check saved offer",
    detail: "Review the original garage quote and its conditions in Compare." };
  if (latest(thread)?.decision === "applied") return { focus: "check", action: "Recheck the quote",
    detail: "A saved price needs a current comparison. Check its date and terms." };
  if (waitingInGarage(current, thread) || awaiting(thread)) return { focus: "waiting", action: "Waiting for a reply", detail: "Submission does not confirm delivery." };
  if (declined(thread)) return { focus: "waiting", action: "Draft set aside", detail: "No new message was sent." };
  if (sendBlock(plan, thread)) return { focus: "waiting", action: "Outreach on hold", detail: "Check the conversation before writing." };
  if (filedReply(thread)) return {
    focus: "check", action: "Reply set aside", detail: "Review the latest reply in your inbox before deciding whether to respond.",
  };
  return { focus: "write", action: "Review request", detail: "Check the address and request an itemized cash quote." };
}

// Only these display fields can reach the offline document. No message text,
// arbitrary issue excerpts, saved notes, purchase title, budget or addresses.
function label(value: string) {
  return value.replace(/\S+@\S+/g, "[address omitted]").replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ");
}

export function buildBrief(plan: Plan, summary: CashSummary, readings: (Reading | undefined)[], asOf?: string) {
  const box = mailbox(plan);
  const cash: CashSummary = asOf ? summary : { best: undefined, ranked: [], gap: null, timing: new Map(), unconfirmed: new Map() };
  const { best, ranked, gap } = cash;
  // The headline covers the whole garage. Match each eligible price
  // once, preserving any separate advice about contacting its dealer.
  const remaining = new Map(ranked.map((entry) => [entry.offer.id, entry]));
  const rows: Row[] = box.threads.map((thread) => {
    const id = thread.listingId;
    const reading = readings.find((reading) => reading?.check.id === id);
    const line = decisionLine(plan, thread, reading, cash);
    const price = remaining.get(id);
    const matched = price && matchingCar(plan, thread);
    if (matched) remaining.delete(id);
    return { ...line, ...(matched && line.focus !== "current" && quoteFacts(plan, price)),
      id, dealer: label(thread.dealer), vehicle: label(thread.vehicle), reference: thread.reference };
  });
  for (const [id, entry] of remaining) {
    // Offer references in the garage may contain arbitrary prose. Only
    // take an identifier that would be allowed in a shopping thread.
    const reference = referenceSchema.safeParse(referenceKey(entry.offer.reference));
    rows.push({ ...reviewedLine(plan, cash, entry), garage: true, id, dealer: label(entry.dealer),
      vehicle: label(entry.vehicle), reference: reference.success ? reference.data : "Check vehicle ID" });
  }
  const order = (row: Row) => row.action === "Verify submission" ? 0 : priority[row.focus];
  rows.sort((a, b) => order(a) - order(b) || (a.rank ?? rows.length + 1) - (b.rank ?? rows.length + 1));
  const title = ranked.length === 1 ? "One reviewed cash quote" : gap?.difference === 0 ? "Tied for lowest cash price" :
    "Lowest of " + ranked.length + " reviewed cash quotes";
  return {
    practice: box.mode === "practice", rows, asOf, checkedAt: box.checkedAt, more: uncheckedMail(box),
    held: actionableHolds(box).length, decisions: rows.filter((row) => row.focus === "check").length,
    headline: best ? money(best.check.calculated_total) + " · " + label(best.dealer) :
      asOf ? "No verified cash prices yet" : "Recheck prices in Compare",
    caption: best ? title + (gap?.caution ? ". Check vehicle differences." : "") :
      "Review the written terms before choosing a dealer.",
  };
}
export type Brief = ReturnType<typeof buildBrief>;

function escape(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

// A submission warning or contact stop is separate from the garage
// price. Never print the price as the amount sent or refused.
export function rowTitles(row: Row) {
  if (!row.amount) return [row.action];
  const suffix = " · " + money(row.amount);
  return row.rank && row.focus !== "current" ? [row.action, "Reviewed cash quote" + suffix] : [row.action + suffix];
}

export function savedBrief(brief: Brief, at: string) {
  const e = escape;
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1"><title>Shopping brief · OutTheDoor</title>' +
    '<style>*{box-sizing:border-box}body{margin:auto;padding:22px 16px;max-width:670px;overflow-wrap:anywhere;' +
    'font:16px/1.5 system-ui,sans-serif;color:#143c34;background:#f4f8f6}header,article,aside{padding:16px;border-radius:15px;margin:14px 0}' +
    'header{background:#11483d;color:white}h1,h2,p{margin:0}h1{font-size:25px;line-height:1.25;margin:5px 0}h2{font-size:18px}' +
    'aside{background:#fff4dc;color:#673e14}aside,p{font-size:15px}small,time{display:block;font-size:14px}article{background:white;border:1px solid #dae6dd;break-inside:avoid}' +
    'article b{display:block;margin:8px 0 3px}article small{color:#405f57}.check{border-left:5px solid #c56d21}.current{border-left:5px solid #19825c}' +
    '@media print{body,header{background:white;color:#163731}}</style></head><body><main>' +
    '<b>OutTheDoor · Shopping brief' + (brief.practice ? ' · Practice' : '') + '</b>' +
    '<time datetime="' + e(at) + '">Saved copy · ' + e(dateTimeText(at)) + '</time>' +
    '<header><small>Cash comparison</small><h1>' + e(brief.headline) + '</h1><p>' + e(brief.caption) + '</p></header>' +
    '<aside><b>This copy cannot update.</b> Check for later replies, expiry and changed terms before you sign.' +
    (brief.checkedAt ? '<time>Mailbox checked ' + e(dateTimeText(brief.checkedAt)) + '</time>' : '') +
    (brief.more ? '<p>More mail to check.</p>' : '') + (brief.held ? '<p>Held messages · ' + brief.held + '</p>' : '') +
    '</aside><h2>Vehicles · ' + brief.rows.length + '</h2>' +
    brief.rows.map((row) => '<article class="' + e(row.focus) + '"><h2>' + e(row.dealer) + '</h2><small>' +
      e(row.vehicle) + ' · ' + e(row.reference) + '</small>' +
      rowTitles(row).map((title) => '<b>' + e(title) + '</b>').join("") + '<p>' + e(row.detail) + '</p>' +
      (row.through ? '<small>Valid through ' + e(dateText(row.through)) + '</small>' :
        row.date ? '<small>' + e(row.date) + ' · Check expiry</small>' : '') + '</article>').join("") +
    '<small>Private reference only. Keep a separate purchase backup for restoring the garage.</small></main></body></html>';
}
