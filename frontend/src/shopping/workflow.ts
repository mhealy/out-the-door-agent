import { checkBeforeWriting } from "./buyerDecision";
import { personalReply, privateReplyBlock, unsafeReply } from "./buyerReply";
import { changedApproval, sameListing } from "./evidence";
import { filedReply, latest, sameAddress, sourceId, suggestedDraft } from "./requests";
import { capacityError, clearedMatch } from "./mailSpace";
import { vehicleConflict } from "../garage/vehicleConflict";
import { contactRequest } from "./restrictions";
import { contactLimit, openSubmission } from "./contactLimits";
import { affectsThread, noticesFor, retainPriceChecks } from "./priceHolds";
import { missingApprovedFile, missingFile } from "./fileHint";
import { filesPending, separatePrices } from "./fileSections";
import { coverText, versionCandidate, versionsPending } from "./versions";
import { pendingRestriction, quotedHold, submitted } from "./replyHistory";
import { usedMessages, waitingInGarage } from "../garage/outreach";
import { archiveOffer } from "../garage/archive";
import { pastedReply } from "../garage/incoming";
import { referenceKey } from "../garage/vehicleReference";
import { hasQuotePrice, planSchema, type Listing, type Plan } from "../garage/model";
import {
  addressSchema, controlText, draftSchema, incomingSchema, mailReferences, otherConversation,
  referenceSchema, relatedMail, replyLimit, shoppingSchema, uncheckedMail,
  type Draft, type Held, type IncomingMail, type Outgoing, type Shopping, type Thread,
} from "./schema";

export { holdPrice } from "./schema";

export function needsDealerText({ offer: { quote } }: Listing) {
  return hasQuotePrice(quote) && !quote?.source.trim();
}

export const now = () => new Date().toISOString();
export { sameAddress, latest, suggestedDraft };
export const pending = (thread: Thread) => thread.messages.find((item) => item.decision === "pending");
export const unresolved = openSubmission;
export { submitted };
export const declined = (thread: Thread) => thread.skipped === (sourceId(thread) ?? "initial");
export const awaiting = (thread: Thread) => submitted(thread).some((item) => item.source === sourceId(thread));
export const actionableHolds = (box: Shopping) => box.held.filter((item) => !item.dismissed);
export const concerns = (box: Shopping, thread: Thread) => actionableHolds(box).filter((item) =>
  affectsThread(item.message, thread) || ["bounce", "unreadable"].includes(item.reason));

export function mailbox(plan: Plan) {
  if (!plan.shopping) throw new Error("Set up this purchase’s inbox first.");
  return plan.shopping;
}

export function getThread(plan: Plan, id: string) {
  const current = mailbox(plan).threads.find((t) => t.listingId === id);
  if (!current) throw new Error("This conversation is no longer available.");
  return current;
}

export function changeBox(plan: Plan, patch: Partial<Shopping>) {
  return planSchema.parse({ ...plan, shopping: { ...mailbox(plan), ...patch } });
}

export function changeThread(plan: Plan, id: string, patch: Partial<Thread>) {
  const current = getThread(plan, id);
  return changeBox(plan, { threads: mailbox(plan).threads.map((t) => t === current ? { ...t, ...patch } : t) });
}

export function beginShopping(plan: Plan, input: Pick<Shopping, "address" | "mode" | "zip">) {
  if (plan.shopping) throw new Error("This purchase already has an inbox.");
  if (plan.outreach === "stopped") throw new Error("Outreach has ended for this purchase.");
  const box = shoppingSchema.safeParse({ ...input, phase: plan.outreach ?? "active", threads: [], held: [] });
  if (!box.success) throw new Error("Use a single shopping address and a five-digit registration ZIP.");
  const { outreach, ...active } = plan;
  return planSchema.parse({ ...active, shopping: box.data });
}

export function addContact(plan: Plan, id: string, address: string) {
  const thread = newContact(plan, id, address);
  return changeBox(plan, { threads: [...mailbox(plan).threads, thread] });
}

