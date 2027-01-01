import "fake-indexeddb/auto";
import { openDB } from "idb";
import { expect, it } from "vitest";
import { pasteMail } from "../shopping/email";
import { addContact, beginShopping, capture, dismissHeld, matchHeld, matchSuggestion, reopenHeld, stop } from "../shopping/workflow";
import { restoreOffer } from "./archive";
import { backupStatus, forReference, pricesAtRisk } from "./backupReview";
import { backup, forget, loadLibrary, openBackup, readBackup, save } from "./library";
import { blankListing, blankPlan, blankQuote, updateListing, type Listing, type Plan } from "./model";
import { garageBlock } from "./outreach";
import { activeOption, reviewOffers } from "./paymentOptions";
import { restoreSelection } from "./privacy";
import { TabLibrary } from "./tabLibrary";

const address = "west@dealer.example";
function car(id: string, reference: string): Listing {
  const quote = { ...blankQuote(), claimed_otd: "30500", source: "Stock " + reference + ". OTD $30,500.", reviewed: true };
  return { ...blankListing(), dealer: id, vehicle: "Alder Cove",
    offer: { id, reference, quote, advertised_price: null } };
}

function purchase(): Plan {
  const west = car("West", "QT-17");
  west.dealerOption = { id: crypto.randomUUID(), basis: west.updated, at: west.updated, color: "",
    dealer: west.dealer, vehicle: west.vehicle, reference: "QT-17",
    quote: { ...west.offer.quote!, claimed_otd: "29500", source: "Stock QT-17. OTD $29,500 with our loan.", terms: "finance" } };
  const inbox = beginShopping({ ...blankPlan(), name: "Shopping", listings: [west],
    archive: [{ listing: car("East", "QT-22"), reason: "paused", at: west.updated }] },
  { mode: "manual", address: "buyer@buyer.example", zip: "85004" });
  return addContact(inbox, "West", address);
}

const change = (plan: Plan) => capture(plan, [pasteMail(address, "PRIVATE-NEWER. Stock QT-17 now $31,500.")]).plan;
const version = (plan: Plan, revision: number) => ({ ...plan, revision });

it("compares only the exact purchase and checks evidence before assigning a new ID", async () => {
  const older = await save(purchase());
  const text = backup(older);
  const different = await save(change({ ...older, id: crypto.randomUUID(), revision: 0 }));
  const same = await openBackup(text);
  expect(same.copy.id).not.toBe(older.id);
  expect(same.copy.revision).toBe(0);
  expect(same.origin.current?.id).toBe(older.id);
  expect(backupStatus(same)).toBe("match");
  const current = await save(change(older));
  const result = await openBackup(text);
  expect(backupStatus(result)).toBe("older");
  expect(result.origin.current).toEqual(current);
  expect(backup(result.copy)).not.toContain("PRIVATE-NEWER");
  await forget(current);
  expect(backupStatus(await openBackup(text))).toBe("unknown");
  await forget(different);
});

it("holds conflicting evidence even at equal or higher file revisions, including stops and archived cars", async () => {
  const before = await save(purchase());
  const archive = structuredClone(before);
  archive.archive![0].listing.offer.quote!.source = "Stock QT-22. Sold.";
  for (const plan of [stop(before), change(before), archive, version(change(before), 800),
    { ...before, location: "New registration area" }]) {
    expect(backupStatus(await openBackup(backup(plan)))).toBe("different");
  }
  const settings = await save({ ...before, budget: "23000", name: "Renamed" });
  expect(backupStatus(await openBackup(backup(before)))).toBe("settings");
  await forget(settings);
});

it("checks connected records before removing access, preserving stop decisions and disabling drafts", async () => {
  const plan = purchase();
  plan.shopping!.mode = "connected";
  const original = await save(plan);
  const file = backup(original);
  const checked = await openBackup(file);
  expect(backupStatus(checked)).toBe("match");
  expect(checked.copy.shopping).toMatchObject({ mode: "copy", phase: "stopped" });
  expect(checked.origin.current?.shopping?.mode).toBe("connected");
  expect(checked.file.shopping?.mode).toBe("connected");
  await forget(original);
});

