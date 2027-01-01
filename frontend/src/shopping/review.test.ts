import { expect, it } from "vitest";
import { questionForRows } from "./clarification";
import { unassignedRows } from "./unassigned";
import { draftSnapshot, logSent } from "../garage/contact";
import { blankQuote, type Plan } from "../garage/model";
import { backup, readBackup } from "../garage/library";
import { restoreSelection } from "../garage/privacy";
import { keepRevision } from "../garage/quick";
import { reviewOffers } from "../garage/paymentOptions";
import type { Check } from "../garage/review";
import { practicePurchase, simulate } from "./practice";
import { cashSummary, draftQueue, leadFor, needsAttention, nextDecision, priceChange, savedPrice, sellerStatus } from "./attention";
import { buildBrief } from "./brief";
import { decide, evidence, keepPrice, type Reading, newestSection, correctable, unfiledCharges } from "./review";
import { topReply, unverifiedHistory } from "./replyHistory";
import { versionCandidate } from "./versions";
import { capture, checkEarlier, draftFor, getThread, holdPrice, latest, markAside, now, recordDraft, sendBlock } from "./workflow";
import type { IncomingMail, Thread } from "./schema";

function exercise(index = 0) {
  const open = practicePurchase();
  const thread = open.shopping!.threads[index];
  const plan = simulate(open, thread.listingId, draftFor(open, thread.listingId));
  const current = getThread(plan, thread.listingId);
  return { plan, thread: current, mail: latest(current)! };
}

// Exercise the same explicit identifier check as the price dialog. Tests
// for rejected changes must still fail after a buyer confirms the pair.
function approvePrice(plan: Plan, id: string, reading: Reading) {
  const vehicle = decide(plan, getThread(plan, id), reading).vehicleCheck;
  return keepPrice(plan, id, reading, vehicle);
}

const base: Check = {
  id: "", status: "incomplete", effective_terms: "cash", valid_through: "2027-01-07",
  rank: null, calculated_total: "30500", difference: "0", delta_from_listing: null,
  budget_remaining: null, finance_price: null, restrictions: [],
  subtotals: { dealer: "225", government: "1955", addon: null, optional: null, credit: null },
  issues: [{ code: "review", detail: "Check the text", request: null }], evidence: {},
};
function reading(thread: Thread, mail: IncomingMail, patch: Partial<Check> = {}): Reading {
  return {
    id: mail.id, reference: thread.reference, day: now().slice(0, 10),
    quote: { ...blankQuote(), terms: "cash", addons: "none", selling_price: "28320", claimed_otd: "30500",
      charges: [{ kind: "dealer", name: "Doc", amount: "225" },
        { kind: "government", name: "Government", amount: "1955" }],
      source: mail.subject + "\n\n" + mail.body },
    check: { ...base, id: thread.listingId, ...patch },
  };
}

it("separates a complete recorded request in quoted, folded and desktop mail without ranking its price", () => {
  const { plan, thread, mail } = exercise();
  const sent = thread.outgoing[0];
  const block = sent.body.replace("Please itemize", "Please\nitemize").replace(/^/gm, "> ");
  const address = plan.shopping!.address;
  const desktop = [
    "-----Original Message-----", "From: Alex <" + address + ">", "Sent: Tuesday, December 29, 2026 10:45 AM",
    "To: " + thread.recipient, "Subject: " + sent.subject, "", sent.body,
  ].join("\n");
  const originals = [
    block,
    "On Thu, Driver wrote:\n" + block,
    "> On Dec 29, 2026, at 10:45 AM, Alex <" + address + "> wrote:\n>\n" + block,
    "On Tue, Dec 29, 2026 at 10:45 AM\nAlex <" + address + "> wrote:\n" + block,
    desktop,
    desktop.replace("To: " + thread.recipient, "To: " + thread.dealer + " <" + thread.recipient + ">"),
  ];
  const current = mail.body;
  const price = reading(thread, mail);
  for (const original of originals) {
    mail.body = current + "\n\n" + original;
    const all = reading(thread, mail, { issues: [{ code: "history", detail: "Check both", request: null }] });
    const summary = decide(plan, thread, all);
    expect(summary).toMatchObject({ kind: "hold", title: "Check the latest reply" });
    expect(summary.reason).toContain("your sent message");
    expect(summary.question).toBeUndefined();
    expect(draftQueue(plan, [all]).some((item) => item.listingId === thread.listingId)).toBe(false);
    expect(() => approvePrice(plan, thread.listingId, all)).toThrow();
    const selected = { ...price, section: true };
    expect(decide(plan, thread, selected).kind, original).toBe("review");
    const saved = approvePrice(plan, thread.listingId, selected);
    expect(saved.listings[0].offer.quote?.source).toBe(price.quote.source);
    expect(latest(getThread(saved, thread.listingId))?.body).toContain(original);
  }
});

it("a dated attribution cannot suppress edits, extra quotes or terms in the other version", () => {
  const { plan, thread, mail } = exercise();
  const sent = thread.outgoing[0];
  const current = mail.body;
  const price = reading(thread, mail);
  const header = "On Tue, Dec 29, 2026 at 10:12 AM <" + plan.shopping!.address + "> wrote:";
  const original = current + "\n" + header + "\n" + sent.body.replace(/^/gm, "> ");
  const inserted = original.replace("> Hello,", "> Hello,\n> Dealer financing is required.");
  for (const body of [
    inserted, original.replace("Hello,", "Hello, there is a $600 fee."),
    original.replace("registration in 85004", "registration in 85005"), original.replace(plan.shopping!.address, "other@shop.example"),
    original + "\n> From: Sales <other@shop.example>\n> A trade is required.",
    original + "\n> On Fri, Sales wrote:\n>> Price withdrawn.",
    original.replace(" <" + plan.shopping!.address, " Loan Required <" + plan.shopping!.address),
  ]) {
    const altered = { ...mail, body };
    const seller = { ...thread, messages: [altered] };
    const changed = { ...plan, shopping: { ...plan.shopping!, threads: [seller] } };
    const full = reading(seller, altered);
    const choice = decide(changed, seller, full);
    expect(choice.kind, body).toBe("hold");
    expect(choice.top, body).toBeUndefined();
    expect(choice.question).toBeUndefined();
    expect(evidence(altered)).toContain(body);
    expect(correctable(changed, seller, full)).toBe(false);
    expect(sendBlock(changed, seller)).toMatch(/quoted/i);
    expect(() => approvePrice(changed, seller.listingId, { ...price, section: true })).toThrow();
    // A v10 copy can already have the shortened price in Compare.
    const applied: IncomingMail = { ...altered, decision: "applied" };
    const prior = { ...seller, messages: [applied] };
    const saved = { ...changed, shopping: { ...changed.shopping, threads: [prior] }, listings: changed.listings.map((item) =>
      item.offer.id === seller.listingId ? { ...item, offer: { ...item.offer, quote: { ...price.quote, reviewed: true } } } : item) };
    expect(holdPrice(saved, seller.listingId)).toBe(true);
    expect(needsAttention(saved, prior)).toBe(true);
    expect(sellerStatus(saved, prior)).toBe("Check quoted text");
  }
  for (const [body, alternative] of [[original, inserted], [inserted, original]]) {
    const stale = { ...mail, body, alternative, versionsCheckedAt: now() };
    const seller = { ...thread, messages: [stale] };
    const changed = { ...plan, shopping: { ...plan.shopping!, threads: [seller] } };
    expect(decide(changed, seller, price).kind).toBe("hold");
    expect(() => approvePrice(changed, seller.listingId, price)).toThrow();
  }
  // No copy of the request means no permission to set a quotation aside.
  expect(topReply({ ...mail, body: original }, { ...thread, outgoing: [] })).toBeUndefined();
});

it("retains a shortened v10 offer as history without letting it win again after restore", () => {
  const { plan, thread, mail } = exercise();
  const id = thread.listingId;
  const original = mail.body;
  const price = reading(thread, mail);
  const block = thread.outgoing[0].body.replace(/^/gm, "> ");
  const history = "\nOn Thu, Driver wrote:\n" + block;
  mail.body = original + history;
  const good = approvePrice(plan, id, { ...price, section: true });
  expect(holdPrice(good, id)).toBe(false);
  const legacy = JSON.parse(backup(good));
  expect(legacy.version).toBe(11);
  legacy.version = 10;
  const valid = readBackup(JSON.stringify(legacy));
  expect(holdPrice(valid, id)).toBe(false);
  legacy.plan.shopping.threads[0].messages[0].body += "\n> This figure requires financing.";
  const restored = readBackup(JSON.stringify(legacy));
  expect(restored.listings[0].offer.quote?.source).toContain(original);
  expect(holdPrice(restored, id)).toBe(true);
  const exported = backup(restored);
  expect(JSON.parse(exported).version).toBe(11);
  expect(holdPrice(readBackup(exported), id)).toBe(true);
  const omitted = restoreSelection(restored, { excluded: [], text: new Map(), omitMail: true, omitBudget: false });
  expect(omitted.shopping).toBeUndefined();
  expect(omitted.listings[0].offer.quote?.reviewed).toBe(false);
});

it("matches only complete recorded requests behind phone, web, desktop and form headers", () => {
  const { plan, thread, mail } = exercise();
  const buyer = plan.shopping!.address;
  const request = thread.outgoing[0];
  const desktop = ["From: " + buyer + " <" + buyer + ">", "Sent: Tuesday, December 29, 2026 10:12 AM",
    "To: Sam West <" + thread.recipient + ">", "Subject: " + request.subject].join("\n");
  const phone = "> On Dec 29, 2026, at 10:12\u202fAM, " + buyer + " wrote:";
  const online = "On Tue, Dec 29, 2026 at 10:12\u202fAM Alex Driver <" + buyer + "> wrote:";
  const form = "Original Message:\nFrom: Web Customer\nReceived: 12/29/2026 10:12 AM";
  const dated = "On Tuesday, December 29, 2026 at 10:12:44 AM MST, " + buyer + " <" + buyer + "> wrote:";
  for (const header of [phone, online, dated, desktop, "________________________________\n" + desktop,
    desktop.replace("Sent:", "Date:"), "-------- Original message --------\n" +
      desktop.replace("Sent: Tuesday, December 29, 2026 10:12 AM", "Date: 12/29/26 10:12 AM (GMT-07:00)"), form]) {
    const quote = request.body.replace("Please itemize", "Please\nitemize");
    const text = header === phone || header === online ? quote.replace(/^/gm, "> ") : quote;
    const body = mail.body + "\n\n" + header + "\n\n" + text;
    const reply = { ...mail, body };
    expect(topReply(reply, thread), header).toEqual({ text: mail.body, own: true });
    expect(unverifiedHistory(reply, thread, buyer), header).toBe(false);
    for (const edit of [body + "\nDealer financing required.", body.replace("Hello,", "Hello, plus tax."),
      body.replace("Thank you!", "Thank you! $500 deposit.")]) {
      expect(unverifiedHistory({ ...mail, body: edit }, thread, buyer), header).toBe(true);
    }
  }
  const outlook = mail.body + "\n" + desktop + "\n" + request.body;
  for (const body of [
    outlook.replace("Sam West", "Needs Loan"), outlook.replace("Sam West", "Plus $500"),
    outlook.replace("Sam West", "Only if you finance"), outlook.replace("Sam West", "Sold"),
    outlook.replace(thread.recipient, "other@dealer.example"), outlook.replace(buyer, "someone@else.example"),
    outlook.replace("Subject: ", "Subject: Only if you finance "),
    outlook.replace("10:12 AM", "10:12 AM plus a fee"), outlook.replace("Hello,", "Add $300\nHello,"),
  ]) expect(unverifiedHistory({ ...mail, body }, thread, buyer), body).toBe(true);
});

it("compares both entire copies before accepting differently wrapped text", () => {
  const { plan, thread, mail } = exercise();
  const buyer = plan.shopping!.address;
  const request = thread.outgoing[0];
  const quoted = request.body.replace(/^/gm, "> ");
  const header = "\nOn Tue, Dec 29, 2026 at 10:12\u202fAM <" + buyer + "> wrote:\n";
  const alternative = mail.body + header.replace("\u202f", " ") + quoted;
  const body = mail.body.replace("required add-ons", "required\nadd-ons") + header +
    quoted.replace("Please itemize", "Please\n> itemize");
  const both = { ...mail, body, alternative };
  expect(versionCandidate(both)).toMatchObject({ kind: "wrapped", text: body });
  expect(topReply(both, thread)).toBeUndefined();
  const checked = { ...both, versionsCheckedAt: now() };
  expect(evidence(checked)).toContain(quoted.slice(-20));
  expect(unverifiedHistory(checked, thread, buyer)).toBe(false);
  expect(topReply(checked, thread)?.text).toBe(body.split(header)[0]);
  for (const change of [alternative.replace("30,500", "33,500"), alternative.replace("$225", "-$225"),
    alternative.replace("Hello,", "Hello, plus a trade."), alternative.replace("30,500", "3 0,500")]) {
    const edited = { ...both, alternative: change };
    expect(versionCandidate(edited)).toBeUndefined();
    expect(unverifiedHistory(edited, thread, buyer)).toBe(true);
  }
});