export function newContact(plan: Plan, id: string, address: string) {
  const box = mailbox(plan);
  const car = plan.listings.find((item) => item.offer.id === id);
  if (!car || box.phase !== "active") throw new Error("Choose a current listing in an active purchase.");
  const recipient = address.trim();
  if (box.threads.some((t) => t.listingId === id || sameAddress(t.recipient, recipient))) {
    throw new Error("Use one conversation per car and dealer address.");
  }
  if (!addressSchema.safeParse(recipient).success || sameAddress(box.address, recipient)) {
    throw new Error("Use one dealer email address, without a name or other recipients.");
  }
  const reference = referenceKey(car.offer.reference);
  if (!referenceSchema.safeParse(reference).success) {
    throw new Error("Save a stock number or VIN with this listing first.");
  }
  const limit = contactLimit(plan, recipient);
  const thread: Thread = {
    listingId: id, recipient, dealer: car.dealer, vehicle: car.vehicle, reference,
    closed: limit === "stopped", outgoing: [], messages: [],
    ...((car.noOutreach || limit === "limited") && { readOnly: true }),
  };
  return thread;
}

export function matchingCar(plan: Plan, thread: Thread) {
  return plan.listings.find((item) => sameListing(thread, item));
}

// A paper or imported quote can precede this conversation. It has no
// incoming message ID and never establishes an email reply address.
export function garageQuote(plan: Plan, thread: Thread) {
  const quote = matchingCar(plan, thread)?.offer.quote;
  return !latest(thread) && quote?.source.trim() && hasQuotePrice(quote) ? quote : undefined;
}

// Never send or change an address on the strength of an inbound header. A
// matching From is a sorting hint only. Date may hold mail, never promote it.
function route(box: Shopping, thread: Thread | undefined, mail: IncomingMail): Held["reason"] | undefined {
  if (!mail.body.trim() && !mail.attachments) return "unreadable";
  if (/^(?:mailer-daemon|postmaster)@/i.test(mail.sender) ||
    /delivery (?:status notification|failure)|undeliverable|returned mail/i.test(mail.subject)) return "bounce";
  if (mail.ambiguous) return "headers";
  if (!thread) return "stranger";
  if (mail.replyTo && !sameAddress(mail.replyTo, mail.sender)) return "redirect";
  if (mail.inReplyTo && box.threads.some((t) => t !== thread && t.outgoing.some((m) => m.messageId === mail.inReplyTo))) {
    return "identity";
  }
  if (thread.messages.some((m) => m.decision !== "ignored" && isEarlier(mail, m))) return "older";
}

// A delayed download keeps the original arrival order even without a Date
// header. A provider position is comparable only in the same UID generation.
function isEarlier(mail: IncomingMail, other: IncomingMail) {
  if (mail.date && other.date && mail.date < other.date) return true;
  if (!mail.position) return false;
  return other.position?.validity === mail.position.validity
    ? mail.position.uid < other.position.uid
    : mail.receivedAt < other.receivedAt;
}

function sameMail(a: IncomingMail, b: IncomingMail) {
  if (a.incomplete || b.incomplete) {
    // An empty body is never proof of a duplicate. A reset UID generation
    // or changed header cannot inherit an earlier dismissal.
    return !!a.incomplete && !!b.incomplete && !!a.position &&
      a.position.validity === b.position?.validity && a.position.uid === b.position.uid &&
      a.incomplete.headerKey === b.incomplete.headerKey &&
      a.subject === b.subject && a.sender === b.sender && a.date === b.date;
  }
  if (a.large || b.large) {
    // A rescan can return the header of a message already read in full.
    // Identical subjects at two different UIDs are distinct holds.
    return !!a.position && a.position.validity === b.position?.validity && a.position.uid === b.position.uid;
  }
  if (a.messageId && b.messageId && a.messageId !== b.messageId) return false;
  if (!a.messageId && !b.messageId && a.position && a.position.validity === b.position?.validity &&
    a.position.uid !== b.position.uid) return false;
  if (a.date && b.date && a.date !== b.date) return false;
  if (a.attachments && (!a.fileKey || a.fileKey !== b.fileKey)) return false;
  return a.body === b.body && a.subject === b.subject && a.alternative === b.alternative && a.htmlWarning === b.htmlWarning &&
    a.autoReply === b.autoReply && a.formatting === b.formatting &&
    a.attachments === b.attachments && sameAddress(a.sender, b.sender) && a.replyTo === b.replyTo &&
    a.inReplyTo === b.inReplyTo && a.ambiguous === b.ambiguous;
}

