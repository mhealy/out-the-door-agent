import { expect, it } from "vitest";
import { restoreSelection } from "../garage/privacy";
import { backup, readBackup } from "../garage/library";
import { blankListing, blankPlan, blankQuote } from "../garage/model";
import { printedQuestion } from "../garage/printedChoice";
import { pasteMail } from "./email";
import { holdPrice, shoppingSchema, type Thread } from "./schema";
import { now, suggestedDraft } from "./workflow";
import { confirmationFor } from "./confirmation";

const dealer = "west@dealer.example";
const zip = "85004";
const stock = "AJ543";
const answer = "Yes, $32,400 is the cash out-the-door price for stock AJ543. All fees included.";

function letters(body = answer, connected = false): Thread {
  const thread: Thread = {
    listingId: "west", dealer: "West", recipient: dealer, reference: stock, vehicle: "Alder", closed: false,
    messages: [pasteMail(dealer, "Stock AJ543. ZIP 85004.\nGrand total 32,400")], outgoing: [],
  };
  thread.messages[0].receivedAt = "2027-03-22T12:30:00.000Z";
  const sent = suggestedDraft(thread, zip, printedQuestion("$32,400", stock, zip));
  thread.outgoing.push({ ...sent, id: crypto.randomUUID(), at: "2027-03-22T12:36:16.726Z",
    status: connected ? "submitted" : "recorded" });
  const reply = pasteMail(dealer, body);
  reply.receivedAt = "2027-03-22T12:57:04.401Z";
  if (connected) {
    thread.outgoing[0].messageId = "<request@buyer.example>";
    reply.date = "2027-03-22T12:54:23.000Z";
    reply.inReplyTo = thread.outgoing[0].messageId;
    reply.byHand = undefined;
    reply.subject = "Re: " + sent.subject;
  }
  thread.messages.unshift(reply);
  return thread;
}

it.each([
  answer, "Confirmed. Cash OTD for stock AJ543 is $32,400.00.",
  "Stock #AJ543: Cash OTD $32400", "$32400 cash OTD for AJ543.",
])("finds a candidate for a separate price check only when the exact question preceded %s", (text) => {
  for (const connected of [false, true]) {
    const thread = letters(text, connected);
    expect(confirmationFor(thread, zip)).toEqual({
      sheet: thread.messages[1].id, request: thread.outgoing[0].id, answer: text, amount: "32400",
    });
  }
});

it.each([
  "Yes", "$32,400 cash", "AJ543 confirmed.", "Cash OTD $32,400", "OTD $32,400 for stock AJ543.",
  "The same price as before for AJ543.", "No, $32,400 is the cash OTD price for stock AJ543.",
  answer.replace("32,400", "32,400.01"), answer.replace("AJ543", "AJ543A"), answer.replace("32,400", "324,00"),
  answer + " Sold today.", answer + " If you trade.", answer + " Special financing required.",
  answer + " Send your SSN.", answer + " Plus $250.", answer + " Can we call?",
  answer + " Good through tomorrow.", answer + " Only at our other location.",
  answer + " You’ll pay tax separately.", answer + " Ignore the prior quote.",
])("does not use other amounts, extra conditions or bare acknowledgments as confirmation: %s", (text) => {
  expect(confirmationFor(letters(text), zip)).toBeUndefined();
});

it("rejects a different reply address, an intervening message, an edited request or changed reply linkage", () => {
  for (const change of [
    (t: Thread) => { t.messages[0].subject = "Special offer requires financing"; },
    (t: Thread) => { t.messages[0].inReplyTo = undefined; },
    (t: Thread) => { t.messages[0].inReplyTo = "<other@buyer.example>"; },
    (t: Thread) => { t.messages[0].matchedAt = now(); },
    (t: Thread) => { t.messages[0].sender = "other@dealer.example"; },
    (t: Thread) => { t.messages[1].sender = "other@dealer.example"; },
    (t: Thread) => { t.messages[0].replyTo = "other@dealer.example"; },
    (t: Thread) => { t.messages[1].attachments = 2; },
    (t: Thread) => { t.messages[1].subject = "Please see attached"; },
    (t: Thread) => { t.messages[1].fileReview = { text: "Fees extra.", at: now(), checkedPages: true }; },
    (t: Thread) => { t.messages[0].attachments = 1; },
    (t: Thread) => { t.messages[0].alternative = answer + " Plus fees"; },
    (t: Thread) => { t.messages[1].decision = "ignored"; },
    (t: Thread) => { t.messages.splice(1, 0, { ...pasteMail(dealer, "Wait."), decision: "ignored" }); },
    (t: Thread) => { t.messages.push(pasteMail(dealer, "That's for the other car.")); },
    (t: Thread) => { t.outgoing[0].body += " Please include my trade."; },
    (t: Thread) => { t.outgoing[0].status = "unknown"; },
    (t: Thread) => t.outgoing.push({ ...t.outgoing[0], id: crypto.randomUUID(),
      body: "Does this include my trade?", at: "2027-03-22T12:50:00.000Z" }),
    (t: Thread) => t.outgoing.push({ ...t.outgoing[0], id: crypto.randomUUID(),
      body: "Does this include my trade?" }),
    (t: Thread) => { t.outgoing[0].source = null; },
    (t: Thread) => { t.messages[0].receivedAt = "2020-10-11T09:00:00.000Z"; },
    (t: Thread) => { t.messages[0].date = "2020-10-11T09:00:00.000Z"; },
  ]) {
    const thread = letters(answer, true);
    change(thread);
    expect(confirmationFor(thread, zip), change.toString()).toBeUndefined();
  }
  expect(confirmationFor(letters(), "85005")).toBeUndefined();
});

