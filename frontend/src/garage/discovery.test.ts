import { describe, expect, it } from "vitest";
import { blankListing, blankQuote } from "./model";
import type { Entry } from "./workspace";
import { draftSnapshot, logSent } from "./contact";
import { findOffers } from "./offerSearch";
import { deadline, nextOffers, offerName, referenceHint } from "./discovery";

const today = "2028-02-28";

function car(id: string, day: string | null, rank: number | null = 1): Entry {
  return {
    ...blankListing(), dealer: "São José · Honda", color: "Deep sea blue", vehicle: "2026 Civic Sport",
    notes: "Hillcrest inspection",
    offer: { id, advertised_price: null, reference: "Stock #B‑037",
      quote: { ...blankQuote(), source: "Private letter", reviewed: true } },
    check: {
      id, rank, status: rank ? "ready" : "incomplete", effective_terms: "cash", evidence: {},
      issues: rank ? [] : [{ code: "review", detail: "Please review", request: null }],
      valid_through: day, calculated_total: "24000", difference: "0", budget_remaining: rank ? "0" : null,
      delta_from_listing: null,
      subtotals: { dealer: "100", government: "800", addon: null, optional: null, credit: null },
    },
  };
}
const first = car("first", null);
const second = car("second", "2028-02-29", 2);
second.color = "Gray";
second.offer.reference = "VIN 1HGCM82633A004352";
second.check.budget_remaining = "-0.01";
const conditional = car("other", today, null);
conditional.check.status = "conditional";
conditional.check.issues[0].code = "conditional";
conditional.dealer = "Riverside";
const expired = car("old", "2028-02-27", null);
expired.check.status = "expired";
expired.check.issues[0].code = "expired";
const entries = [second, first, conditional, expired];
const ids = (found: Entry[]) => found.map((e) => e.offer.id);
const find = (text = "", filter = "all", sort = "rank") => findOffers(entries, today, { text, filter, sort });

