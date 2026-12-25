import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";

import { backup, forget, loadPlans, readBackup, save } from "./library";
import { blankPlan, blankListing, blankQuote, updateListing } from "./model";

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
  it("keeps browser data after reopening and rejects stale overwrites or deletes", async () => {
    const original = await save({ ...blankPlan(), name: "Family car", listings: [vehicle()] });
    const next = await save({ ...original, location: "Boston" });
    expect(await loadPlans()).toContainEqual(next);
    await expect(save({ ...original, name: "Wrong version" })).rejects.toThrow(/newer/i);
    await expect(forget(original)).rejects.toThrow(/newer/i);
    await forget(next);
    await expect(save(next)).rejects.toThrow(/deleted/i);
    expect(await loadPlans()).not.toContainEqual(next);
  });

  it("restores a separate copy, preserving written quotes and guarding against untrusted backups", async () => {
    const first = await save({ ...blankPlan(), name: "Buyer", listings: [vehicle()] });
    const encoded = backup(first);
    const restored = await save(readBackup(encoded));
    expect(restored.id).not.toEqual(first.id);
    expect(restored.listings).toEqual(first.listings);
    expect(await loadPlans()).toHaveLength(2);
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