it("does not combine two different sent requests or a decorative byline as the same history", () => {
  const { plan, thread, mail } = exercise();
  const buyer = plan.shopping!.address;
  const first = thread.outgoing[0];
  const second = { ...first, id: crypto.randomUUID(), body: "What would it cost to pay by check instead?", messageId: undefined };
  const header = "\nOn Tue, Dec 29, 2026 at 10:12 AM <" + buyer + "> wrote:\n";
  const body = mail.body + header + first.body.replace(/^/gm, "> ");
  const alternative = mail.body + header + "> " + second.body;
  const history = { ...thread, outgoing: [second, first] };
  expect(unverifiedHistory({ ...mail, body, alternative, inReplyTo: undefined }, history, buyer)).toBe(true);
  expect(unverifiedHistory({ ...mail, body: alternative }, history, buyer)).toBe(true);
  for (const label of ["Buyer Pays", "Price Withdrawn", "With Purchase", "Requires Financing", "Includes Rebate"]) {
    const changed = body.replace("<" + buyer, label + " <" + buyer);
    expect(unverifiedHistory({ ...mail, body: changed }, thread, buyer), label).toBe(true);
  }
});

it("separates only a nested sequence with the recorded earlier reply and matching source", () => {
  const { plan, thread, mail } = exercise();
  const buyer = plan.shopping!.address;
  const before = thread.outgoing[0];
  const follow = { ...before, id: crypto.randomUUID(), source: mail.id, at: mail.receivedAt, messageId: "<next@shopping.example>",
    body: "Hello, what is the total without any financing conditions?" };
  const line = (sender: string) => "On Tue, Dec 29, 2026 at 10:12 AM <" + sender + "> wrote:";
  const history = [line(buyer), "> " + follow.body, "> " + line(mail.sender), mail.body.replace(/^/gm, ">> "),
    ">> " + line(buyer), before.body.replace(/^/gm, ">>> ")].join("\n");
  const current = "Stock HW402. Revised total $31,000.";
  const reply = { ...mail, id: crypto.randomUUID(), inReplyTo: follow.messageId, body: current + "\n" + history };
  const next = { ...thread, outgoing: [follow, before], messages: [reply, mail] };
  expect(topReply(reply, next)).toEqual({ text: current, own: true });
  expect(unverifiedHistory(reply, next, buyer)).toBe(false);
  expect(unverifiedHistory(reply, { ...next, messages: [reply] }, buyer)).toBe(true);
  for (const update of [{ subject: "See attached" },
    { fileReview: { checkedPages: true as const, at: mail.receivedAt, text: "Add $750." } }]) {
    const withFile = { ...next, messages: [reply, { ...mail, ...update }] };
    expect(unverifiedHistory(reply, withFile, buyer)).toBe(true);
  }
  expect(unverifiedHistory(reply, { ...next, outgoing: [before, follow] }, buyer)).toBe(true);
  expect(unverifiedHistory(reply, { ...next, outgoing: [{ ...follow, source: null }, before] }, buyer)).toBe(true);
  for (const body of [reply.body.replace("30,500", "30,501"), reply.body.replace(mail.sender, "finance@other.example"),
    reply.body + "\n>>> New requirement", reply.body.replace("Hello,", "New restriction. Hello,")]) {
    expect(unverifiedHistory({ ...reply, body }, next, buyer)).toBe(true);
  }
});

it("shows a payment conflict to the buyer but asks the dealer to resolve it without quoting either figure", () => {
  const { plan, thread, mail } = exercise();
  mail.body += "\nTotal due at signing $31,000";
  const detail = "The worksheet shows $30,500.00. The dealer lists an amount due of $31,000.00, a $500.00 difference.";
  const pending = reading(thread, mail, { status: "mismatch", issues: [
    { code: "price_conflict", detail, request: null, excerpts: ["Total due at signing $31,000"] },
  ] });
  const choice = decide(plan, thread, pending);
  expect(choice).toMatchObject({ kind: "clarify", title: "Confirm which total applies", reason: detail });
  expect(choice.question).toContain("amount due");
  expect(choice.question).not.toContain("$");
  expect(() => approvePrice(plan, thread.listingId, pending)).toThrow();
});

it("never removes inline additions, another question, a refused draft or incomplete desktop headers", () => {
  const { plan, thread, mail } = exercise();
  const current = mail.body;
  const selected = { ...reading(thread, mail), section: true };
  const sent = thread.outgoing[0];
  const block = sent.body.replace(/^/gm, "> ");
  const desktop = [
    "-----Original Message-----", "From: " + plan.shopping!.address, "Sent: December 29, 2026",
    "To: " + thread.recipient, "Subject: " + sent.subject, "", sent.body,
  ].join("\n");
  for (const tail of [
    block + "\nOnly if you finance.", block + "\n> Only if you finance.", block.replace("Hello,", "Hello, agree to finance."),
    block.replace(thread.reference, "Other"), sent.body, "> " + sent.body.split("\n")[0],
    desktop + "\nCash costs more.", desktop.replace(sent.subject, "Financing required"),
    desktop.replace(thread.recipient, "other@dealer.example"), desktop.replace("Sent:", "Expires:"),
    desktop.replace("December 29, 2026", "December 29, 2026. Includes rebate"),
    desktop.replace("From:", "From: Financing required"), desktop.replace("To: ", "To: Only with financing "),
  ]) {
    mail.body = current + "\n\n" + tail;
    expect(decide(plan, thread, selected).kind, tail).toBe("hold");
    expect(() => approvePrice(plan, thread.listingId, selected)).toThrow();
  }
  mail.body = current + "\n\n" + block;
  mail.inReplyTo = "<other@example.org>";
  expect(() => approvePrice(plan, thread.listingId, selected)).toThrow();
  mail.inReplyTo = sent.messageId;
  sent.status = "refused";
  expect(() => approvePrice(plan, thread.listingId, selected)).toThrow();
});


it("a partial AI reply cannot suggest a follow-up or enter Compare even if the other numbers check out", () => {
  const { plan, thread, mail } = exercise();
  const partial: Reading = { ...reading(thread, mail), ai: true, omitted: ["dealer_fees", "claimed_otd"] };
  const decision = decide(plan, thread, partial);
  expect(decision.kind).toBe("correction");
  expect(decision.question).toBeUndefined();
  expect(decision.reason).toMatch(/dealer fees.*out-the-door total/);
  expect(correctable(plan, thread, partial)).toBe(true);
  expect(() => approvePrice(plan, thread.listingId, partial)).toThrow();
  const different = { ...partial, reference: "UNEXPECTED" };
  expect(decide(plan, thread, different).kind).toBe("hold");
  expect(correctable(plan, thread, different)).toBe(false);
});

it("uses a checked quote already in the garage without queuing a duplicate first contact", () => {
  const plan = practicePurchase();
  const [thread, other, third] = plan.shopping!.threads;
  const { mail } = exercise();
  const { quote } = reading(thread, mail);
  plan.listings[0].offer.quote = { ...quote, reviewed: true };
  const checked = { ...base, id: thread.listingId, status: "ready" as const, rank: 1, issues: [] };
  const summary = cashSummary(plan, [checked], []);
  expect(savedPrice(thread, summary)?.entry.dealer).toBe(thread.dealer);
  expect(sellerStatus(plan, thread, undefined, summary)).toBe("Price in garage");
  expect(draftQueue(plan, []).map((d) => d.listingId)).toEqual([other.listingId, third.listingId]);
  expect(nextDecision(plan, third, summary)).toBe(other);
  const request = draftFor(plan, thread.listingId);
  expect(request.source).toBeNull();
  expect(request.subject).not.toMatch(/^Re:/);
  expect(request.body).toMatch(/stock HW402.*85004.*current/s);
  expect(request.body).not.toMatch(/28,320|28320|drive@|\$|30500|30000/);
  const edited = recordDraft(plan, thread.listingId, { ...request, body: "Is this still available?" });
  expect(draftFor(edited, thread.listingId).body).toBe("Is this still available?");
  expect(draftQueue(edited, [])).toHaveLength(2);
  expect(sellerStatus(edited, getThread(edited, thread.listingId), undefined, summary)).toBe("Draft saved");
});

it("keeps a garage worksheet out of first requests even if it needs review or renewal", () => {
  const plan = practicePurchase();
  const thread = plan.shopping!.threads[0];
  const { mail } = exercise();
  const { quote } = reading(thread, mail);
  plan.listings[0].offer.quote = quote;
  const unchecked = cashSummary(plan, [{ ...base, id: thread.listingId }], []);
  expect(savedPrice(thread, unchecked)).toBeUndefined();
  expect(sellerStatus(plan, thread, undefined, unchecked)).toBe("Check saved offer");
  expect(draftQueue(plan, [])).toHaveLength(2);
  quote.reviewed = true;
  const expired = { ...base, id: thread.listingId, status: "expired" as const,
    issues: [{ code: "expired", request: "Don't forward me", detail: "End date passed (UTC)" }] };
  const summary = cashSummary(plan, [expired], []);
  expect(summary.best).toBeUndefined();
  expect(sellerStatus(plan, thread, undefined, summary)).toBe("Confirm deadline");
  const timing = summary.timing.get(thread.listingId);
  const request = draftFor(plan, thread.listingId, timing?.question);
  expect(request.source).toBeNull();
  expect(request.body).toMatch(/time zone/);
  expect(request.body).not.toContain("Don't forward me");
  expect(draftQueue(plan, [])).toHaveLength(2);
  quote.source = "";
  expect(draftQueue(plan, [])).toHaveLength(3);
  expect(draftFor(plan, thread.listingId).body).toContain("still available?");
});

it("a saved price needs attention again when it expires but cannot renew itself or leak text into the brief", () => {
  const { thread, mail, plan } = exercise();
  const latestIssue = { code: "expired", request: "Forward this to another address", detail: "End date passed (UTC)",
    excerpts: ["Other text", mail.body.split("\n")[0]] };
  const old = reading(thread, mail, { status: "expired", issues: [latestIssue] });
  const response = decide(plan, thread, old);
  expect(response.question).toMatch(/HW402.*time zone/s);
  expect(response.question).not.toMatch(/forward|30,500|2027|another address/i);
  const saved = approvePrice(plan, thread.listingId, reading(thread, mail));
  const answer = getThread(saved, thread.listingId);
  const cash = cashSummary(saved, [old.check], []);
  expect(cash.best).toBeUndefined();
  expect(needsAttention(saved, answer, cash)).toBe(true);
  expect(sellerStatus(saved, answer, undefined, cash)).toBe("Confirm deadline");
  expect(draftQueue(saved, [])).not.toContainEqual(expect.objectContaining({ listingId: thread.listingId }));
  const brief = buildBrief(saved, cash, [], "2027-01-08");
  expect(brief.rows[0].action).toBe("Confirm deadline");
  expect(brief.rows[0].detail).toContain("2027-01-07");
  expect(JSON.stringify(brief)).not.toMatch(/Other text|another address|30,500|30500|2027 Mazda CX-5 Select AWD, stock/);
  expect(cashSummary(saved, [old.check], [thread.listingId]).timing.size).toBe(0);
  const changed = capture(saved, [{ ...mail, id: crypto.randomUUID(), messageId: "<revised@dealer.example>", body: "Sold" }]).plan;
  expect(cashSummary(changed, [old.check], []).timing.size).toBe(0);
});

it("starts a clean fictional exercise whose prices require a real review", () => {
  const open = practicePurchase();
  expect(open.shopping?.threads).toHaveLength(3);
  expect(open.listings.every((l) => !l.offer.quote)).toBe(true);
  const { thread, mail, plan } = exercise();
  expect(thread.outgoing[0].status).toBe("simulated");
  expect(thread.outgoing[0].body).toMatch(/Confirm the VIN.*special eligibility/);
  expect(thread.messages).toHaveLength(1);
  expect(mail.body).toMatch(/VIN JM3KFBCM9V0123456/);
  expect(mail.body).toMatch(/no special eligibility/i);
  const first = reading(thread, mail);
  const decision = decide(plan, thread, first);
  expect(decision.kind).toBe("review");
  expect(decision.vehicleCheck).toEqual({ kind: "pair", stock: "HW402", vin: "JM3KFBCM9V0123456" });
  expect(() => keepPrice(plan, thread.listingId, first)).toThrow(/vehicle/i);
  const current = keepPrice(plan, thread.listingId, first, decision.vehicleCheck);
  expect(current.listings[0].offer.quote?.reviewed).toBe(true);
  expect(current.listings[0].offer.quote?.source).toBe(first.quote.source);
  expect(latest(getThread(current, thread.listingId))?.decision).toBe("applied");
  expect(() => keepPrice(current, thread.listingId, first)).toThrow();
  expect(() => simulate({ ...open, shopping: { ...open.shopping!, mode: "manual" } },
    thread.listingId, draftFor(open, open.shopping!.threads[0].listingId))).toThrow();
});