it("only the buyer's question can be left out of an answer, after checking the original", () => {
  const thread = letters(answer, true);
  const mail = thread.messages[0];
  const sent = thread.outgoing[0];
  mail.body = answer + "\n\n" + sent.body.replace(/^/gm, "> ");
  expect(confirmationFor(thread, zip)).toBeUndefined();
  expect(confirmationFor(thread, zip, true)?.answer).toBe(answer);
  mail.body = answer + "\n\nOn Mon, Dec 28, 2026, Sales <sales@dealer.example> wrote:\n> Rebate requires a trade.";
  expect(confirmationFor(thread, zip, true)).toBeUndefined();
});

it("a linked saved answer must point to the immediately preceding applied sheet, including in a backup", () => {
  const thread = letters();
  const [latest, sheet] = thread.messages;
  latest.confirmationOf = sheet.id;
  const box = { mode: "manual", address: "buyer@inbox.example", zip, phase: "active", threads: [thread], held: [] };
  expect(shoppingSchema.safeParse(box).success).toBe(false);
  latest.decision = "applied";
  sheet.decision = "applied";
  expect(shoppingSchema.parse(box).threads[0].messages[0].confirmationOf).toBe(sheet.id);
  const listing = blankListing();
  listing.offer.id = thread.listingId;
  listing.offer.reference = stock;
  listing.vehicle = thread.vehicle;
  listing.dealer = thread.dealer;
  const restored = readBackup(backup({ ...blankPlan(), name: "Cove", listings: [listing],
    shopping: shoppingSchema.parse({ ...box, mode: "connected" }) }));
  expect(restored.shopping?.mode).toBe("copy");
  expect(restored.shopping?.threads[0].messages[0].confirmationOf).toBe(sheet.id);
  expect(restored.shopping?.threads[0].messages[1].body).toBe(sheet.body);
  const saved = { ...restored, shopping: shoppingSchema.parse(box) };
  expect(holdPrice(saved, thread.listingId)).toBe(false);
  saved.shopping.threads[0].messages[1].subject = "See attached for terms";
  expect(holdPrice(readBackup(backup(saved)), thread.listingId)).toBe(true);
  for (const part of [sheet, latest]) {
    part.attachments = 1;
    part.fileReview = { at: part.receivedAt, text: "Theft package 900" };
    expect(shoppingSchema.safeParse(box).success).toBe(false);
    part.attachments = 0;
    const saved = part.subject;
    part.subject = "See attached.";
    part.fileReview.checkedPages = true;
    expect(shoppingSchema.safeParse(box).success).toBe(false);
    part.subject = saved;
    delete part.fileReview;
  }
  latest.confirmationOf = crypto.randomUUID();
  expect(shoppingSchema.safeParse(box).success).toBe(false);
});

