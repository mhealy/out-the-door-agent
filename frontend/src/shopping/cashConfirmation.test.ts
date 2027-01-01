import { expect, it } from "vitest";
import { backup, readBackup } from "../garage/library";
import { blankListing, blankPlan, blankQuote } from "../garage/model";
import { restoreSelection } from "../garage/privacy";
import { confirmationFor } from "./confirmation";
import { pasteMail } from "./email";
import { cashQuestion, printedQuestion, suggestedDraft } from "./requests";
import { holdPrice, shoppingSchema, type Thread } from "./schema";

const stock = "QT-17";
const zip = "85004";
const sender = "morgan@west.example";
const valid = "2027-01-08";
const denial = "No financing, trade or rebate required on QT-17.";
const answer = denial + " We used 85004. Good through January 8, 2027.";
const printed = "Yes, $30,500 is the cash out-the-door price for stock QT-17. All fees included.";

function exchange(text = answer, connected = false, total = false): Thread {
  const body = [
    "Stock QT-17. Registration ZIP 85004.", "Selling price $28,320", "Doc fee $225",
    "Sales tax $1,770", "Title and registration $185", (total ? "Grand total" : "Out the door") + " $30,500",
    "No required add-ons. " + (total ? "No financing or trade required." : "This is our cash price.") +
      " Valid through January 8, 2027.",
  ].join("\n");
  const sheet = pasteMail(sender, body);
  sheet.receivedAt = "2026-12-31T12:00:00.000Z";
  const thread: Thread = {
    listingId: "west", dealer: "West Mazda", recipient: sender, vehicle: "2027 Mazda CX-5", reference: stock,
    messages: [sheet], outgoing: [], closed: false,
  };
  const question = total ? printedQuestion("$30,500", stock, zip) : cashQuestion("$30,500", stock, zip, valid);
  const draft = suggestedDraft(thread, zip, question);
  thread.outgoing.push({ ...draft, at: "2026-12-31T12:10:00.000Z", id: crypto.randomUUID(),
    status: connected ? "submitted" : "recorded" });
  const reply = pasteMail(sender, text);
  reply.receivedAt = "2026-12-31T12:30:00.000Z";
  if (connected) {
    const sent = thread.outgoing[0];
    sent.messageId = "<request@buyer.example>";
    reply.date = "2026-12-31T12:23:19.000Z";
    reply.inReplyTo = sent.messageId;
    reply.byHand = undefined;
    reply.subject = "Re: " + draft.subject;
  }
  thread.messages.unshift(reply);
  return thread;
}

it.each([
  answer, denial, denial + " We used ZIP 85004.",
  answer.replace("January 8", "January 08"), answer.replace("January 8, 2027", "Jan 8, 2027"),
  answer.replace("January 8, 2027", "2027-01-08"),
  "Hi,\n\n" + answer + "\n\nThanks,\nMorgan\nWest Mazda",
  "Good morning! No dealer financing, trade-in or special eligibility required for stock QT-17. Thank you!",
  "QT-17: No financing, trade, or rebate required. ZIP 85004. Valid through January 8, 2027.",
])("proposes only a check of the earlier sheet for the exact eligibility question · %s", (body) => {
  for (const connected of [false, true]) {
    const thread = exchange(body, connected);
    expect(confirmationFor(thread, zip)).toEqual({ answer: body, request: thread.outgoing[0].id,
      sheet: thread.messages[1].id, amount: "30500", through: valid });
    expect(confirmationFor(exchange(body, connected, true), zip)).toBeUndefined();
  }
});

it.each([
  "No", "No thanks.", "It is a cash price.", "No financing or trade required on QT-17.",
  "No financing, trade or rebate required.", denial.replace("QT-17", "QT-170"),
  answer.replace("85004", "85040"), answer.replace("January 8", "January 9"),
  answer.replace("January 8", "January 18"), answer.replace("January 8", "Jan 9"),
  answer.replace("January 8, 2027", "2027-08-01"), answer.replace("January 8, 2027", "01/08/27"),
  answer.replace("January 8, 2027", "January 8, 2027 5 PM"), "QT-17: .",
  answer.replace("2027", "2028"), answer.replace("No", "Now"), answer.replace("No", "Is no"),
  answer.replace("No", "Yes"), answer.replace("on QT-17.", "on QT-17?"),
  denial + " ZIP 85004, terms apply.", denial + " Until next Friday.",
  "Only with our loan. " + answer, "No financing, trade or rebate required on QT-17 unless you pay cash.",
  answer + " See attached.", printed,
])("never fills missing cash terms from %s", (body) => {
  expect(confirmationFor(exchange(body), zip)).toBeUndefined();
});

