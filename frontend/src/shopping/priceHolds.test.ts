import { expect, it } from "vitest";
import { archiveOffer, restoreOffer } from "../garage/archive";
import { backup, readBackup } from "../garage/library";
import { blankListing, blankPlan, blankQuote, type Plan } from "../garage/model";
import { restoreSelection } from "../garage/privacy";
import { reviewOffers } from "../garage/paymentOptions";
import { needsAttention, sellerStatus } from "./attention";
import { pasteMail } from "./email";
import { addContact, beginShopping, capture, checkPriceNotice, getThread, holdPrice, dismissHeld, markAside, markWithdrawn, matchHeld, matchSuggestion,
  recordDraft, draftFor, reopenAside, reopenHeld, sendBlock } from "./workflow";

const west = "west@dealer.example";
const east = "east@dealer.example";
const buyer = "buyer@inbox.example";

function car(id: string, reference: string, dealer = id, source = "Original terms") {
  return { ...blankListing(), dealer, vehicle: "2027 Alder Cove", offer: {
    id, reference, advertised_price: null,
    quote: { ...blankQuote(), claimed_otd: "30500", reviewed: true, source },
  } };
}

function purchase() {
  const plan = beginShopping({ ...blankPlan(), name: "New car", listings: [
    car("West", "QT-17"), car("East", "QT-170"), car("North", "QT-19"),
  ] }, { address: buyer, mode: "manual", zip: "85004" });
  return addContact(addContact(plan, "West", west), "East", east);
}

const reload = (plan: Plan) => readBackup(backup(plan));
const current = (plan: Plan) => reviewOffers(plan).filter((o) => o.quote?.reviewed).map((o) => o.id);

it("retiring the source cannot release another price or let either conversation send", () => {
  const update = pasteMail(west, "Stock QT-170 has sold. Stock QT-17 was withdrawn too.");
  const start = capture(purchase(), [update]).plan;
  expect(current(start)).toEqual(["North"]);
  const retired = markWithdrawn(start, "West", update.id);
  expect(current(retired)).toEqual(["North"]);
  expect(JSON.parse(backup(retired)).version).toBe(12);
  const copy = reload(retired);
  const affected = getThread(copy, "East");
  expect(needsAttention(copy, affected)).toBe(true);
  expect(sellerStatus(copy, affected)).toBe("Check stock number");
  expect(sendBlock(copy, affected)).toMatch(/West/);
  expect(() => recordDraft(copy, "East", draftFor(copy, "East"))).toThrow();
  expect(affected.messages).toEqual([]);
  expect(affected.recipient).toBe(east);
  expect(() => checkPriceNotice(copy, "North", update.id, true)).toThrow();
  const checked = checkPriceNotice(copy, "East", update.id, true);
  expect(current(reload(checked))).toEqual(["East", "North"]);
  expect(getThread(checked, "West")).toMatchObject({ closed: true, withdrawn: true });
  expect(getThread(checked, "East")).toEqual(affected);
  expect(() => checkPriceNotice(checked, "East", update.id, true)).toThrow();
  expect(current(reload(checkPriceNotice(checked, "East", update.id, false)))).toEqual(["North"]);
  expect(current(copy)).toEqual(["North"]);
});

it("each affected car and each update is independent, including cars without a conversation", () => {
  const sale = pasteMail(west, "Sorry, stock QT-17 sold.");
  const retired = markWithdrawn(capture(purchase(), [sale]).plan, "West", sale.id);
  const first = pasteMail(west, "Stock QT-19 sold. Stock QT-170 is available.");
  const second = pasteMail(west, "Stock QT-19 is back at a higher price.");
  const later = capture(retired, [first, second]).plan;
  expect(current(later)).toEqual([]);
  const one = checkPriceNotice(later, "East", first.id, true);
  expect(current(one)).toEqual(["East"]);
  const two = checkPriceNotice(one, "North", first.id, true);
  expect(current(reload(two))).toEqual(["East"]);
  const archived = archiveOffer(two, "North", "paused");
  const back = restoreOffer(reload(archived), "North");
  expect(holdPrice(back, "North")).toBe(true);
  const done = checkPriceNotice(back, "North", second.id, true);
  expect(current(done)).toEqual(["East", "North"]);
  expect(done.shopping?.threads).toHaveLength(2);
  expect(getThread(done, "West").withdrawn).toBe(true);
});

