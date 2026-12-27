import { describe, expect, it } from "vitest";

import { blankListing, blankPlan, blankQuote, type Listing } from "./model";
import { clearHistoryText, findDetails, removeDetails, restoreSelection } from "./privacy";

describe("reviewing an import on the current device", () => {
  const updated = "2026-05-01T12:00:00Z";
  const quote = { ...blankQuote(), reviewed: true, source: "Email buyer@example.org. OTD $40,000", claimed_otd: "40000" };
  const saved = { ...blankListing(), vehicle: "Atlas", dealer: "One", updated, quoteAt: updated,
    offer: { id: "car", reference: "ABC123", advertised_price: "37500", quote } };
  const alternative = { ...saved, dealer: "Two", offer: { ...saved.offer, id: "two" } };
  const archived = { ...saved, dealer: "Old", offer: { ...saved.offer, id: "archived" } };
  const plan = { ...blankPlan(), name: "My car", budget: "41000", listings: [saved, alternative],
    archive: [{ listing: archived, at: updated, reason: "sold" as const }] };
  it("leaves the original intact and omits selected records from the new copy", () => {
    const changed = restoreSelection(plan, { excluded: ["two"], omitBudget: true, text: new Map([["car", "OTD $40,000"]]) });
    expect(changed.budget).toBeNull();
    expect(changed.listings).toHaveLength(1);
    const [car] = changed.listings;
    expect(car.offer.quote).toEqual({ ...quote, reviewed: false, source: "OTD $40,000" });
    expect(car.quoteAt ?? car.updated).not.toBe(updated);
    expect(JSON.stringify(car)).not.toContain("buyer@");
    expect(car.history).toHaveLength(0);
    expect(changed.archive).toEqual(plan.archive);
    expect(plan.listings[0]).toEqual(saved);
    expect(plan.listings).toHaveLength(2);
    expect(plan.budget).toBe("41000");
  });
  it("does not demote or edit intact quotes, even if their text was viewed", () => {
    const same = restoreSelection(plan, { excluded: [], omitBudget: false, text: new Map([["car", quote.source]]) });
    expect(same).toEqual(plan);
    expect(restoreSelection(plan, { excluded: [], omitBudget: true, text: new Map([["car", ""]]) })
      .listings[0].offer.quote).toMatchObject({ source: "", reviewed: false });
  });
});

describe("redacting a local transcript", () => {
  const original = "📋 Email t.buyer+dad@example.test or T.Buyer+dad@example.test.\n" +
    "Text +1 (718) 555-0149 ext. 52. SSN: 000-12-3456.\nSelling price $23,000. Tax $1,000.";
  it("can select individual occurrences without altering the rest of a quote", () => {
    const found = findDetails(original);
    expect(found.map((v) => v.type)).toEqual(["Email", "Email", "Phone", "Social Security number"]);
    expect(found.map(({ start, end }) => original.slice(start, end))).toEqual([
      "t.buyer+dad@example.test", "T.Buyer+dad@example.test", "+1 (718) 555-0149 ext. 52", "000-12-3456",
    ]);
    expect(removeDetails(original, [found[2], found[0]])).toBe(
      "📋 Email [email removed] or T.Buyer+dad@example.test.\n" +
      "Text [phone removed]. SSN: 000-12-3456.\nSelling price $23,000. Tax $1,000.",
    );
    expect(removeDetails(original, found)).not.toMatch(/@|0149|3456/);
    expect(removeDetails(original, [])).toBe(original);
  });

  it("recognizes common US contact formats without consuming punctuation", () => {
    const phones = ["(415) 555-0123", "415.555.0123", "415-555-0123 x42", "415 555 0123", "1-415-555-0123", "4155550123"];
    for (const value of phones) {
      const text = "Contact: " + value + ". $250.";
      expect(removeDetails(text, findDetails(text))).toBe("Contact: [phone removed]. $250.");
    }
    const multiple = "a@dealer.test,b@example.org\nEmail: <c@cars.example>";
    expect(removeDetails(multiple, findDetails(multiple))).toBe("[email removed],[email removed]\nEmail: <[email removed]>");
  });

  it("preserves VINs, stock labels, dates, dollar amounts, APRs and ambiguous noncontacts", () => {
    const safe = [
      "Stock #415-555-0123. Stock: 4155550123. Stk. No. 000-12-3456.",
      "VIN 1HGCM82633A004352. ID-A4155550123B. $4155550123. 415 555 0123% APR.",
      "2026-12-31. Dealer fee $225. Tax $2,150. OTD $23,499.99 with 5.25% APR.",
      "123-45-6789 unlabelled. These may just be stock codes.",
    ];
    for (const value of safe) expect(findDetails(value)).toEqual([]);
  });

  it("does not apply stale edits or silently truncate a long quote", () => {
    const found = findDetails(original);
    expect(() => removeDetails("Earlier " + original, found)).toThrow(/changed/);
    expect(() => removeDetails(original, [found[0], found[0]])).toThrow(/changed/);
    const max = "a@b.co " + "x".repeat(19_993);
    expect(() => removeDetails(max, findDetails(max))).toThrow(/20,000/);
  });
});

describe("clearing the earlier dealer text", () => {
  it("retains current evidence, recorded amounts, dates, messages and private notes", () => {
    const quote = { ...blankQuote(), reviewed: true, source: "Prior email", selling_price: "24750" };
    const listing: Listing = {
      ...blankListing(), notes: "My plan", messages: [],
      offer: { id: "a", advertised_price: null, reference: "A-31", quote: { ...quote, source: "New email" } },
      history: [ { at: "2026-12-15T12:00:00Z", quote }, { at: "2026-12-12T12:00:00Z", quote } ],
    };
    const clean = clearHistoryText(listing);
    expect(clean).toEqual({ ...listing, history: listing.history.map((item) => ({
      ...item, quote: { ...item.quote, source: "" },
    })) });
    expect(clearHistoryText(clean)).toEqual(clean);
    expect(listing.history[0].quote.source).toBe("Prior email");
  });
});
