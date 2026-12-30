import { expect, it } from "vitest";
import { pastedReply } from "./incoming";
import { blankListing, blankPlan, updateListing, type Listing, type Plan } from "./model";
import { reviewState, savedFromInbox } from "./pendingReplies";
import { replyEvidence, replyReference } from "./replyIdentity";

const vin = "1TEST2345T0000001";
const second = "1TEST2345T0000002";
function car(dealer: string, reference: string | null, stock: string): Listing {
  const item = blankListing();
  return { ...item, vehicle: "Cove", dealer, offer: { ...item.offer, reference: reference ?? stock },
    inventory: {
      source: "dealer", vin: reference, stock, dealerId: dealer, listingId: stock, note: null,
      observed: item.updated, updated: item.updated, terms: "unknown", price: null,
    } };
}
const entry = car("Summit", vin, "S-216");
const plan = { ...blankPlan(), name: "Touring", listings: [entry] };
const other = car("Pine", second, "S-216");
const evidence = (text: string, item = entry, plans: Plan[] = [plan]) => replyEvidence(plans, plan.id, item, text);

it("shows and recognizes both labels on the original ad without accepting stock as a VIN", () => {
  expect(replyReference(entry)).toBe("VIN " + vin + " · Stock S-216");
  for (const phrase of ["Stock S-216.", "Stk. no. s‑216", "Unit #S-216"]) {
    expect(evidence(phrase)).toMatchObject({ conflicts: [], stockOnly: "S-216", reused: false });
    expect(evidence("VIN " + vin + ", " + phrase)).toMatchObject({ conflicts: [], stockOnly: "" });
  }
  expect(evidence("VIN " + vin)).toMatchObject({ conflicts: [], stockOnly: "" });
  expect(evidence("VIN S-216").conflicts).toHaveLength(1);
  expect(evidence("Stock " + vin).conflicts).toHaveLength(1);
  expect(evidence("VIN " + second + ", Stock S-216").conflicts).toEqual(["VIN " + second]);
  expect(evidence("Stock S-216, STK S-218").conflicts).toEqual(["Stock S-218"]);
  expect(evidence("VIN S-216", car("Hill", null, "S-216")).conflicts).toHaveLength(1);
  expect(evidence("Stock S-216", car("Hill", null, "S-216")).stockOnly).toBe("S-216");
});

it("preserves exact stock punctuation, case folding and leading zeroes", () => {
  const item = car("Lake", vin, "001/s.216");
  expect(evidence("Stock #001/S.216.", item).conflicts).toEqual([]);
  for (const phrase of ["Stock #001/S.2160", "Stock #1/S.216", "Stock #001/S216", "Stock #216"]) {
    expect(evidence(phrase, item).conflicts).toHaveLength(1);
  }
  const likeVin = car("Lake", vin, second);
  expect(evidence("Stock " + second, likeVin).stockOnly).toBe(second);
  expect(evidence("Stock 1TEST-2345T0000002", likeVin).conflicts).toHaveLength(1);
});

it("treats archived, copied and manually entered stock numbers as possible conflicts", () => {
  const manual = { ...blankListing(), offer: { ...blankListing().offer, reference: "Stock #S-216" } };
  for (const plans of [
    [{ ...plan, listings: [entry, other] }], [{ ...plan, listings: [entry, manual] }],
    [{ ...plan, archive: [{ listing: other, reason: "sold" as const, at: other.updated }] }],
    [plan, { ...plan, id: blankPlan().id }],
  ]) {
    expect(evidence("Stock S-216", entry, plans).reused).toBe(true);
  }
  expect(evidence("Stock S-216", entry, [plan, { ...plan, id: "sample" }]).reused).toBe(false);
  expect(evidence("Stock S-216", entry, [
    { ...plan, listings: [entry, car("Ocean", second, "S-216.")] },
  ]).reused).toBe(false);
  expect(evidence("Stock S-216.", entry, [
    { ...plan, listings: [entry, car("Ocean", second, "S-216.")] },
  ]).reused).toBe(true);
});

it.each(["7", "COVE", "00.86", "A1--B", "S-216.", "S1/", "1" + "A".repeat(39)])(
  "keeps an exact dealer stock code %s intact as a possible clue", (code) => {
    const item = car("Summit", vin, code);
    const reply = "Stock #" + code + " available by appointment.";
    expect(evidence(reply, item)).toMatchObject({ stockOnly: code, conflicts: [] });
    expect(evidence("VIN #" + code, item).conflicts).toHaveLength(1);
    expect(reviewState({ ...plan, listings: [item] }, [pastedReply(reply)]).waiting).toEqual([item.offer.id]);
  });

it("does not promote the buyer's own added VIN, a sentence fragment or a stock prefix", () => {
  expect(replyEvidence([plan], plan.id, entry, "Stock S-216", "VIN " + vin).stockOnly).toBe("S-216");
  for (const text of ["Stock S-216--12", "Stock S-216/", "Stock S-216__"]) {
    expect(evidence(text).conflicts).toHaveLength(1);
    expect(reviewState(plan, [pastedReply(text)]).waiting).toEqual([]);
  }
  const phrase = "In stock for $29,500. VIN available. Stock is limited. In stock 2027 units.";
  expect(evidence(phrase)).toMatchObject({ stockOnly: "", conflicts: [] });
  expect(reviewState(plan, [pastedReply(phrase)]).waiting).toEqual([]);
  expect(evidence("VIN ABCDEFGHJKLMNPRST, Stock S-216").conflicts).toHaveLength(1);
  expect(evidence("Stock #COVE, VIN " + vin).conflicts).toHaveLength(1);
  expect(evidence("Stock #7, VIN " + vin).conflicts).toHaveLength(1);
});

it("never uses a former stock number when the offer changed its dealer or reference", () => {
  const edited = updateListing(entry, { ...entry, dealer: "Lake" });
  const mismatch = { ...entry, offer: { ...entry.offer, reference: second } };
  for (const item of [edited, mismatch]) {
    expect(replyReference(item)).not.toContain("S-216");
    expect(evidence("Stock S-216", item).conflicts).toHaveLength(1);
    expect(reviewState({ ...plan, listings: [item] }, [pastedReply("Stock S-216")]).waiting).toEqual([]);
  }
});

it("flags all possible pending offers without silently choosing which one to change", () => {
  const both = { ...plan, listings: [entry, other] };
  const ids = both.listings.map((row) => row.offer.id);
  const incoming = pastedReply("Stock S-216 is no longer available.");
  expect(reviewState(both, [incoming]).waiting).toEqual(ids);
  expect(reviewState(both, [{ ...pastedReply("Hello"), alternative: incoming.text }]).waiting).toEqual(ids);
  expect(reviewState(both, [pastedReply("VIN " + vin)]).waiting).toEqual([ids[0]]);
  for (const text of ["VIN S-216", "Stock " + second, "Stock 216", "S-216", "Stock S-216B"]) {
    expect(reviewState(both, [pastedReply(text)]).waiting).toEqual([]);
  }
  const selected = pastedReply("Other message");
  const saved = savedFromInbox(both, undefined, [selected, incoming], selected.id);
  expect(reviewState(saved, []).missing).toEqual(ids);
  expect(JSON.stringify(saved)).not.toContain("no longer available");
});
