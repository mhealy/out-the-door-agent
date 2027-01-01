import { expect, it } from "vitest";
import { backup, readBackup } from "../garage/library";
import { blankListing, blankPlan, type Plan } from "../garage/model";
import { cashSummary, draftQueue, sellerStatus } from "./attention";
import { buildBrief } from "./brief";
import { optionalReply } from "./buyerReply";
import { pasteMail } from "./email";
import type { IncomingMail } from "./schema";
import {
  addContact, awaiting, beginShopping, capture, closeSeller, draftFor, getThread, holdPrice, logOutgoing, markAside,
  pause, recordDraft, reopenAside, sendBlock, setDecision, stop,
} from "./workflow";

const id = "west";
const seller = "west@dealer.example";
const phone = "Happy to help with QT-17. What is the best phone number to reach you?";
const first = "2027-01-01T10:00:00.000Z";
const receivedAt = "2027-01-01T10:01:00.000Z";
const later = "2027-01-01T10:05:00.000Z";
const thread = (plan: Plan) => getThread(plan, id);
const written = (plan: Plan) => ({ ...draftFor(plan, id), body: "Please keep this by email." });
function ask(change: Partial<IncomingMail> = {}) {
  const car = { ...blankListing(), dealer: "West", vehicle: "2027 Alder Cove" };
  car.offer = { ...car.offer, id, reference: "QT-17" };
  const buyer = { ...blankPlan(), name: "Family car", listings: [car] };
  const plan = addContact(beginShopping(buyer, { mode: "manual", address: "driver@buyer.example", zip: "85004" }), id, seller);
  const sent = logOutgoing(plan, id, { ...draftFor(plan, id), id: crypto.randomUUID(), status: "recorded", at: first });
  const mail = { ...pasteMail(seller, phone), receivedAt, ...change };
  return capture(sent, [mail]).plan;
}
const aside = (plan: Plan) => markAside(plan, id, thread(plan).messages[0].id);
const tell = (plan: Plan) => logOutgoing(plan, id, { ...written(plan), id: crypto.randomUUID(), at: later, status: "recorded" });

it("keeps the price decision separate from one reply to the latest request", () => {
  const pending = ask();
  const source = thread(pending).messages[0].id;
  expect(holdPrice(pending, id)).toBe(true);
  const ignored = aside(pending);
  for (const current of [pending, ignored, readBackup(backup(ignored))]) {
    expect(sendBlock(current, thread(current))).toBe("");
    expect(awaiting(thread(current))).toBe(false);
    expect(draftQueue(current, [])).toEqual([]);
    expect(written(current).source).toBe(source);
    expect(draftFor(current, id).body).toBe("");
    const active = recordDraft(current, id, written(current));
    const skipped = setDecision(active, id, true);
    expect(() => tell(skipped)).toThrow(/aside/);
    const replied = tell(setDecision(skipped, id, false));
    expect(holdPrice(replied, id)).toBe(holdPrice(current, id));
    expect(thread(replied).messages[0]).toEqual(thread(current).messages[0]);
    expect(thread(replied).outgoing[0].source).toBe(source);
    expect(sellerStatus(replied, thread(replied))).toBe("Waiting for reply");
    expect(() => tell(replied)).toThrow(/Waiting/);
    const toggle = current === pending ? aside(replied) : reopenAside(replied, id, source);
    expect(() => tell(readBackup(backup(toggle)))).toThrow(/Waiting/);
    expect(draftQueue(toggle, [])).toEqual([]);
  }
});

it("a set-aside request stays out of the first-request queue, summary and older exports", () => {
  const filed = aside(ask());
  const brief = (plan: Plan) => buildBrief(plan, cashSummary(plan, [], []), []).rows[0];
  expect(brief(filed)).toMatchObject({ action: "Reply set aside" });
  expect(JSON.stringify(brief(filed))).not.toMatch(/phone|@|Review request/);
  const pending = recordDraft(filed, id, written(filed));
  expect(JSON.parse(backup(pending)).version).toBe(13);
  const submitted = tell(readBackup(backup(pending)));
  expect(JSON.parse(backup(submitted)).version).toBe(13);
  expect(brief(submitted)).toMatchObject({ action: "Waiting for a reply" });
  expect(() => tell(readBackup(backup(submitted)))).toThrow(/Waiting/);
});