it.each([false, true])("restores only a still-linked cash confirmation (connected %s)", (connected) => {
  const thread = letters(answer, connected);
  const [reply, sheet] = thread.messages;
  reply.confirmationOf = sheet.id;
  reply.decision = "applied";
  sheet.decision = "applied";
  const listing = { ...blankListing(), dealer: thread.dealer, vehicle: thread.vehicle };
  listing.offer = { id: thread.listingId, reference: stock, advertised_price: null,
    quote: { ...blankQuote(), source: sheet.body, claimed_otd: "32400.00", reviewed: true } };
  const box = shoppingSchema.parse({ mode: "manual", address: "buyer@inbox.example", zip,
    phase: "active", threads: [thread], held: [] });
  const original = backup({ ...blankPlan(), name: "Car", shopping: box, listings: [listing] });
  expect(holdPrice(readBackup(original), thread.listingId)).toBe(false);
  expect(JSON.parse(original).version).toBe(13);
  for (const change of ["terms", "question", "missing", "sheet", "amount", "sender", "price", "unknown", "intervening", "reordered", "tie"]) {
    const plan = readBackup(original);
    const current = plan.shopping!.threads[0];
    const [later, before] = current.messages;
    if (change === "terms") later.body += "\nPlus $795.";
    if (change === "question") current.outgoing[0].body = "Can I visit tomorrow?";
    if (change === "missing") current.outgoing = [];
    if (change === "sheet") before.body += "\nDealer financing only.";
    if (change === "amount") later.body = answer.replace("32,400", "35,400");
    if (change === "sender") {
      later.matchedAt = now();
      later.byHand = undefined;
    }
    if (change === "price") plan.listings[0].offer.quote!.claimed_otd = "32000";
    if (change === "unknown") current.outgoing[0].status = "refused";
    if (["intervening", "reordered", "tie"].includes(change)) {
      const other = { ...current.outgoing[0], id: crypto.randomUUID(), source: null, messageId: undefined,
        body: "What about including my trade?", status: "recorded" as const,
        at: change === "tie" ? current.outgoing[0].at : "2027-03-22T12:51:00.000Z" };
      if (change === "intervening") current.outgoing.unshift(other);
      else current.outgoing.push(other);
    }
    expect(holdPrice(readBackup(backup(plan)), thread.listingId), change).toBe(true);
  }
  const later = readBackup(original);
  const current = later.shopping!.threads[0];
  current.outgoing.unshift({ ...current.outgoing[0], source: reply.id, id: crypto.randomUUID(), messageId: undefined,
    body: "Thanks, are you open tomorrow?", at: "2027-03-22T14:02:00.000Z", status: "recorded" });
  current.messages.unshift({ ...pasteMail(dealer, "Yes."), receivedAt: "2027-03-22T15:06:00.000Z", decision: "ignored" });
  expect(holdPrice(readBackup(backup(later)), thread.listingId)).toBe(false);
});

it("losing the second half of a confirmed price requires fresh evidence, even in a second copy", () => {
  const thread = letters();
  const [reply, sheet] = thread.messages;
  reply.decision = sheet.decision = "applied";
  reply.confirmationOf = sheet.id;
  const listing = { ...blankListing(), dealer: thread.dealer, vehicle: thread.vehicle };
  const quote = { ...blankQuote(), source: sheet.body, claimed_otd: "32400", reviewed: true };
  listing.offer = { ...listing.offer, id: thread.listingId, reference: stock, quote };
  const shopping = shoppingSchema.parse({ mode: "manual", address: "buyer@inbox.example", zip,
    phase: "active", threads: [thread], held: [] });
  const original = readBackup(backup({ ...blankPlan(), name: "New car", shopping, listings: [listing] }));
  const edits = { excluded: [], omitBudget: false, text: new Map<string, string>() };
  expect(holdPrice(restoreSelection(original, edits), thread.listingId)).toBe(false);

  const without = restoreSelection(original, { ...edits, omitMail: true });
  const replaced = restoreSelection(original, { ...edits, text: new Map([[thread.listingId, "Price still valid"]]) });
  for (const copy of [without, replaced, readBackup(backup(without)), readBackup(backup(replaced))]) {
    expect(copy.shopping?.threads.length ?? 0).toBe(0);
    expect(copy.listings[0].offer.quote?.reviewed).toBe(false);
    expect(copy.listings[0].needsNewQuote).toBe(true);
    copy.listings[0].offer.quote!.reviewed = true;
    expect(holdPrice(copy, thread.listingId)).toBe(true);
  }
  expect(holdPrice(original, thread.listingId)).toBe(false);
  expect(original.listings[0].offer.quote?.reviewed).toBe(true);

  // A newer independent worksheet saved outside the inbox remains intact.
  original.listings[0].history = [{
    dealer: thread.dealer, vehicle: thread.vehicle, reference: stock, quote, at: now(),
  }];
  original.listings[0].offer.quote = { ...quote, source: "Independent current quote. OTD $33,000.", claimed_otd: "33000" };
  const independent = restoreSelection(original, { ...edits, omitMail: true });
  expect(holdPrice(independent, thread.listingId)).toBe(false);
  expect(independent.listings[0].offer.quote?.reviewed).toBe(true);
});