// A new reply or new evidence invalidates a proposed email, even if its
// source ID stays the same. Preserve just the buyer's wording for reference.
export function retireDraft(thread: Thread, closed = thread.closed) {
  const text = thread.draft ?? thread.previousDraft;
  return {
    previousDraft: !closed && text ? { subject: text.subject, body: text.body } : undefined,
    draft: undefined, skipped: undefined,
  };
}

export function forgetDraftText(plan: Plan, id: string) {
  return changeThread(plan, id, { previousDraft: undefined });
}

function limitContact(thread: Thread, mail: IncomingMail) {
  const request = contactRequest(mail);
  if (request === "pause") mail.contactPause = true;
  if (request === "stop") {
    thread.closed = true;
    thread.optedOut = true;
  }
  return request;
}

function addMail(thread: Thread, mail: IncomingMail) {
  // Both the batch duplicate check and the conversation use this detached copy.
  limitContact(thread, mail);
  thread.messages.unshift(mail);
  Object.assign(thread, retireDraft(thread));
}

export function capture(plan: Plan, incoming: IncomingMail[]) {
  // Work on a detached, validated copy. Save the complete batch and any
  // IMAP cursor together. Partial writes must not make a later page skip mail.
  const box = shoppingSchema.parse(mailbox(plan));
  const known = [...box.threads.flatMap((t) => t.messages), ...box.held.map((h) => h.message)];
  let added = 0, duplicates = 0, held = 0;
  for (const item of incoming) {
    const mail = incomingSchema.parse({ ...item, decision: "pending" });
    delete mail.priceChecks;
    delete mail.matchedAt;
    delete mail.confirmationOf;
    delete mail.copiedRequest;
    delete mail.contactPause;
    delete mail.earlierCheckedAt;
    delete mail.versionsCheckedAt;
    delete mail.fileReview;
    const thread = box.threads.find((t) => sameAddress(mail.sender, t.recipient));
    const reason = route(box, thread, mail);
    // A paste has no transport identity. Consecutive identical pastes
    // are copies, but a dealer can return to earlier terms after a change.
    const paste = mail.byHand && !mail.position && !mail.messageId && !mail.date;
    // A buyer can supply the exact text again to repair an inconsistent
    // saved price. Only a new manual entry can start that review. Keep
    // deduplicating mailbox deliveries, repeated IDs and pending copies.
    const recheck = paste && !reason && !mail.attachments && thread?.messages[0]?.decision === "applied" &&
      (box.mode === "manual" || box.mode === "connected") && changedApproval(box, thread, matchingCar(plan, thread));
    const prior = clearedMatch(box.cleared, mail);
    if (prior === "duplicate" || known.some((m) => m.id === mail.id ||
      (!paste || !recheck && m === thread?.messages[0]) && sameMail(m, mail))) {
      duplicates++;
      continue;
    }
    const conflict = prior === "conflict" || mail.messageId && known.some((m) => m.messageId === mail.messageId);
    if (!thread || reason || conflict) {
      // The sender passed the normal identity checks. Chronology
      // disqualifies the price but cannot cancel a contact instruction.
      if (thread && reason === "older" && limitContact(thread, mail)) Object.assign(thread, retireDraft(thread));
      box.held.push({ reason: reason ?? (conflict ? "conflict" : "stranger"), message: mail });
      held++;
    } else {
      addMail(thread, mail);
      added++;
    }
    known.push(mail);
  }
  if (!shoppingSchema.safeParse(box).success) {
    throw new Error(capacityError(box, mailbox(plan)));
  }
  return { plan: retainPriceChecks({ ...plan, shopping: box }), added, duplicates, held };
}