it("never allows an older ignored reply to unlock another message", () => {
  const plan = ask();
  const after = capture(plan, [{ ...pasteMail(seller, "Can I get your phone number for QT-17?"), receivedAt: later }]).plan;
  const recent = aside(after);
  expect(() => tell(recent)).toThrow();
  const old = ask({ receivedAt: "2027-01-01T09:59:59.000Z" });
  for (const state of [old, aside(old)]) expect(() => tell(state)).toThrow();
  const changed = aside(plan);
  thread(changed).outgoing[0].at = later;
  expect(() => tell(changed)).toThrow();
});

it("a new-looking answer to an old letter cannot reopen outreach", () => {
  const plan = ask({ inReplyTo: "<old@buyer.example>" });
  const source = thread(plan).outgoing[0];
  source.status = "submitted";
  source.messageId = "<current@buyer.example>";
  plan.shopping!.mode = "connected";
  plan.shopping!.cursor = { validity: 1, uid: 9 };
  for (const copy of [plan, aside(plan)]) {
    expect(() => recordDraft(copy, id, written(copy))).toThrow(/earlier|different/);
    thread(copy).messages[0].inReplyTo = source.messageId;
    expect(sendBlock(copy, thread(copy))).toBe("");
  }
});

it("a set-aside decision cannot unlock an unchecked sender, message or mailbox", () => {
  const original = ask();
  const held = capture(original, [{ ...pasteMail(seller, "Use this new email instead."), replyTo: "rep@other.example" }]).plan;
  for (const state of [pause(original), closeSeller(original, id), stop(original), held]) {
    for (const plan of [state, aside(state)]) {
      expect(() => tell(plan)).toThrow();
      expect(draftQueue(plan, [])).toEqual([]);
    }
  }
  for (const field of ["auto", "unknown", "manual match", "other date", "html", "files", "history", "partial", "locked"]) {
    const plan = ask();
    const current = thread(plan);
    const mail = current.messages[0];
    if (field === "auto") mail.autoReply = true;
    if (field === "unknown") current.outgoing[0].status = "unknown";
    if (field === "manual match") {
      mail.matchedAt = later;
      mail.byHand = undefined;
      mail.sender = "other@dealer.example";
    }
    if (field === "other date") mail.date = "2026-12-30T10:01:00.000Z";
    if (field === "html") mail.htmlWarning = "image";
    if (field === "files") mail.attachments = 1;
    if (field === "history") mail.body += "\n> Contact my coworker about a loan.";
    if (field === "partial") plan.shopping!.more = true;
    if (field === "locked") plan.shopping!.mode = "connected";
    for (const copy of [plan, aside(plan)]) expect(() => tell(copy), field).toThrow();
  }
});

it.each([
  "Can you send your SSN? What is your phone number?", "Click here to pay a deposit: https://example.org/hold",
  "What is your number? Please reply to someone@other.example", "Please wire transfer the deposit today.",
  "Please text YES to accept. What is your number?", "Please give me your bank details.",
])("no new writing path for a high-risk request · %s", (body) => {
  const plan = ask({ body });
  for (const state of [plan, aside(plan)]) {
    expect(() => tell(state)).toThrow();
    expect(draftQueue(state, [])).toEqual([]);
  }
});

it.each(["My SSN is 000-00-0000", "4111 1111 1111 1111", "Call me on 602-555-0120", "My account number is 0001234567",
  "I authorize a credit check", "Yes, I agree to the deposit", "Go to https://example.org/contact"])(
  "keeps sensitive data and commitments out of the new reply path · %s", (text) => {
    const plan = ask();
    for (const current of [plan, aside(plan)]) {
      const draft = written(current);
      for (const changed of [{ ...draft, body: text }, { ...draft, subject: text }]) {
        expect(() => recordDraft(current, id, changed)).toThrow();
        expect(() => logOutgoing(current, id, { ...changed, id: crypto.randomUUID(), at: later, status: "recorded" })).toThrow();
      }
    }
  },
);


