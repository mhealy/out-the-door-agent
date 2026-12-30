import { expect, it } from "vitest";
import { pastedReply } from "./incoming";
import { backup, readBackup } from "./library";
import { blankListing, blankPlan, blankQuote, type Plan } from "./model";
import { reviewState, savedFromInbox, clearReminder } from "./pendingReplies";

const car = (dealer: string, reference: string) => ({
  ...blankListing(), vehicle: "Civic", dealer,
  offer: { ...blankListing().offer, reference, quote: { ...blankQuote(), source: "First offer.", reviewed: true } },
});
const first = car("Cumberland", "PS415");
const other = car("Keystone", "KK622");
const plan: Plan = { ...blankPlan(), name: "Civic", listings: [first, other] };
const selected = pastedReply("Stock PS415. First price.");
const correction = pastedReply("Stock #PS415. This replaces the first quote. Private footnote.");
const unrelated = pastedReply("Stock #K611. Can you visit tomorrow?");
const id = first.offer.id;

it("stores only a reminder when a remaining reply could supersede the saved quote", () => {
  const next = savedFromInbox(plan, undefined, [selected, correction, unrelated], selected.id);
  expect(next.listings[0]).toEqual({ ...first, checkLatest: true });
  expect(next.listings[1]).toEqual(other);
  expect(first).not.toHaveProperty("checkLatest");
  const text = backup(next);
  expect(JSON.parse(text).version).toBe(6);
  expect(text).not.toMatch(/Private footnote|K611|visit tomorrow|replaces the first quote/);
  const restored = readBackup(text);
  expect(restored.listings[0].checkLatest).toBe(true);
  expect(reviewState(restored, [])).toEqual({ waiting: [], missing: [id], messages: 0 });
  expect(reviewState(plan, [correction, unrelated])).toEqual({ waiting: [id], missing: [], messages: 2 });
  expect(reviewState(clearReminder(restored, id), []).missing).toEqual([]);
  expect(clearReminder(restored, id).listings[0]).toEqual(first);
});

it("an alternative mentioning a car also prompts review, but a similar ID and the sample do not", () => {
  const updated = { ...unrelated, alternative: "Other part. STK No. PS415" };
  expect(reviewState(plan, [updated]).waiting).toEqual([id]);
  expect(reviewState({ ...plan, id: "sample" }, [updated]).waiting).toEqual([]);
  expect(reviewState(plan, [pastedReply("Stock #PS-415"), pastedReply("Stock #PS4150")]).waiting).toEqual([]);
  expect(savedFromInbox(plan, undefined, [selected, unrelated], selected.id)).toEqual(plan);
});

it("filing older mail resolves only the updated dealer and only after the last possible correction", () => {
  const duplicate = car("Another dealer", "Stock #PS415");
  const previous = savedFromInbox({ ...plan, listings: [first, duplicate] }, undefined, [selected, correction], selected.id);
  expect(previous.listings.map((e) => e.checkLatest)).toEqual([true, true]);
  const original = previous.listings[0];
  const updated = { ...previous, listings: [{ ...original, history: [
    { filedEarlier: true as const, at: new Date().toISOString(), quote: blankQuote() },
  ] }, previous.listings[1]] };
  const saved = savedFromInbox(updated, previous, [correction, unrelated], correction.id);
  expect(reviewState(saved, [unrelated])).toEqual({ waiting: [], missing: [duplicate.offer.id], messages: 1 });
  const again = savedFromInbox(updated, previous, [correction, selected], correction.id);
  expect(again.listings[0].checkLatest).toBe(true);
  expect(savedFromInbox(previous, previous, [unrelated], unrelated.id)).toEqual(previous);
});
