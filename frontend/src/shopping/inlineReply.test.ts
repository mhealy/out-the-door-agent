import { expect, it } from "vitest";
import { backup, readBackup } from "../garage/library";
import { blankQuote } from "../garage/model";
import { mailReferences, retainPriceChecks } from "./priceHolds";
import { practicePurchase, simulate } from "./practice";
import { needsLayoutCheck, replyPosition, topReply, unverifiedHistory } from "./replyHistory";
import { correctable, decide, evidence, keepPrice, type Reading } from "./review";
import type { IncomingMail } from "./schema";
import { draftFor, getThread, holdPrice, latest, now, sendBlock } from "./workflow";

const quote = (text: string) => text.replace(/^/gm, "> ");
const intro = "Hi, see my answers below.";
const first = "Yes, still here.";
const last = "Email works for me.\nAlex";
const join = (...lines: string[]) => lines.filter(Boolean).join("\n\n");

function answer(above = intro) {
  const start = practicePurchase();
  const id = start.shopping!.threads[0].listingId;
  const plan = simulate(start, id, draftFor(start, id));
  const thread = getThread(plan, id);
  const buyer = plan.shopping!.address;
  const sent = thread.outgoing[0];
  const mail = latest(thread)!;
  const sheet = mail.body;
  const header = "On Tue, Dec 29, 2026 at 10:12 AM Driver <" + buyer + "> wrote:";
  const [greeting, car, terms, end] = sent.body.split("\n\n");
  const marked = [
    header, quote(greeting), quote(car), first, quote(terms.replace("add-ons, sales", "add-ons,\nsales")), sheet,
    quote(end), last,
  ].join("\n");
  mail.body = join(above, marked);
  const body = join(above, first, sheet, last);
  const reading: Reading = {
    id: mail.id, day: now().slice(0, 10), section: true, copiedRequest: sent.id, reference: thread.reference,
    quote: { ...blankQuote(), terms: "cash", addons: "none", selling_price: "28320", claimed_otd: "30500",
      charges: [{ kind: "dealer", name: "Doc", amount: "225" }, { kind: "government", name: "Tax and title", amount: "1955" }],
      source: join(mail.subject, body) },
    check: { id, status: "incomplete", effective_terms: "cash", valid_through: null, rank: null,
      calculated_total: "30500", difference: "0", delta_from_listing: null, budget_remaining: null,
      finance_price: null, restrictions: [], evidence: {}, issues: [{ code: "review", detail: "Check the text", request: null }],
      subtotals: { dealer: "225", government: "1955", addon: null, optional: null, credit: null } },
  };
  const full: Reading = { ...reading, copiedRequest: undefined, section: false, quote: { ...reading.quote, source: evidence(mail) } };
  return { id, plan, buyer, thread, mail, sent, sheet, header, car, terms, body, reading, full };
}

it.each([intro, ""])("uses all dealer words between marked lines only after a separate check · %s", (above) => {
  const { id, plan, buyer, thread, mail, sent, body, reading, full } = answer(above);
  expect(replyPosition(mail)).toBe("inline");
  expect(needsLayoutCheck(mail, thread)).toBe(true);
  expect(unverifiedHistory(mail, thread, buyer)).toBe(false);
  expect(topReply(mail, thread)).toMatchObject({ text: body, copiedRequest: sent.id });
  expect(evidence(mail, true, thread)).toBe(reading.quote.source);
  expect(decide(plan, thread, full)).toMatchObject({ kind: "hold", top: reading.quote.source, reason: expect.stringMatching(/between/i) });
  expect(correctable(plan, thread, full)).toBe(false);
  expect(() => keepPrice(plan, id, full)).toThrow();
  for (const copiedRequest of [undefined, crypto.randomUUID()]) {
    const fake = { ...reading, copiedRequest };
    expect(() => keepPrice(plan, id, fake)).toThrow();
  }
  const result = decide(plan, thread, reading);
  expect(result.kind).toBe("review");
  const kept = keepPrice(plan, id, reading, result.vehicleCheck);
  const exported = backup(kept);
  expect(JSON.parse(exported).version).toBe(13);
  const saved = readBackup(exported);
  expect(holdPrice(saved, id)).toBe(false);
  expect(saved.listings[0].offer.quote?.source).toBe(reading.quote.source);
  expect(latest(getThread(saved, id))).toMatchObject({ body: mail.body, copiedRequest: sent.id });
  for (const change of ["answer", "request", "approval", "sender", "owner", "missing", "id", "amount", "link", "subject"]) {
    const old = readBackup(exported);
    const use = getThread(old, id);
    const m = latest(use)!;
    if (change === "answer") m.body = m.body.replace(first, first + " Dealer financing required.");
    if (change === "amount") m.body = m.body.replace("30,500", "32,500");
    if (change === "request") use.outgoing[0].body += " Do not include tax.";
    if (change === "approval") use.outgoing[0].status = "refused";
    if (change === "sender") m.sender = old.shopping!.threads[1].recipient;
    if (change === "owner") m.body = m.body.replace(buyer, "someone@other.example");
    if (change === "missing") use.outgoing = [];
    if (change === "id") delete m.copiedRequest;
    if (change === "link") delete m.inReplyTo;
    if (change === "subject") m.subject += " Plus $500";
    expect(holdPrice(old, id), change).toBe(true);
    if (change === "sender") expect(() => backup(old)).toThrow();
    else expect(holdPrice(readBackup(backup(old)), id), change).toBe(true);
  }
});