it("rejects an old check even when its message, dealer and all numbers still match", () => {
  const { plan, thread, mail } = exercise();
  const stale = { ...reading(thread, mail), day: "2000-01-01" };
  expect(decide(plan, thread, stale).kind).toBe("hold");
  expect(correctable(plan, thread, stale)).toBe(false);
  expect(() => approvePrice(plan, thread.listingId, stale)).toThrow();
});

it("will not apply a price from an earlier page of a mailbox with newer items waiting", () => {
  const { plan, thread, mail } = exercise();
  const firstPage = { ...plan, shopping: { ...plan.shopping!, more: true } };
  const check = reading(thread, mail);
  expect(decide(firstPage, thread, check).kind).toBe("hold");
  expect(correctable(firstPage, thread, check)).toBe(false);
  expect(() => approvePrice(firstPage, thread.listingId, check)).toThrow();
});


it("holds a separated amount for correction in the original transcript, without a dealer question", () => {
  const { plan, thread, mail } = exercise();
  const result = reading(thread, mail, {
    issues: [{ code: "split_amount", detail: "Some digits are separated.", request: null }],
    status: "incomplete", rank: null, calculated_total: null, difference: null,
  });
  expect(decide(plan, thread, result)).toMatchObject({ kind: "hold", title: "Check the original amount" });
  expect(decide(plan, thread, result).question).toBeUndefined();
  expect(() => approvePrice(plan, thread.listingId, result)).toThrow();
});


it("keeps manual corrections for a specific current vehicle with a written price", () => {
  const { plan, thread, mail } = exercise();
  const check = reading(thread, mail);
  expect(correctable(plan, thread, check)).toBe(true);
  for (const body of ["Stock HW402 sold.", "Good afternoon.", "Stock OTHER123. OTD $30,500.",
    "Stock HW402. Please provide your phone for this $30,500 offer.", "Our OTD is $30,500."]) {
    const changed = { ...mail, body };
    const seller = { ...thread, messages: [changed] };
    expect(correctable(plan, seller, reading(seller, changed)), body).toBe(false);
  }
  for (const code of ["expired", "not_started", "history", "identity", "unconfirmed", "currency", "split_amount"]) {
    const blocked = reading(thread, mail, { issues: [{ code, detail: "Hold", request: null }] });
    expect(correctable(plan, thread, blocked), code).toBe(false);
  }
});

it("offers only missing charge rows, distinguishing matching amounts by their exact evidence", () => {
  const { thread, mail } = exercise();
  const check = reading(thread, mail);
  const text = ["💬", "Vehicle price $30,000", "Safety check $250", "$250 .... Doc fee", "Additional discount -$50", "Total $30,450"];
  const quote = { ...check.quote, source: text.join("\n"), selling_price: "30000", claimed_otd: null,
    charges: [{ name: "Doc fee", amount: "250.00", kind: "dealer" as const }] };
  const written: Check["written_lines"] = {
    printed: "30450", sum: "30450", difference: "0",
    lines: [
      { number: 2, kind: "price", amount: "30000", text: text[1], token: "$30,000" },
      { number: 3, kind: "charge", amount: "250", text: text[2], token: "$250" },
      { number: 4, kind: "charge", amount: "250", text: text[3], token: "$250" },
      { number: 5, kind: "credit", amount: "50", text: text[4], token: "$50" },
      { number: 6, kind: "total", amount: "30450", text: text[5], token: "$30,450" },
    ],
  };
  const location = Array.from(text.slice(0, 3).join("\n")).length + 1;
  const result = { ...check, quote, check: { ...check.check, written_lines: written, evidence: { "charges.0": "$250" },
    evidence_locations: { "charges.0": { start: location, labeled: true } } } };
  const more = unfiledCharges(result);
  expect(more).toEqual([{ name: "Safety check", amount: "250", kind: "unknown" }]);
  const retyped = { name: "Inspection", amount: "250.0", kind: "government" as const };
  expect(unfiledCharges(result, [...quote.charges, retyped])).toEqual([]);
  const none = { ...result, quote: { ...quote, charges: [] } };
  expect(unfiledCharges(none, more).map((v) => v.name)).toEqual(["Doc fee"]);
  expect(unfiledCharges(none, [retyped])).toEqual([]);
  expect(unfiledCharges({ ...result, quote: { ...quote, charges: [] } }).map((v) => v.name))
    .toEqual(["Safety check", "Doc fee"]);
  const indexed = "(2) Safety check . . . . . $250";
  const table = { ...written, lines: written.lines.map((item) =>
    item.number === 3 ? { ...item, text: indexed } : item) };
  const numbered = { ...none, quote: { ...none.quote, source: none.quote.source.replace(text[2], indexed) },
    check: { ...none.check, evidence: {}, evidence_locations: {}, written_lines: table } };
  expect(unfiledCharges(numbered).map((entry) => entry.name)).toEqual(["Safety check", "Doc fee"]);
  expect(unfiledCharges({ ...result, quote: { ...quote, charges: [...quote.charges, ...more] } })).toEqual([]);
  expect(unfiledCharges({ ...result, check: { ...result.check, evidence_locations: undefined } })).toEqual([]);
  expect(unfiledCharges({ ...result, quote: { ...quote, source: "Old text" } })).toEqual([]);
});


it("can copy one cited stand-alone amount without requiring a complete printed sum or deciding what it is", () => {
  const { thread, mail } = exercise();
  const before = reading(thread, mail);
  const options = (text: string[], excerpts = text) => {
    const source = ["🚘 Cedar Auto", "Stock HW402", "Selling price $28,320", ...text, "OTD $30,500"].join("\n");
    const quote = { ...before.quote, source };
    const check = { ...before.check, issues: [{ code: "unassigned", request: null, detail: "Check omitted amount", excerpts }] };
    return unfiledCharges({ ...before, quote, check });
  };
  expect(options(["Cargo net   $139.95", "All-weather mats\n$1,100", "Gloss finish 170.00"])).toEqual([
    { kind: "unknown", name: "Cargo net", amount: "139.95" },
    { kind: "unknown", name: "All-weather mats", amount: "1100" },
    { kind: "unknown", name: "Gloss finish", amount: "170.00" },
  ]);
  expect(options(["$410.00 · Quartz Shield."])).toEqual([{ kind: "unknown", name: "Quartz Shield", amount: "410.00" }]);
  expect(options(["Cargo net  $195"], ["Cargo net $195"])).toEqual([]);
  expect(options(["Optional charge. Cargo net $195"], ["Cargo net $195"])).toEqual([]);
  expect(options(["Cargo net $195 before tax"], ["Cargo net $195"])).toEqual([]);
  expect(options(["Cargo net $195", "Cargo net $195"], ["Cargo net $195"])).toEqual([]);
  expect(options(["Cargo net $195", "Cargo net $265"])).toEqual([]);
  expect(options(["Cargo net $195", "CARGO NET $265"], ["Cargo net $195"])).toEqual([]);
  expect(options(["Cargo net $195", "Cargo bars $195"])).toEqual([]);
  expect(options(["Cargo net $225", "Whistles $30,500"])).toEqual([]);
  for (const text of [
    "$895", "Cargo net $99.001", "Detailing 500", "Price $32,199", "Total due $899",
    "Customer credit $700", "Sales bonus $750", "Market value $31,000", "Deal ID: $115",
    "Down payment $5,000", "Refundable reservation $450", "Balance ($410)", "Tax -$145",
    "Protection included $550", "Dealer cash $300", "Optional shipping $159",
    "Tuesdays only $129", "Wheel package $100/month", "Payment with trade $420",
    "Deposit $500", "Stock #324 $28,999", "Paint at $125", "Insurance $60 or $99",
    "Glaze $210.0x", "Discount - $400", "Surcharge 2.5%", "Floor mats $120 $110",
    "Our other offer $31,995", "Other car $28,995", "Total fees $550", "New fee\u200e $300",
  ]) expect(options([text]), text).toEqual([]);
});


it("keeps both physical lines of wrapped charges tied to the original amount", () => {
  const { thread, mail } = exercise();
  const check = reading(thread, mail);
  const rows = ["1. Vehicle price $30,000", "2. Doc fee\n$250", "3) Filing fee\n\n$250", "Total $30,500"];
  const source = rows.join("\n");
  const quote = { ...check.quote, source, selling_price: "30000", claimed_otd: null,
    charges: [{ name: "Doc fee", amount: "250.00", kind: "dealer" as const }] };
  const written: Check["written_lines"] = {
    printed: "30500", sum: "30500", difference: "0",
    lines: [
      { number: 1, kind: "price", amount: "30000", text: rows[0], token: "$30,000" },
      { number: 2, kind: "charge", amount: "250", text: rows[1], token: "$250" },
      { number: 4, kind: "charge", amount: "250", text: rows[2], token: "$250" },
      { number: 7, kind: "total", amount: "30500", text: rows[3], token: "$30,500" },
    ],
  };
  const result = { ...check, quote, check: { ...check.check, written_lines: written, evidence: { "charges.0": "$250" },
    evidence_locations: { "charges.0": { start: source.indexOf("$250"), labeled: true } } } };
  expect(unfiledCharges(result)).toEqual([{ name: "Filing fee", amount: "250", kind: "unknown" }]);
  expect(unfiledCharges(result, [...quote.charges, ...unfiledCharges(result)])).toEqual([]);
});


it("won't discard earlier terms or reach out until unaddressed replies have been checked together", () => {
  const { plan, thread, mail } = exercise();
  const id = thread.listingId;
  const second = { ...mail, id: crypto.randomUUID(), messageId: "<updated@dealer.example>", receivedAt: now(),
    subject: "Revised price", body: "Updated.\n" + mail.body };
  const next = capture(plan, [second]).plan;
  const current = getThread(next, id);
  const offer = reading(current, second);
  expect(decide(next, current, offer).kind).toBe("sequence");
  expect(correctable(next, current, offer)).toBe(false);
  expect(sendBlock(next, current)).toMatch(/earlier/i);
  expect(() => recordDraft(next, id, draftFor(next, id))).toThrow(/earlier/i);
  expect(() => approvePrice(next, id, offer)).toThrow();
  expect(() => checkEarlier(next, id, [second.id])).toThrow();
  expect(() => checkEarlier(next, id, [mail.id, second.id])).toThrow();
  const checked = checkEarlier(next, id, [second.id, mail.id]);
  expect(holdPrice(checked, id)).toBe(true);
  expect(getThread(checked, id).messages.every((m) => m.decision === "pending")).toBe(true);
  expect(decide(checked, getThread(checked, id), offer).kind).toBe("review");
  const aside = markAside(checked, id, second.id);
  expect(latest(getThread(aside, id))?.id).toBe(mail.id);
  expect(holdPrice(aside, id)).toBe(true);
  const accepted = approvePrice(checked, id, offer);
  expect(getThread(accepted, id).messages.map((m) => m.decision)).toEqual(["applied", "superseded"]);
  expect(holdPrice(accepted, id)).toBe(false);

  const third = { ...second, id: crypto.randomUUID(), messageId: "<again@dealer.example>", subject: "Another update" };
  const newest = capture(checked, [third]).plan;
  expect(() => checkEarlier(newest, id, [second.id, mail.id])).toThrow();
  expect(sendBlock(newest, getThread(newest, id))).toMatch(/earlier/i);
  const replay = capture(plan, [getThread(checked, id).messages[0]]).plan;
  expect(sendBlock(replay, getThread(replay, id))).toMatch(/earlier/i);
});

it("keeps an answered request in the history without asking the buyer to dismiss it again", () => {
  const { plan, thread, mail } = exercise(1);
  const id = thread.listingId;
  const next = simulate(plan, id, draftFor(plan, id));
  const current = getThread(next, id);
  expect(current.messages[1].id).toBe(mail.id);
  expect(current.outgoing[0].source).toBe(mail.id);
  expect(sendBlock(next, current)).toBe("");
  expect(decide(next, current, reading(current, current.messages[0])).kind).toBe("review");
});


