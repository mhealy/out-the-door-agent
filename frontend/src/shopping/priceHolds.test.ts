import { expect, it } from "vitest";
import { archiveOffer, restoreOffer } from "../garage/archive";
import { backup, readBackup } from "../garage/library";
import { blankListing, blankPlan, blankQuote, type Plan } from "../garage/model";
import { reviewOffers } from "../garage/paymentOptions";
import { needsAttention, sellerStatus } from "./attention";
import { pasteMail } from "./email";
import { addContact, beginShopping, capture, checkPriceNotice, getThread, holdPrice, markAside, markWithdrawn,
  recordDraft, draftFor, sendBlock } from "./workflow";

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
  const own = markAside(next, "West", second.id);
  expect(holdPrice(own, "North")).toBe(true);
  const included = markAside(next, "West", second.id, ["North"]);
  expect(holdPrice(included, "North")).toBe(false);
  expect(current(included)).toEqual(["North"]);
  expect(() => markAside(next, "West", second.id, ["East"])).toThrow();
  expect(holdPrice(markAside(own, "West", first.id, ["East"]), "North")).toBe(true);
});