it.each(["Dealer financing required.", "It sold this morning.", "QT-22 instead.", "Trade in required.",
  "If paying cash, add 750.", "Your new total is $31,000.", "Please stop emailing me."])(
  "does not discard an insertion or carry an old approval over it · %s", (clause) => {
    const { id, plan, thread, mail, buyer, reading, body, sheet } = answer();
    const original = mail.body;
    for (const line of [intro, first, sheet, last]) {
      mail.body = original.replace(line, line + "\n" + clause);
      expect(topReply(mail, thread)?.text).toBe(body.replace(line, line + "\n" + clause));
      expect(decide(plan, thread, reading).kind).toBe("hold");
      expect(() => keepPrice(plan, id, reading)).toThrow();
    }
    for (const prefix of ["> ", " >  ", ">> ", ">\t"]) {
      mail.body = original.replace("> Hello,", "> Hello,\n" + prefix + clause);
      expect(unverifiedHistory(mail, thread, buyer)).toBe(true);
      expect(decide(plan, thread, reading).kind).toBe("hold");
      expect(sendBlock(plan, thread)).toBeTruthy();
    }
  },
);

it("will not treat a changed or unverified conversation as a series of answers", () => {
  const { plan, thread, mail, buyer, full, header, car, sheet } = answer();
  const raw = mail.body;
  const foreign = plan.shopping!.threads[1].recipient;
  const changed: Partial<IncomingMail>[] = [
    { sender: foreign }, { replyTo: foreign }, { inReplyTo: "<older@shopping.example>" },
    { inReplyTo: undefined }, { messageId: undefined }, { byHand: true }, { attachments: 1 }, { autoReply: true },
    { matchedAt: now() }, { ambiguous: true }, { receivedAt: "2010-05-01T00:00:00.000Z" },
    { date: "2011-01-01T00:00:00.000Z" }, { subject: "Re: Another purchase" },
    { alternative: raw.replace(first, first + " Cash costs more.") },
    ...[
      raw.replace("85004.", "91234."), raw.replace("selling price", "selling price plus $400"),
      raw.replace("> " + car, car), raw.replace("> " + car, ""), raw.replace("Hello,", "Hello"),
      raw.replace("> sales", ">> sales"), raw.replace("> Hello,", "> Hello,\n> Hello,"),
      raw.replace(header, ""), raw.replace(header, header + "\n" + header),
      raw.replace(header, "On Tue, Driver wrote:"), raw.replace(buyer, "unknown@shopping.example"),
      raw.replace(sheet, "From: another@dealer.example\n" + sheet),
      raw + "\n-----Original Message-----\n" + quote(thread.outgoing[0].body),
    ].map((body) => ({ body })),
  ];
  for (const change of changed) {
    const altered = { ...mail, ...change };
    const current = { ...thread, messages: [altered] };
    expect(unverifiedHistory(altered, current, buyer), JSON.stringify(change)).toBe(true);
    expect(decide(plan, current, { ...full, quote: { ...full.quote, source: [altered.subject, altered.body].join("\n\n") } }).kind).toBe("hold");
    expect(sendBlock(plan, current)).toBeTruthy();
  }
});

const labels = [
  "Stock number:", "Selling price:", "Dealer fees:", "Required add-ons:", "Sales tax:", "Title and registration:",
  "Cash out-the-door total:", "Price good until:", "Dealer financing, trade-in or special eligibility required (yes or no):",
];
const values = [
  "HW402", "$28,320", "$225 doc fee", "None", "$1,770", "$185", "$30,500", "January 8, 2027", "No",
];

function form() {
  const item = answer();
  const [hi, car, , bye] = item.sent.body.split("\n\n");
  const prompt = car + " Please fill in the details here:";
  item.sent.body = join(hi, prompt, labels.join("\n"), bye);
  item.mail.body = [item.header, quote(hi), quote(prompt), first,
    ...labels.flatMap((label, i) => [quote(label), values[i]]), quote(bye), last].join("\n");
  return item;
}

it("shows only the actual blank headings and the dealer's words, with every field in order", () => {
  const { plan, mail, buyer, thread, sent, full } = form();
  const rows = labels.map((label, index) => label + "\n" + values[index]);
  const text = join(first, ...rows, last);
  expect(unverifiedHistory(mail, thread, buyer)).toBe(false);
  expect(topReply(mail, thread)).toMatchObject({ text, copiedRequest: sent.id });
  expect(text).not.toContain("85004");
  full.quote.source = evidence(mail);
  expect(decide(plan, thread, full)).toMatchObject({ kind: "hold", top: join(mail.subject, text) });
  for (const clause of ["Yes, financing required.", "No, unless you need our rebate.", "Plus $500 for cash."]) {
    const changed = { ...mail, body: mail.body.replace("\nNo\n", "\n" + clause + "\n") };
    expect(topReply(changed, thread)?.text).toContain(labels[8] + "\n" + clause);
  }
});