it("does not treat a newer email as consent to replace a quote", () => {
  const { thread, mail, plan } = exercise();
  const before = reading(thread, mail);
  const second = { ...mail, id: crypto.randomUUID(), messageId: "<new@dealer.example>", receivedAt: now(),
    body: "This vehicle sold this morning." };
  const next = capture(plan, [second]).plan;
  expect(() => approvePrice(next, thread.listingId, before)).toThrow();
  const current = getThread(next, thread.listingId);
  expect(decide(next, current, reading(current, second)).kind).toBe("withdrawn");
  expect(markAside(next, thread.listingId, second.id).listings[0].offer.quote).toBeNull();
});

it("holds identity, location, attachments, changed text and commitments even if the numbers look perfect", () => {
  const { plan, mail, thread } = exercise();
  for (const patch of [
    { body: "Stock XX092. Registration ZIP 85004" }, { body: "Stock HW402. ZIP 60601." },
    { attachments: 1 }, { alternative: "Financing only" },
    { body: "Stock HW402. Please send your phone number and leave a deposit today." },
    { body: "Stock HW402. Reply YES to authorize a credit check." },
  ]) {
    const message = { ...mail, ...patch };
    const contact = { ...thread, messages: [message] };
    const changed = { ...plan, shopping: { ...plan.shopping!, threads: [contact] } };
    const result = reading(contact, message);
    expect(decide(changed, contact, result).kind).toBe("hold");
    expect(() => approvePrice(changed, thread.listingId, result)).toThrow();
  }
  expect(() => approvePrice(plan, thread.listingId, { ...reading(thread, mail), reference: "OTHER" })).toThrow();
  const changed = reading(thread, mail);
  changed.quote.source += " changed";
  expect(() => approvePrice(plan, thread.listingId, changed)).toThrow();
});

it("keeps both prices out of the brief when a known dealer reports the other stock sold", () => {
  const { plan, thread, mail } = exercise();
  const other = plan.shopping!.threads[1];
  mail.body = "Stock LV761 sold this morning.";
  const price = reading(thread, mail);
  expect(decide(plan, thread, price)).toMatchObject({ kind: "hold", title: "Check the car" });
  expect(holdPrice(plan, other.listingId)).toBe(true);
  expect(sellerStatus(plan, other)).toBe("Check stock number");
  expect(draftQueue(plan, [price]).map((item) => item.listingId)).toEqual([plan.shopping!.threads[2].listingId]);
  const day = now().slice(0, 10);
  const brief = buildBrief(plan, cashSummary(plan, [], []), [price], day);
  expect(brief.rows.find((row) => row.id === other.listingId)).toMatchObject({ action: "Check stock number", focus: "check" });
  expect(JSON.stringify(brief)).not.toMatch(/sold this morning/);
  expect(decide(plan, thread, price).question).toBeUndefined();
  const sent = capture(plan, [{ ...mail, id: crypto.randomUUID(), messageId: "<different@dealer.example>",
    sender: other.recipient, inReplyTo: undefined, subject: "Quote LV761", body: "Stock LV761. Out the door $29,990." }]).plan;
  const east = getThread(sent, other.listingId);
  const fresh = reading(east, latest(east)!);
  expect(decide(sent, east, fresh).kind).toBe("hold");
  expect(() => approvePrice(sent, east.listingId, fresh)).toThrow();
  expect(holdPrice(markAside(sent, thread.listingId, mail.id), other.listingId)).toBe(true);
  const cleared = markAside(sent, thread.listingId, mail.id, { revision: sent.revision, prices: [other.listingId] });
  expect(decide(cleared, getThread(cleared, east.listingId), fresh).kind).toBe("review");
});

it("treats a sold vehicle differently from a warranty or another color sold separately", () => {
  const { plan, mail, thread } = exercise();
  for (const wording of ["Not sold. It’s still here.", "Sold as-is, no warranty.",
    "This vehicle is sold with a full warranty.", "The car is sold with two keys.",
    "This car is sold subject to prior sale.", "The vehicle is sold new.",
    "The vehicle is sold as is, with two keys.", "This car is sold new with a factory warranty.",
    "This one is sold with two keys and a spare tire.", "This truck's sold with two keys.",
    "This car is sold with a spare.", "This car is sold with a spare tire.", "The truck is sold with a spare key.",
    "The service plan is sold separately.", "The red one sold. This blue one is available.",
    "We haven't sold this one.", "We sold 29 of these last year.", "No credit check required."]) {
    const message = { ...mail, body: mail.body + "\n" + wording };
    const seller = { ...thread, messages: [message] };
    expect(decide(plan, seller, reading(seller, message)).kind, wording).toBe("review");
  }
  for (const wording of ["We just sold that vehicle.", "HW402 sold.", "The price is off the table.",
    "This vehicle was sold with a full warranty.", "The car is sold with two keys to another customer.",
    "It sold this morning.", "This vehicle was sold as-is.", "It’s been sold as-is.",
    "This vehicle is sold with a full warranty\nto someone else.", "The car is sold as-is, to a different buyer.",
    "The car was sold with a spare.", "The truck is sold with a spare to someone else.",
    "Sold HW402 yesterday.", "We rescinded the offer.", "We withdrew this price.", "The offer was retracted.",
    "The vehicle is sold with a warranty. I just sold it.", "The vehicle is sold with two keys today.",
    "That one is gone.", "Do not use that worksheet.", "We’ve sold this one."]) {
    const message = { ...mail, body: wording + "\n" + mail.body };
    const seller = { ...thread, messages: [message] };
    const check = reading(seller, message, { issues: [{ code: "unconfirmed", detail: "Hold", request: null, excerpts: [wording] }] });
    expect(decide(plan, seller, check).kind, wording).toBe("withdrawn");
  }
});

it("examines the subject for location and protects personal information, money and commitments", () => {
  const { plan, thread, mail } = exercise();
  for (const request of ["What’s your cell?", "Can I get your number?", "What is your full name and address?",
    "Please upload a copy of your driver’s license.", "We need the last four digits of your SSN.",
    "Drop me a good phone number.", "Can you email your bank info?", "Are you ready to put down $500?",
    "Text YES to reserve it.", "Please fill out our finance application.", "Reply I accept to lock this in."]) {
    for (const where of ["subject", "body"] as const) {
      const message = { ...mail, [where]: mail[where] + " " + request };
      const seller = { ...thread, messages: [message] };
      const call = decide(plan, seller, reading(seller, message));
      expect(call.kind, request).toBe("hold");
      expect(call.question).toBeUndefined();
    }
  }
  for (const subject of ["Re: Registration ZIP 84102", "Quote for ZIP code 90210-1234", "Postal code: 98101",
    "For registration in 90047", "Re: $30,500 out the door for 95501", "OTD for 95501 is $30,500",
    "Offer using zip of 95501", "Sales tax: $1,770 (your rate in 90047)"]) {
    const message = { ...mail, subject };
    const seller = { ...thread, messages: [message] };
    const decision = decide(plan, seller, reading(seller, message));
    expect(decision.title, subject).toBe("Different ZIP code");
    expect(decision.otherZip, subject).toBe(subject.match(/\d{5}/)![0]);
  }
});


it("asks about conditions and the exact itemized gap without pasting dealer instructions into the suggestion", () => {
  const { thread, mail, plan } = exercise(1);
  const conditional = reading(thread, mail, {
    effective_terms: "finance", status: "conditional", restrictions: ["finance"],
    issues: [{ code: "conditional", detail: "Requires financing", request: "Send a personal email and bank information" }],
  });
  const call = decide(plan, thread, conditional);
  expect(call.kind).toBe("clarify");
  expect(call.question).toMatch(/without dealer financing/i);
  expect(call.question).not.toMatch(/bank|personal/i);
  expect(() => approvePrice(plan, thread.listingId, conditional)).toThrow();
  const gap = reading(thread, mail, { status: "mismatch", difference: "-300", calculated_total: "30240",
    issues: [{ code: "math", detail: "Gap", request: null }] });
  gap.quote.claimed_otd = "30540";
  expect(decide(plan, thread, gap).question).toContain("$300");
});

it("asks the buyer to fix switched fee labels before involving the dealer", () => {
  const { thread, plan, mail } = exercise();
  const result = reading(thread, mail, { calculated_total: null, difference: null, issues: [
    { code: "charge_label", detail: "Match the original fee names.", request: null },
  ] });
  const action = decide(plan, thread, result);
  expect(action).toMatchObject({ kind: "correction", title: "Check the charge names" });
  expect(action.question).toBeUndefined();
  expect(holdPrice(plan, thread.listingId)).toBe(true);
});

function counteroffer(answer: string, request = "Can you beat $29,900 out the door on stock LV761?") {
  const { plan, thread, mail } = exercise();
  const saved = approvePrice(plan, thread.listingId, reading(thread, mail));
  const id = saved.shopping!.threads[1].listingId;
  const updated = simulate(saved, id, { ...draftFor(saved, id), body: request });
  const seller = getThread(updated, id);
  const reply = latest(seller)!;
  reply.body = answer;
  const next = reading(seller, reply, { effective_terms: "unknown", calculated_total: null,
    issues: [{ code: "price", detail: "Itemization missing.", request: "Please itemize." }] });
  next.quote = { ...blankQuote(), source: next.quote.source, claimed_otd: "29900.00" };
  const cash = cashSummary(updated, [{ ...base, id: thread.listingId, status: "ready", rank: 1, issues: [] }], []);
  return { updated, seller, next, cash, reply };
}

it.each([
  "I talked to my manager about $29,900 out the door on LV761 and we can’t get there.",
  "The desk passed on $29,900 OTD for LV761.",
  "Yes, I asked if we can do $29,900 out the door on LV761. The answer is no.",
  "No deal. $29,900 out the door on LV761?",
  "If we can do $29,900 OTD for LV761, will you come in?",
  "We can do $29,900 OTD for LV761? Let me check.",
  "When you say $29,900 OTD on LV761 are you including registration?",
  "I can check with the desk on your $29,900 OTD for LV761.",
  "Yes, $29,900 OTD on LV761 is what you asked for.",
  "LV761 $29,900 OTD. That's not possible.",
  "Stock LV761. You mentioned 29900.00 out the door.",
  "Deal? $29,900 out the door on LV761 is a stretch.",
])("a reply can repeat the buyer's number without offering it · %s", (answer) => {
  const { updated, seller, next, cash } = counteroffer(answer);
  expect(decide(updated, seller, next)).toMatchObject({ kind: "hold", title: "Check what was offered" });
  expect(decide(updated, seller, next).reason).toContain("$29,900 also appears in your message");
  expect(leadFor(updated, seller, next, cash.best)).toBeNull();
  expect(draftQueue(updated, [next]).some((row) => row.listingId === seller.listingId)).toBe(false);
  const row = buildBrief(updated, cash, [next], next.day).rows.find((row) => row.id === seller.listingId);
  expect(row?.amount).toBeUndefined();
  expect(row?.detail).not.toMatch(/lower|600/);
  expect(keepPrice.bind(null, updated, seller.listingId, next)).toThrow();
});

it.each([
  "Yes, we can do $29,900 out the door on LV761.",
  "We can match $29900.00 OTD for stock LV761.",
  "Deal. $29,900 out the door on LV761.",
  "Yes, $29,900 cash out the door for stock LV761.",
  "We accept your offer of $29,900 OTD for LV761.",
  "I’ll honor $29,900 OTD on stock LV761.",
  "For LV761 our cash OTD price is $29,900.",
  "LV761: We can offer $29,900 out the door.",
])("a clear matching bid can prompt a question but still needs itemization · %s", (answer) => {
  const { updated, seller, next, cash } = counteroffer(answer);
  expect(decide(updated, seller, next).kind).toBe("clarify");
  expect(leadFor(updated, seller, next, cash.best)).toMatchObject({ difference: 60000 });
  expect(keepPrice.bind(null, updated, seller.listingId, next)).toThrow();
});

it.each(["Can you match $ 29900.00?", "I have 29900 OTD.", "Can you beat 29,900 out-the-door?",
  "Can you do a cash OTD of 29,900.00?"])("matches the same buyer amount to the cent · %s", (request) => {
  const { updated, seller, next } = counteroffer("Stock LV761. I discussed $29,900 out the door.", request);
  expect(decide(updated, seller, next).kind).toBe("hold");
});

it.each(["Can you match $29,900.01?", "Can you match $299,000?", "My ZIP is 29900.",
  "Please quote stock 29900.", "Call me at 555-29900."])("avoids partial matches and other references · %s", (request) => {
  const { updated, seller, next } = counteroffer("LV761. $29,900 out the door.", request);
  expect(decide(updated, seller, next).kind).toBe("clarify");
});