// A handoff is a manual filing decision only. Never learn an address from
// it. Even an exact stock number cannot override another conversation.
export function matchSuggestion(plan: Plan, held: Held) {
  const box = mailbox(plan);
  const mail = held.message;
  if (held.dismissed || mail.decision !== "pending" || !["stranger", "redirect"].includes(held.reason) ||
    box.mode === "copy" || box.mode === "practice" || mail.matchedAt || mail.byHand || mail.ambiguous ||
    !addressSchema.safeParse(mail.sender).success || sameAddress(mail.sender, box.address) ||
    mail.replyTo && (!addressSchema.safeParse(mail.replyTo).success || sameAddress(mail.replyTo, box.address))) return;
  if (mail.messageId && (clearedMatch(box.cleared, mail) ||
    box.threads.some((t) => [...t.messages, ...t.outgoing].some((m) => m.messageId === mail.messageId)) ||
    box.held.some((h) => h.message.id !== mail.id && h.message.messageId === mail.messageId))) return;
  const refs = mailReferences(mail);
  const options = box.threads.filter((t) => relatedMail(mail, t));
  if (options.length !== 1) return;
  const thread = options[0];
  if (mail.priceChecks?.some((item) => item.listingId !== thread.listingId) ||
    !matchingCar(plan, thread) || thread.withdrawn || refs.some((code) => code !== thread.reference) ||
    thread.messages.length >= replyLimit || thread.messages.some((m) => m.decision !== "ignored" &&
      (m.receivedAt > mail.receivedAt || isEarlier(mail, m)))) return;
  return thread;
}

export function matchHeld(plan: Plan, messageId: string, listingId: string) {
  const box = shoppingSchema.parse(mailbox(plan));
  const item = box.held.find((h) => h.message.id === messageId);
  if (!item || matchSuggestion(plan, item)?.listingId !== listingId) {
    throw new Error("Couldn’t match this message safely. Check the original terms and dealer.");
  }
  const thread = box.threads.find((t) => t.listingId === listingId)!;
  const matchedAt = now();
  addMail(thread, { ...item.message, matchedAt, decision: "pending" });
  box.held = box.held.filter((h) => h !== item);
  return planSchema.parse({ ...plan, shopping: box });
}

export function checkVersions(plan: Plan, id: string, source: string) {
  const thread = getThread(plan, id);
  const mail = pending(thread);
  const candidate = mail && versionCandidate(mail);
  if (!mail || mail.id !== source || mail.versionsCheckedAt || !candidate ||
    !matchingCar(plan, thread) || unresolved(thread) || awaiting(thread) || thread.withdrawn ||
    !["manual", "connected"].includes(mailbox(plan).mode)) {
    throw new Error("The two versions don’t match. Check the latest original email.");
  }
  if (candidate.text.length + mail.subject.length + 2 > 20_000) {
    throw new Error("This message won’t fit. Verify the complete terms in your mailbox.");
  }
  return changeThread(plan, id, {
    messages: thread.messages.map((item) => item === mail ? { ...item, versionsCheckedAt: now() } : item),
    ...retireDraft(thread),
  });
}