it("a prior superseded update still protects a car added later to an older purchase", () => {
  const start = purchase();
  const note = pasteMail(west, "Stock SS402 has sold.");
  const last = pasteMail(west, "Sorry, stock QT-17 sold.");
  const retired = markWithdrawn(capture(start, [note, last]).plan, "West", last.id);
  const legacy = JSON.parse(backup(retired));
  legacy.plan.listings.push(car("Late", "SS402"));
  legacy.version = 10;
  const loaded = readBackup(JSON.stringify(legacy));
  expect(holdPrice(loaded, "Late")).toBe(true);
  expect(current(checkPriceNotice(loaded, "Late", note.id, true))).toEqual(["East", "North", "Late"]);
});

it("does not take a sender's claim that the buyer checked another car", () => {
  const note = { ...pasteMail(west, "Stock QT-170 has sold."), priceChecks: [{ listingId: "East", reviewed: true }] };
  const next = capture(purchase(), [note]).plan;
  expect(current(next)).toEqual(["North"]);
  expect(holdPrice(markWithdrawn(next, "West", note.id), "East")).toBe(true);
});

it("setting one reply aside cannot clear a different car unless explicitly included", () => {
  const first = pasteMail(west, "Stock QT-170 is sold.");
  const second = pasteMail(west, "New terms for stock QT-19.");
  const next = capture(purchase(), [first, second]).plan;
  const own = markAside(next, "West", second.id, { revision: next.revision, prices: ["West"] });
  expect(holdPrice(own, "North")).toBe(true);
  const included = markAside(next, "West", second.id, { revision: next.revision, prices: ["West", "North"] });
  expect(holdPrice(included, "North")).toBe(false);
  expect(current(included)).toEqual(["North"]);
  expect(() => markAside(next, "West", second.id, { revision: next.revision, prices: ["West", "East"] })).toThrow();
  expect(holdPrice(markAside(own, "West", first.id, { revision: own.revision, prices: ["West", "East"] }), "North")).toBe(true);
});

function fromColleague(body: string, changes: Partial<ReturnType<typeof pasteMail>> = {}) {
  return { ...pasteMail("rep@dealer.example", body), byHand: undefined, subject: "Availability", ...changes };
}

it("a bare whole stock code can pause but never file a message or redirect a draft", () => {
  for (const mail of [
    fromColleague("QT-17 sold this morning."),
    fromColleague("Sold this morning.", { subject: "Re: [qt-17]" }),
    fromColleague("Call me.", { alternative: "QT–17 is now $31,900." }),
    fromColleague("We no longer have #QT-17."),
  ]) {
    const { plan, held, added } = capture(purchase(), [mail]);
    expect([held, added]).toEqual([1, 0]);
    expect(current(reload(plan))).toEqual(["East", "North"]);
    expect(JSON.parse(backup(plan)).version).toBe(12);
    const thread = getThread(plan, "West");
    expect(thread.recipient).toBe(west);
    expect(thread.messages).toEqual([]);
    expect(sendBlock(plan, thread)).toMatch(/held mail/);
    expect(sellerStatus(plan, thread)).toBe("Review held mail");
    expect(matchSuggestion(plan, plan.shopping!.held[0])).toBeUndefined();
    expect(() => matchHeld(plan, mail.id, "West")).toThrow();
    expect(() => recordDraft(plan, "West", draftFor(plan, "West"))).toThrow();
  }
  const plan = purchase();
  plan.listings.push(car("Number", "85004"), car("Short", "Q1"));
  for (const text of ["QT-1700", "XQT-17", "QT-17B", "QT-17.1", "QT-17/2", "QT-17_X",
    "QT-17-A", "QT-17@dealer.example", "We sold 17. ZIP 85004. Q1 deals.", "Newsletter about cars"]) {
    expect(current(capture(plan, [fromColleague(text)]).plan), text).toEqual(current(plan));
  }
});

it("keeps a bare cross-reference with its sender, including after retirement", () => {
  const note = pasteMail(west, "QT-170 sold this morning.");
  const start = capture(purchase(), [note]).plan;
  expect(current(start)).toEqual(["North"]);
  expect(current(reload(markWithdrawn(start, "West", note.id)))).toEqual(["North"]);
  const mixed = capture(purchase(), [fromColleague("Stock QT-17 sold. QT-170 too.")]).plan;
  expect(current(mixed)).toEqual(["North"]);
  expect(matchSuggestion(mixed, mixed.shopping!.held[0])).toBeUndefined();
});