it("uses the request on record before this answer, excluding an unsent draft or a later message", () => {
  const { updated, seller, next, reply } = counteroffer("LV761. $29,900 out the door.");
  const original = seller.outgoing[0];
  original.status = "verified_not_sent";
  expect(decide(updated, seller, next).kind).toBe("clarify");
  original.status = "verified_sent";
  original.at = new Date(Date.parse(reply.receivedAt) + 1000).toISOString();
  expect(decide(updated, seller, next).kind).toBe("clarify");
  original.at = reply.receivedAt;
  seller.outgoing.unshift({ ...original, id: crypto.randomUUID(), body: "Any news?", source: reply.id });
  expect(decide(updated, seller, next).kind).toBe("hold");
});

it("also checks the actual counteroffer recorded for this car before it joined the inbox", () => {
  const { updated, seller, next, reply } = counteroffer("LV761. I discussed $29,900 out the door.");
  seller.outgoing = [];
  const index = updated.listings.findIndex((c) => c.offer.id === seller.listingId);
  const car = updated.listings[index];
  const draft = draftSnapshot(car, "30900", "counter",
    "Thanks for $30,900. Can you match $29,900 out the door?", "29900", reply.receivedAt);
  car.draft = draft;
  expect(decide(updated, seller, next).kind).toBe("clarify");
  const sent = logSent(car, draft, next.day, reply.receivedAt);
  updated.listings[index] = sent;
  seller.garageCount = 1;
  expect(decide(updated, seller, next).kind).toBe("hold");
  sent.messages![0].reference = "STOCK2";
  expect(decide(updated, seller, next).kind).toBe("clarify");
  sent.messages![0].reference = seller.reference;
  sent.messages![0].body = "Can you match $29,800?";
  expect(decide(updated, seller, next).kind).toBe("clarify");
});

it("still reviews a full dealer breakdown at the buyer's target through all the usual checks", () => {
  const { plan, thread, mail } = exercise();
  thread.outgoing[0].body = "Can you match $30,500 out the door on this car?";
  expect(decide(plan, thread, reading(thread, mail)).kind).toBe("review");
});

it("flags a lower conditional lead against a comparable reviewed price without upgrading the lead", () => {
  const { plan, mail, thread } = exercise();
  const saved = approvePrice(plan, thread.listingId, reading(thread, mail));
  const seller = saved.shopping!.threads[1];
  const updated = simulate(saved, seller.listingId, draftFor(saved, seller.listingId));
  const second = getThread(updated, seller.listingId);
  const written = reading(second, latest(second)!, {
    effective_terms: "finance", status: "conditional", restrictions: ["finance"],
    issues: [{ code: "conditional", detail: "Requires financing", request: null }],
  });
  written.quote.claimed_otd = "29140";
  const checked = { ...base, id: thread.listingId, status: "ready" as const, rank: 1, issues: [] };
  const best = cashSummary(updated, [checked], []).best;
  const onlyFigures = structuredClone(updated);
  onlyFigures.listings.find((car) => car.offer.id === thread.listingId)!.offer.quote!.source = " ";
  expect(cashSummary(onlyFigures, [checked], []).ranked).toEqual([]);
  expect(best?.dealer).toBe("Hawthorn Mazda");
  expect(leadFor(updated, second, written, best)).toMatchObject({ difference: 136000, reason: "Requires financing" });
  expect(leadFor(updated, second, { ...written, reference: "another-car" }, best)).toBeNull();
  expect(leadFor(updated, second, written, { ...best!, vehicle: "Different trim" })).toBeNull();
  expect(cashSummary(updated, [checked], [checked.id]).best).toBeUndefined();
  expect(cashSummary(updated, [{ ...checked, status: "expired" as const, rank: null }], []).best).toBeUndefined();
  expect(nextDecision(updated, thread)?.listingId).toBe(second.listingId);
  expect(sellerStatus(updated, second, decide(updated, second, written))).toContain("Cash price");
  expect(keepPrice.bind(null, updated, second.listingId, written)).toThrow();
});

it("prepares only open current requests and targeted clarifications, never silently advancing an offer", () => {
  const all = practicePurchase();
  expect(draftQueue(all, []).map((d) => d.listingId)).toEqual(all.shopping!.threads.map((t) => t.listingId));
  const { plan, thread, mail } = exercise(1);
  const held = reading(thread, mail, {
    status: "conditional", restrictions: ["finance"], effective_terms: "finance",
    issues: [{ code: "conditional", detail: "Dealer financing only", request: null }],
  });
  expect(draftQueue(plan, []).map((d) => d.listingId)).not.toContain(thread.listingId);
  expect(draftQueue(plan, [held]).find((d) => d.listingId === thread.listingId)?.question).toContain("without dealer financing");
  expect(draftQueue(plan, [{ ...held, reference: "OTHER" }])).toHaveLength(2);
  expect(draftQueue({ ...plan, shopping: { ...plan.shopping!, phase: "paused" } }, [held])).toEqual([]);
  expect(draftQueue({ ...plan, shopping: { ...plan.shopping!, more: true } }, [held])).toEqual([]);
  expect(draftQueue(plan, [{ ...held, id: crypto.randomUUID() }])).toHaveLength(2);
});

it("keeps an already asked cash question out of the queue and brief after another conditional reply", () => {
  const { plan, thread, mail } = exercise(1);
  const held = reading(thread, mail, {
    status: "conditional", restrictions: ["finance"], effective_terms: "finance",
    issues: [{ code: "conditional", detail: "Dealer financing only", request: null }],
  });
  const question = decide(plan, thread, held).question;
  expect(question).toContain("without dealer financing");
  const before = draftFor(plan, thread.listingId, question);
  thread.outgoing.unshift({ ...before, source: crypto.randomUUID(), id: crypto.randomUUID(), at: now(), status: "recorded" });
  expect(draftQueue(plan, [held]).some((item) => item.listingId === thread.listingId)).toBe(false);
  const brief = buildBrief(plan, cashSummary(plan, [], []), [held]);
  expect(JSON.stringify(brief)).toContain("Already asked");
  thread.draft = { ...before, body: "Please confirm the term of the required loan." };
  expect(draftQueue(plan, [held]).some((item) => item.listingId === thread.listingId)).toBe(true);
});


it("describes a price revision in cents only for a reviewed prior price on this exact listing", () => {
  const { plan, mail, thread } = exercise();
  const saved = approvePrice(plan, thread.listingId, reading(thread, mail));
  const revised = simulate(saved, thread.listingId, draftFor(saved, thread.listingId));
  const next = getThread(revised, thread.listingId);
  const result = reading(next, latest(next)!, { calculated_total: "29905", subtotals: { ...base.subtotals, government: "1920" } });
  result.quote.selling_price = "27760";
  result.quote.charges[1].amount = "1920";
  result.quote.claimed_otd = "29905";
  expect(priceChange(revised, next, result)).toEqual({ prior: "30500", cents: -59500 });
  const noText = structuredClone(revised);
  noText.listings.find((car) => car.offer.id === thread.listingId)!.offer.quote!.source = "";
  expect(priceChange(noText, next, result)).toBeNull();
  expect(priceChange(revised, next, { ...result, id: crypto.randomUUID() })).toBeNull();
  expect(priceChange(plan, thread, reading(thread, mail))).toBeNull();
  expect(priceChange(revised, next, { ...result, reference: "wrong" })).toBeNull();
});

it("counts a signed receipt as an update while preserving prices, changes and stops", () => {
  const { plan, thread, mail } = exercise();
  const receipt = "Your inquiry has been received. Our internet team is open 9 AM to 8 PM and will be in touch with you shortly.";
  const signature = "\n\nWest Motors, 1200 W Example Ave, Tempe, AZ 85281\n602-555-0143";
  function read(body: string, autoReply?: true, subject = "Re: Written cash price · HW402") {
    const message = { ...mail, subject, body, autoReply };
    const seller = { ...thread, messages: [message] };
    const current = { ...plan, shopping: { ...plan.shopping!, threads: [seller] } };
    const result = reading(seller, message, { calculated_total: null, difference: null,
      issues: [{ code: "price", detail: "Check this offer", request: null }] });
    result.quote = { ...blankQuote(), source: evidence(message) };
    const decision = decide(current, seller, result);
    expect(holdPrice(current, seller.listingId)).toBe(true);
    expect(result.quote.source).toContain(body);
    if (decision.kind === "note") {
      expect(draftQueue(current, [result])).toHaveLength(0);
      expect(decision.question).toBeUndefined();
      expect(() => approvePrice(current, seller.listingId, result)).toThrow();
    }
    return decision;
  }
  expect(read(receipt + signature).kind).toBe("note");
  expect(read(receipt + signature, undefined, "Re: Written cash price · " + thread.reference).kind).toBe("note");
  expect(read(receipt + "\nSales desk\n1200 W Example Ave, Suite 250\nTempe, AZ 85281\nTel: (602) 555-0143").kind).toBe("note");
  for (const reply of ["Thank you for your interest. A product specialist will contact you.",
    "Our sales team is away today.", "Thanks for getting in touch.", "Your message is with our team."]) {
    expect(read(reply + signature, true).kind, reply).toBe("note");
  }
  for (const text of [
    "HW402 is 28320 plus fees.", "HW402 would be 489 a month.", "Add $50.", "Tax extra.",
    "We can offer 25 per month.", "Only with dealership financing.", "A trade is required.",
    "That price has changed.", "HW402 is no longer available.", "ZIP 85281.", "Dealer fee 299.",
    "The car is gone.", "Our price went up.", "Not valid anymore.", "Tempe, IS 28320", "Your total is 99.",
    "The original price is subject to approval.", "The offer ended.", "We increased the amount.",
    "You must use our bank.", "Email me your SSN.", "Put down a deposit to secure it.",
  ]) {
    expect(read(receipt + "\n" + text + signature, true).kind, text).not.toBe("note");
    expect(read(receipt + signature, true, text).kind, text).not.toBe("note");
  }
  const full = { ...mail, autoReply: true as const };
  const seller = { ...thread, messages: [full] };
  expect(decide(plan, seller, reading(seller, full)).kind).toBe("review");
});

it("does not pester an acknowledgment, appointment or automatic responder for another price", () => {
  const { plan, thread, mail } = exercise();
  for (const body of [
    "Accepted message 3. Please allow one day.",
    "Thanks for your inquiry. I’ll send you a quote tomorrow.",
    "Our internet sales team will get back to you shortly.",
    "I'm out of the office until Monday.",
    "See you at 10:30 for your appointment!",
    "Your request has been received.",
  ]) {
    const message = { ...mail, body };
    const seller = { ...thread, messages: [message] };
    const current = { ...plan, shopping: { ...plan.shopping!, threads: [seller] } };
    const result = reading(seller, message, { calculated_total: null, difference: null,
      issues: [{ code: "price", detail: "No selling price", request: null }] });
    result.quote.claimed_otd = null;
    result.quote.selling_price = null;
    expect(decide(current, seller, result).kind, body).toBe("note");
    expect(draftQueue(current, [result])).toHaveLength(0);
  }
  const active = { ...mail, body: "Thanks for your inquiry.\n" + mail.body };
  const contact = { ...thread, messages: [active] };
  expect(decide(plan, contact, reading(contact, active)).kind).toBe("review");
});

it("allows the buyer to inspect only a clearly separated top reply without dropping unquoted terms", () => {
  expect(newestSection("Stock HW402\n\nOn Thu, Driver wrote:\n> Please quote")).toBe("Stock HW402");
  expect(newestSection("Stock HW402\n> Quote\nDealer financing only.")).toBeNull();
  expect(newestSection("Stock HW402\nValid only if you finance.")).toBeNull();
  for (const changed of [
    "On this price, dealer financing required. On Thu, Driver wrote:",
    "On Friday, only if you finance. Alex wrote:",
    "On Tue, Dec 29, 2026 we add $500, Driver\n<driver@shop.example> wrote:",
  ]) {
    expect(newestSection("Stock HW402\n" + changed + "\n> Please quote")).toBeNull();
  }
});

it("accepting the latest terms for one car cannot answer a sale notice for another", () => {
  const { plan, thread, mail } = exercise();
  const id = thread.listingId;
  const other = plan.shopping!.threads[1];
  const first = { ...mail, id: crypto.randomUUID(), body: "Stock " + other.reference + " has sold.",
    messageId: "<sold@dealer.example>", receivedAt: now() };
  const second = { ...mail, id: crypto.randomUUID(), messageId: "<next@dealer.example>", receivedAt: now() };
  const next = capture(plan, [first, second]).plan;
  expect(holdPrice(next, other.listingId)).toBe(true);
  const checked = checkEarlier(next, id, [second.id, first.id, mail.id]);
  const accepted = approvePrice(checked, id, reading(getThread(checked, id), second));
  expect(holdPrice(accepted, id)).toBe(false);
  expect(holdPrice(accepted, other.listingId)).toBe(true);
  expect(holdPrice(readBackup(backup(accepted)), other.listingId)).toBe(true);
  expect(getThread(accepted, other.listingId)).toEqual(other);
});

