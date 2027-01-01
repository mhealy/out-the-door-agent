import { expect, it } from "vitest";
import { backup, readBackup } from "./library";
import { blankQuote, updateListing } from "./model";
import { restoreSelection } from "./privacy";
import { dateOfPrice, dateOfReply, priceAge } from "./priceDate";
import { practicePurchase } from "../shopping/practice";
import type { IncomingMail } from "../shopping/schema";
import { evidence } from "../shopping/evidence";

const october = "2026-10-01T17:15:00.000Z";
const added = "2026-12-29T20:00:00.000Z";
const saved = "2026-12-30T12:00:00.000Z";
const today = "2026-12-31";

function setup() {
  const plan = practicePurchase();
  const thread = plan.shopping!.threads[0];
  const sheet: IncomingMail = {
    id: crypto.randomUUID(), decision: "applied", subject: "Your quote", sender: thread.recipient,
    receivedAt: added, date: october, body: "Stock HW402. Cash OTD $30,500.", attachments: 0,
  };
  thread.messages = [sheet];
  const car = plan.listings.find(({ offer }) => offer.id === thread.listingId)!;
  car.offer.quote = { ...blankQuote(), claimed_otd: "30500", source: evidence(sheet), reviewed: true };
  car.updated = saved;
  return { plan, thread, sheet, car };
}

it("uses the worksheet date before approval, on reload and through a note or an ignored message", () => {
  const { plan, thread, sheet, car } = setup();
  expect(dateOfReply(thread, { ...sheet, decision: "pending" })).toEqual(dateOfPrice(plan, car));
  thread.messages.unshift({ ...sheet, id: crypto.randomUUID(), date: saved, decision: "ignored", body: "Thanks" });
  const copy = readBackup(backup(plan));
  const restored = copy.listings.find((item) => item.offer.id === car.offer.id)!;
  const note = updateListing(restored, { ...restored, notes: "Parking" });
  const date = dateOfPrice(copy, note);
  expect(priceAge(date, today)).toBe("Email dated Oct 1, 2026 · 91 days ago");
  expect(priceAge(date, "2027-01-01")).toContain("92 days ago");
  expect(priceAge(date)).toBe("Email dated Oct 1, 2026");
  // A newer unread message should stop the ranking and leave the old
  // price legible with the date of its own evidence during an outage.
  thread.messages.unshift({ ...sheet, id: crypto.randomUUID(), date: saved, decision: "pending", body: "Wait!" });
  expect(priceAge(dateOfPrice(plan, car), today)).toBe("Email dated Oct 1, 2026 · 91 days ago");
});

it("never presents the import, editing time or a different car’s message as a dealer date", () => {
  const { plan, thread, car } = setup();
  const without = restoreSelection(plan, { excluded: [], text: new Map(), omitMail: true, omitBudget: false });
  expect(priceAge(dateOfPrice(without, without.listings[0]), today)).toBe("Saved Dec 30, 2026 · Dealer date unknown");
  expect(priceAge(dateOfPrice(plan, updateListing(car, { ...car, notes: "Test" })), today)).toContain("Oct 1");
  const replacement = { ...car, offer: { ...car.offer, quote: { ...car.offer.quote!, source: "A different offer" } } };
  const other = { ...car, vehicle: "Another car" };
  for (const item of [replacement, other]) {
    expect(priceAge(dateOfPrice(plan, item), today)).toBe("Saved Dec 30, 2026 · Dealer date unknown");
  }
  thread.messages[0].date = undefined;
  expect(priceAge(dateOfPrice(plan, car), today)).toBe("Added Dec 29, 2026 · Dealer date unknown");
});

it("distinguishes a confirmation from its older worksheet", () => {
  const { thread, sheet, plan, car } = setup();
  const answer = { ...sheet, id: crypto.randomUUID(), confirmationOf: sheet.id, date: saved, body: "Confirmed." };
  thread.messages.unshift(answer);
  const old = dateOfReply(thread, { ...answer, decision: "pending", confirmationOf: undefined }, sheet.id);
  expect(priceAge(old, today)).toContain("Email dated Oct 1, 2026");
  expect(dateOfPrice(plan, car)).toEqual(old);
  thread.messages = [answer];
  expect(priceAge(dateOfPrice(plan, car), today)).toContain("Dealer date unknown");
});

it("never calls a missing or future date current, even when midnight changes the age", () => {
  const { thread, sheet } = setup();
  const addedDate = dateOfReply(thread, { ...sheet, byHand: true });
  expect(priceAge(addedDate, today)).toBe("Added Dec 29, 2026 · Dealer date unknown");
  const date = dateOfReply(thread, sheet);
  expect(priceAge(date, "2026-09-30")).toMatch(/future/i);
  expect(priceAge(date, "2026-10-01")).toBe("Email dated Oct 1, 2026");
  expect(priceAge(date, "2026-10-02")).toContain("1 day ago");
  expect(priceAge(date, "2026-10-03")).toContain("2 days ago");
});