for (const omitMail of [true, false]) it("keeps both prices and outreach off through re-export, omit mail " + omitMail, () => {
  const source = purchase();
  expect(activeOption(source.listings[0])).toBeDefined();
  const text = backup(source);
  const selected = restoreSelection(readBackup(text), { omitMail, excluded: [], text: new Map(), omitBudget: false });
  const copy = forReference(selected, new Set(["West", "East"]));
  expect(copy.name).toBe("Backup · Shopping");
  expect(backup(source)).toBe(text);
  const saved = backup(copy);
  expect(JSON.parse(saved).version).toBeGreaterThanOrEqual(12);
  const again = restoreOffer(readBackup(saved), "East");
  expect(again.listings).toHaveLength(2);
  expect(again.shopping?.phase ?? again.outreach).toBe("stopped");
  expect(!!again.shopping).toBe(!omitMail);
  for (const item of again.listings) {
    expect(item.needsNewQuote).toBe(true);
    expect(item.offer.quote?.reviewed).toBe(false);
    expect(garageBlock(again, item)).toBe("Outreach ended");
    expect(activeOption(item)).toBeUndefined();
  }
  expect(again.listings.find((item) => item.dealer === "West")?.dealerOption).toMatchObject({
    detached: true, needsNewQuote: true, quote: { reviewed: false },
  });
  expect(reviewOffers(again).some((offer) => offer.quote?.reviewed)).toBe(false);
});

it("rechecks the saved original inside the write even when it appeared or disappeared after preview", async () => {
  const before = purchase();
  const file = backup(before);
  const missing = await openBackup(file);
  const first = await save(before);
  await expect(save(missing.copy, undefined, missing.origin)).rejects.toThrow(/changed.*restore/i);
  const checked = await openBackup(backup(first));
  const later = await save(stop(first));
  await expect(save(checked.copy, undefined, checked.origin)).rejects.toThrow(/changed.*restore/i);
  expect((await loadLibrary()).plans).toEqual([later]);
  const final = await openBackup(backup(later));
  await forget(later);
  await expect(save(final.copy, undefined, final.origin)).rejects.toThrow(/changed.*restore/i);
  expect((await loadLibrary()).plans).toEqual([]);
});

it("allows reference recovery when a same-ID record is unreadable and protects the original", async () => {
  const valid = await save(purchase());
  const bad = { ...valid, name: "" };
  const db = await openDB("out-the-door");
  try {
    await db.put("purchases", bad);
    const checked = await openBackup(backup(valid));
    expect(backupStatus(checked)).toBe("unreadable");
    const copy = await save(forReference(checked.copy, pricesAtRisk(checked)), undefined, checked.origin);
    expect(copy.shopping?.phase).toBe("stopped");
    expect(await db.get("purchases", valid.id)).toEqual(bad);
    await forget(copy);
  } finally {
    await db.delete("purchases", valid.id);
    db.close();
  }
});

it("requires the reviewed tab version in the portable edition too", () => {
  const tab = new TabLibrary();
  const first = tab.save(purchase());
  const file = readBackup(backup(first));
  const expected = { id: first.id, current: first };
  const later = tab.save(stop(first));
  expect(() => tab.save(file, undefined, expected)).toThrow(/changed.*restore/i);
  expect(tab.all()).toEqual([later]);
});

it("keeps an identical unrelated car and holds a car named by another seller, even after excluding the sender", async () => {
  const plan = purchase();
  plan.listings.push(car("North", "AB-92"), car("South", "XY-40"));
  const before = await save(plan);
  const text = backup(before);
  const revised = await save(capture(before, [pasteMail(address, "West is here at $31,500. AB-92 sold.")]).plan);
  const checked = await openBackup(text);
  const held = pricesAtRisk(checked);
  expect(held).toEqual(new Set(["West", "North"]));
  const selected = restoreSelection(checked.copy, {
    omitMail: true, excluded: ["West"], omitBudget: false, text: new Map(),
  });
  const copy = forReference(selected, held);
  expect(copy.listings.filter((car) => car.needsNewQuote).map((row) => row.dealer)).toEqual(["North"]);
  expect(reviewOffers(readBackup(backup(copy))).filter((item) => item.quote?.reviewed).map((row) => row.id)).toEqual(["South"]);
  expect(backup(copy)).not.toMatch(/31,500|West|AB-92 sold/);
  await forget(revised);
});