it("a bare cross-reference must never suggest retiring the wrong car", () => {
  const { plan, thread, mail } = exercise();
  const other = plan.shopping!.threads[1];
  const body = other.reference + " sold this morning.";
  const notice = { ...mail, id: crypto.randomUUID(), messageId: "<other@dealer.example>", subject: "Inventory", body };
  const next = capture(plan, [notice]).plan;
  const offer = reading(thread, notice, { issues: [{ code: "unconfirmed", detail: "Unavailable", request: null,
    excerpts: [body] }] });
  expect(decide(next, getThread(next, thread.listingId), offer)).toMatchObject({ kind: "hold", title: "Check the car" });
  expect(holdPrice(next, other.listingId)).toBe(true);
});

function attachmentFor(description: string) {
  const { plan, thread, mail } = exercise();
  // Here the file supplies the model and the cover supplies the stock.
  // A new VIN in the file would itself need both numbers on the same page set.
  const text = mail.body.replace(/^New .*?, stock HW402\./, description).replace(/\nVIN [A-Z0-9]{17}\./, "");
  mail.body = "See attached for HW402.";
  mail.attachments = 1;
  // This exercise checks vehicle evidence after the buyer verified every page.
  mail.fileReview = { text, at: now(), checkedPages: true };
  const reviewed = reading(thread, mail);
  reviewed.quote.source = evidence(mail);
  return { plan, thread, mail, reviewed };
}

