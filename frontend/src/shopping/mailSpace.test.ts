import { expect, it } from "vitest";
import { blankListing, blankPlan, blankQuote, planSchema } from "../garage/model";
import { backup, readBackup } from "../garage/library";
import { restoreSelection } from "../garage/privacy";
import { canCorrectEmail, correctEmail } from "./addresses";
import { addContact, beginShopping, capture, dismissHeld, draftFor, getThread, holdPrice, logOutgoing, reopenHeld } from "./workflow";
import { clearAside } from "./mailSpace";
import type { IncomingMail } from "./schema";

const west = "sales@west.example";
const sender = "news@weather.example";
const stock = "KB819";
function start(mode: "manual" | "connected" = "manual") {
  const listing = (id: string, reference: string) => ({
    ...blankListing(), vehicle: "Alder", dealer: id,
    offer: { id, reference, advertised_price: "31999",
      quote: { ...blankQuote(), source: "Original offer", claimed_otd: "31000", reviewed: true } },
  });
  const plan = { ...blankPlan(), name: "Summer", listings: [listing("west", stock), listing("east", "EZ17")] };
  const open = beginShopping(plan, { mode, address: "buyer@inbox.example", zip: "77002" });
  return addContact(addContact(open, "west", west), "east", "sales@east.example");
}
function newsletter(patch: Partial<IncomingMail> = {}): IncomingMail {
  return { id: crypto.randomUUID(), subject: "February forecast", body: "Four mild days.", sender,
    messageId: "<" + crypto.randomUUID() + "@weather.example>", attachments: 0, decision: "pending",
    receivedAt: new Date().toISOString(), ...patch };
}

it("clears only the selected unrelated copies and keeps evidence, uncertainty, contact stops and unreviewed mail", () => {
  const news = newsletter();
  const pending = newsletter();
  const plan = start("connected");
  plan.shopping!.cursor = { validity: 1, uid: 5 };
  const submitted = logOutgoing(plan, "east", { ...draftFor(plan, "east"), id: crypto.randomUUID(),
    messageId: "<out@inbox.example>", status: "submitting", at: new Date().toISOString() });
  const full = capture(submitted, [
    newsletter({ sender: west, subject: "Revised quote", body: "Do not email us again. OTD is now $32,500." }),
    news, pending, newsletter({ body: "Stock KB819 is sold." }),
  ]).plan;
  const held = dismissHeld(full, news.id);
  expect(() => clearAside(held, [news.id, pending.id])).toThrow(/review/i);
  expect(() => clearAside(reopenHeld(held, news.id), [news.id])).toThrow(/review/i);
  const next = clearAside(held, [news.id]);
  expect(next.shopping!.held.map((item) => item.message.id)).toEqual(full.shopping!.held.slice(1).map((item) => item.message.id));
  expect(next.shopping!.threads).toEqual(held.shopping!.threads);
  expect(getThread(next, "west")).toMatchObject({ closed: true, optedOut: true, messages: [{ decision: "pending" }] });
  expect(getThread(next, "east").outgoing[0].status).toBe("submitting");
  expect(holdPrice(next, "west")).toBe(true);
  expect(held.shopping!.held).toHaveLength(3);
  expect(() => clearAside(next, [news.id])).toThrow(/review/i);
});

it.each([
  { body: "I am writing about KB819." }, { body: "Stock QP17 is available." },
  { body: "Your out-the-door quote follows." }, { subject: "Cash quote", body: "Please see below." },
  { subject: "OTD" }, { body: "$40,000" }, { body: "Do not contact us until next week." },
  { alternative: "Please stop emailing me." }, { replyTo: west }, { inReplyTo: "<last@inbox.example>" },
  { body: "See attached." }, { subject: "PFA." }, { alternative: "The breakdown is in the PDF." },
  { body: "" }, { htmlWarning: "image" as const }, { attachments: 1 }, { ambiguous: true as const },
  { sender: west, replyTo: sender }, { sender: "buyer@inbox.example" },
])("keeps held or potentially relevant mail intact after dismissal %#", (patch) => {
  const message = newsletter(patch);
  const other = newsletter();
  const saved = dismissHeld(dismissHeld(capture(start(), [message, other]).plan, message.id), other.id);
  expect(() => clearAside(saved, [message.id, other.id])).toThrow(/review/i);
  expect(clearAside(saved, [other.id]).shopping!.held.map((item) => item.message.id)).toEqual([message.id]);
});

