import { expect, it } from "vitest";
import { archiveOffer, removeArchivedOffer, removeOffer } from "../garage/archive";
import { backup, readBackup } from "../garage/library";
import { blankListing, blankPlan, planSchema, updateListing, type Plan } from "../garage/model";
import { restoreSelection } from "../garage/privacy";
import { canCorrectEmail, correctEmail } from "./addresses";
import { draftQueue, sellerStatus } from "./attention";
import { withControls } from "./connector";
import { pasteMail } from "./email";
import { prepareContacts } from "./shortlist";
import {
  addContact, beginShopping, capture, closeSeller, draftFor, getThread, logOutgoing, pause,
  recordDraft, resume, sendBlock, stop, updateReceipt,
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
