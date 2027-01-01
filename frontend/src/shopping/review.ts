import { checkZip } from "../garage/registrationZip";
import { decisionRequest } from "./buyerDecision";
import type { ReplyPurpose } from "./buyerReply";
import { evidence, replyBody } from "./evidence";
import { amountSchema, cents, planSchema, quoteSchema, type Charge, type Plan, type Quote } from "../garage/model";
import { printedChoice, printedQuestion } from "../garage/printedChoice";
import { anchors } from "../garage/source";
import { matchesWrittenLines } from "../garage/writtenLines";
import { costQuestion, firstQuestion, keepRevision, shortReply } from "../garage/quick";
import { findDetails, removeDetails } from "../garage/privacy";
import { readQuote, type OmittedField } from "../garage/quoteReader";
import { needsOnlyReview, type Check } from "../garage/review";
import { checkOffers } from "../garage/api";
import { money } from "../garage/ui";
import { mentionedReferences, referenceKey, vinWarning } from "../garage/vehicleReference";
import { otherConversation, uncheckedMail, type Thread, type IncomingMail } from "./schema";
import { vehicleConflict, vehicleWarning } from "../garage/vehicleConflict";
import { changedVin, checkIdentifiers, confirmsVehicle, subjectCheck, type VehicleCheck } from "./quoteIdentity";
import { namesAnotherCar } from "./priceHolds";
import { filesPending, separatePrices } from "./fileSections";
import { versionsPending } from "./versions";
import { replyPosition, topReply, unverifiedHistory, type InlineAnswer } from "./replyHistory";
import { priceSubject } from "./requests";
import { repeatsBuyerBid } from "./counteroffer";
import { hasBreakdown, mayHavePrice, onlyCashTerms, questionForRows, termsToCheck } from "./clarification";
import { confirmationFor, confirmsQuote, type Confirmation } from "./confirmation";
import { feeSentence, unassignedRows } from "./unassigned";
import { changeThread, concerns, getThread, mailbox, matchingCar, needsEarlierCheck, pending, retireDraft } from "./workflow";

export type Reading = {
  id: string; quote: Quote; check: Check; reference: string; day: string;
  section?: boolean; ai?: boolean; omitted?: OmittedField[];
  confirmation?: Confirmation; copiedRequest?: string;
};
export type Decision = {
  kind: "withdrawn" | "hold" | "sequence" | "correction" | "clarify" | "review" | "note";
  title: string; reason: string; question?: string; cashNeeded?: boolean; timing?: Timing; top?: string; inline?: InlineAnswer[];
  vinChange?: ReturnType<typeof changedVin>;
  otherZip?: string;
  feeExcerpt?: string;
  vehicleCheck?: VehicleCheck; confirmCash?: boolean; checkRows?: boolean; reply?: ReplyPurpose;
};

export { newestSection } from "./versions";

export { evidence, replyBody };

export function aiPreview(source: string) {
  const details = findDetails(source);
  try {
    return { count: details.length, text: removeDetails(source, details) };
  } catch {
    // Replacement labels may exceed the input limit. Never retry with raw mail.
    return null;
  }
}

export async function inspect(zip: string, thread: Thread, mail: IncomingMail, signal: AbortSignal, section = false, shared?: string): Promise<Reading> {
  const source = evidence(mail, section, thread);
  const copiedRequest = section ? topReply(mail, thread)?.copiedRequest : undefined;
  const ai = shared !== undefined;
  if (ai && (!shared || shared !== aiPreview(source)?.text)) {
    throw new Error("The reply changed. Check the text again before sharing.");
  }
  const draft = await readQuote(shared ?? source, ai ? "openai" : "local", signal, { keepSupportedFields: ai });
  // A model can suggest figures from the approved excerpt only. Re-run the
  // normal comparison against the complete source for this selected reply.
  const result = await checkFigures(zip, thread, { ...draft.quote, source }, signal);
  return { id: mail.id, reference: draft.reference, section, copiedRequest, ai, omitted: draft.omitted_fields, ...result };
}

