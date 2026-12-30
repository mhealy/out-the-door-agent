import { describe, expect, it } from "vitest";
import { blankListing, blankPlan, blankQuote, offerLimit, type Plan } from "../garage/model";
import { addContact, beginShopping, draftFor, pause, stop } from "./workflow";
import { prepareContacts } from "./shortlist";

function saved(id = "west", reference = "West-01") {
  const car = blankListing();
  return {
    ...car, dealer: "West Motors", vehicle: "2027 Cove", notes: "Private maximum $31,000",
    url: "https://example.com/listing",
    offer: { ...car.offer, id, reference, quote: { ...blankQuote(), claimed_otd: "31000" } },
  };
}
const buyer = "test@shopping.example";
const email = "west@dealer.example";
const east = "Eastern Auto | Stock: EA-175 | East@dealer.example";
function setup(listings = [saved()]) {
  return beginShopping({ ...blankPlan(), name: "Replace car", listings },
    { mode: "connected", address: buyer, zip: "77002" });
}
const one = new Map([["west", email]]);
const none = new Map<string, string>();
const row = (plan: Plan, text: string) => prepareContacts(plan, none, text, "Cove");

describe("prepare a contact list for review", () => {
  it("keeps saved listings intact, ignores skipped cars and creates separate drafts without any approvals", () => {
    const plan = setup([saved(), saved("skip", "QT-22")]);
    const result = prepareContacts(plan, new Map([...one, ["skip", " "]]),
      " \r\n" + east + "\r\nHighland, Inc.\tWX-389\tquote@dealer.example\t2028 Mesa EX\r\n", "2027 Cove");
    expect(result.plan.listings.slice(0, 2)).toEqual(plan.listings);
    expect(plan.listings).toHaveLength(2);
    expect(plan.shopping!.threads).toHaveLength(0);
    expect(result.created).toEqual(result.plan.shopping!.threads);
    expect(result.created.map((car) => [car.dealer, car.vehicle, car.reference, car.recipient])).toEqual([
      ["West Motors", "2027 Cove", "WEST-01", email],
      ["Eastern Auto", "2027 Cove", "EA-175", "East@dealer.example"],
      ["Highland, Inc.", "2028 Mesa EX", "WX-389", "quote@dealer.example"],
    ]);
    for (const item of result.created) {
      expect(item.messages).toEqual([]);
      expect(item.outgoing).toEqual([]);
      const draft = draftFor(result.plan, item.listingId);
      expect(draft.body).toContain(item.reference);
      expect(draft.body).not.toMatch(/31,000|@dealer/);
    }
    const second = prepareContacts(result.plan, new Map([["skip", "else@dealer.example"]]), "", "");
    expect(second.created.map((item) => item.reference)).toEqual(["QT-22"]);
  });

  it("rejects the entire list and points out the faulty row", () => {
    const plan = setup();
    for (const bad of [
      "Main | MAIN-7", "Main|MAIN-7|bad@host", "Main|MAIN-7|BAD@host.example,other@example.com",
      "Main | MAIN-7 | sales@example.com | 2027 | Cove", "\tX-19\twest@example.com\t2027",
      "Main | MAIN 7 | sales@example.com", "  |main-7|sales@example.com", "Main| |sales@example.com",
      "Main|VIN: 1X45|sales@example.com", "Main|1M8GDM9AXKP042788|sales@example.com|2022 Van",
      "A".repeat(121) + "|M-9|a@b.co", "Main|M-9|a@b.co|" + "A".repeat(121),
      "Main|M-9|a@b.co|A\u202erow", "Main\u200b|M-9|a@b.co", "Main|M-9|\ta@b.co",
    ]) {
      expect(() => row(plan, east + "\n\n" + bad), bad).toThrow(/Line 3/);
    }
    expect(plan.shopping!.threads).toHaveLength(0);
    expect(plan.listings).toHaveLength(1);
    expect(() => prepareContacts(plan, none, east, "")).toThrow(/vehicle/i);
    expect(() => row(plan, "")).toThrow(/at least one/i);
  });

  it("rejects self, a changed recipient, repeated stock, collisions with existing contacts and unknown listings", () => {
    const plan = setup();
    const existing = addContact(plan, "west", email);
    expect(() => row(existing, "Team|ST-2|" + email.toUpperCase())).toThrow(/address/);
    expect(() => row(plan, "Team|ST-2|" + buyer.toUpperCase())).toThrow(/address/);
    expect(() => row(plan, east + "\nTeam|ST-2|east@dealer.example")).toThrow(/Line 2.*address/);
    expect(() => row(plan, east + "\nOther|EA-175|other@dealer.example")).toThrow(/Line 2.*EA-175/);
    expect(() => row(plan, "Other|STOCK #West-01|other@dealer.example")).toThrow(/WEST-01/);
    expect(() => prepareContacts(existing, one, "", "")).toThrow(/conversation/);
    expect(() => prepareContacts(setup([]), one, "", "")).toThrow(/listing/);
    expect(() => prepareContacts(setup([saved("west", "")]), one, "", "")).toThrow(/stock/i);
  });

  it("respects contact and listing limits and blocks paused, ended, copied and exercise mail", () => {
    const full = setup(Array.from({ length: offerLimit }, (_, i) => saved("west" + i, "ID-" + i)));
    expect(() => row(full, east)).toThrow(/25/);
    const max = prepareContacts(full, new Map([["west0", email]]), "", "");
    expect(max.created).toHaveLength(1);
    const plan = setup();
    for (const inactive of [pause(plan), stop(plan), ...(["copy", "practice"] as const).map((mode) =>
      ({ ...plan, shopping: { ...plan.shopping!, mode } }))]) {
      expect(() => row(inactive, east)).toThrow(/active/i);
    }
  });
});