it("recognizes an exact reimport without an address change, a disclosure or a silent Message-ID collision", async () => {
  const news = newsletter();
  const plan = clearAside(dismissHeld(capture(start(), [news]).plan, news.id), [news.id]);
  const file = backup(plan);
  expect(JSON.parse(file).version).toBe(12);
  for (const text of [news.sender, news.subject, news.messageId!, news.body]) expect(file).not.toContain(text);
  const again = readBackup(file);
  expect(again.shopping?.cleared).toEqual(plan.shopping!.cleared);
  expect(canCorrectEmail(again)).toBe(false);
  await expect(correctEmail(again, sender, "east")).rejects.toThrow(/held mail/);
  const other = { ...news, id: crypto.randomUUID() };
  expect(capture(again, [other])).toMatchObject({ added: 0, duplicates: 1, held: 0 });
  for (const change of [{ body: "Now $31,000." }, { sender: west }, { attachments: 1 }, { ambiguous: true as const },
    { subject: "New" }, { alternative: "New" }, { date: "2026-01-01T12:00:00.000Z" }]) {
    const batch = capture(again, [{ ...other, ...change }]);
    expect(batch).toMatchObject({ added: 0, duplicates: 0, held: 1 });
    expect(batch.plan.shopping!.held[0].dismissed).toBeFalsy();
  }
  const resubmitted = capture(again, [{ ...other, sender: west }]).plan;
  expect(resubmitted.shopping!.held[0].reason).toBe("conflict");
  expect(holdPrice(resubmitted, "west")).toBe(true);
  const clean = restoreSelection(again, { excluded: [], omitBudget: false, omitMail: true, text: new Map() });
  expect(clean.shopping).toBeUndefined();
  expect(backup(clean)).not.toContain(plan.shopping!.cleared!.salt);
});

it("refuses to suppress another delivery with the same text and no Message-ID", () => {
  const letter = newsletter({ messageId: undefined, position: { validity: 1, uid: 2 } });
  const plan = clearAside(dismissHeld(capture(start(), [letter]).plan, letter.id), [letter.id]);
  const copy = { ...letter, id: crypto.randomUUID() };
  expect(capture(plan, [copy]).duplicates).toBe(1);
  for (const position of [{ validity: 1, uid: 3 }, { validity: 2, uid: 2 }]) {
    expect(capture(plan, [{ ...copy, position }]).held).toBe(1);
  }
});

it("recovers the body budget without dropping an unknown reply or an identity record", () => {
  const news = Array.from({ length: 53 }, () => newsletter({ body: "a".repeat(19_000), alternative: "b".repeat(19_000) }));
  const plan = capture(start(), news.slice(0, 52)).plan;
  expect(() => capture(plan, [news[52]])).toThrow("2 million");
  const saved = dismissHeld(plan, news[0].id);
  const next = clearAside(saved, [news[0].id]);
  expect(capture(next, [news[52]])).toMatchObject({ duplicates: 0, held: 1 });
  const receipts = next.shopping!.cleared!;
  const full = planSchema.parse({ ...next, shopping: { ...next.shopping, cleared: { ...receipts,
    records: Array.from({ length: 500 }, (_, i) => ({ ...receipts.records[0], content: i.toString(16).padStart(64, "0") })) } } });
  expect(() => clearAside(dismissHeld(full, news[1].id), [news[1].id])).toThrow("500");
  expect(full.shopping!.cleared!.records).toHaveLength(500);
});

it("reports the per-dealer boundary without trimming a conversation", () => {
  const mail = Array.from({ length: 61 }, (_, i) => newsletter({ sender: west, body: "Update " + i }));
  const plan = capture(start(), mail.slice(0, 60)).plan;
  expect(() => capture(plan, [mail[60]])).toThrow(/60 replies/);
  expect(getThread(plan, "west").messages).toHaveLength(60);
});

it("an undecided queue must not promise that copies are available to clear", () => {
  const news = Array.from({ length: 101 }, () => newsletter());
  const full = capture(start(), news.slice(0, 100)).plan;
  expect(() => capture(full, [news[100]])).toThrow(/Review held mail/);
  expect(() => capture(full, [news[100]])).not.toThrow(/Make room/);
  expect(() => capture(dismissHeld(full, news[0].id), [news[100]])).toThrow(/Make room/);
});

it("an unpriced year or date in a reviewed newsletter can make room without losing held revisions with prices", () => {
  const update = newsletter({ subject: "Weekend of January 4, 2027", body: "Weather report for Friday." });
  const priced = newsletter({ subject: "This weekend only", body: "30,500 until Monday." });
  const saved = dismissHeld(dismissHeld(capture(start(), [update, priced]).plan, update.id), priced.id);
  expect(() => clearAside(saved, [priced.id])).toThrow(/review/i);
  expect(clearAside(saved, [update.id]).shopping!.held[0].message).toEqual(priced);
});