it.each([
  printed + " Thanks!", "Hi there,\n" + printed + "\nKind regards,\nMorgan",
  "That’s correct. $30,500 out the door for cash on QT-17, everything included.",
  "Confirmed! $30500 cash OTD for QT-17. All taxes and fees included. Thank you.",
  "Yes. The cash out-the-door price for stock QT-17 is $30,500.00. All fees included.",
  "Good afternoon,\nQT-17: $30,500 cash OTD.\nThanks,\nMorgan\nWest Mazda",
  "$30,500 is the cash OTD price on stock QT-17, including all taxes and fees.",
])("keeps the entire friendly answer to a printed-total question · %s", (body) => {
  const thread = exchange(body, true, true);
  expect(confirmationFor(thread, zip)).toEqual({ answer: body, request: thread.outgoing[0].id,
    sheet: thread.messages[1].id, amount: "30500" });
});

it.each([
  " Only if you finance with us.", " Plus $80.", " Good through tomorrow.", " Also stock QT-18.",
  "\nWheel locks 495", "\nLoan Required", "\nThanks,\nTax Extra", "\nThanks,\nSold",
  "\nThanks,\nDealer Fee\nWest Mazda", "\nThanks,\nCondition", "\nAll fees included except title.",
  " Thanks! No longer valid.", "\nDeposit Required\nThanks", " Call me", "\nSincerely,\nTrade Only",
  "\nThanks,\nMorgan\nPlease send your SSN.", "\nThank you,\nMorgan\nWest Mazda\n*if approved",
  "\nThanks,\nMorgan\nWest Mazda\n$400", "\n\n> Our offer was withdrawn.",
])("an extra condition or price line cannot masquerade as a sign-off · %s", (extra) => {
  for (const total of [true, false]) {
    const body = (total ? printed : answer) + extra;
    expect(confirmationFor(exchange(body, false, total), zip)).toBeUndefined();
  }
});

it.each(["Sold", "Dealer Fee", "Tax Extra", "Trade Only", "Membership Required", "Pending", "Withdrawn", "Loan", "Deposit Due"])(
  "does not discard an apparent condition even for a known contact · %s", (line) => {
    for (const total of [true, false]) {
      const reply = (total ? printed : answer) + "\nThanks,\n" + line;
      const thread = exchange(reply, false, total);
      thread.dealer = line;
      expect(confirmationFor(thread, zip)).toBeUndefined();
      thread.dealer = "West Mazda";
      thread.recipient = line.toLowerCase().replace(" ", ".") + "@west.example";
      for (const message of thread.messages) message.sender = thread.recipient;
      expect(confirmationFor(thread, zip)).toBeUndefined();
    }
  },
);

it.each(["January 0, 2027", "February 31, 2027", "December 99, 9999", "July 01, 0000"])(
  "an invalid date in the recorded question safely fails the link · %s", (date) => {
    const thread = exchange(denial);
    thread.outgoing[0].body = thread.outgoing[0].body.replace("January 8, 2027", date);
    expect(confirmationFor(thread, zip)).toBeUndefined();
  },
);