describe("finding a specific vehicle", () => {
  it("finds a retained stock number alongside the primary VIN without searching source notes", () => {
    const offer = { ...second, inventory: {
      source: "dealer" as const, dealerId: "hiddenId", listingId: "linkKey", stock: "S-216", vin: "1HGCM82633A004352",
      price: "30900", terms: "conditional" as const, note: "Loyalty", observed: "2028-01-31T12:00:00Z", updated: "2028-01-30T18:00:00Z",
    } };
    const search = (text: string) => findOffers([offer, first], today, { text, filter: "all", sort: "rank" }).visible;
    for (const term of ["S-216", "stock S 216", "vin 4352 stock 216", "VIN 4352"]) {
      expect(ids(search(term))).toEqual(["second"]);
    }
    for (const term of ["vin 216", "stock 4352", "Loyalty", "hiddenId", "linkKey"]) expect(search(term)).toEqual([]);
  });

  it("supports combined dealer, color, vehicle and punctuated stock or VIN searches", () => {
    expect(ids(find("Civic SAO JOSE b037 blue").visible)).toEqual(["first", "old"]);
    expect(ids(find("stock # B-037").visible)).toEqual(["first", "other", "old"]);
    expect(ids(find("b  037").visible)).toEqual(["first", "other", "old"]);
    expect(ids(find("vin 1hgcm8-2633A004352").visible)).toEqual(["second"]);
    expect(ids(find("4352").visible)).toEqual(["second"]);
    expect(ids(find("gray #B037").visible)).toEqual([]);
    expect(ids(find("   ").visible)).toEqual(["first", "second", "other", "old"]);
  });
  it("binds stock or VIN digits to the identifier even when every listing has the same year", () => {
    expect(ids(find("202").visible)).toEqual(["first", "second", "other", "old"]);
    for (const term of ["stock 202", "STK. #202", "stock:202", "VIN 202", "VIN Honda", "stock Honda"]) {
      expect(ids(find(term).visible), term).toEqual([]);
    }
    for (const term of ["VIN 4352", "vin:4352", "VIN ending in 4352", "Vin # 004-352", "Honda VIN 4352 gray"]) {
      expect(ids(find(term).visible), term).toEqual(["second"]);
    }
    expect(ids(find("stock 4352").visible)).toEqual([]);
    expect(ids(find("VIN 037").visible)).toEqual([]);
    expect(ids(find("stk 037 Riverside").visible)).toEqual(["other"]);
    expect(ids(find("stock 037").visible)).toEqual(["first", "other", "old"]);
    expect(ids(find("VIN").visible)).toEqual(["second"]);
    expect(ids(find("stock").visible)).toEqual(["first", "other", "old"]);
  });

  it("can narrow an ambiguous year fragment without merging two dealers' stock codes", () => {
    function entry(id: string, code: string): Entry {
      const item = car(id, null);
      item.dealer = id;
      item.offer.reference = code;
      return item;
    }
    const cars = [
      entry("Red", "HH-202"), entry("Pine", "HH-203"), entry("Oak", "Stock #HH-202"),
      entry("Elm", "VIN 1HGCM82633A004352"), entry("Lake", "STK 1HGCM82633A004352"),
    ];
    const result = (text: string) => findOffers(cars, today, { text, sort: "rank", filter: "all" });
    for (const term of ["stock 202", "stock#202", "STK: HH202", "Stock HH 202"]) {
      expect(ids(result(term).visible), term).toEqual(["Red", "Oak"]);
    }
    expect(ids(result("red stock 202").visible)).toEqual(["Red"]);
    expect(ids(result("stock 4352").visible)).toEqual(["Lake"]);
    expect(ids(result("VIN 4352").visible)).toEqual(["Elm"]);
    expect(ids(result("VIN 1HGCM82633A 004352").visible)).toEqual(["Elm"]);
    expect(cars[2].offer.reference).toBe("Stock #HH-202");
    expect(result("202").visible).toHaveLength(5);
  });

  it("treats gray and grey as aliases only in a color, without changing the original", () => {
    expect(ids(find("GREY 4352").visible)).toEqual(["second"]);
    const paint = { ...first, color: "Metallic Grey Pearl", dealer: "Hilltop" };
    const name = { ...conditional, color: "Blue", dealer: "Grey Auto", offer: { ...conditional.offer, reference: "Grey-10" } };
    const cars = [paint, name];
    const result = (text: string) => ids(findOffers(cars, today, { text, sort: "rank", filter: "all" }).visible);
    expect(result("gray")).toEqual(["first"]);
    expect(result("grey")).toEqual(["first", "other"]);
    expect(result("stock gray10")).toEqual([]);
    expect(result("stock grey10")).toEqual(["other"]);
    expect(paint.color).toBe("Metallic Grey Pearl");
  });

  it("respects an explicit VIN label on a saved fragment without upgrading it to a full VIN", () => {
    const records = [
      { ...first, offer: { ...first.offer, reference: "VIN ending in 004352" } },
      { ...second, offer: { ...second.offer, reference: "stock 004352" } },
    ];
    const findHere = (text: string) => ids(findOffers(records, today, { text, sort: "rank", filter: "all" }).visible);
    expect(findHere("stock 4352")).toEqual(["second"]);
    expect(findHere("VIN ending 4352")).toEqual(["first"]);
    expect(findHere("4352")).toEqual(["first", "second"]);
    expect(records[0].offer.reference).toBe("VIN ending in 004352");
  });

  it("only offers a shortcut when the visible rows can be narrowed by a reference", () => {
    expect(find("26").refinements).toEqual(["VIN"]);
    expect(find("26", "budget").refinements).toEqual([]);
    expect(find("202").refinements).toEqual([]);
    expect(find("037").refinements).toEqual([]);
    expect(find("vin 4352").refinements).toEqual([]);
    expect(find("gray").refinements).toEqual([]);
    expect(find("").refinements).toEqual([]);
  });
  it("keeps private notes and dealer correspondence out of the index", () => {
    for (const term of ["Hillcrest", "letter", "24000", "2028"]) expect(find(term).visible).toHaveLength(0);
  });
  it("distinguishes two cars at one dealership outside the filtered list", () => {
    expect(offerName(second, entries)).toBe("São José · Honda · VIN · 004352");
    expect(offerName(first, [first, conditional])).toBe(first.dealer);
    expect(offerName(conditional, entries)).toBe("Riverside");
    const plain = { ...first, offer: { ...first.offer, reference: "" } };
    expect(offerName(plain, [plain, second])).toContain("Deep sea blue");
  });
  it("shows a short VIN suffix or the printed stock code without changing the reference", () => {
    expect(referenceHint(second.offer.reference)).toBe("VIN · 004352");
    expect(referenceHint("S-004352")).toBe("S-004352");
    expect(referenceHint("Stock #B‑037")).toBe("B-037");
    expect(referenceHint("STK 1HGCM82633A004352")).not.toContain("VIN");
    expect(referenceHint("")).toBe("");
  });
});