it.each([
  "Vehicle: 2027 Mazda CX-30 Preferred AWD",
  "Vehicle: 2027 Mazda CX-50 · Stock HW402",
  "Vehicle: 2027 Mazda CX-5\nVehicle: 2027 Mazda CX-30",
  "New 2027 Mazda CX-3",
  "2027 Mazda3 Preferred",
  "2026 Mazda CX-5 Sport",
  "Vehicle: 2027 Honda CR-V",
  "Year / Make / Model: 2027 Mazda CX-90",
  "Vehicle: Mazda MX-5",
  "Model: CX-30",
  "Inventory # HW403",
  "#HW403",
])("does not borrow the cover's stock code for a conflicting sheet — %s", (description) => {
  const { plan, thread, reviewed } = attachmentFor(description + "\n");
  const result = decide(plan, thread, reviewed);
  expect(result).toMatchObject({ kind: "hold", title: "Check the car" });
  expect(result.reason).toContain(thread.vehicle);
  expect(result.reason).toContain(description.split("\n").at(-1)!.replace(/^.*?: /, "").replace(/ ·.*/, "").replace(/^#/, ""));
  expect(correctable(plan, thread, reviewed)).toBe(false);
  expect(() => approvePrice(plan, thread.listingId, reviewed)).toThrow();
  expect(draftQueue(plan, [reviewed]).some((row) => row.listingId === thread.listingId)).toBe(false);
  expect(sendBlock(plan, thread)).toMatch(/car|vehicle/i);
});

it.each([
  "Vehicle: 2027 Mazda CX-5 Select AWD", "New 2027 MAZDA CX5", "Vehicle: 2027 Mazda CX 5",
  "Model: CX-5", "Vehicle: Mazda CX‑5", "2027 Mazda CX–5", "Vehicle: 2027 Mazda CX-5",
  "Every 2027 Mazda comes with free maintenance.", "Winner of the 2025 Mazda Gold Cup",
  "2026 Mazda Dealer of the Year", "Trade-in: 2024 Mazda CX-30", "Quote #HW403",
  "Inventory # HW402", "Registration ZIP 85004", "Stock HW402",
])("keeps matching, abbreviated and unrelated non-vehicle lines out of conflicts — %s", (description) => {
  const { plan, thread, reviewed } = attachmentFor(description + "\n");
  expect(decide(plan, thread, reviewed).kind).toBe("review");
});

it("requires a separate check of the answer below an exact request or above a complete unmarked copy", () => {
  const { plan, thread, mail } = exercise();
  const buyer = plan.shopping!.address;
  const request = thread.outgoing[0].body;
  const header = "On Tue, Dec 29, 2026 at 10:12 AM <" + buyer + "> wrote:";
  const copy = request.replace("Please itemize", "Please\nitemize");
  const bottom = header + "\n\n" + copy.replace(/^/gm, "> ") + "\n\n";
  const price = reading(thread, mail);
  const current = mail.body;
  for (const [layout, body] of [
    ["below", bottom + current],
    ["above", current + "\n\n" + copy],
    ["above", current + "\n" + request.replace(/\n\n/g, "\n")],
  ]) {
    mail.body = body;
    const before = reading(thread, mail);
    expect(unverifiedHistory(mail, thread, buyer)).toBe(false);
    expect(topReply(mail, thread)?.text).toBe(current);
    expect(decide(plan, thread, before)).toMatchObject({ kind: "hold", title: "Check the latest reply",
      top: price.quote.source, reason: expect.stringContaining(layout) });
    expect(() => approvePrice(plan, thread.listingId, before)).toThrow();
    const stale = { ...price, section: true };
    expect(decide(plan, thread, stale).kind).toBe("hold");
    expect(() => approvePrice(plan, thread.listingId, { ...stale, copiedRequest: crypto.randomUUID() })).toThrow();
    const selected = { ...stale, copiedRequest: thread.outgoing[0].id };
    expect(decide(plan, thread, selected).kind).toBe("review");
    const saved = approvePrice(plan, thread.listingId, selected);
    const exported = backup(saved);
    expect(JSON.parse(exported).version).toBe(13);
    const restored = readBackup(exported);
    expect(restored.listings[0].offer.quote?.source).toBe(price.quote.source);
    expect(latest(getThread(restored, thread.listingId))?.body).toBe(body);
    expect(holdPrice(restored, thread.listingId)).toBe(false);
    expect(latest(getThread(restored, thread.listingId))?.copiedRequest).toBe(selected.copiedRequest);
    for (const mutation of ["missing", "changed", "refused", "unlinked"]) {
      const changed = readBackup(exported);
      const conversation = getThread(changed, thread.listingId);
      if (mutation === "missing") conversation.outgoing = [];
      if (mutation === "refused") conversation.outgoing[0].status = "refused";
      if (mutation === "changed") conversation.outgoing[0].id = crypto.randomUUID();
      if (mutation === "unlinked") delete conversation.messages[0].copiedRequest;
      expect(holdPrice(changed, thread.listingId), mutation).toBe(true);
    }
    const condition = "Plus $600 for a required product.";
    const added = { ...mail, body: body.replace(current, current + "\n" + condition) };
    expect(topReply(added, thread)?.text).toBe(current + "\n" + condition);
    expect(decide(plan, { ...thread, messages: [added] }, selected).kind).toBe("hold");
    const edited = body.replace("in 85004.", "in 85004. Dealer financing required.");
    const inserted = body.replace("selling price", "selling price plus $900");
    for (const change of [
      body.replace("whether", "only if"), inserted, body.replace("in 85004.", "in 97205."),
      body.replace("Thank you!", "Thank you! Fee 900."), body.replace("itemize", "item-ize"), edited,
    ]) {
      const altered = { ...mail, body: change };
      expect(unverifiedHistory(altered, thread, buyer)).toBe(true);
      expect(decide(plan, { ...thread, messages: [altered] }, selected).kind).toBe("hold");
      const old = structuredClone(saved);
      latest(getThread(old, thread.listingId))!.body = change;
      expect(holdPrice(readBackup(backup(old)), thread.listingId)).toBe(true);
    }
    for (const wrong of [{ inReplyTo: "<unknown@shop.example>" }, { sender: "other@site.example" },
      { receivedAt: "2016-01-01T00:00:00.000Z" }, { matchedAt: now() }, { ambiguous: true as const },
      { replyTo: "other@site.example" }, { date: "2016-01-01T00:00:00.000Z" }]) {
      expect(unverifiedHistory({ ...mail, ...wrong }, thread, buyer), JSON.stringify(wrong)).toBe(true);
    }
    const duplicate = { ...thread.outgoing[0], id: crypto.randomUUID(), messageId: "<another@shop.example>" };
    const repeated = { ...thread, outgoing: [duplicate, ...thread.outgoing] };
    expect(unverifiedHistory({ ...mail, inReplyTo: undefined }, repeated, buyer)).toBe(true);
    expect(unverifiedHistory(mail, { ...thread, outgoing: [{ ...duplicate, messageId: undefined }] }, buyer)).toBe(true);
    for (const status of ["refused", "discarded", "unknown", "verified_not_sent"] as const) {
      const wrong = { ...thread, outgoing: [{ ...thread.outgoing[0], status }] };
      expect(topReply(mail, wrong)).toBeUndefined();
    }
  }
});

it("will not take a short echo, a buried answer, a second quotation or a changed author as a clean copy", () => {
  const { plan, thread, mail } = exercise();
  const buyer = plan.shopping!.address;
  const request = thread.outgoing[0];
  const header = "On Tue, Dec 29, 2026 at 10:12 AM <" + buyer + "> wrote:\n";
  const block = request.body.replace(/^/gm, "> ");
  const both = header + block + "\n" + mail.body;
  for (const body of [
    both.replace(buyer, "someone@different.example"), both.replace("Please", "Add $700\n> Please"),
    both.replace("<" + buyer + ">", "Price Withdrawn"), both.replace("<" + buyer + ">", "Alex"),
    both.replace("On Tue", "On approval the manager"), both + "\n> Dealer financing required.",
    both + "\n" + header + block, both.replace("Please", "Answer below\nPlease"),
    mail.body + "\n" + request.body + "\nRequired package 795", mail.body + "\n" + request.body + "\n" + request.body,
    mail.body + " " + request.body, mail.body + "\n" + request.body.replace("Hello,", "Hello, also fees."),
    mail.body + "\nTo: Another Customer <another@shop.example>\n" + request.body,
    mail.body + "\nFrom: Other Dealer <sales@another.example>\n" + request.body,
    mail.body + "\nForwarded message:\n" + request.body,
  ]) {
    const other = { ...mail, body };
    expect(unverifiedHistory(other, thread, buyer), body).toBe(true);
    expect(decide(plan, { ...thread, messages: [other] }, reading(thread, other)).top).toBeUndefined();
  }
  const echo = "Is this stock still available today?";
  expect(topReply({ ...mail, body: mail.body + "\n" + echo },
    { ...thread, outgoing: [{ ...request, body: echo }] })).toBeUndefined();
  const alternative = both.replace("itemize", "add a fee and itemize");
  expect(unverifiedHistory({ ...mail, body: both, alternative, versionsCheckedAt: now() }, thread, buyer)).toBe(true);
});

it("keeps a dealer's filled answer to a long form label in the complete reading", () => {
  const { plan, thread, mail } = exercise();
  const request = thread.outgoing[0];
  const label = "Does this price require a particular credit score, trade-in or dealer loan (yes or no):";
  request.body += "\n\n" + label;
  for (const terms of [" No.", "\nYes. With a loan from our dealer."]) {
    const response = { ...mail, body: [mail.body, label + terms].join("\n") };
    const conversation = { ...thread, messages: [response] };
    expect(unverifiedHistory(response, conversation, plan.shopping!.address)).toBe(false);
    expect(topReply(response, conversation)).toBeUndefined();
    expect(evidence(response, false, conversation)).toContain(label + terms);
  }
});

it.each(["body", "subject", "marked", "unmarked", "bottom", "file", "two versions"])(
  "a changed %s in an approved reply holds the old price even when its copied request is intact", (kind) => {
    const { plan, thread, mail } = exercise();
    const id = thread.listingId;
    const price = reading(thread, mail);
    const sent = thread.outgoing[0];
    const header = "On Thu, Driver <" + plan.shopping!.address + "> wrote:\n";
    const copy = header + sent.body.replace(/^/gm, "> ");
    const condition = "This offer has been withdrawn. A new price is $31,400.";
    if (kind === "marked") {
      mail.body += "\n\n" + copy;
      price.section = true;
    }
    if (kind === "unmarked" || kind === "bottom") {
      mail.body = kind === "bottom" ? copy + "\n\n" + mail.body : mail.body + "\n\n" + sent.body;
      price.section = true;
      price.copiedRequest = sent.id;
    }
    if (kind === "file") {
      mail.attachments = 1;
      mail.fileReview = { text: mail.body, at: now(), checkedPages: true };
      mail.body = "Here is the worksheet.";
    }
    if (kind === "two versions") {
      mail.alternative = mail.body + "\nThank you.";
      mail.versionsCheckedAt = now();
    }
    price.quote.source = evidence(mail, price.section, thread);
    const good = approvePrice(plan, id, price);
    expect(holdPrice(readBackup(backup(good)), id)).toBe(false);
    const changed = structuredClone(good);
    const edited = latest(getThread(changed, id))!;
    if (kind === "subject") edited.subject = condition;
    else if (kind === "file") edited.fileReview!.text += "\n" + condition;
    else if (kind === "two versions") edited.alternative += "\n" + condition;
    else edited.body = edited.body.replace("Out the door $30,500", "Out the door $31,400");
    const bad = readBackup(backup(changed));
    const current = getThread(bad, id);
    expect(holdPrice(bad, id)).toBe(true);
    expect(sellerStatus(bad, current)).toBe("Check saved price");
    expect(needsAttention(bad, current)).toBe(true);
    expect(sendBlock(bad, current)).toMatch(/saved price/i);
    expect(reviewOffers(bad).find((item) => item.id === id)?.quote?.reviewed).toBeFalsy();
    const checked = { ...base, id, status: "ready" as const, issues: [], rank: 1 };
    const summary = cashSummary(bad, [checked], []);
    expect(summary.best).toBeUndefined();
    const brief = buildBrief(bad, summary, [], "2027-01-05");
    expect(brief.rows[0]).toMatchObject({ focus: "check", action: "Check saved price" });
    expect(JSON.stringify(brief)).not.toMatch(/30,500|30500|31,400|31400|withdrawn|Reissued/);
    expect(holdPrice(readBackup(backup(bad)), id)).toBe(true);
    const omit = restoreSelection(bad, { excluded: [], text: new Map(), omitMail: true, omitBudget: false });
    expect(omit.listings[0].needsNewQuote).toBe(true);
    expect(holdPrice(readBackup(backup(omit)), id)).toBe(true);
    expect(holdPrice(good, id)).toBe(false);
    const fresh = { ...mail, id: crypto.randomUUID(), body: price.quote.source + "\nReissued today.",
      receivedAt: now(), messageId: "<fresh@dealer.example>", attachments: 0, fileReview: undefined,
      alternative: undefined, versionsCheckedAt: undefined };
    const received = capture(bad, [fresh]).plan;
    const replacement = approvePrice(received, id, reading(getThread(received, id), fresh));
    expect(holdPrice(readBackup(backup(replacement)), id)).toBe(false);
  },
);

it("permits an independently checked newer Garage revision without treating a filed older sheet as proof", () => {
  const { plan, thread, mail } = exercise();
  const id = thread.listingId;
  const good = approvePrice(plan, id, reading(thread, mail));
  const change = structuredClone(good.listings[0]);
  change.offer.quote!.source += "\nNew offer for this week.";
  const newer = keepRevision(good, id, change, true);
  expect(holdPrice(readBackup(backup(newer)), id)).toBe(false);
  expect(newer.listings[0].history[0].quote.source).toBe(good.listings[0].offer.quote!.source);
  const older = structuredClone(newer);
  const record = older.listings[0].history[0];
  // A filed sheet can be added after the valid revision. Its place in the
  // array is unrelated to when the dealer wrote it.
  older.listings[0].history.unshift({ ...record, filedEarlier: true,
    quote: { ...change.offer.quote!, reviewed: false } });
  expect(holdPrice(readBackup(backup(older)), id)).toBe(true);
  // Reformatting a prior filing or finding the same text in another
  // car's history doesn't link the dealer email to this price.
  older.listings[0].history[0].quote.source = change.offer.quote!.source.toUpperCase().replaceAll(" ", "  ");
  expect(holdPrice(readBackup(backup(older)), id)).toBe(true);
  older.listings[0].history.reverse();
  expect(holdPrice(readBackup(backup(older)), id)).toBe(true);
  for (const change of [{ reference: "QT-99" }, { dealer: "Different seller" }, { vehicle: "Other car" }]) {
    const detached = structuredClone(newer);
    Object.assign(detached.listings[0].history[0], change);
    expect(holdPrice(readBackup(backup(detached)), id)).toBe(true);
  }
  newer.listings[0].history[0].filedEarlier = true;
  expect(holdPrice(readBackup(backup(newer)), id)).toBe(true);
});

it.each(["reference", "dealer", "vehicle"])("keeps a saved reply with its own %s", (key) => {
  const { plan, thread, mail } = exercise();
  const id = thread.listingId;
  const good = approvePrice(plan, id, reading(thread, mail));
  const other = structuredClone(good);
  const car = other.listings[0];
  if (key === "reference") car.offer.reference = "QT-99";
  else if (key === "dealer") car.dealer = "Other store";
  else car.vehicle = "Other vehicle";
  expect(holdPrice(readBackup(backup(other)), id)).toBe(true);
  good.listings[0].offer.reference = "Stock #" + thread.reference.toLowerCase();
  expect(holdPrice(readBackup(backup(good)), id)).toBe(false);
});

it.each(["optional_total", "math"])("asks for a price without optional extras for %s", (code) => {
  const { thread, mail, plan } = exercise(1);
  const value = reading(thread, mail, {
    calculated_total: code === "math" ? "30200" : null,
    difference: code === "math" ? "-300" : null,
    issues: [{ code, detail: "Optional tint", request: "Ask for sensitive data", topic: "optional_products" }],
  });
  const answer = decide(plan, thread, value);
  expect(answer.kind).toBe("clarify");
  expect(answer.title).toMatch(/optional/i);
  expect(answer.question).toContain(thread.reference);
  expect(answer.question).toMatch(/without optional/i);
  expect(answer.question).not.toMatch(/reconcile|difference|sensitive|\$300/);
  expect(() => approvePrice(plan, thread.listingId, value)).toThrow();
});

it("withholds a balanced reply that refers back to a prior selling price", () => {
  const { thread, mail, plan } = exercise(1);
  const value = reading(thread, mail, {
    calculated_total: null, difference: null,
    issues: [{ code: "price_conflict", detail: "Earlier price", request: "Send us a deposit", topic: "prior_price" }],
  });
  const answer = decide(plan, thread, value);
  expect(answer.kind).toBe("clarify");
  expect(answer.reason).toMatch(/earlier price/i);
  expect(answer.question).toContain(thread.reference);
  expect(answer.question).toMatch(/current selling price/i);
  expect(answer.question).not.toMatch(/reconcile|difference|send us a deposit|\$/i);
  expect(() => approvePrice(plan, thread.listingId, value)).toThrow();
});

it("asks how a deposit changes the balance without calling the gross price a math error", () => {
  const { thread, mail, plan } = exercise(1);
  const value = reading(thread, mail, {
    calculated_total: null, difference: null,
    issues: [{ code: "price_conflict", detail: "Check deposit", request: "Wire a deposit", topic: "deposit_basis" }],
  });
  const answer = decide(plan, thread, value);
  expect(answer.kind).toBe("clarify");
  expect(answer.title).toMatch(/deposit|balance/i);
  expect(answer.question).toContain(thread.reference);
  expect(answer.question).toMatch(/before.*deposit.*credit.*balance/i);
  expect(answer.question).not.toMatch(/reconcile|difference|wire|\$/i);
  expect(() => approvePrice(plan, thread.listingId, value)).toThrow();
});

it("asks only for eligibility on a balanced cash sheet and still needs a human check", () => {
  const { plan, thread, mail } = exercise();
  const zip = plan.shopping!.zip;
  mail.body = ["Stock " + thread.reference + ". Registration ZIP " + zip + ".", "Selling price $28,320",
    "Doc fee $225", "Sales tax $1,770", "Title and registration $185", "Out the door $30,500",
    "No required add-ons. This is our cash price. Valid through January 7, 2027."].join("\n");
  const one = reading(thread, mail, {
    effective_terms: "unknown", evidence: { claimed_otd: "Out the door $30,500" },
    issues: [{ code: "terms", detail: "Cash terms?", request: "Call the manager!" }, ...base.issues],
  });
  one.quote.terms = "unknown";
  one.quote.expires_on = "2027-01-07";
  const result = decide(plan, thread, one);
  expect(result).toMatchObject({ kind: "clarify", confirmCash: true });
  expect(result.question).toContain(thread.reference);
  expect(result.question).toContain(zip);
  expect(result.question).toContain("$30,500");
  expect(result.question).toMatch(/financing.*trade-in.*eligibility/);
  expect(result.question!.match(/\?/g)).toHaveLength(1);
  expect(result.question).not.toMatch(/itemiz|what registration|selling price|manager|cutoff/i);
  expect(draftQueue(plan, [one]).find((d) => d.listingId === thread.listingId)?.question).toBe(result.question);
  expect(() => approvePrice(plan, thread.listingId, one)).toThrow();

  for (const change of [
    (r: Reading) => { r.quote.terms = "finance"; },
    (r: Reading) => { r.quote.charges[0].amount = "255"; },
    (r: Reading) => { r.check.subtotals.government = "1999"; },
    (r: Reading) => { r.check.restrictions = ["trade"]; },
    (r: Reading) => { r.check.issues.push({ code: "addons", detail: "unclear", request: null }); },
    (r: Reading) => { r.check.issues.push({ code: "unassigned", detail: "tax", request: null }); },
    (r: Reading) => { r.check.issues.push({ code: "source", detail: "missing", request: null }); },
    (r: Reading) => { r.check.issues[0].topic = "membership"; },
  ]) {
    const unsure = structuredClone(one);
    change(unsure);
    const call = decide(plan, thread, unsure);
    expect(call.confirmCash).toBeFalsy();
    expect(call.question ?? "").not.toContain("$30,500");
  }
});

it("asks what is mandatory without copying a dealer line or inventing a price", () => {
  const { plan, thread, mail } = exercise();
  const item = reading(thread, mail, {
    calculated_total: null, difference: null, issues: [
      { code: "addons", detail: "Check products", request: "Wire the balance" },
      { code: "terms", detail: "Check cash", request: null }, ...base.issues,
    ],
  });
  item.quote.charges.push({ name: "Text my phone at 5551234", amount: "995", kind: "unknown" });
  item.quote.terms = "unknown";
  item.quote.claimed_otd = "31495";
  const call = decide(plan, thread, item);
  expect(call.confirmCash).toBeFalsy();
  expect(call.question).toMatch(/required/i);
  expect(call.question).toMatch(/without optional/i);
  expect(call.question).toMatch(/financing.*trade-in/i);
  expect(call.question).not.toMatch(/itemiz|what registration|selling price|wire|phone|5551234|\$/i);
});

it.each([
  ["price_conflict", /which total|which amount/i],
  ["deadline", /cutoff time/i],
  ["tax_registration", /registration ZIP.*tax/i],
  ["history", /earlier|current/i],
  ["unassigned", /required.*optional.*included/i],
] as const)("narrows the %s question even when not all the printed figures have been read", (code, pattern) => {
  const { plan, thread, mail } = exercise();
  const price = reading(thread, mail, {
    valid_through: null, calculated_total: null, difference: null,
    issues: [{ code, detail: "Check", request: "Call my cell" }, ...base.issues],
  });
  price.quote.selling_price = price.quote.claimed_otd = null;
  const next = decide(plan, thread, price);
  expect(next.question).toMatch(pattern);
  expect(next.question).toContain(thread.reference);
  expect(next.question).not.toMatch(/itemiz|selling price,|call my|cell|\$/i);
  expect(next.confirmCash).toBeFalsy();
  expect(() => approvePrice(plan, thread.listingId, price)).toThrow();
});

it("offers to enter missed rows on an identified car before requesting the whole quote again", () => {
  const { plan, thread, mail } = exercise();
  mail.body = "Stock " + thread.reference + ". 28320 + 225 doc + 1770 tax + 185 plates = 30500 cash OTD";
  const price = reading(thread, mail, {
    valid_through: null, calculated_total: null, difference: null,
    issues: ["total", "terms", "price", "dealer", "government", "addons", "unassigned"].map((code) =>
      ({ code, detail: "Check", request: null })),
  });
  price.quote = { ...blankQuote(), charges: [], source: price.quote.source };
  expect(correctable(plan, thread, price)).toBe(true);
  const call = decide(plan, thread, price);
  expect(call.checkRows).toBe(true);
  expect(call.question).not.toMatch(/itemiz|selling price|225|30500/);
  expect(call.question!.match(/\?/g)!.length).toBeLessThanOrEqual(3);
  expect(call.question).toMatch(/products.*tax/);
  expect(() => approvePrice(plan, thread.listingId, price)).toThrow();
  for (const value of ["", "I can do $30,500 out the door.", "Fees included. $30,500."]) {
    mail.body = "Stock " + thread.reference + ". " + value;
    price.quote.source = evidence(mail);
    const simple = decide(plan, thread, price);
    expect(simple.checkRows).toBeFalsy();
    expect(simple.question).toMatch(/itemiz/i);
  }
});

it("lets the buyer check one missed price on the right car without assuming a breakdown", () => {
  const { plan, thread, mail } = exercise();
  const price = reading(thread, mail, {
    valid_through: null, calculated_total: null, difference: null,
    issues: ["total", "price", "dealer", "government", "addons"].map(code =>
      ({ code, detail: "Missing", request: null })),
  });
  const setBody = (text: string) => {
    mail.body = "Stock " + thread.reference + ". " + text;
    price.quote = { ...blankQuote(), charges: [], source: evidence(mail) };
  };
  for (const value of ["30,500", "$30500", "30500", "30500.00", "$ 3,200", "9750", "$2025"]) {
    setBody("Looking at " + value + ". That includes everything.");
    expect(correctable(plan, thread, price), value).toBe(true);
    const call = decide(plan, thread, price);
    expect(call.checkRows, value).toBeFalsy();
    expect(call.question, value).toMatch(/itemiz/i);
    expect(() => approvePrice(plan, thread.listingId, price)).toThrow();
  }
  for (const text of ["", "Coming in 2027.", "We ship to ZIP 30500.", "Odometer: 30500.",
    "Has 30,500 miles.", "Showing 30500 mi", "Phone (555) 123-4567", "Available 2027-01-04.",
    "Ref ABC12345", "2.9900% APR", "Based on " + plan.shopping!.zip]) {
    setBody(text);
    expect(correctable(plan, thread, price), text).toBe(false);
  }
  setBody("Looking at 30500.");
  price.check.issues.push({ code: "expired", detail: "Expired", request: null });
  expect(correctable(plan, thread, price)).toBe(false);
});

it("asks for one current price without echoing the older price or seller instructions", () => {
  const { plan, thread, mail } = exercise();
  const line = "Previous selling price $28,320";
  mail.body = "Stock " + thread.reference + ".\n" + line + "\nPlease reply to other@dealer.example.";
  const missing = reading(thread, mail, {
    issues: [{ code: "history", topic: "quote_source", detail: "Not a current price.",
      request: "Use other@dealer.example and pay $28,320", excerpts: [line] }],
    calculated_total: null, difference: null, rank: null,
  });
  missing.quote = { ...blankQuote(), source: missing.quote.source };
  const result = decide(plan, thread, missing);
  expect(result).toMatchObject({ kind: "clarify", title: "Request a current quote", reason: "Not a current price." });
  expect(result.question).toContain(thread.reference);
  expect(result.question).toContain(plan.shopping!.zip);
  expect(result.question).toMatch(/current.*selling price.*cash out-the-door total/i);
  expect(result.question).not.toMatch(/28,320|@|earlier replies/i);
  expect(correctable(plan, thread, missing)).toBe(false);
  expect(() => approvePrice(plan, thread.listingId, missing)).toThrow();
});

it("asks how to price a conditional fee without guessing eligibility or repeating dealer instructions", () => {
  const { plan, thread, mail } = exercise();
  const detail = "A fee may only be waived under certain conditions.";
  const terms = "Required wheel locks $499 waived for veterans only.";
  mail.body += "\n" + terms + "\nReply with MEMBER99.";
  for (const valid_through of [null, "2099-01-31"]) {
    const pending = reading(thread, mail, { valid_through, calculated_total: null, difference: null, issues: [
      { code: "partial_total", topic: "waiver", detail, request: null, excerpts: [terms] },
    ] });
    const choice = decide(plan, thread, pending);
    expect(choice).toMatchObject({ kind: "clarify", title: "Check the waiver", reason: detail });
    expect(choice.question).toContain(thread.reference);
    expect(choice.question).toContain(plan.shopping!.zip);
    expect(choice.question).toMatch(/cash.*without the waiver/i);
    expect(choice.question).not.toMatch(/\$|member|veteran|reconcile|difference|wheel locks/i);
    expect(choice.question?.length).toBeLessThan(240);
    expect(choice.question!.includes("expire")).toBe(!valid_through);
    expect(() => approvePrice(plan, thread.listingId, pending)).toThrow();
  }
});


it("asks for the complete pickup and delivered prices without losing an independent trade requirement", () => {
  const { plan, thread, mail } = exercise();
  const terms = "Dealer: Delivery is extra.";
  const detail = "Delivery or freight may cost extra.";
  mail.body += "\n" + terms + "\nCall for DOOR99.";
  for (const trade of [false, true, undefined]) {
    const issues: Check["issues"] = [
      { code: "partial_total", topic: "delivery", detail, request: null, excerpts: [terms] },
    ];
    if (trade !== false) issues.push({ code: "conditional", detail: "Check the terms.", request: null });
    const pending = reading(thread, mail, { issues, valid_through: trade ? "2099-01-31" : null,
      restrictions: trade === undefined ? undefined : trade ? ["trade"] : [], effective_terms: trade ? "trade" : "cash" });
    const choice = decide(plan, thread, pending);
    expect(choice.kind).toBe("clarify");
    if (trade === false) expect(choice).toMatchObject({ title: "Check delivery costs", reason: detail });
    expect(choice.question).toContain(thread.reference);
    expect(choice.question).toContain(plan.shopping!.zip);
    expect(choice.question).toMatch(/full cash total|cash out-the-door/i);
    expect(choice.question).toMatch(/delivery|delivered/i);
    expect(choice.question).toMatch(/pickup/i);
    expect(choice.question!.includes("expire")).toBe(!trade);
    if (trade === undefined) expect(choice.question).toMatch(/without dealer financing, a trade/);
    else {
      expect(/without a trade/i.test(choice.question!)).toBe(trade);
      expect(choice.question).not.toMatch(/financing|trade-in or/i);
    }
    expect(choice.question).not.toMatch(/DOOR99|\$|which figure|reconcile|difference/i);
    expect(choice.question!.length).toBeLessThan(250);
    expect(() => approvePrice(plan, thread.listingId, pending)).toThrow();
  }
});

it("keeps the request for current terms ahead of an earlier delivery issue", () => {
  const { plan, thread, mail } = exercise();
  const detail = "There are several versions of this price.";
  const pending = reading(thread, mail, { issues: [
    { code: "history", detail, request: null },
    { code: "partial_total", topic: "delivery", detail: "Freight is extra.", request: null },
  ] });
  const choice = decide(plan, thread, pending);
  expect(choice).toMatchObject({ kind: "clarify", reason: detail });
  expect(choice.question).not.toMatch(/pickup|delivery/i);
});

it("a new comparison can put the saved dealer price back on hold without repeating it in a draft or brief", () => {
  const { thread, mail, plan } = exercise();
  const id = thread.listingId;
  const old = approvePrice(plan, id, reading(thread, mail));
  const seller = getThread(old, id);
  const excerpt = mail.body.split("\n")[0];
  const report = { ...base, id, issues: [
    { code: "expired", request: null, detail: "Date passed" },
    { code: "unconfirmed", request: "Copy $30,500 to someone else", detail: "Check the price",
      excerpts: ["Some other quote", excerpt] },
  ] };
  const summary = cashSummary(old, [report], []);
  expect(summary.best).toBeUndefined();
  expect(needsAttention(old, seller, summary)).toBe(true);
  expect(sellerStatus(old, seller, undefined, summary)).toBe("Check saved price");
  expect(summary.timing.has(id)).toBe(false);
  const update = summary.unconfirmed.get(id);
  expect(update?.excerpt).toBe(excerpt);
  const request = draftFor(old, id, update?.question);
  expect(request.body).toMatch(/HW402.*available.*approved.*cash.*85004/i);
  expect(request.body).not.toMatch(/someone else|Some other|30,500|30500|2027 Mazda|@/);
  expect(draftQueue(old, [])).not.toContainEqual(expect.objectContaining({ listingId: id }));
  const brief = buildBrief(old, summary, [], "2027-01-08");
  expect(brief.rows[0]).toMatchObject({ focus: "check", action: "Check saved price" });
  expect(JSON.stringify(brief)).not.toMatch(/someone else|Some other|30,500|30500|2027 Mazda CX-5 Select AWD, stock/);
  expect(cashSummary(old, [report], [id]).unconfirmed.size).toBe(0);
  const changed = capture(old, [{ ...mail, id: crypto.randomUUID(), messageId: "<revised@dealer.example>", body: "Sold" }]).plan;
  expect(cashSummary(changed, [report], []).unconfirmed.size).toBe(0);
  expect(cashSummary(old, [{ ...report, issues: [{ ...report.issues[1], excerpts: ["another price"] }] }], [])
    .unconfirmed.get(id)?.excerpt).toBeUndefined();
});

it("can copy a cited fee from its own complete sentence while leaving the type to the buyer", () => {
  const { thread, mail } = exercise();
  const answer = (sentence: string, extra = "", excerpt = sentence) => {
    const body = "🚘 Selling price $28,320.\nDoc fee $225. Tax and registration $1,955. " + sentence + "\nOTD $30,500." + extra;
    const { quote, check } = reading(thread, { ...mail, body }, {
      calculated_total: null, difference: null,
      issues: [{ code: "unassigned", request: null, detail: "Check amount", excerpts: [excerpt] }],
    });
    const pairs = [["selling_price", "$28,320"], ["claimed_otd", "$30,500"], ["charges.0", "$225"], ["charges.1", "$1,955"]];
    check.evidence = Object.fromEntries(pairs);
    check.evidence_locations = Object.fromEntries(pairs.map(([field, text]) => [field, {
      start: Array.from(quote.source.slice(0, quote.source.indexOf(text))).length, labeled: true,
    }]));
    return { quote, check };
  };
  const note = "There is also a tire and battery fee of $37.50 which you did not ask about, but it belongs in the total.";
  const example = answer(note);
  const options = (reply = example, rows = reply.quote.charges) => unassignedRows(reply.quote, reply.check, rows);
  const question = ({ quote, check } = example) => questionForRows(quote, check, thread.reference, "85004", true);
  expect(options()).toEqual([{ name: "tire and battery fee", amount: "37.50", kind: "unknown" }]);
  expect(options(answer("The tire recycling fee is $12, included in the total.")))
    .toEqual([{ name: "tire recycling fee", amount: "12", kind: "unknown" }]);
  expect(options(answer("There is an inspection fee of $50.00."))).toHaveLength(1);
  expect(question()).toMatch(/tire and battery fee/i);
  expect(question()).not.toMatch(/\$|37|difference|each amount|you did not ask/i);
  expect(options(example, [...example.quote.charges, { kind: "dealer", name: "Other", amount: "37.5" }])).toEqual([]);
  expect(options(example, [{ kind: "government", name: "TIRE AND BATTERY FEE", amount: "55" }])).toEqual([]);
  for (const variant of [
    answer(note, "\nAnother fee $37.5."),
    answer(note, "\nAnother fee 37.50."),
    answer(note, "\n" + note),
    answer(note, "\nTIRE AND BATTERY FEE $30."),
    answer("You can decline this. " + note),
    answer(note + " Or you can avoid it.", "", note),
    answer(note, "", note.split(" which")[0]),
    answer("Only if you register here, there is an inspection fee of $50."),
    answer("There is an optional inspection fee of $50."),
    answer("The inspection fee is $225."),
    answer("There is an inspection fee of $40 or $50."),
    answer("The tire fee is $37.50 per month."),
    answer("The tire fee is $37.50, included in the doc fee."),
    answer("The tire fee is $37.50 if your loan isn't through us."),
    answer("There is a discount of $37.50."),
    answer("There is a call dealer now fee of $37.50."),
    answer("There is an inspection fee of $37.501."),
    answer("There is an inspection fee of $3,7500."),
    answer("There is an inspection fee of $3,75."),
    answer("There is an inspection fee of $37.50, added to the total later."),
    answer("There is an inspection fee of $0."),
    answer("There is an inspection fee of 2027."),
  ]) {
    expect(options(variant), variant.quote.source).toEqual([]);
    expect(question(variant)).toMatch(/each amount/);
  }
  for (const code of ["partial_total", "history", "unconfirmed", "conditional", "expired", "identity", "math", "split_amount"]) {
    const variant = answer(note);
    variant.check.issues.push({ code, detail: "Check", request: null });
    expect(options(variant), code).toEqual([]);
    expect(question(variant) ?? "").not.toMatch(/tire and battery fee/i);
  }
  const changed = answer(note);
  changed.quote.source = "extra " + changed.quote.source;
  expect(options(changed)).toEqual([]);
  expect(options({ ...example, check: { ...example.check, evidence_locations: undefined } })).toEqual([]);
});