export function reviewFiles(plan: Plan, id: string, source: string, input: string | (string | null)[]) {
  const thread = getThread(plan, id);
  const mail = pending(thread);
  const box = mailbox(plan);
  if (!mail || mail.id !== source || !(mail.attachments || missingFile(mail)) || !matchingCar(plan, thread) ||
    versionsPending(mail) || thread.withdrawn || unresolved(thread) || awaiting(thread) ||
    box.mode === "copy" || box.mode === "practice") {
    throw new Error("Check the latest email and any conflicting terms first.");
  }
  const multi = Array.isArray(input);
  if (multi ? input.length < 2 || input.length !== mail.attachments :
      mail.attachments > 1) {
    throw new Error("Check each attachment before saving.");
  }
  const parts = multi ? Array.from(input, (part) => {
    if (part === "") return "";
    if (!part?.trim()) throw new Error("Check each attachment before saving.");
    return pastedReply(part).text;
  }) : undefined;
  const text = parts ? parts.filter(Boolean).join("\n\n") :
    typeof input === "string" && input.trim() ? pastedReply(input).text : "";
  if (!mail.attachments && !text) throw new Error("Add the missing attachment text before saving.");
  if (controlText.test(text)) throw new Error("Check the attachment text and remove hidden characters.");
  if (!text && !mail.body.trim()) throw new Error("Add the missing quote text or keep the email aside.");
  if ([mail.subject, coverText(mail), text].filter(Boolean).join("\n\n").length > 20_000) {
    throw new Error("The combined reply and attachment text exceeds 20,000 characters. Nothing was saved.");
  }
  const fileReview = {
    at: now(), text, checkedPages: true as const, recheckingPrice: mail.fileReview?.recheckingPrice,
    ...(parts && { lengths: parts.map((part) => part.length) }),
  };
  const next = { ...mail, fileReview, earlierCheckedAt: undefined,
    priceChecks: mail.priceChecks?.map((item) => ({ ...item, reviewed: false })) };
  const request = contactRequest(next);
  if (request === "pause") next.contactPause = true;
  const optedOut = request === "stop";
  // A reviewed file cannot open another route or buy another round of mail.
  return changeThread(plan, id, {
    messages: thread.messages.map((item) => item.id === source ? next : item),
    ...retireDraft(thread, thread.closed || optedOut),
    ...(optedOut && { closed: true, optedOut: true }),
  });
}

export function dismissHeld(plan: Plan, id: string) {
  return changeBox(plan, { held: mailbox(plan).held.map((entry) =>
    entry.message.id === id ? { ...entry, dismissed: true } : entry) });
}

export function reopenHeld(plan: Plan, source: string) {
  const box = mailbox(plan);
  const held = box.held.find((item) => item.message.id === source);
  if (!held?.dismissed) throw new Error("Check the latest held mail.");
  return changeBox(plan, { held: box.held.map((item) => item === held ? { ...item, dismissed: false } : item) });
}

export function reopenAside(plan: Plan, id: string, source: string) {
  const thread = getThread(plan, id);
  const mail = thread.messages[0];
  // Never put an older reply ahead of a newer decision.
  if (!mail || mail.id !== source || mail.decision !== "ignored" || thread.withdrawn || !matchingCar(plan, thread)) {
    throw new Error("Reopen the current conversation and check its latest reply.");
  }
  return changeThread(plan, id, {
    messages: [{ ...mail, decision: "pending", earlierCheckedAt: undefined,
      priceChecks: mail.priceChecks?.map((item) => ({ ...item, reviewed: false })) }, ...thread.messages.slice(1)],
    ...retireDraft(thread),
  });
}

// Only the buyer's decision for this exact car and message can clear its
// notice. This changes neither the filing decision nor either recipient.
export function checkPriceNotice(plan: Plan, id: string, mailId: string, reviewed: boolean) {
  const notice = noticesFor(plan, id).find((item) => item.mail.id === mailId);
  if (!notice || notice.reviewed === reviewed || !plan.listings.some((car) => car.offer.id === id)) {
    throw new Error("Reopen the car and check its latest updates.");
  }
  const { source, mail } = notice;
  return changeThread(plan, source.listingId, {
    messages: source.messages.map((item) => item !== mail ? item : { ...item,
      priceChecks: [...(item.priceChecks ?? []).filter((check) => check.listingId !== id), { listingId: id, reviewed }] }),
  });
}