it.each([
  ["Selling price:", "Selling price: $28,320"],
  ["Selling price:", "Selling price after a trade:"],
  ["Dealer fees:", "Your minimum down payment:"],
  ["Sales tax:", "Title and registration:"],
  ["Stock number:", "Stock number: HW402"],
  ["Price good until:", "Price good until: January 8, 2027"],
])("a buyer-filled column is never a dealer answer · %s", (label, replacement) => {
  const { sent, mail, buyer, thread } = form();
  sent.body = sent.body.replace(label, replacement);
  mail.body = mail.body.replace(label, replacement);
  expect(unverifiedHistory(mail, thread, buyer)).toBe(true);
  expect(topReply(mail, thread)).toBeUndefined();
});

it("rejects missing rows, merged answers and copied headings that move away from their answers", () => {
  const { mail, thread, buyer } = form();
  for (const body of [
    mail.body.replace("$225 doc fee\n", ""),
    mail.body.replace("> Selling price:\n", "Selling price:\n"),
    mail.body.replace("> Dealer fees:", "> Dealer fees: $500 extra"),
    mail.body.replace("> Dealer fees:", "> Dealer\n$500 extra\n> fees:"),
    mail.body.replace("> Stock number:\nHW402", "> Stock number: HW402"),
    mail.body.replace("> Sales tax:", "> Sales tax:\n> Dealer fees:"),
    mail.body.replace("> Title and registration:", "> Dealer financing required\n> Title and registration:"),
  ]) expect(unverifiedHistory({ ...mail, body }, thread, buyer)).toBe(true);
});

it("restoring a delayed reply to the first request cannot ignore a newer message or parent", () => {
  const { mail, sent, buyer, thread } = answer();
  const attempt = { ...sent, id: crypto.randomUUID(), at: mail.receivedAt, source: crypto.randomUUID(),
    body: "Actually, is that the blue one?", messageId: "<later@shopping.example>" };
  thread.outgoing.unshift(attempt);
  expect(unverifiedHistory(mail, thread, buyer)).toBe(true);
  attempt.at = new Date(Date.parse(mail.receivedAt) + 1_000).toISOString();
  expect(unverifiedHistory(mail, thread, buyer)).toBe(false);
  sent.source = crypto.randomUUID();
  expect(unverifiedHistory(mail, thread, buyer)).toBe(true);
});

it("a dealer-written stock and VIN in a filled field still need explicit approval of that pair", () => {
  const { mail, thread, plan, reading, id } = form();
  const vin = "JM3KFBCM9V0123456";
  const source = mail.body;
  const read = (value: string) => {
    mail.body = source.replace("\nHW402\n", "\n" + value + "\n");
    const selection = { ...reading, quote: { ...reading.quote, source: evidence(mail, true, thread) } };
    return { selection, decision: decide(plan, thread, selection) };
  };
  const { selection, decision } = read("HW402. The VIN is " + vin);
  expect(decision).toMatchObject({ kind: "review", vehicleCheck: { kind: "pair", stock: "HW402", vin } });
  expect(() => keepPrice(plan, id, selection)).toThrow();
  const kept = keepPrice(plan, id, selection, decision.vehicleCheck);
  expect(holdPrice(readBackup(backup(kept)), id)).toBe(false);
  for (const value of ["HW401", "HW401, VIN " + vin, "LV761", "HW402, VIN " + vin + ". Stock HW401",
    "HW402, VIN " + vin.replace("9", "8"), "HW402, VIN " + vin + ". Different car."]) {
    const wrong = read(value);
    expect(wrong.decision.kind, value).toBe("hold");
    expect(() => keepPrice(plan, id, wrong.selection, decision.vehicleCheck)).toThrow();
  }
});

it("pauses another price for a labeled numeric answer without suggesting a different recipient", () => {
  const { plan, mail } = form();
  const other = plan.shopping!.threads[1];
  const car = plan.listings.find((row) => row.offer.id === other.listingId)!;
  other.reference = car.offer.reference = "1250";
  for (const value of ["Stock number:\n1250", "> Stock number:\n1250. That one has sold."]) {
    delete mail.priceChecks;
    mail.body = value;
    retainPriceChecks(plan);
    expect(mail.priceChecks).toContainEqual({ listingId: other.listingId, reviewed: false });
    expect(mailReferences(mail)).not.toContain("1250");
  }
  for (const value of ["1250", "Selling price:\n1250", "Stock number:\n$1250", "Stock number:\n1250.00",
    "Stock number:\n1250,000", "> Stock number:\n1250-A", "Stock number:\n1250/A", "Stock number:\nY1250"]) {
    delete mail.priceChecks;
    mail.body = value;
    retainPriceChecks(plan);
    expect(mail.priceChecks, value).toBeUndefined();
  }
});