it("protects the same dealer’s second copy, or the same VIN, without mistaking another dealer’s stock for it", () => {
  for (const [reference, dealer, held] of [
    ["QT-17", " WEST  ", true], ["QT-17", "Other dealer", false],
    ["JM3KFBCM9V0123456", "Other dealer", true],
  ] as const) {
    const plan = beginShopping({ ...blankPlan(), name: "Cars", listings: [
      car("West", reference), car("Other", reference, dealer),
    ] }, { address: buyer, mode: "manual", zip: "85004" });
    const both = addContact(addContact(plan, "West", west), "Other", east);
    const update = pasteMail(east, "Stock " + reference + " sold this morning.");
    const changed = capture(both, [update]).plan;
    expect(holdPrice(changed, "West"), dealer).toBe(held);
    expect(holdPrice(reload(markWithdrawn(changed, "Other", update.id)), "West")).toBe(held);
    expect(getThread(changed, "West").recipient).toBe(west);
    if (!held) {
      const separate = capture(both, [fromColleague("Stock QT-17 sold.")]).plan;
      expect(current(separate)).toEqual([]);
      expect(matchSuggestion(separate, separate.shopping!.held[0])).toBeUndefined();
    }
  }
});

it("follows one reviewed VIN and stock pair in either direction without adopting competing references", () => {
  const vin = "JM3KFBCM9V0123456";
  const pair = "Stock QT-17, VIN " + vin + ". ZIP 85004.";
  for (const [saved, alias] of [[vin, "QT-17"], ["QT-17", vin]]) {
    const plan = purchase();
    const car = plan.listings[0];
    car.offer.reference = saved;
    getThread(plan, "West").reference = saved;
    car.offer.quote!.source = pair;
    for (const body of [alias + " sold.", (alias === vin ? "VIN " : "Stock ") + alias + " now costs more."]) {
      const batch = capture(plan, [fromColleague(body)]).plan;
      expect(current(batch)).toEqual(["East", "North"]);
      expect(matchSuggestion(batch, batch.shopping!.held[0])).toBeUndefined();
      expect(current(reload(batch))).toEqual(["East", "North"]);
    }
    for (const extra of [" Stock TP77", " VIN JM3KFBCM9V0123457"]) {
      car.offer.quote!.source = pair + extra;
      expect(current(capture(plan, [fromColleague(alias + " sold.")]).plan)).toEqual(current(plan));
    }
    car.offer.quote!.source = pair;
    car.offer.quote!.reviewed = false;
    expect(holdPrice(capture(plan, [fromColleague(alias + " sold.")]).plan, "West")).toBe(false);
  }
});

it("uses both identifiers from an attached dealer listing, never a detached identifier", () => {
  const plan = purchase();
  const listing = plan.listings[0];
  const vin = "JM3KFBCM9V0123456";
  getThread(plan, "West").reference = vin;
  listing.offer.reference = vin;
  listing.inventory = { source: "dealer", listingId: "123", dealerId: "west", observed: listing.updated,
    updated: listing.updated, vin, stock: "SS433", price: "28000", terms: "unknown", note: null };
  const note = fromColleague("Stock SS433 sold.");
  expect(holdPrice(capture(plan, [note]).plan, "West")).toBe(true);
  listing.inventory.vin = "JM3KFBCM9V0123457";
  expect(holdPrice(capture(plan, [note]).plan, "West")).toBe(false);
});

it("prior manual filing protects a later answer with no reference without learning a recipient", () => {
  const first = fromColleague("Stock QT-17, please call.", { messageId: "<first@dealer.example>" });
  const matched = matchHeld(capture(purchase(), [first]).plan, first.id, "West");
  const checked = reload(markAside(matched, "West", first.id, { revision: matched.revision, prices: ["West"] }));
  expect(holdPrice(checked, "West")).toBe(false);
  for (const change of [{}, { sender: "desk@dealer.example", inReplyTo: first.messageId }]) {
    const mail = fromColleague("Rebate ended yesterday. Now $31,900.", change);
    const next = capture(checked, [mail]).plan;
    expect(current(next)).toEqual(["East", "North"]);
    expect(getThread(next, "West").messages).toHaveLength(1);
    expect(sendBlock(next, getThread(next, "West"))).toMatch(/held mail/);
    expect(getThread(next, "West").recipient).toBe(west);
    expect(matchSuggestion(next, next.shopping!.held[0])).toBeUndefined();
  }
  const unrelated = fromColleague("Rebate ended.", { sender: "other@dealer.example" });
  expect(current(capture(checked, [unrelated]).plan)).toEqual(current(checked));
});