it("rejects edited, redirected, uncertain or interrupted requests even when the dealer restates the terms", () => {
  const bad: ((t: Thread) => void)[] = [
    t => { t.messages[1].sender = "new@west.example"; },
    t => { t.messages[0].replyTo = "new@west.example"; },
    t => { t.messages[0].subject = "Re: A different price"; },
    t => { t.messages[0].inReplyTo = "<different@buyer.example>"; },
    t => { t.messages[0].date = "2026-12-31T12:09:59.999Z"; },
    t => { t.messages[1].receivedAt = "2026-12-31T12:10:00.001Z"; },
    t => { t.messages[0].autoReply = true; },
    t => { t.messages[1].autoReply = true; },
    t => { t.messages[0].attachments = 1; },
    t => { t.messages[1].attachments = 1; },
    t => { t.messages[1].alternative = "You need to trade in a car."; },
    t => { t.messages[0].matchedAt = t.messages[0].receivedAt; },
    t => { t.messages[1].decision = "ignored"; },
    t => { t.outgoing[0].body += "\nCan I use my trade?"; },
    t => { t.outgoing[0].status = "unknown"; },
    t => { t.outgoing[0].subject = "A different deal"; },
    t => { t.outgoing[0].body = t.outgoing[0].body.replace("January 8", "January 9"); },
    t => { t.outgoing[0].source = null; },
    t => { t.messages.push(pasteMail(sender, "Another pending update")); },
    t => { t.messages.splice(1, 0, { ...pasteMail(sender, "Correction."), decision: "ignored" }); },
    t => { t.outgoing.push({ ...t.outgoing[0], id: crypto.randomUUID(), at: "2026-12-31T12:09:00.000Z" }); },
    t => { t.outgoing.push({ ...t.outgoing[0], id: crypto.randomUUID(), at: "2026-12-31T12:29:00.000Z" }); },
  ];
  for (const [i, change] of bad.entries()) {
    const thread = exchange(answer, true);
    change(thread);
    expect(confirmationFor(thread, zip), "case " + i).toBeUndefined();
  }
});

function savedExchange(connected: boolean) {
  const thread = exchange(answer, connected);
  const [reply, sheet] = thread.messages;
  reply.decision = sheet.decision = "applied";
  reply.confirmationOf = sheet.id;
  const car = { ...blankListing(), dealer: thread.dealer, vehicle: thread.vehicle };
  car.offer = { ...car.offer, id: thread.listingId, reference: stock,
    quote: { ...blankQuote(), source: sheet.body, reviewed: true, claimed_otd: "30500", selling_price: "28320",
      charges: [
        { kind: "dealer", name: "Doc fee", amount: "225" }, { kind: "government", name: "Sales tax", amount: "1770" },
        { kind: "government", name: "Title and registration", amount: "185" },
      ], terms: "cash", addons: "none", expires_on: valid } };
  const shopping = shoppingSchema.parse({ mode: connected ? "connected" : "manual", address: "buyer@inbox.example",
    zip, phase: "active", threads: [thread], held: [], ...(connected && { cursor: { validity: 9, uid: 2 } }) });
  return readBackup(backup({ ...blankPlan(), name: "New car", shopping, listings: [car] }));
}

it.each([false, true])("revalidates the approval after restoration · connected %s", (connected) => {
  const restored = savedExchange(connected);
  expect(holdPrice(restored, "west")).toBe(false);
  expect(JSON.parse(backup(restored)).version).toBe(13);
  if (connected) {
    expect(restored.shopping?.mode).toBe("copy");
    const incomplete = structuredClone(restored);
    delete incomplete.shopping!.cursor;
    expect(holdPrice(incomplete, "west")).toBe(true);
  }
  const without = restoreSelection(restored, { omitMail: true, omitBudget: false, text: new Map(), excluded: [] });
  expect(holdPrice(readBackup(backup(without)), "west")).toBe(true);
  for (const field of ["date", "cash", "price", "sheet", "extra", "question", "missing", "zip", "sent"]) {
    const plan = structuredClone(restored);
    const thread = plan.shopping!.threads[0];
    const quote = plan.listings[0].offer.quote!;
    if (field === "date") quote.expires_on = "2027-01-09";
    if (field === "cash") quote.terms = "finance";
    if (field === "price") quote.claimed_otd = "30499.99";
    if (field === "sheet") thread.messages[1].body += "\nLoan required.";
    if (field === "question") thread.outgoing[0].body = "What time are you open?";
    if (field === "extra") thread.messages[0].body += "\nAdd wheel locks 495";
    if (field === "missing") thread.outgoing = [];
    if (field === "sent") thread.outgoing[0].status = "refused";
    if (field === "zip") plan.shopping!.zip = "85005";
    expect(holdPrice(readBackup(backup(plan)), "west"), field).toBe(true);
  }
});
