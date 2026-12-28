import { describe, expect, it } from "vitest";
import { blankListing, blankQuote, type Listing } from "./model";
import { changed, applyReading, validateDocument, exportRows } from "./worksheet";

function reviewed(): Listing {
  return {
    ...blankListing(),
    dealer: "Dealership",
    vehicle: "Sport",
    offer: {
      id: "offer1", reference: "ABC123", advertised_price: "34000",
      quote: { ...blankQuote(), source: "Selling price $34000", selling_price: "34000", reviewed: true },
    },
  };
}

describe("the buyer’s review", () => {
  it("requires new confirmation on material changes, but lets the buyer keep notes", () => {
    const prior = reviewed();
    expect(changed(prior, { notes: "Visit Friday", color: "Blue" }).offer.quote?.reviewed).toBe(false);
    expect(changed(prior, { notes: "Visit Friday", miles_away: 0 }).offer.quote?.reviewed).toBe(true);
    expect(changed(prior, { vehicle: "Base trim" }).offer.quote?.reviewed).toBe(false);
    expect(changed(prior, { offer: { ...prior.offer, reference: "NEW" } }).offer.quote?.reviewed).toBe(false);
    expect(changed(prior, { offer: { ...prior.offer, advertised_price: "33500" } }).offer.quote?.reviewed).toBe(true);
    expect(prior.offer.quote?.reviewed).toBe(true);
  });
  it("replaces old prices without combining quotes or silently switching identity", () => {
    const first = reviewed();
    const draft = applyReading(first, {
      reference: "OTHER", quote: { ...blankQuote(), claimed_otd: "40000", reviewed: true, charges: [] },
    });
    expect(draft.offer.reference).toBe("ABC123");
    expect(draft.offer.quote).toMatchObject({ selling_price: null, claimed_otd: "40000", reviewed: false });
    expect(draft.offer.quote?.charges.map(c => [c.kind, c.amount])).toEqual([["dealer", null], ["government", null]]);
    expect(first.offer.quote?.selling_price).toBe("34000");
  });
  it("accepts plain text but rejects hidden nulls, empty documents and truncated quotes", () => {
    expect(validateDocument("  Quote $30000  \n")).toBe("Quote $30000");
    expect(() => validateDocument("\n")).toThrow(/text/i);
    expect(() => validateDocument("hi\u0000")).toThrow(/text/i);
    expect(() => validateDocument("X".repeat(20001))).toThrow(/20,000/);
  });
});

it("escapes spreadsheet formulas, quotes and embedded separators on export", () => {
  const csv = exportRows([["Dealer", "Vehicle", "Amount"], ["  =cmd", 'A,\n"B"', "31500.25"], ["@Bad", "\t +4", null]]);
  expect(csv).toBe('"Dealer","Vehicle","Amount"\r\n"\'  =cmd","A,\n""B""","31500.25"\r\n"\'@Bad","\'\t +4",""\r\n');
});

it("starts a listing from an ad while keeping any existing advertised price and reference", () => {
  const draft = { quote: blankQuote(), advertised_price: "24590", reference: "A102" };
  const first = applyReading(blankListing(), draft);
  expect(first.offer.advertised_price).toBe("24590");
  expect(first.offer.quote?.selling_price).toBeNull();
  expect(first.offer.quote?.claimed_otd).toBeNull();
  const current = applyReading(reviewed(), draft);
  expect(current.offer.advertised_price).toBe("34000");
  expect(current.offer.reference).toBe("ABC123");
  expect(current.offer.quote?.reviewed).toBe(false);
});