it("distinguishes an intentional A→B→A paste from an immediate copy and a transport replay", () => {
  const first = pasteMail(west, "Stock QT-17 now $31,900.");
  const second = pasteMail(west, "Stock QT-17 now $30,500.");
  const again = pasteMail(west, first.body);
  const plan = capture(purchase(), [first, second, again, pasteMail(west, first.body)]).plan;
  expect(getThread(plan, "West").messages.map((mail) => mail.id)).toEqual([again.id, second.id, first.id]);
  expect(capture(reload(plan), [first, second, again])).toMatchObject({ duplicates: 3, added: 0 });
  const fromMail = { ...first, byHand: undefined, messageId: "<price@dealer.example>" };
  const otherMail = { ...second, byHand: undefined, messageId: "<later@dealer.example>" };
  const inbox = capture(purchase(), [fromMail, otherMail]).plan;
  const replay = { ...fromMail, id: crypto.randomUUID() };
  expect(capture(reload(inbox), [replay])).toMatchObject({ duplicates: 1, added: 0 });
  const firstUid = { ...first, byHand: undefined, position: { validity: 2, uid: 10 } };
  const uidPlan = capture(purchase(), [firstUid, { ...otherMail, position: { validity: 2, uid: 11 } }]).plan;
  const uidCopy = { ...firstUid, id: crypto.randomUUID() };
  expect(capture(uidPlan, [uidCopy]).duplicates).toBe(1);
  expect(capture(uidPlan, [{ ...uidCopy, position: { validity: 2, uid: 12 } }]).added).toBe(1);
});

it("reopening the latest dismissal rechecks earlier messages and invalidates the draft, never the stop", () => {
  const first = pasteMail(west, "Stock QT-17 now $30,800.");
  const later = pasteMail(west, "Stock QT-17 now $31,900.");
  const batch = capture(purchase(), [first, later]).plan;
  const kept = markAside(batch, "West", later.id, { revision: batch.revision, prices: ["West"] });
  const both = markAside(kept, "West", first.id, { revision: kept.revision, prices: ["West"] });
  const drafted = recordDraft(both, "West", draftFor(both, "West"));
  expect(() => reopenAside(drafted, "West", first.id)).toThrow();
  const reopened = reload(reopenAside(drafted, "West", later.id));
  expect(holdPrice(reopened, "West")).toBe(true);
  expect(getThread(reopened, "West").draft).toBeUndefined();
  expect(getThread(reopened, "West").previousDraft).toBeDefined();
  expect(getThread(reopened, "West").messages.map((m) => m.decision)).toEqual(["pending", "ignored"]);
  expect(() => reopenAside(reopened, "West", later.id)).toThrow();
  const optOut = pasteMail(west, "Stop emailing me.");
  const notified = capture(purchase(), [optOut]).plan;
  const stopped = markAside(notified, "West", optOut.id, { revision: notified.revision, prices: ["West"] });
  const back = reopenAside(stopped, "West", optOut.id);
  expect(getThread(back, "West")).toMatchObject({ closed: true, optedOut: true });
  expect(sendBlock(back, getThread(back, "West"))).toMatch(/dealer asked/);
});

it("reopening held mail returns the original notice without changing a saved address or assignment", () => {
  const first = fromColleague("QT-17 sold.");
  const batch = capture(purchase(), [first]).plan;
  const aside = dismissHeld(batch, first.id);
  expect(holdPrice(aside, "West")).toBe(false);
  const restored = reload(reopenHeld(aside, first.id));
  expect(current(restored)).toEqual(["East", "North"]);
  expect(restored.shopping?.threads).toEqual(batch.shopping?.threads);
  expect(() => reopenHeld(restored, first.id)).toThrow();
});

