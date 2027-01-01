import "fake-indexeddb/auto";
import { openDB } from "idb";
import { describe, expect, it } from "vitest";

import { backup, forget, loadLibrary, readBackup, readRecovery, save } from "./library";
import { blankPlan, blankListing, blankQuote, listingSchema, updateListing } from "./model";

function vehicle() {
  return {
    ...blankListing(),
    dealer: "A & B",
    vehicle: "Our next car",
    url: "https://example.org/used-car",
    offer: { id: crypto.randomUUID(), reference: "ABC", advertised_price: "27999", quote: null },
  };
}

describe("local purchases", () => {
  it("rejects malformed dealer links without throwing during safe validation", () => {
    expect(listingSchema.safeParse({ ...vehicle(), url: "https://[" }).success).toBe(false);
  });

  it("retains older purchases while preventing old tabs from losing new fields", async () => {
    const legacy = await openDB("out-the-door", 1, {
      upgrade(db) { db.createObjectStore("purchases", { keyPath: "id" }); },
    });
    const original = { ...blankPlan(), name: "First car", revision: 1, listings: [vehicle()] };
    await legacy.put("purchases", original);
    legacy.close();
    expect(await loadLibrary()).toEqual({ plans: [original], unreadable: 0 });
    await expect(openDB("out-the-door", 1)).rejects.toHaveProperty("name", "VersionError");
    await expect(openDB("out-the-door", 2)).rejects.toHaveProperty("name", "VersionError");
    await expect(openDB("out-the-door", 6)).rejects.toHaveProperty("name", "VersionError");
    await expect(openDB("out-the-door", 7)).rejects.toHaveProperty("name", "VersionError");
    await expect(openDB("out-the-door", 8)).rejects.toHaveProperty("name", "VersionError");
    await expect(openDB("out-the-door", 9)).rejects.toHaveProperty("name", "VersionError");
    await forget(original);
  });

  it("isolates unreadable records and never overwrites or deletes them, even with matching revisions", async () => {
    const good = await save({ ...blankPlan(), name: "Good" });
    const original = await save({ ...blankPlan(), name: "Original", listings: [vehicle()] });
    const bad = { ...original, budget: "-30000" };
    const db = await openDB("out-the-door");
    try {
      await db.put("purchases", bad);
      expect(await loadLibrary()).toEqual({ plans: [good], unreadable: 1 });
      await expect(save(original)).rejects.toThrow(/recovery/i);
      await expect(forget(original)).rejects.toThrow(/recovery/i);
      expect(await db.get("purchases", original.id)).toEqual(bad);
      const next = await save({ ...good, name: "Updated" });
      expect(await loadLibrary()).toEqual({ plans: [next], unreadable: 1 });
      await forget(next);
    } finally {
      await db.delete("purchases", original.id);
      db.close();
    }
  });

  it("recovering an unreadable file cannot make a car win by disconnecting its other price", async () => {
    const car = vehicle();
    const written = { ...blankQuote(), source: "Stock ABC. OTD $30,000", reviewed: true, claimed_otd: "30000" };
    const row = { ...car, offer: { ...car.offer, quote: written }, dealerOption: {
      id: crypto.randomUUID(), dealer: car.dealer, color: car.color, vehicle: car.vehicle, reference: "ABC",
      basis: car.updated, at: car.updated,
      quote: { ...written, source: "Dealer financing only. OTD $29,500. It sold.", claimed_otd: "29500" },
    } };
    const bad = { ...blankPlan(), name: "Damaged", revision: 3, budget: "-1", listings: [row] };
    const db = await openDB("out-the-door");
    try {
      await db.put("purchases", bad);
      const [record] = await readRecovery();
      const recovered = record.candidate!.listings[0];
      expect(recovered.needsNewQuote).toBe(true);
      expect(recovered.dealerOption).toMatchObject({ needsNewQuote: true, detached: true });
      expect(recovered.dealerOption?.quote.reviewed).toBe(false);
      expect(recovered.offer.quote?.reviewed).toBe(false);
      expect(readBackup(backup(record.candidate!)).listings[0].needsNewQuote).toBe(true);
    } finally {
      await db.delete("purchases", bad.id);
      db.close();
    }
  });

  it("only recovers intact offers into a separate unreviewed copy and keeps raw exports private", async () => {
    const good = await save({ ...blankPlan(), name: "Other buyer", listings: [vehicle()] });
    const item = vehicle();
    const quote = { ...blankQuote(), reviewed: true, source: "Original message", claimed_otd: "20450" };
    const intact = { ...item, offer: { ...item.offer, quote } };
    const repeated = vehicle();
    const bad = { ...blankPlan(), name: "Broken", revision: 2, budget: "-1", listings: [
      intact, { ...vehicle(), url: "javascript:alert(1)" }, repeated, repeated, null,
    ] };
    const db = await openDB("out-the-door");
    try {
      await db.put("purchases", bad);
      const records = await readRecovery();
      expect(records).toHaveLength(1);
      const { candidate, file } = records[0];
      expect(candidate?.listings).toHaveLength(1);
      expect(candidate?.listings[0].offer.quote).toEqual({ ...quote, reviewed: false });
      expect(candidate?.id).not.toBe(bad.id);
      expect(candidate?.budget).toBeNull();
      expect(candidate?.revision).toBe(0);
      expect(candidate?.name).toBe("Recovered purchase");
      expect(JSON.parse(file!).record).toEqual(bad);
      expect(file).not.toContain(good.id);
      expect(() => readBackup(file!)).toThrow();
      const stored = await save(candidate!);
      expect(await db.get("purchases", bad.id)).toEqual(bad);
      await forget(stored);
    } finally {
      await db.delete("purchases", bad.id);
      db.close();
      await forget(good);
    }
  });

  it("keeps intact archived cars out of the recovered shortlist and clears their review", async () => {
    await loadLibrary();
    const sold = vehicle();
    const quote = { ...blankQuote(), reviewed: true, claimed_otd: "27500" };
    const intact = { ...sold, offer: { ...sold.offer, quote } };
    const old = { listing: intact, at: sold.updated, reason: "sold" };
    const broken = { ...blankPlan(), name: "", listings: [null], archive: [old, { ...old, listing: 42 }] };
    const db = await openDB("out-the-door");
    try {
      await db.put("purchases", broken);
      const [{ candidate }] = await readRecovery();
      expect(candidate?.listings).toHaveLength(0);
      expect(candidate?.archive).toHaveLength(1);
      expect(candidate?.archive?.[0]).toMatchObject({ reason: "sold", listing: {
        offer: { id: sold.offer.id, quote: { reviewed: false } },
      } });
      await db.put("purchases", { ...broken, listings: [intact] });
      expect((await readRecovery())[0].candidate).toBeNull();
    } finally {
      await db.delete("purchases", broken.id);
      db.close();
    }
  });

  it("handles damaged records that cannot be serialized separately", async () => {
    const db = await openDB("out-the-door");
    const circular: Record<string, unknown> = { id: "broken" };
    circular.self = circular;
    try {
      await db.put("purchases", circular);
      await db.put("purchases", { id: "other", listings: "invalid" });
      expect(await loadLibrary()).toEqual({ plans: [], unreadable: 2 });
      const records = await readRecovery();
      expect(records.map((item) => item.candidate)).toEqual([null, null]);
      expect(records[0].file).toBeNull();
      expect(records[1].file).toContain("invalid");
    } finally {
      await db.delete("purchases", "broken");
      await db.delete("purchases", "other");
      db.close();
    }
  });

  it("keeps browser data after reopening and rejects stale overwrites or deletes", async () => {
    const original = await save({ ...blankPlan(), name: "Family car", listings: [vehicle()] });
    const next = await save({ ...original, location: "Boston" });
    expect((await loadLibrary()).plans).toContainEqual(next);
    await expect(save({ ...original, name: "Wrong version" })).rejects.toThrow(/newer/i);
    await expect(forget(original)).rejects.toThrow(/newer/i);
    await forget(next);
    await expect(save(next)).rejects.toThrow(/deleted/i);
    expect((await loadLibrary()).plans).not.toContainEqual(next);
  });

  it("restores a separate copy, preserving written quotes and guarding against untrusted backups", async () => {
    const first = await save({ ...blankPlan(), name: "Buyer", listings: [vehicle()] });
    const encoded = backup(first);
    const restored = await save(readBackup(encoded));
    expect(restored.id).not.toEqual(first.id);
    expect(restored.listings).toEqual(first.listings);
    expect((await loadLibrary()).plans).toHaveLength(2);
    expect(() => readBackup(encoded.replace("https://example.org/used-car", "javascript:alert(1)"))).toThrow();
    expect(() => readBackup(encoded.replace("27999", "-40000"))).toThrow();
    expect(() => readBackup(JSON.stringify({ version: 300, plan: first }))).toThrow();
    await forget(first);
    await forget(restored);
  });

  it("keeps the previous written offer when a dealer replies and avoids duplicate revisions for notes", () => {
    const listing = vehicle();
    const version = { ...blankQuote(), source: "OTD $28,000", claimed_otd: "28000" };
    const first = updateListing(listing, { ...listing, offer: { ...listing.offer, quote: version } });
    const edited = updateListing(first, { ...first, notes: "Call Monday" });
    expect(edited.history).toHaveLength(0);
    const updated = updateListing(edited, {
      ...edited,
      offer: { ...edited.offer, quote: { ...version, claimed_otd: "27000", source: "Revised OTD $27,000" } },
    });
    expect(updated.history.map((item) => item.quote)).toEqual([version]);
    expect(updated.offer.quote?.claimed_otd).toBe("27000");
  });
});

describe("saved financing options", () => {
  const option = {
    id: crypto.randomUUID(), name: "Bank", saved: new Date().toISOString(),
    loan: { price: "25000.01", down: "0", apr: "4.99", months: 60, extra: "10", trade_value: "0", trade_payoff: "0" },
  };
  const plan = { ...blankPlan(), name: "Family SUV", scenarios: [option] };
  it("restores options with the purchase and accepts backups made before options existed", async () => {
    const original = await save(plan);
    expect(readBackup(backup(original)).scenarios).toEqual([option]);
    const old = JSON.parse(backup(original));
    delete old.plan.scenarios;
    expect(readBackup(JSON.stringify(old)).scenarios).toEqual([]);
    await forget(original);
  });

  it("rejects invalid loan parameters and duplicate option ids instead of breaking comparisons", () => {
    for (const loan of [{ months: 121 }, { apr: "-2" }, { down: "26000" }, { extra: "3.023" }]) {
      expect(() => backup({ ...plan, scenarios: [{ ...option, loan: { ...option.loan, ...loan } }] })).toThrow();
    }
    expect(() => backup({ ...plan, scenarios: [option, { ...option, name: "Dealer" }] })).toThrow();
  });
});
