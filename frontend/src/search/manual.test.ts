import { describe, expect, it } from "vitest";
import { currentDraft } from "../garage/contact";
import { backup, readBackup } from "../garage/library";
import { blankPlan, exampleId, offerLimit } from "../garage/model";
import { reviewOffers } from "../garage/paymentOptions";
import { duplicates } from "./listings";
import { filePersonal, personalReview, type ManualFields } from "./manual";

const details: ManualFields = {
  url: "https://example.test/cars/S-200", dealer: "Park Motors", vehicle: "2026 Alder Cove",
  reference: "S-200", price: "29200.33", terms: "conditional", note: "Only for previous owners",
};
const plan = () => ({ ...blankPlan(), name: "Family car", location: "77002", budget: "30800" });

describe("a listing brought by the buyer", () => {
  it("puts uncertain prices in private notes and no amount, URL or private condition in the draft or ranking", () => {
    for (const terms of ["conditional", "unknown"] as const) {
      const review = personalReview({ ...details, terms });
      expect(review.draft).toMatch(/2026 Alder Cove.*S-200[\s\S]+itemized out-the-door/);
      expect(review.draft).not.toMatch(/29200|29,200|77002|30,800|previous owners|example\.test/);
      const next = filePersonal(plan(), review, "Please confirm S-200 in writing.");
      const item = readBackup(backup(next)).listings[0];
      expect(item.notes).toContain("$29,200.33");
      expect(item.notes).toContain("Only for previous owners");
      expect(item.offer).toMatchObject({ reference: "S-200", advertised_price: null, quote: null });
      expect(item.inventory).toBeUndefined();
      expect(item.messages).toBeUndefined();
      expect(currentDraft(item, null)?.body).toBe("Please confirm S-200 in writing.");
      expect(item.url).toBe(details.url);
      expect(JSON.stringify(reviewOffers(next))).not.toMatch(/29200|S-200.*example|owners/);
    }
  });
  it("requires explicit evidence for an unconditional price and can omit the draft", () => {
    expect(() => personalReview({ ...details, terms: "unconditional" })).toThrow(/condition/i);
    const review = personalReview({ ...details, terms: "unconditional", note: "" });
    const saved = filePersonal(plan(), review, null).listings[0];
    expect(saved.offer).toMatchObject({ advertised_price: "29200.33", quote: null });
    expect(saved.draft).toBeUndefined();
    expect(saved.notes).toBe("");
    const partial = personalReview({ ...details, price: "", note: "", reference: "", terms: "unknown" });
    expect(partial.listing.offer.advertised_price).toBeNull();
    expect(partial.draft).toContain("VIN");
  });
  it("requires a personal destination, identifies the same seller and handles a second store for one VIN", () => {
    const original = plan();
    const record = personalReview({ ...details, reference: "1TEST2345T0000001" });
    const one = filePersonal(original, record, null);
    for (const changes of [{ url: "", reference: "1test2345t0000001" }, { reference: "" }]) {
      const next = personalReview({ ...details, dealer: " PARK  Motors ", ...changes });
      expect(() => filePersonal(one, next, null)).toThrow(/existing/i);
    }
    const another = personalReview({ ...details, dealer: "Second", url: "", reference: "1test2345t0000001" });
    expect(duplicates(one, another.identity)[0].kind).toBe("shared");
    expect(filePersonal(one, another, null).listings).toHaveLength(2);
    expect(original.listings).toHaveLength(0);
    expect(() => filePersonal({ ...original, id: exampleId }, record, null)).toThrow(/personal/);
    expect(() => filePersonal({ ...original, listings: Array(offerLimit).fill(another.listing) }, record, null)).toThrow(/room/);
  });
  it("never accepts a non-HTTPS page, credentials, invalid money or missing seller", () => {
    for (const url of ["https://person:private@example.test", "http://example.test/", "ftp://example.test", "relative/123"]) {
      expect(() => personalReview({ ...details, url })).toThrow(/HTTPS/);
    }
    for (const price of ["0", "-3", "30.999", "Infinity"]) expect(() => personalReview({ ...details, price })).toThrow(/price/i);
    expect(() => personalReview({ ...details, dealer: " " })).toThrow(/dealer/i);
  });
});