describe("view filters", () => {
  it("uses the original verified rank and budget, including a one-cent miss and exact tie", () => {
    expect(ids(find("", "comparable").visible)).toEqual(["first", "second"]);
    expect(ids(find("", "budget").visible)).toEqual(["first"]);
    expect(find("gray", "comparable").visible[0].check.rank).toBe(2);
    expect(find("gray", "comparable").counts.comparable).toBe(1);
    expect(find("gray", "comparable").counts.budget).toBe(0);
    expect(ids(find("", "conditional").visible)).toEqual(["other"]);
    expect(ids(find("", "expired").visible)).toEqual(["old"]);
    expect(ids(entries)).toEqual(["second", "first", "other", "old"]);
  });
  it("separates current requests from closed and superseded conversations", () => {
    const saved = logSent(first, draftSnapshot(first, "24000", "confirm", "Is it available?"), today);
    const open = { ...first, ...saved };
    const changed = { ...open, vehicle: "Another car" };
    const closed = { ...open, messages: [{ ...open.messages![0], outcome: {
      kind: "closed" as const, at: first.updated, note: "",
    } }] };
    expect(findOffers([changed, open, closed, conditional], today,
      { text: "", filter: "waiting", sort: "rank" }).visible).toEqual([open]);
  });
});

describe("written deadlines", () => {
  it("uses the check’s inclusive date even across leap day and the end of a year", () => {
    expect(deadline(first.check, today)).toBeNull();
    expect(deadline(expired.check, today)).toBeNull();
    expect(deadline(conditional.check, today)).toBe("Ends today");
    expect(deadline(second.check, today)).toBe("Ends tomorrow");
    expect(deadline(car("a", "2028-03-02").check, today)).toBe("Ends Mar 2");
    expect(deadline(car("b", "2028-03-03").check, today)).toBeNull();
    expect(deadline(car("x", "2029-01-01").check, "2028-12-31")).toBe("Ends tomorrow");
    expect(ids(find("", "soon").visible)).toEqual(["second", "other"]);
    expect(ids(find("", "all", "deadline").visible)).toEqual(["other", "second", "old", "first"]);
  });
  it("keeps unclear dates out of the soon group even with a second known limit", () => {
    const ambiguous = car("missing", today, null);
    ambiguous.check.issues[0].code = "deadline";
    expect(deadline(ambiguous.check, today)).toBeNull();
    expect(ids(nextOffers([ambiguous], today))).toEqual(["missing"]);
  });
  it("puts time-sensitive steps first without duplicating follow-ups or inventing a deadline", () => {
    const pending = car("pending", today);
    pending.draft = draftSnapshot(pending, "24000", "confirm", "Is it available?");
    const bare = car("bare", null, null);
    bare.check.status = "listing";
    expect(ids(nextOffers([bare, first, expired, pending, second, conditional], today)))
      .toEqual(["other", "second", "old", "bare"]);
  });
});