// Setting a reply aside can restore a saved price. Require an explicit
// choice of the affected cars, tied to the version the buyer inspected.
export function markAside(plan: Plan, id: string, source: string, review?: { revision: number; prices: string[] }) {
  const thread = getThread(plan, id);
  const car = matchingCar(plan, thread);
  const mail = pending(thread);
  if (!car || thread.withdrawn || !mail || mail.id !== source || mail.fileReview?.recheckingPrice ||
    (missingFile(mail) && !mail.fileReview?.checkedPages)) {
    throw new Error("Check the latest reply first.");
  }
  const checked = review?.prices ?? [];
  const others = otherPrices(plan, thread, mail);
  if (review && review.revision !== plan.revision ||
    car.offer.quote?.claimed_otd && !checked.includes(id) ||
    checked.some((other) => other !== id && !others.some((item) => item.listingId === other))) {
    throw new Error("Check which saved prices still apply before setting this reply aside.");
  }
  return changeThread(plan, id, {
    messages: thread.messages.map((item) => item.id === source ? { ...item, decision: "ignored",
      priceChecks: item.priceChecks?.map((check) => checked.includes(check.listingId)
        ? { ...check, reviewed: true } : check) } : item),
    ...retireDraft(thread),
  });
}

export function markWithdrawn(plan: Plan, id: string, source: string) {
  const thread = getThread(plan, id);
  const reply = pending(thread);
  if (!reply || reply.id !== source) throw new Error("Check the latest reply first.");
  const retired = changeThread(plan, id, {
    closed: true, withdrawn: true, draft: undefined, previousDraft: undefined,
    messages: thread.messages.map((item) => item.decision !== "pending" ? item :
      { ...item, decision: item.id === source ? "withdrawn" : "superseded" }),
  });
  return archiveOffer(retired, id, /\bsold\b/i.test(reply.body) ? "sold" : "other");
}

export function pendingReplies(thread: Thread) {
  return thread.messages.filter((item) => item.decision === "pending");
}

// A reply already addressed by the buyer stays available as evidence when
// checking a price. Unanswered terms must be seen before acting on later mail.
export function needsEarlierCheck(thread: Thread) {
  const [current, ...older] = pendingReplies(thread);
  if (!older.length || current.earlierCheckedAt) return false;
  const addressed = new Set(submitted(thread).map((sent) => sent.source));
  for (const prior of older) {
    if (!addressed.has(prior.id)) return true;
    if (prior.earlierCheckedAt) break;
  }
  return false;
}

export function checkEarlier(plan: Plan, id: string, sources: string[]) {
  const thread = getThread(plan, id);
  const replies = pendingReplies(thread);
  const box = mailbox(plan);
  if (!matchingCar(plan, thread) || thread.withdrawn || unresolved(thread) || uncheckedMail(box) ||
    concerns(box, thread).length || !needsEarlierCheck(thread) || sources.length !== replies.length ||
    replies.some((item, index) => item.id !== sources[index])) {
    throw new Error("The conversation changed. Review all current replies first.");
  }
  // Keep *all* replies pending. Setting aside a newer note must bring back
  // the previous unresolved terms, not restore an older price to the ranking.
  return changeThread(plan, id, {
    messages: thread.messages.map((item) => item === replies[0] ? { ...item, earlierCheckedAt: now() } : item),
  });
}


// These references can warn a buyer about other prices. They cannot
// identify a sender or supply an address to the composer.
type AffectedCar = Pick<Thread, "listingId" | "dealer" | "reference">;

export function otherPrices(plan: Plan, thread: Thread, mail?: IncomingMail): AffectedCar[] {
  const ids = new Set((mail ? [mail] : thread.messages).flatMap((item) =>
    item.priceChecks?.filter((check) => !check.reviewed).map((check) => check.listingId) ?? []));
  return plan.listings.filter((car) => ids.has(car.offer.id)).map(({ offer, dealer }) =>
    ({ listingId: offer.id, dealer, reference: referenceKey(offer.reference) }));
}