it("withholds a mismatched worksheet from earlier backups even when the covering message is gone", () => {
  const plan = purchase();
  const wrong = "Stock QT-17\nVehicle: 2027 Alder Hill Touring\nOut the door $30,500";
  plan.listings[0].offer.quote!.source = wrong;
  const restored = reload(plan);
  expect(current(restored)).toEqual(["East", "North"]);
  expect(restored.listings[0].offer.quote?.source).toBe(wrong);
  expect(sendBlock(restored, getThread(restored, "West"))).toMatch(/car|vehicle/i);
  delete restored.shopping;
  expect(current(reload(restored))).toEqual(["East", "North"]);
  restored.listings[0].offer.quote!.source = wrong.replace("Hill", "Cove");
  expect(current(reload(restored))).toEqual(["West", "East", "North"]);
});

it("accepts a fresh manual copy of a mismatched dealer answer once for review, never as an automatic update", () => {
  const body = "Stock QT-17. New total $31,500.";
  const prior = pasteMail(west, body);
  prior.decision = "applied";
  const before = purchase();
  const thread = getThread(before, "West");
  thread.messages = [prior];
  const saved = reload(before);
  expect(holdPrice(saved, "West")).toBe(true);
  const fresh = pasteMail(west, body);
  for (const duplicate of [prior, { ...fresh, byHand: undefined },
    { ...fresh, position: { uid: 4, validity: 1 }, byHand: undefined }, { ...fresh, messageId: "<r@site.example>" }]) {
    const { plan, added, duplicates } = capture(saved, [duplicate]);
    expect({ added, duplicates }).toEqual({ added: 0, duplicates: 1 });
    expect(holdPrice(plan, "West")).toBe(true);
  }
  const { plan, added, duplicates } = capture(saved, [fresh, pasteMail(west, body)]);
  expect({ added, duplicates }).toEqual({ added: 1, duplicates: 1 });
  expect(getThread(plan, "West").messages.map((mail) => mail.decision)).toEqual(["pending", "applied"]);
  expect(holdPrice(plan, "West")).toBe(true);
  expect(holdPrice(markAside(plan, "West", fresh.id, { revision: plan.revision, prices: ["West"] }), "West")).toBe(true);
  const consistent = structuredClone(saved);
  consistent.listings[0].offer.quote!.source = body;
  expect(capture(consistent, [fresh])).toMatchObject({ added: 0, duplicates: 1 });
});

it("never restores a saved price on dismissal without a current decision about that car", () => {
  const mail = pasteMail(west, "Stock QT-17 now $32,000. QT-170 sold.");
  const plan = capture(purchase(), [mail]).plan;
  const review = { revision: plan.revision, prices: ["West"] };
  expect(() => markAside(plan, "West", mail.id)).toThrow();
  expect(() => markAside(plan, "West", mail.id, { ...review, prices: ["East"] })).toThrow();
  expect(() => markAside({ ...plan, revision: plan.revision + 1 }, "West", mail.id, review)).toThrow();
  expect(() => markAside(plan, "West", mail.id, { ...review, prices: ["West", "North"] })).toThrow();
  const verified = markAside(plan, "West", mail.id, review);
  expect(current(reload(verified))).toEqual(["West", "North"]);
  expect(current(reload(reopenAside(verified, "West", mail.id)))).toEqual(["North"]);
});

it("setting aside a dealer’s first reply leaves another saved price paused", () => {
  const empty = purchase();
  empty.listings.find((car) => car.offer.id === "West")!.offer.quote = null;
  const mail = pasteMail(west, "Stock QT-170 sold.");
  const plan = capture(empty, [mail]).plan;
  const own = markAside(plan, "West", mail.id);
  expect(current(reload(own))).toEqual(["North"]);
  expect(holdPrice(own, "East")).toBe(true);
  const all = markAside(plan, "West", mail.id, { revision: plan.revision, prices: ["East"] });
  expect(current(reload(all))).toEqual(["East", "North"]);
});

it("keeps a different area on hold through a backup even when the shopping ZIP is omitted", () => {
  const plan = purchase();
  const quote = plan.listings[0].offer.quote!;
  quote.source = "Stock QT-17. Cash OTD for 12207 is $30,500.";
  const copy = reload(plan);
  expect(current(copy)).toEqual(["East", "North"]);
  const restored = restoreSelection(copy, { excluded: [], text: new Map(), omitMail: true, omitBudget: false });
  expect(restored.shopping).toBeUndefined();
  expect(restored.listings[0].needsNewQuote).toBe(true);
  expect(current(reload(restored))).toEqual(["East", "North"]);
  quote.source = quote.source.replace("12207", "85004");
  expect(current(reload(plan))).toEqual(["West", "East", "North"]);
});
