import { expect, it } from "vitest";
import { archiveOffer, removeArchivedOffer, removeOffer } from "../garage/archive";
import { closeRequest, draftSnapshot, logSent, withMessage } from "../garage/contact";
import { backup, readBackup } from "../garage/library";
import { blankListing, blankPlan, planSchema, updateListing, type Plan } from "../garage/model";
import { restoreSelection } from "../garage/privacy";
import { canCorrectEmail, correctEmail } from "./addresses";
import { draftQueue, sellerStatus } from "./attention";
import { withControls } from "./connector";
import { garageBlock } from "../garage/outreach";
import { pasteMail } from "./email";
import { prepareContacts } from "./shortlist";
import {
  addContact, beginShopping, capture, closeSeller, dismissHeld, draftFor, getThread, holdPrice, logOutgoing, pause,
  markAside, recordDraft, resume, resumeContact, reviewFiles, sendBlock, stop, updateReceipt,
} from "./workflow";

const west = "west@dealer.example";
const east = "east@dealer.example";
const address = "driver@shopping.example";
const input = { address, zip: "85004", mode: "manual" } as const;
const omit = { excluded: [], omitBudget: false, omitMail: true, text: new Map<string, string>() };

function car(id: string) {
  const item = blankListing();
  return { ...item, vehicle: "Alder", dealer: "Dealer " + id, offer: { ...item.offer, id, reference: id } };
}

function setup(connected = false) {
  const plan = { ...blankPlan(), name: "Car", listings: [car("AA17"), car("AA19"), car("BB22")] };
  return addContact(beginShopping(plan, { ...input, mode: connected ? "connected" : "manual" }), "AA17", west);
}

function send(plan: Plan, id: string, status: "recorded" | "submitting" = "recorded") {
  return logOutgoing(plan, id, { ...draftFor(plan, id), status, id: crypto.randomUUID(), at: new Date().toISOString() });
}

function end(plan: Plan) {
  return capture(plan, [pasteMail(west, "Private request. Please stop emailing me.")]).plan;
}

function readd(copy: Plan) {
  const active = copy.shopping ? copy : beginShopping(copy, input);
  return addContact(active, "AA19", "  " + west.toUpperCase() + "  ");
}

it("keeps both buyer and seller stops after removing, reloading, omitting and importing the address again", () => {
  for (const plan of [end(setup()), closeSeller(send(setup(), "AA17"), "AA17")]) {
    expect(sellerStatus(plan, getThread(plan, "AA17"))).toBe("Contact stopped");
    for (const erased of [
      removeOffer(plan, "AA17"), removeArchivedOffer(archiveOffer(plan, "AA17", "sold"), "AA17"),
      restoreSelection(plan, omit), restoreSelection(plan, { ...omit, excluded: ["AA17"], omitMail: false }),
    ]) {
      const file = backup(planSchema.parse(erased));
      expect(file).not.toContain(west);
      expect(file).not.toContain("Private request");
      expect(JSON.parse(file).version).toBe(12);
      const restored = readBackup(file);
      const added = readd(restored);
      const thread = getThread(added, "AA19");
      expect(sellerStatus(added, thread)).toBe("Contact stopped");
      expect(canCorrectEmail(added, "AA19")).toBe(false);
      expect(draftQueue(added, [])).toEqual([]);
      expect(() => send(added, "AA19")).toThrow();
      expect(() => recordDraft(added, "AA19", draftFor(added, "AA19"))).toThrow();
      const two = addContact(added, "BB22", east);
      expect(sendBlock(two, getThread(two, "BB22"))).toBe("");
      expect(draftQueue(two, []).map((d) => d.listingId)).toEqual(["BB22"]);
    }
  }
});