export function sendBlock(plan: Plan, thread: Thread) {
  const box = mailbox(plan);
  if (thread.optedOut) return "The dealer asked for no more emails. Outreach is closed.";
  if (thread.closed || thread.withdrawn) return "Contact with this dealer has ended.";
  if (pendingRestriction(plan, thread)) return "Contact paused. Review the dealer’s limits before writing.";
  if (box.phase !== "active") return box.phase === "paused" ? "Outreach is paused." : "Outreach has ended.";
  const car = matchingCar(plan, thread);
  if (!car) return "The saved car or dealer has changed. Check the original listing.";
  if (thread.readOnly || car.noOutreach || contactLimit(plan, thread.recipient)) {
    return "Contact is restricted by earlier activity in this purchase. You can still review replies.";
  }
  if (car.needsNewQuote) return "Get a new written quote before following up on this price.";
  if (unresolved(thread)) return "Check whether your previous message went out before writing again.";
  if (concerns(box, thread).length) return "Review the held mail first.";
  if (box.more) return "Check the rest of your mail before replying.";
  const other = otherConversation(plan, thread);
  if (other) return "Check the reference to this car in the reply from " + other.dealer + ".";
  if (otherPrices(plan, thread).length) return "Check the other stock number in this conversation.";
  const filed = filedReply(thread);
  const incoming = filed ?? pending(thread);
  if (filed && pending(thread)) return "Check the other open replies before writing.";
  if (incoming?.htmlWarning) return "Check the original email for formatting or pictures before replying.";
  if (incoming && versionsPending(incoming)) return "Check both email versions before replying.";
  if (incoming && separatePrices(incoming)) return "Multiple files may contain prices. Get one complete offer.";
  if (missingApprovedFile(thread)) return "Get a new reply with the missing attachment before writing.";
  if (incoming && filesPending(incoming)) return "Review the attachments before replying.";
  const written = incoming ? [coverText(incoming), incoming.fileReview?.text].join("\n") : car.offer.quote?.source;
  if (vehicleConflict(car, written)) return "Check the car in the dealer’s message before writing.";
  if (quotedHold(thread, box.address)) return "Check the quoted text before replying.";
  if (changedApproval(box, thread, car)) return "Check the saved price against the dealer’s reply before writing.";
  if (needsEarlierCheck(thread)) return "Check the earlier replies before writing.";
  if (car.draft && !pending(thread)) return "Check the saved draft in My garage first.";
  if (waitingInGarage(car, thread)) return "A request is already recorded in My garage.";
  if (thread.garageCount && !latest(thread) && !garageQuote(plan, thread)) {
    return "Check the earlier garage request and add a reply before writing again.";
  }
  if (usedMessages(thread) >= 3) return "You’ve reached the limit of three messages to this dealer.";
  if (awaiting(thread)) return "Waiting for a new reply from this dealer.";
  if (declined(thread)) return "You set this draft aside.";
  const purpose = incoming && personalReply(incoming, thread, box.zip);
  if (incoming && (filed && submitted(thread).length || purpose || checkBeforeWriting(incoming.subject + "\n" + incoming.body))) {
    if (uncheckedMail(box)) return "Finish checking the inbox before writing.";
    const reason = privateReplyBlock(box, thread, incoming);
    if (reason) return reason;
    if (filed && !purpose) return "Review the last reply again before writing.";
  }
  return "";
}

// An arrival may have a new message ID but still leave the same question
// unanswered. Changing the subject, case or wrapping doesn't make it a new ask.
export function alreadyAsked(thread: Thread, body: string) {
  const key = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();
  const normalized = key(body);
  return submitted(thread).find((item) => key(item.body) === normalized);
}

export function draftFor(plan: Plan, id: string, question?: string): Draft {
  const thread = getThread(plan, id);
  const source = sourceId(thread);
  if (thread.draft && thread.draft.source === source) return thread.draft;
  const { zip } = mailbox(plan);
  const draft = suggestedDraft(thread, zip, question, !!garageQuote(plan, thread));
  const mail = filedReply(thread) ?? pending(thread);
  if (mail && !question) {
    const purpose = personalReply(mail, thread, zip);
    if (purpose && (mail.decision === "ignored" || purpose === "decline")) return { ...draft, body: "" };
  }
  return draft;
}