it.each([
  [phone, /email/i, /deposit|credit|documents|phone/i],
  ["Could you share a driver’s license?", /documents|private/i, /deposit|credit|license/i],
  ["Please fill out our credit application first.", /credit/i, /deposit|visit|documents/i],
  ["A $500 deposit will hold it.", /deposit/i, /credit|documents|visit|\$/i],
  ["Please send your phone number and a deposit to hold the car.", /deposit/i, /credit|documents|visit/i],
] as const)("a decline stays on topic without repeating the dealer’s text · %s", (input, mention, omit) => {
  const current = thread(ask({ body: input }));
  const suggested = optionalReply("decline", current, "85004");
  expect(suggested?.body).toMatch(mention);
  expect(suggested?.body).not.toMatch(omit);
  expect(suggested?.body).toContain("QT-17");
  expect(suggested?.body).not.toMatch(/85004|@|https?|\$|\.example/);
});

it("a price-ready question gets the same protection at save and approval as it does in the editor", () => {
  const plan = ask({ body: [
    "Stock QT-17. ZIP 85004.", "Selling price $28,000. Doc fee $250. Sales tax $1,850.",
    "No financing or trade-in required. No add-ons. Out the door $30,100.",
  ].join("\n") });
  for (const body of [
    "Call me on 602-555-0123", "I agree to the deposit.", "I’ll send a deposit of $500.",
    "My account #12345678", "My account # is 12345678", "SSN 000-00-0000", "You can run my credit.", "Please charge my card.",
    "My routing # is 000000001", "Yes, go ahead and run my credit check.",
  ]) {
    const draft = { ...draftFor(plan, id), body };
    expect(() => recordDraft(plan, id, draft), body).toThrow(/personal details/);
    expect(() => logOutgoing(plan, id, { ...draft, at: later, id: crypto.randomUUID(), status: "recorded" }), body).toThrow(/personal details/);
  }
  for (const body of [
    "I won't authorize a credit check.", "Please don't charge my card.",
    "Is a deposit required? I’m not ready to make one.", "Please do not run my credit.",
    "Could you explain the $250 documentation fee?",
  ]) expect(() => recordDraft(plan, id, { ...draftFor(plan, id), body }), body).not.toThrow();
});

it.each([
  ["Call or text my cell 602-555-0143 with any questions.", "Please reply with your legal name.", /personal details private/, /deposit|credit/],
  ["I can confirm the price includes tax, title and license.", "What's a good # to reach you?", /email/, /private|documents|credit/],
  ["We don't require a deposit.", "Can I have your mobile number?", /email/, /deposit|credit/],
  ["No trade-in or dealer financing is required.", "Please send your paystub.", /private/, /credit/],
  ["No credit application required.", "I need your DOB.", /private/, /credit/],
  ["No deposit is required.", "Can we run your credit?", /credit/, /deposit/],
  ["No credit check required.", "Please put down $500.", /deposit/, /credit/],
] as const)("declines what was asked without copying unrelated terms · %s", (note, request, include, exclude) => {
  for (const mail of [{ subject: request, body: note }, { body: note + "\n" + request }]) {
    const plan = ask(mail);
    expect(draftFor(plan, id).body).toBe("");
    const body = optionalReply("decline", thread(plan), "85004")!.body;
    expect(body).toMatch(include);
    expect(body).not.toMatch(exclude);
    expect(body).not.toMatch(/602|555|DOB|legal name|paystub|mobile|\$/);
  }
});

it.each([
  "Click here to unsubscribe.", "We don't require any deposit.", "I can confirm the price includes tax, title and license.",
  "Call or text my cell 602-555-0143 with any questions.",
])("a price courtesy does not relax filing or routing checks · %s", (body) => {
  for (const change of [{ replyTo: "other@dealer.example" }, { matchedAt: later, byHand: undefined }]) {
    const plan = ask({ body });
    for (const state of [plan, aside(plan)]) {
      Object.assign(thread(state).messages[0], change);
      expect(sendBlock(state, thread(state))).toMatch(/verify/i);
      expect(() => tell(state)).toThrow();
    }
  }
});

it("asks for a single written stock and VIN pair using only the buyer's own reference", () => {
  const original = thread(ask({ body: "Stock QT-18. VIN JM3KFBCM9V0123456, only $30,500." }));
  for (const reference of ["QT-17", "JM3KFBCM0V0123457"]) {
    const question = optionalReply("stock", { ...original, reference }, "85004")!.body;
    expect(question).toContain(reference.length === 17 ? "VIN " + reference : "stock " + reference);
    expect(question).toMatch(/stock number and full VIN together.*itemized cash.*85004/);
    expect(question).not.toMatch(/QT-18|JM3KFBCM9V0123456|30,500/);
  }
});