it("never keeps a price for a removed car or an offer restored from the wrong side of the archive", async () => {
  const first = await save(purchase());
  const text = backup(first);
  const next = await save({ ...restoreOffer(first, "East"), listings: [first.archive![0].listing] });
  expect(pricesAtRisk(await openBackup(text))).toEqual(new Set(["West", "East"]));
  await forget(next);
});

it("keeps a buyer's stop separate from the unchanged price and drops the inbox draft", async () => {
  const plan = purchase();
  plan.shopping!.threads[0].draft = { subject: "An earlier request", body: "PRIVATE-DRAFT", source: null };
  const first = await save(plan);
  const text = backup(first);
  const after = structuredClone(first);
  after.shopping!.threads[0].closed = true;
  delete after.shopping!.threads[0].draft;
  const current = await save(after);
  const checked = await openBackup(text);
  expect(backupStatus(checked)).toBe("older");
  expect(pricesAtRisk(checked).size).toBe(0);
  const copy = forReference(checked.copy, pricesAtRisk(checked));
  expect(copy.shopping?.phase).toBe("stopped");
  expect(copy.listings[0].needsNewQuote).toBeUndefined();
  expect(backup(copy)).not.toContain("PRIVATE-DRAFT");
  await forget(current);
});

for (const decision of ["pending", "ignored"] as const) it("retains the " + decision + " reply as history in a protected copy", () => {
  const plan = change(purchase());
  const message = plan.shopping!.threads[0].messages[0];
  message.decision = decision;
  if (decision === "pending") plan.shopping!.threads[0].previousDraft = { body: "PRIVATE-DRAFT", subject: "Draft" };
  const file = backup(plan);
  const selected = readBackup(file);
  const copy = readBackup(backup(forReference(selected, new Set(["West"]))));
  expect(copy.shopping!.threads[0].messages[0]).toMatchObject({ id: message.id, decision: "superseded", body: message.body });
  expect(backup(copy)).not.toContain("PRIVATE-DRAFT");
  expect(backup(plan)).toBe(file);
  expect(selected.shopping!.threads[0].messages[0].decision).toBe(decision);
});

it("cannot file held history as the latest price after dismiss, reopen, or another restore", () => {
  const mail = { ...pasteMail("other@dealer.example", "Stock QT-17. Out the door $29,000."),
    byHand: undefined, messageId: "<west@dealer.example>" };
  const plan = capture(purchase(), [mail]).plan;
  expect(matchSuggestion(plan, plan.shopping!.held[0])?.listingId).toBe("West");
  const copy = forReference(plan, new Set(["West"]));
  const file = backup(dismissHeld(copy, mail.id));
  expect(JSON.parse(file).version).toBe(13);
  const next = reopenHeld(readBackup(file), mail.id);
  for (const saved of [copy, next]) {
    expect(saved.shopping!.held[0].message.body).toBe(mail.body);
    expect(matchSuggestion(saved, saved.shopping!.held[0])).toBeUndefined();
    expect(() => matchHeld(saved, mail.id, "West")).toThrow();
  }
  expect(matchSuggestion(plan, plan.shopping!.held[0])?.listingId).toBe("West");
});

it("a private note or new driving distance alone cannot turn the same worksheet into a lost dealer decision", async () => {
  const first = await save(purchase());
  const file = backup(first);
  const west = first.listings[0];
  const note = updateListing(west, { ...west, notes: "Private visit", miles_away: 50, url: "https://dealer.example" });
  const later = await save({ ...first, listings: [note] });
  expect(backupStatus(await openBackup(file))).toBe("settings");
  const changed = await save({ ...later, listings: [{ ...note, dealer: "Another dealer" }] });
  expect(pricesAtRisk(await openBackup(file))).toEqual(new Set(["West"]));
  await forget(changed);
});

it("a later sale recorded in the archive cannot disappear when restoring an earlier reason", async () => {
  const first = await save(purchase());
  const earlier = backup(first);
  const later = await save({ ...first, archive: [{ ...first.archive![0], reason: "sold" }] });
  const checked = await openBackup(earlier);
  const prices = pricesAtRisk(checked);
  expect(prices).toEqual(new Set(["East"]));
  const active = restoreOffer(forReference(checked.copy, prices), "East");
  expect(active.listings.find((row) => row.dealer === "East")?.needsNewQuote).toBe(true);
  await forget(later);
});