it("keeps minimal private, per-purchase data and refuses batch or address-edit shortcuts", async () => {
  const initial = removeOffer(end(setup()), "AA17");
  const separate = removeOffer(end(setup()), "AA17");
  expect(initial.contactLimits?.stopped).toHaveLength(1);
  expect(initial.contactLimits?.stopped).not.toEqual(separate.contactLimits?.stopped);
  const changed = addContact(initial, "AA19", east);
  await expect(correctEmail(changed, west, "AA19")).rejects.toThrow(/earlier|stopped/);
  const batch = prepareContacts(initial, new Map(), "Also West | TEST-1 | " + west, "Alder");
  expect(batch.created[0].closed).toBe(true);
  expect(removeOffer(batch.plan, batch.created[0].listingId).contactLimits).toEqual(initial.contactLimits);
  expect(backup(removeOffer(setup(), "AA17"))).not.toContain("contactLimits");
});

it("preserves sending limits after deletion and accepts a later stop without allowing another initial request", () => {
  for (const connected of [false, true]) {
    const sent = send(setup(connected), "AA17");
    const added = readd(removeOffer(sent, "AA17"));
    expect(getThread(added, "AA19").closed).toBe(false);
    expect(sendBlock(added, getThread(added, "AA19"))).toMatch(/earlier|previous/);
    expect(() => send(added, "AA19")).toThrow();
    expect(canCorrectEmail(added, "AA19")).toBe(false);
    const newer = end(added);
    expect(getThread(newer, "AA19")).toMatchObject({ closed: true, optedOut: true });
    const erased = removeOffer(newer, "AA19");
    expect(erased.contactLimits?.stopped).toHaveLength(1);
    expect(erased.contactLimits?.limited).toEqual([]);
  }
});

it("keeps an unresolved submission available to check before removing an active or archived offer", () => {
  const started = send(setup(true), "AA17", "submitting");
  const id = getThread(started, "AA17").outgoing[0].id;
  for (const plan of [started, updateReceipt(started, id, "unknown")]) {
    expect(() => removeOffer(plan, "AA17")).toThrow(/submission/);
    expect(() => removeArchivedOffer(archiveOffer(plan, "AA17", "sold"), "AA17")).toThrow(/submission/);
    expect(() => send(plan, "AA17")).toThrow();
    const omitted = restoreSelection(readBackup(backup(plan)), omit);
    expect(() => beginShopping(omitted, input)).toThrow(/ended/);
  }
  expect(() => removeOffer(updateReceipt(started, id, "verified_sent"), "AA17")).not.toThrow();
});

it("keeps omitted outreach restrictions across car edits, whole-purchase pauses and stops", () => {
  const omitted = restoreSelection(end(setup()), omit);
  const item = omitted.listings[0];
  expect(item.noOutreach).toBe(true);
  expect(updateListing(item, car("AA17")).noOutreach).toBe(true);
  const opened = addContact(beginShopping(omitted, input), "AA17", east);
  expect(() => send(opened, "AA17")).toThrow();
  const ended = readBackup(backup(restoreSelection(stop(setup()), omit)));
  expect(() => beginShopping(ended, input)).toThrow(/ended/);
  const paused = beginShopping(readBackup(backup(restoreSelection(pause(setup()), omit))), input);
  expect(paused.shopping?.phase).toBe("paused");
  expect(resume(paused).shopping?.phase).toBe("active");
  const current = { address, phase: "active", closed: [], receipts: [], send_enabled: true } as const;
  const synced = withControls(stop(setup(true)), { ...current, closed: [], receipts: [] });
  expect(synced.shopping?.phase).toBe("stopped");
});

it("counts garage contact even after deleting the private text and never invites a second initial message", () => {
  const item = { ...car("AA17"), updated: "2026-10-22T19:58:00.000Z" };
  const sent = logSent(item, draftSnapshot(item, null, "clarify", "Private first letter"), "2027-01-21");
  const first = withMessage(setup(), sent);
  expect(sellerStatus(first, getThread(first, "AA17"))).toBe("Waiting for reply");
  expect(draftQueue(first, [])).toEqual([]);
  expect(() => send(first, "AA17")).toThrow();
  const closed = withMessage(first, closeRequest(sent, "closed"));
  expect(() => send(closed, "AA17")).toThrow();
  expect(draftQueue(closed, [])).toEqual([]);
  const deleted = withMessage(first, { ...sent, messages: [] });
  expect(backup(deleted)).not.toContain("Private first letter");
  const reloaded = readBackup(backup(deleted));
  expect(() => send(reloaded, "AA17")).toThrow();
  expect(() => send(readd(removeOffer(reloaded, "AA17")), "AA19")).toThrow();

  // An actual new reply allows a different question within the remaining budget.
  const answer = (plan: Plan, body: string) => capture(plan, [pasteMail(west, body)]).plan;
  const next = send(answer(reloaded, "Can you visit Thursday?"), "AA17");
  const third = send(answer(next, "Change of date, can you visit Friday?"), "AA17");
  const last = answer(third, "Saturday works too.");
  expect(sendBlock(last, getThread(last, "AA17"))).toContain("limit of three");
});