// Only the unchanged worksheet supplies figures. Permit exactly one
// interpretation, then rerun the full comparison against the original.
function confirmedWorksheet({ quote, check }: Reading, proof: Confirmation): Quote | undefined {
  if (proof.through) {
    const cash = { ...quote, terms: "cash" as const };
    if (onlyCashTerms(quote, check) && check.valid_through === proof.through && confirmsQuote(proof, cash)) return cash;
  } else {
    const printed = printedChoice(quote, check);
    if (printed?.kind === "total" && cents(printed.amount) === cents(proof.amount)) {
      return { ...quote, claimed_otd: printed.amount };
    }
  }
}

export async function inspectCurrent(plan: Plan, thread: Thread, mail: IncomingMail, signal: AbortSignal, section: boolean) {
  const zip = mailbox(plan).zip;
  const confirmation = confirmationFor(thread, zip, section);
  if (confirmation && mail.id === thread.messages[0].id) {
    const sheet = await inspect(zip, thread, thread.messages[1], signal);
    const quote = confirmedWorksheet(sheet, confirmation);
    const car = matchingCar(plan, thread);
    if (car && quote && namesStock(thread.messages[1].body, referenceKey(thread.reference)) &&
      !unverifiedHistory(thread.messages[1], thread, mailbox(plan).address) &&
      checkZip(sheet.quote.source, zip, thread.dealer).match) {
      const result = await checkFigures(zip, thread, quote, signal);
      // Cache only the evidence. The decision always uses current mailbox
      // holds, even when a batch or a sender review finishes afterwards.
      if (needsOnlyReview({ ...car.offer, quote: result.quote }, result.check)) {
        return { ...sheet, ...result, id: mail.id, section, confirmation,
          copiedRequest: section ? topReply(mail, thread)?.copiedRequest : undefined };
      }
    }
  }
  return inspect(zip, thread, mail, signal, section);
}

async function checkFigures(zip: string, thread: Thread, quote: Quote, signal?: AbortSignal) {
  // Keep the clock for this tab separate from the server's eligibility date.
  const day = new Date().toISOString().slice(0, 10);
  const offers = [{ id: thread.listingId, advertised_price: null, reference: thread.reference, quote }];
  const check = (await checkOffers(offers, zip, signal)).results[0];
  return { day, quote, check };
}

// The service owns eligibility. Offer the retirement action only on a
// specific statement of withdrawal, not every use of the word "sold".
// Keep the local fallback as narrow as the matching exception in quote_availability.
const included = "(?:a (?:full |factory )?warranty|(?:two|2) keys|a spare(?: tire| wheel| key)?)";
const withItems = `with ${included}(?: and ${included})?`;
const description = String.raw`(?<=(?:\bis|[’']s) sold) (?:${withItems}|subject to prior sale|(?:new|as[ -]is)(?:,? ${withItems})?)(?=[.!?;]|$)`;
const sold = String.raw`sold\b(?! separately|${description}|(?<!\b(?:was|been|has|already|just) sold) as[ -]is(?=[.!?;]|$))`;
const withdrawal = new RegExp(String.raw`\b(?:${sold}|gone|out of stock|(?:no longer|isn['’]t|not) (?:in stock|available|valid)|withdraw(?:n)?|withdrew|rescinded|retracted|off the table|disregard|(?:do not|don['’]t) (?:use|rely on))\b`, "i");
const soldCar = new RegExp(String.raw`\b(?:vehicle|car|truck|this one|that one|stock\s*#?\s*[a-z0-9./_-]+\d[a-z0-9./_-]*) (?:(?:has|is|was|just|already|been) ){0,3}${sold}`, "i");
const hold = (title: string, reason: string, reply?: ReplyPurpose): Decision => ({ kind: "hold", title, reason, reply });

