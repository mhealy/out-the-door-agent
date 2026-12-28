import { describe, expect, it } from "vitest";

import { archiveOffer, removeArchivedOffer, restoreOffer } from "./archive";
import { draftSnapshot, logSent, saveDraft } from "./contact";
import { backup, readBackup } from "./library";
import { blankListing, blankPlan, blankQuote, planSchema } from "./model";
import { TabLibrary } from "./tabLibrary";

const date = "2026-12-23T17:03:04.000Z";
function listing() {
  const base = { ...blankListing(), dealer: "Union", vehicle: "Civic", notes: "Owner only", updated: date };
  const quote = { ...blankQuote(), claimed_otd: "20999.50", source: "First quote." };
  base.offer.quote = { ...quote, reviewed: true, source: "Current quote." };
  base.history = [{ quote, at: date }];
  const request = logSent(base, draftSnapshot(base, null, "clarify", "Is there a fee?"), "2026-12-31", date);
  return saveDraft(request, draftSnapshot(request, null, "followup", "Is the car available?"));
}
function purchase() {
  return { ...blankPlan(), name: "Commuter", listings: [listing(), listing()] };
}

describe("separate active and archived offers", () => {
  it("retains evidence, dates, history, messages and drafts, even with the same dealer twice", () => {
    const plan = purchase();
    const [one, two] = plan.listings;
    const next = archiveOffer(plan, one.offer.id, "sold", date);
    expect(plan.listings).toHaveLength(2);
    expect(next.listings).toEqual([two]);
    expect(next.archive).toEqual([{ listing: one, reason: "sold", at: date }]);
    const copy = readBackup(backup(next));
    expect(JSON.parse(backup(copy)).version).toBe(3);
    expect(copy.archive).toEqual(next.archive);
    expect(copy.id).not.toBe(plan.id);
    expect(restoreOffer(copy, one.offer.id)).toMatchObject({ listings: [two, one] });
    expect(JSON.parse(backup(restoreOffer(copy, one.offer.id))).version).toBe(2);
    expect(removeArchivedOffer(next, one.offer.id)).toEqual({ ...plan, listings: [two] });
    expect(next.archive).toHaveLength(1);
  });

  it("validates the archive and all identities before accepting a backup", () => {
    const original = purchase();
    const plan = archiveOffer(original, original.listings[1].offer.id, "other");
    const [row] = plan.archive!;
    for (const archive of [
      [row, row], [{ ...row, listing: original.listings[0] }], [{ ...row, listing: null }],
      [{ ...row, reason: "not a reason" }], [{ ...row, at: "Tuesday" }],
    ]) expect(planSchema.safeParse({ ...plan, archive }).success).toBe(false);
    expect(() => archiveOffer(plan, row.listing.offer.id, "other")).toThrow();
    expect(() => removeArchivedOffer(plan, original.listings[0].offer.id)).toThrow();
    expect(() => restoreOffer(plan, "absent")).toThrow();
  });

  it("never discards an older offer to free space", () => {
    const full = { ...purchase(), listings: Array.from({ length: 25 }, listing) };
    const closed = archiveOffer(full, full.listings[0].offer.id, "terms");
    const atCapacity = { ...closed, listings: [...closed.listings, listing()] };
    expect(planSchema.safeParse(atCapacity).success).toBe(true);
    expect(() => restoreOffer(atCapacity, full.listings[0].offer.id)).toThrow(/25/);
    const archive = Array.from({ length: 25 }, () => ({ ...closed.archive![0], listing: listing() }));
    const stocked = { ...full, archive };
    expect(() => archiveOffer(stocked, full.listings[0].offer.id, "sold")).toThrow(/25/);
    expect(planSchema.safeParse({ ...stocked, archive: [...archive, closed.archive![0]] }).success).toBe(false);
  });

  it("prevents a stale edit in another window from reviving a sold car", () => {
    const library = new TabLibrary();
    const old = library.save(purchase());
    const first = old.listings[0];
    const current = library.save(archiveOffer(old, first.offer.id, "sold"));
    expect(() => library.save(old)).toThrow(/newer version/i);
    expect(library.all()).toEqual([current]);
  });
});