it("acknowledges a garage request before adding an inbox, even on an older file", () => {
  const sample = setup();
  const item = car("AA17");
  const sent = logSent(item, draftSnapshot(item, null, "clarify", "One question"), "2027-01-21");
  const before = { ...sample, shopping: undefined, listings: [sent] };
  const active = addContact(beginShopping(before, input), "AA17", west);
  const legacy = readBackup(backup({ ...sample, listings: [sent] }));
  for (const plan of [active, legacy]) {
    expect(canCorrectEmail(plan, "AA17")).toBe(false);
    expect(() => send(plan, "AA17")).toThrow();
    expect(draftQueue(plan, [])).toEqual([]);
  }
});

it("holds qualified instructions for a buyer, including time, topic, address and exceptions", () => {
  for (const line of [
    "Please do not contact me until Monday, I am off.", "Please stop emailing me for a week.",
    "Don’t email us before 10 am.", "Please don't contact me on Saturdays.",
    "Do not contact me about trades.", "Please do not email me regarding your card number.",
    "Please do not email me at this address, use another@dealer.example instead.",
    "Do not contact us unless you have a stock number.", "Do not contact us if you need financing.",
    "Please do not contact me while I'm out.", "Don't email me with your Social Security number.",
    "No more emails until next week.", "Stop contacting me for now.",
    "Please do not email me\nuntil next Monday.",
  ]) {
    const current = setup();
    const saved = recordDraft(current, "AA17", draftFor(current, "AA17"));
    const mail = pasteMail(west, line);
    const plan = capture(saved, [mail]).plan;
    const thread = getThread(plan, "AA17");
    expect(thread.closed, line).toBe(false);
    expect(thread.draft, line).toBeUndefined();
    expect(sellerStatus(plan, thread), line).toBe("Contact paused");
    expect(garageBlock(plan, plan.listings[0]), line).toBe("Contact paused");
    expect(sendBlock(plan, thread), line).toContain("Contact paused");
    expect(() => send(plan, "AA17"), line).toThrow();
    const aside = readBackup(backup(markAside(plan, "AA17", mail.id)));
    expect(draftQueue(aside, []), line).toEqual([]);
    expect(() => send(aside, "AA17"), line).toThrow();
    expect(() => send(readd(removeOffer(aside, "AA17")), "AA19"), line).toThrow();
    const opened = resumeContact(aside, "AA17", mail.id);
    expect(sendBlock(opened, getThread(opened, "AA17")), line).toBe("");
    expect(getThread(opened, "AA17").outgoing).toEqual([]);
    expect(draftFor(opened, "AA17").source, line).toBeNull();
    expect(draftFor(opened, "AA17").body, line).toContain("Is stock AA17 still available?");
    expect(() => resumeContact(opened, "AA17", mail.id)).toThrow();
  }
});