// Avoid chasing a dealer who just confirmed receipt or an appointment.
// This changes the proposed action only. No reply can dismiss itself.
const acknowledgment = /\b(?:automatic reply|auto[- ]?response|out of (?:the )?office|appointment|please allow|(?:message|request|inquiry) (?:has been |was )?received|(?:received|got) your (?:email|message|request|inquiry)|(?:get back to|be in touch with|contact|reach out to) you (?:soon|shortly|tomorrow)|(?:will|['’]ll) (?:send|email|prepare|work on)\b.{0,50}\b(?:quote|price|pricing|figures))\b/i;

// Classify only the proposed action, never remove anything from the price
// evidence. Match complete contact lines so "is 28320" cannot become a ZIP.
const telephone = /^(?:(?:phone|tel|cell|direct|office)[:. ]+)?(?:\+?1[ .-]?)?(?:\(\d{3}\) ?|\d{3}[ .-])\d{3}[ .-]\d{4}$/i;
const street = /^(?:[\p{L} .&'-]{1,50}, )?\d{1,6} [\p{L} .'-]{1,48} (?:ave|avenue|rd|road|st|street|dr|drive|blvd|boulevard|way|lane|ln)\.?(?:,? (?:suite|ste\.?) \d{1,5})?(?:, [\p{L} .'-]{1,50})?$/iu;
const locationLine = /, (?:AK|AL|AR|AZ|CA|CO|CT|DC|DE|FL|GA|HI|IA|ID|IL|IN|KS|KY|LA|MA|MD|ME|MI|MN|MO|MS|MT|NC|ND|NE|NH|NJ|NM|NV|NY|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VA|VT|WA|WI|WV|WY) \d{5}(?:-\d{4})?$/;
const dealTerms = /[$€£%]|\b(?:fees?|tax\w*|per month|a month|monthly|payments?|total|deposit|financ\w*|bank|loan|trade|rebate|discount|qualif\w*|extra|plus|costs?|require\w*|subject to)\b/i;
const changes = /\b(?:unavailable|no longer|not valid|changed?|revis\w*|withdraw\w*|correct\w*|expires?|ended|went up|increas\w*|raised|reduced)\b/i;

function receipt(source: string, automatic?: boolean) {
  if (!acknowledgment.test(source) && !(automatic && /\b(?:thank|thanks|team|office|contact|message)\b/i.test(source))) return false;
  if (dealTerms.test(source) || changes.test(source) || withdrawal.test(source)) return false;
  return source.split("\n").every((raw) => {
    const line = raw.trim().replace(/[ \t]+/g, " ");
    const address = line.replace(locationLine, "");
    return !/\b\d[\d,]{2,}\b/.test(line) || telephone.test(line) || street.test(address) ||
      address !== line && /^[\p{L} .'-]{1,50}$/u.test(address);
  });
}

export function namesStock(body: string, key: string) {
  // A pasted subject must not count as the dealer naming the car.
  const words = body.replace(/^[ \t]*(?:subject:|(?:re:\s*)*written cash price · ).*$/gim, "");
  return words.toUpperCase().split(/[^A-Z0-9._/-]+/).some((token) => token.replace(/\.$/, "") === key) ||
    mentionedReferences(words).includes(key);
}

export type Timing = {
  detail: string; excerpt?: string; question: string; end: string | null;
};

export function checkTiming(thread: Thread, check: Check, source: string): Timing | undefined {
  const issue = check.issues.find((i) => i.code === "expired" || i.code === "not_started" ||
    i.code === "deadline" && !i.input);
  if (!issue) return;
  return {
    detail: issue.detail, end: check.valid_through,
    excerpt: issue.excerpts?.find((text) => text.trim() && source.includes(text)),
    question: "Is your cash out-the-door price for stock " + thread.reference +
      " available now without dealer financing or a trade-in? Please confirm the " +
      (issue.code === "expired" ? "current total, " : "") + "effective dates, cutoff time and time zone in writing.",
  };
}

const fields = {
  selling_price: "selling price", claimed_otd: "out-the-door total", dealer_fees: "dealer fees",
  government_fees: "tax or other government charges", addons: "add-ons",
};

export function omissionNotice(reading: Reading) {
  if (!reading.omitted?.length) return;
  const names = new Intl.ListFormat("en").format(reading.omitted.map((id) => fields[id]));
  return "The AI reading left out unverified amounts for " + names +
    ". Check the original reply and confirm the purchase conditions again.";
}

export function decide(plan: Plan, thread: Thread, reading: Reading): Decision {
  const mail = pending(thread);
  const box = mailbox(plan);
  const car = matchingCar(plan, thread);
  const { quote, check } = reading;
  if (reading.day !== new Date().toISOString().slice(0, 10)) {
    return hold("Recheck this reply", "A new day has started. Check the current terms before comparing.");
  }
  if (mail && separatePrices(mail)) return hold("Check separate prices", "Ask for a complete offer in one document.");
  if (mail && (versionsPending(mail) || filesPending(mail))) return hold("Check the original email", versionsPending(mail)
    ? "The HTML and plain text differ. Check both versions before relying on this price."
    : "An attachment may contain different terms. Check it in your mailbox before using any amount.");
  if (mail && unverifiedHistory(mail, thread, box.address)) return hold("Check the quoted text",
    "The quoted lines don’t match this conversation. They may contain new terms. Check the original and add one complete current reply.");
  const proof = reading.confirmation;
  const current = proof && confirmationFor(thread, box.zip, reading.section);
  if (proof && (!current || current.sheet !== proof.sheet || current.request !== proof.request ||
    current.answer !== proof.answer || current.amount !== proof.amount || current.through !== proof.through ||
    current.through && check.valid_through !== current.through || !confirmsQuote(current, quote))) {
    return hold("Check the confirmation", "The worksheet, your question or the dealer’s answer has changed.");
  }
  const document = proof ? thread.messages[1] : mail;
  const isolate = !proof && reading.section;
  const selected = mail && reading.section ? topReply(mail, thread) : undefined;
  if (!mail || mail.id !== reading.id || !car || thread.withdrawn || !document ||
    (reading.section && !selected) || reading.copiedRequest !== selected?.copiedRequest ||
    quote.source !== evidence(document, isolate, thread) || check.id !== thread.listingId) {
    return hold("Check the conversation", "The latest reply or the original listing has changed.");
  }
  const body = replyBody(document, isolate, thread);
  const key = referenceKey(thread.reference);
  const issues = check.issues.filter((item) => item.code !== "review");
  const codes = issues.map(({ code }) => code);
  const mismatch = vehicleConflict(car, quote.source);
  if (mismatch) return hold("Check the car", vehicleWarning(car, mismatch));
  const ids = mentionedReferences(quote.source);
  const other = otherConversation(plan, thread);
  const vehicleCheck = checkIdentifiers(plan, car, document, quote.source, body, reading.reference);
  const otherId = namesAnotherCar(plan, thread, mail);
  if (otherId || vehicleCheck === "conflict") {
    const vinChange = !otherId && !document.attachments && !codes.includes("history")
      ? changedVin(car, body) : undefined;
    if (vinChange) return { ...hold("Check the car",
      "The VIN changed for stock " + key + ". Confirm the exact vehicle before using either price.", "stock"), vinChange };
    return hold("Check the car", "Check the stock number and full VIN against " + key +
      ". Ask for both on the same worksheet if they don’t clearly identify this car.", "stock");
  }
  if (vehicleCheck === "unpaired") {
    return hold("Check the car", "We couldn’t link this VIN to stock " + key +
      ". Ask the dealer to put both on the same quote before comparing.", "stock");
  }
  // An explicit sale of this car can retire this conversation only.
  // The other listing keeps its own independent decision.
  const checkBoth = () => hold("Check the stock number",
    "A reply from " + other?.dealer + " mentions this car. Check both conversations before continuing.");
  if (other && !ids.includes(key)) return checkBoth();
  if (soldCar.test(quote.source) || issues.some(({ code, excerpts }) => code === "unconfirmed" &&
    excerpts?.some((text) => withdrawal.test(text)))) return {
    kind: "withdrawn", title: "This offer may be gone",
    reason: "Check the dealer’s words. If this car sold or the price was withdrawn, end contact and retire the price.",
  };
  if (other) return checkBoth();
  if (uncheckedMail(box)) return hold("Check the remaining mail", box.mode === "copy"
    ? "This backup was made before all mail was checked. Use the original browser to finish."
    : "Later replies can change this price. Finish checking your inbox first.");
  if (concerns(box, thread).length) return hold("Review held mail", "Check the address and the newest terms first.");
  const top = !reading.section && topReply(mail, thread);
  if (top && !needsEarlierCheck(thread)) return {
    kind: "hold", title: "Check the latest reply", top: evidence(mail, true, thread), inline: top.inline,
    reason: top.inline
      ? "The dealer replied between lines of your request. Check these answers against the original email before using them."
      : "The reply appears " + (replyPosition(mail) === "bottom" ? "below" : "above") + " a copy of your sent message. " +
      "Check that this excerpt includes all current terms before leaving the older lines out.",
  };
  const request = check.deposit_request ? "a payment" : decisionRequest(quote.source);
  if (request) {
    return hold("Your decision is needed", "The seller may be asking for " + request +
      ". Check the original reply first. No automatic reply is prepared.", "decline");
  }
  if (codes.includes("identity") || vinWarning(key, thread.vehicle)) {
    return hold("Check the car", "The dealer’s vehicle or stock number needs checking. Never carry this price onto a different car.");
  }
  const { other: otherZip } = checkZip(quote.source, box.zip, thread.dealer);
  if (otherZip) {
    return { ...hold("Different ZIP code", "Ask for the total for your registration ZIP before comparing.", "zip"), otherZip };
  }
  if (codes.includes("split_amount")) return hold("Check the original amount", mail.fileReview
    ? "Some digits are separated. Recheck attachments and correct the full amount against the original file."
    : "Some digits are separated. Check the original and add the complete corrected reply before comparing.");
  if (codes.includes("unconfirmed") || codes.includes("currency")) {
    return hold("Check what was offered", issues.find((issue) => ["unconfirmed", "currency"].includes(issue.code))!.detail);
  }
  if (repeatsBuyerBid(car, thread, mail, quote, body)) {
    return hold("Check what was offered", money(quote.claimed_otd) +
      " also appears in your message. Check whether the dealer agreed to it. Get their own itemized offer in writing.");
  }
  const ownSubject = mail.subject.replace(/^(?:re:\s*)+/i, "") === priceSubject(thread.reference);
  if (!quote.selling_price && !quote.claimed_otd && !check.payment_pitch && !check.restrictions?.length &&
    (thread.optedOut ? !/[$€£]|\b\d[\d,]{3,}\b/.test(body) : receipt(ownSubject ? body : quote.source, mail.autoReply))) {
    return { kind: "note", title: thread.optedOut ? "Contact stopped" : "This looks like an update",
      reason: thread.optedOut ? "This seller asked for no more emails. Check the original for changes to the offer." :
        "Check the original for changes to the deal. If it’s only a receipt, wait for the dealer’s reply. No follow-up is drafted." };
  }
  if (needsEarlierCheck(thread)) return {
    kind: "sequence", title: "Check earlier replies",
    reason: "Another message may change the terms. Check all replies before comparing this price or writing back.",
  };
  if (mail.fileReview?.text && codes.includes("unpriced_line")) return hold("Check for missing amounts",
    "Some line items have no clear amount. Recheck attachments against the original before relying on this total.");
  const labels = issues.find((issue) => issue.code === "charge_label");
  if (labels) return { kind: "correction", title: "Check the charge names", reason: labels.detail };
  const overlap = issues.find((issue) => issue.code === "charge_overlap");
  if (overlap) return { kind: "correction", title: "Check repeated charges", reason: overlap.detail };
  const subtotal = issues.find((issue) => issue.code === "subtotal");
  if (subtotal) return { kind: "correction", title: "Check the subtotal", reason: subtotal.detail };
  const omitted = omissionNotice(reading);
  if (omitted) return { kind: "correction", title: "Check the partial AI reading", reason: omitted };
  const exact = namesStock(body, key);
  const subject = !exact && !proof && subjectCheck(car, thread, mail, body);
  if ((exact || subject) && needsOnlyReview({ ...car.offer, quote }, check)) {
    if (subject) return { kind: "review", vehicleCheck: subject, title: "Confirm the car",
      reason: key + " appears only in the subject. " +
        (subject.predatesLog ? "The email is dated before you logged the request. " : "") +
        "Check the original email before assigning this quote to " + car.vehicle + "." };
    if (proof) return { kind: "review", vehicleCheck, title: "Check the dealer’s confirmation",
      reason: proof.through
        ? "The dealer answered the cash question. Check that the same worksheet, car, ZIP and date still apply."
        : "The answer matches the printed total. Verify that it confirms this worksheet and all its terms." };
    return { kind: "review", vehicleCheck, title: "Ready for your review",
      reason: vehicleCheck ? "Check that stock " + vehicleCheck.stock + " and VIN " + vehicleCheck.vin +
        " identify your " + car.vehicle + "." : "The line items match the cash total. Check the vehicle, ZIP and terms before comparing." };
  }
  if (!exact && !issues.length) return {
    kind: "clarify", title: "Confirm the stock number", reason: "The reply doesn’t identify the saved car in its text.",
    question: "Can you confirm the itemized cash price applies to stock " + key + " for registration in " + box.zip + "?",
  };
  const question = shortReply(key, codes, check.payment_pitch ? "payments" : undefined, firstQuestion(issues), !!check.valid_through);
  const timing = checkTiming(thread, check, quote.source);
  if (timing && !codes.includes("history")) return {
    kind: "clarify", title: "Confirm the deadline", reason: timing.detail, question: timing.question, timing,
  };
  const conflict = issues.find((item) => item.code === "price_conflict");
  if (conflict) return {
    kind: "clarify",
    title: conflict.topic === "deposit_basis" ? "Check the balance due" : "Confirm which total applies",
    reason: conflict.detail,
    question: "I’m checking stock " + key + " for registration in ZIP " + box.zip + ". " +
      (conflict.topic ? costQuestion[conflict.topic] : "Which total applies? How does the amount due relate to the full cash price?"),
  };
  const registrationIssue = issues.find((item) => item.code === "tax_registration");
  if (registrationIssue) return { kind: "clarify", title: "Check tax for your address", reason: registrationIssue.detail,
    question: "For stock " + key + ", please confirm the total for registration ZIP " + box.zip +
      ". What sales or use tax is included or due when I register? If none, please explain why." };
  const waiver = issues.find((issue) => issue.topic === "waiver");
  if (waiver && exact && codes.every((code) => ["partial_total", "conditional", "addons", "unassigned"].includes(code))) {
    return { kind: "clarify", title: "Check the waiver", reason: waiver.detail,
      question: "For stock " + key + " and registration ZIP " + box.zip + ", what qualifies for the waiver? " +
        "Please send the itemized cash total without the waiver, including all required fees and taxes." +
        (check.valid_through ? "" : " When does this price expire?") };
  }
  const optional = issues.find((issue) => issue.topic === "optional_products");
  if (optional && exact && codes.every((code) => ["math", "optional_total"].includes(code))) {
    return { kind: "clarify", title: "Check optional products", reason: optional.detail,
      question: "For stock " + key + ", which optional products are included? Please confirm the cash total " +
        "without optional products, including all required costs and taxes for ZIP " + box.zip + "." };
  }
  const candidate = printedChoice(quote, check);
  if (candidate?.kind === "total" && exact) {
    return { kind: "clarify", title: "Confirm the printed total",
      reason: "The rows add up. Check whether this includes every required cost before using it as the full price.",
      question: printedQuestion(money(candidate.amount), key, box.zip) };
  }
  const printed = check.written_lines;
  if (printed && Number(printed.difference) && exact && !check.restrictions?.length &&
    !firstQuestion(issues) && !codes.includes("partial_total")) {
    return { kind: "clarify", title: "Check the printed total",
      reason: "The rows on the original may include estimates or optional items.",
      question: "For stock " + key + ", I read " + money(printed.sum) +
        " in listed items and a printed total of " + money(printed.printed) +
        ". Could you confirm which lines are included and explain the " +
        money(Math.abs(Number(printed.difference))) + " difference? Please send the current itemized cash price for ZIP " + box.zip + "." };
  }
  if (!optional && codes.includes("math") && check.difference && check.calculated_total && quote.claimed_otd) {
    return { kind: "clarify", title: "The amounts differ", reason: issues.find((item) => item.code === "math")!.detail,
      question: "For stock " + key + ", the listed items add up to " + money(check.calculated_total) +
        " and the written total is " + money(quote.claimed_otd) + ". Could you itemize the " +
        money(Math.abs(Number(check.difference))) + " difference and confirm the full cash price for ZIP " + box.zip + "?" };
  }
  const ownership = issues.find((i) => i.code === "history" && i.topic === "quote_source");
  if (ownership) return {
    kind: "clarify", title: "Request a current quote", reason: ownership.detail,
    question: questionForRows(quote, check, key, box.zip, exact),
  };
  const cash = exact && termsToCheck(quote, check, key, box.zip, checkZip(body, box.zip, thread.dealer).match);
  if (cash) return { kind: "clarify", ...cash };
  const fee = exact ? feeSentence(quote, check) : undefined;
  const focused = questionForRows(quote, check, key, box.zip, exact, fee);
  if (fee && focused) return {
    kind: "clarify", title: "Check one fee", checkRows: true, feeExcerpt: fee.text, question: focused,
    reason: "This fee isn’t in the breakdown yet. If it’s a separate charge, add it once and check the total.",
  };
  const added = issues.find((issue) => issue.topic === "added_charge");
  const delivery = focused && issues.every((issue) => issue.topic === "delivery");
  const checkRows = !!focused && hasBreakdown(quote) && (!quote.claimed_otd || !quote.selling_price ||
    codes.includes("unassigned") || codes.includes("source"));
  return {
    kind: "clarify", cashNeeded: codes.includes("conditional"), checkRows,
    title: codes.includes("conditional") ? "This price has conditions" : codes.includes("expired") ? "Ask for a current price"
      : codes.includes("history") ? "Separate the latest reply"
      : added ? "Check the extra charge" : delivery ? "Check delivery costs" : "A few details are missing",
    reason: issues.find((item) => item.code === "conditional")?.detail || added?.detail || issues[0]?.detail ||
      "Confirm the current itemized cash quote in writing.",
    question: focused ?? question,
  };
}

export function correctable(plan: Plan, thread: Thread, reading: Reading) {
  if (reading.confirmation) return false;
  const mail = pending(thread);
  if (!mail || reading.check.issues.some((issue) =>
    ["expired", "not_started", "history", "identity", "unconfirmed", "currency", "split_amount"].includes(issue.code))) return false;
  const body = replyBody(mail, reading.section, thread);
  const car = matchingCar(plan, thread);
  if (!car || !body || (!namesStock(body, thread.reference) && !subjectCheck(car, thread, mail, body))) return false;
  const { kind } = decide(plan, thread, reading);
  return (kind === "review" || kind === "clarify" || kind === "correction") && !!(reading.check.written_lines ||
    reading.quote.claimed_otd || reading.quote.selling_price || reading.quote.charges.length || hasBreakdown(reading.quote) ||
    mayHavePrice(body, thread.reference, mailbox(plan).zip));
}

// Only propose an amount that starts on a different source line from
// every existing charge. Two unrelated fees can share exactly the same cents.
export function unfiledCharges({ check, quote }: Reading, current = quote.charges): Charge[] {
  const table = check.written_lines;
  if (!table) return unassignedRows(quote, check, current);
  if (!matchesWrittenLines(quote, table)) return [];
  const links = anchors(quote.source, check.evidence, check.evidence_locations);
  if (!links) return [];
  const candidates = table.lines.filter((line) => line.kind === "charge");
  const used = new Set<number>();
  for (const [index, charge] of quote.charges.entries()) {
    if (charge.kind === "credit") continue;
    const link = links.find((item) => item.field === "charges." + index);
    if (!link || !charge.amount) return [];
    const number = quote.source.slice(0, link.start).trimStart().split("\n").length;
    const row = candidates.find((line) => line.number + line.text.split("\n").length - 1 === number);
    if (!row || used.has(row.number) || cents(row.amount) !== cents(charge.amount)) return [];
    used.add(row.number);
  }
  const options = candidates.flatMap(({ number, text, token, amount }) => {
    if (used.has(number)) return [];
    const name = text.replace(/^(?:\(\d+\)|\d+[.)])[ \t]+(?=[A-Za-z])/, "")
      .replace(token, "").replace(/^[\s.:·…=–—-]+|[\s.:·…=–—-]+$/g, "");
    return name.length > 0 && name.length <= 120 ? [{ kind: "unknown" as const, name, amount }] : [];
  });
  // If a buyer already entered this price under a different label, the
  // remaining amount could correspond to either row. Don't suggest one.
  const named = (name: string) => current.some((c) => c.name.trim().toLowerCase() === name.toLowerCase());
  return options.filter(({ name, amount }) => {
    if (named(name)) return false;
    const matching = (charges: Charge[]) => charges.filter((c) =>
      c.amount && amountSchema.safeParse(c.amount).success && cents(c.amount) === cents(amount)).length;
    return matching(current) <= matching(quote.charges) + matching(options.filter((c) => named(c.name)));
  });
}

export async function checkEdits(plan: Plan, thread: Thread, original: Reading, draft: Quote) {
  if (!correctable(plan, thread, original)) throw new Error("Reopen the latest reply to check your edits.");
  // No source, identity or approval fields can be supplied by the editor.
  const quote = quoteSchema.safeParse({ ...draft, reviewed: false, source: original.quote.source });
  if (!quote.success) throw new Error("Check each item name, date and dollar amount.");
  return { ...original, omitted: undefined, ...await checkFigures(mailbox(plan).zip, thread, quote.data) };
}


export function keepPrice(plan: Plan, id: string, reading: Reading, checked?: VehicleCheck) {
  const thread = getThread(plan, id);
  const listing = matchingCar(plan, thread);
  const result = decide(plan, thread, reading);
  if (!listing || result.kind !== "review") throw new Error("Review the latest written terms first.");
  const expected = result.vehicleCheck;
  if (expected && !confirmsVehicle(expected, checked)) {
    throw new Error("Check that this price applies to the saved vehicle.");
  }
  const item = { ...listing, offer: { ...listing.offer, quote: reading.quote } };
  // Manual outreach in the older offer log may be a different conversation.
  // Keep its follow-up open until the buyer explicitly closes it.
  const updated = keepRevision(plan, id, item, true);
  return planSchema.parse(changeThread(updated, id, {
    messages: thread.messages.map((mail) => mail.decision !== "pending" ? mail :
      mail.id === reading.id ? { ...mail, decision: "applied", copiedRequest: reading.copiedRequest,
        confirmationOf: reading.confirmation?.sheet } :
        { ...mail, decision: mail.id === reading.confirmation?.sheet ? "applied" : "superseded" }),
    ...retireDraft(thread),
  }));
}