function assertCurrent(plan: Plan, id: string, draft: Draft) {
  const thread = getThread(plan, id);
  const reason = sendBlock(plan, thread);
  if (reason) throw new Error(reason);
  if (draft.source !== sourceId(thread)) throw new Error("A newer reply arrived. Review it before continuing.");
  if (!draftSchema.safeParse(draft).success) throw new Error("Use a short subject and plain text without hidden characters.");
  // Recheck every answer to an open reply, including a question about
  // a price that's otherwise ready. A saved draft is not permission.
  if (filedReply(thread) || pending(thread)) {
    const warning = unsafeReply(draft);
    if (warning) throw new Error(warning);
  }
  return thread;
}

export function setDecision(plan: Plan, id: string, skip: boolean) {
  const source = sourceId(getThread(plan, id));
  return changeThread(plan, id, { skipped: skip ? (source ?? "initial") : undefined });
}

export function recordDraft(plan: Plan, id: string, draft: Draft) {
  assertCurrent(plan, id, draft);
  return changeThread(plan, id, { draft, previousDraft: undefined });
}

export function logOutgoing(plan: Plan, id: string, mail: Outgoing) {
  const thread = assertCurrent(plan, id, mail);
  const mode = mailbox(plan).mode;
  if ((mail.status === "simulated") !== (mode === "practice") ||
    (mail.status !== "simulated" && mail.status !== "recorded" && !(mode === "connected" && mail.status === "submitting"))) {
    throw new Error("Choose a valid submission method for this inbox.");
  }
  return changeThread(plan, id, { outgoing: [mail, ...thread.outgoing], draft: undefined, previousDraft: undefined, skipped: undefined });
}

export function updateReceipt(plan: Plan, id: string, status: Outgoing["status"]) {
  const thread = mailbox(plan).threads.find((t) => unresolved(t)?.id === id);
  if (!thread || !["submitted", "refused", "unknown", "discarded", "verified_sent", "verified_not_sent"].includes(status)) {
    throw new Error("Refresh the status of this submission before updating it.");
  }
  return changeThread(plan, thread.listingId, {
    outgoing: thread.outgoing.map((item) => item.id === id ? { ...item, status } : item),
  });
}

export function pause(plan: Plan) {
  if (mailbox(plan).phase !== "active") throw new Error("This purchase isn’t active.");
  return changeBox(plan, { phase: "paused" });
}

export function resume(plan: Plan) {
  if (mailbox(plan).phase !== "paused") throw new Error("This purchase isn’t paused.");
  return changeBox(plan, { phase: "active" });
}

export function stop(plan: Plan) {
  return changeBox(plan, { phase: "stopped", threads: mailbox(plan).threads.map((t) => ({ ...t, draft: undefined, previousDraft: undefined })) });
}

// Clear only the instruction the buyer actually reviewed. No price,
// message decision, approval or other restriction changes with it.
export function resumeContact(plan: Plan, id: string, source: string) {
  const thread = getThread(plan, id);
  const box = mailbox(plan);
  const mail = pendingRestriction(plan, thread);
  if (!mail || mail.id !== source || thread.closed || thread.optedOut || thread.readOnly || thread.withdrawn ||
    box.phase !== "active" || !matchingCar(plan, thread) || unresolved(thread) || uncheckedMail(box) ||
    !["connected", "manual"].includes(box.mode)) {
    throw new Error("Reopen this conversation to check its current contact restrictions.");
  }
  if (box.held.some((item) => item.message === mail)) {
    return changeBox(plan, { held: box.held.map((item) => item.message === mail
      ? { ...item, message: { ...mail, contactPause: undefined } } : item) });
  }
  return changeThread(plan, id, {
    messages: thread.messages.map((m) => m !== mail ? m : { ...mail, contactPause: undefined }),
  });
}

export function closeSeller(plan: Plan, id: string) {
  return changeThread(plan, id, { closed: true, draft: undefined, previousDraft: undefined });
}