it.each([
  ["Please stop contacting me.", "Contact stopped"],
  ["Please do not contact me until Monday.", "Contact paused"],
  ["Thank you for shopping.", ""],
])("a delayed reply stays out of pricing but retains contact instructions — %s", (text, status) => {
  const current = { ...pasteMail(west, "Current $33,000"), date: "2027-01-03T12:00:00Z" };
  const older = { ...pasteMail(west, "$28,000. " + text), date: "2027-01-02T12:00:00Z" };
  const paired = addContact(setup(), "BB22", east);
  const late = capture(paired, [current, older]).plan;
  expect(late.shopping!.held[0].reason).toBe("older");
  expect(getThread(late, "AA17").messages).toMatchObject([{ id: current.id }]);
  expect(holdPrice(late, "AA17")).toBe(true);
  const copy = readBackup(backup(dismissHeld(late, older.id)));
  const thread = getThread(copy, "AA17");
  expect(sendBlock(copy, getThread(copy, "BB22"))).toBe("");
  if (!status) {
    expect(garageBlock(copy, copy.listings[0])).toBe("Review reply");
    return;
  }
  expect(sellerStatus(copy, thread)).toBe(status);
  expect(garageBlock(copy, copy.listings[0])).toBe(status);
  expect(() => send(copy, "AA17")).toThrow();
  for (const noHistory of [removeOffer(copy, "AA17"), restoreSelection(copy, omit)]) {
    const again = readd(noHistory);
    expect(() => send(again, "AA19")).toThrow();
  }
  if (status === "Contact stopped") {
    expect(thread.optedOut).toBe(true);
    expect(() => resumeContact(copy, "AA17", older.id)).toThrow();
  } else {
    expect(() => resumeContact(copy, "AA17", current.id)).toThrow();
    const resumed = resumeContact(copy, "AA17", older.id);
    expect(garageBlock(resumed, resumed.listings[0])).toBe("Review reply");
    expect(holdPrice(resumed, "AA17")).toBe(true);
    expect(resumed.shopping!.held[0].dismissed).toBe(true);
  }
});

it("retains every contact pause through newer mail and requires a decision for each original", () => {
  const one = pasteMail(west, "Please do not contact me about financing.");
  const two = pasteMail(west, "Please do not email me today.");
  const duplicate = capture(setup(), [one, { ...one, id: crypto.randomUUID() }]);
  expect(duplicate).toMatchObject({ added: 1, duplicates: 1 });
  const added = capture(setup(), [one, two, pasteMail(west, "My manager is back.")]).plan;
  const held = readBackup(backup(added));
  expect(JSON.parse(backup(added)).version).toBe(12);
  expect(() => resumeContact(held, "AA17", one.id)).toThrow();
  expect(() => resumeContact(pause(held), "AA17", two.id)).toThrow();
  expect(() => resumeContact(closeSeller(held, "AA17"), "AA17", two.id)).toThrow();
  const earlier = resumeContact(held, "AA17", two.id);
  expect(sendBlock(earlier, getThread(earlier, "AA17"))).toContain("Contact paused");
  const done = resumeContact(earlier, "AA17", one.id);
  expect(sendBlock(done, getThread(done, "AA17"))).toContain("earlier replies");
  expect(getThread(done, "AA17").messages.map((m) => m.decision)).toEqual(["pending", "pending", "pending"]);
});

it("a firm stop beats a qualification in another part, in checked attachment terms or on a later reply", () => {
  const short = "Do not email me until Monday.";
  for (const body of [
    "Please do not contact me again about this car.", "Do not email me about this vehicle.",
    "Never email us again.", "Please take me off your mailing list.", "Don't contact this address ever again.",
    "Please stop contacting me.", "Do not contact us by phone or email.", "Stop emailing me about this quote.",
  ]) {
    const mail = { ...pasteMail(west, body), subject: short };
    for (const plan of [
      capture(setup(), [mail]).plan,
      capture(setup(), [{ ...mail, body: short, alternative: body }]).plan,
      capture(setup(), [pasteMail(west, short), pasteMail(west, body)]).plan,
    ]) {
      expect(getThread(plan, "AA17").optedOut, body).toBe(true);
      expect(() => resumeContact(plan, "AA17", mail.id)).toThrow();
    }
  }
  const file = { ...pasteMail(west, "See attached."), attachments: 1 };
  const saved = capture(setup(), [file]).plan;
  const checked = reviewFiles(saved, "AA17", file.id, short);
  expect(getThread(checked, "AA17").closed).toBe(false);
  expect(sendBlock(checked, getThread(checked, "AA17"))).toContain("Contact paused");
  const final = reviewFiles(checked, "AA17", file.id, "Stop emailing us.");
  expect(getThread(final, "AA17").optedOut).toBe(true);
});
