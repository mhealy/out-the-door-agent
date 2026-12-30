import { describe, expect, it } from "vitest";
import { blankListing, blankQuote } from "./model";
import { possibleRevisions, revisionChoices } from "./identity";

function saved(id: string, dealer = "South Motors", reference = "", vehicle = "Civic LX") {
  const entry = blankListing();
  return { ...entry, dealer, vehicle, offer: { ...entry.offer, id, reference, quote: blankQuote() } };
}

describe("which active offers could be revisions of the same car", () => {
  const a = saved("old", "South Motors", "Stock #PS-415");
  const b = saved("other", "Riverbank", "PS-415");
  const c = saved("new", " SOUTH   MOTORS ", "ps‑415", "New Civic");
  it("looks across the purchase and reveals only IDs, in input order", () => {
    expect(possibleRevisions([a, b, c])).toEqual(["old", "new"]);
    expect(possibleRevisions([a, b, c, saved("again", "Riverbank", "PS-415")])).toEqual(["old", "other", "new", "again"]);
    expect(possibleRevisions([a, b, { ...c, offer: { ...c.offer, quote: null } }])).toEqual([]);
    expect(possibleRevisions([a, b, saved("new", "South Motors", "PS415")])).toEqual([]);
  });
  it("asks for an ID when the same dealer quotes a matching car without one", () => {
    const first = saved("first");
    const second = saved("second", "south motors", "", "civic  lx ");
    expect(possibleRevisions([first, b, second])).toEqual(["first", "second"]);
    expect(possibleRevisions([a, b, second])).toEqual(["old", "second"]);
    expect(possibleRevisions([a, b, saved("third", "South Motors", "", "Civic EX")])).toEqual([]);
    expect(possibleRevisions([a, b, saved("third", "South Motors", "PS-416")])).toEqual([]);
  });
  it("treats a full VIN as common across dealers and never guesses based on a suffix", () => {
    const left = saved("left", "West", "VIN 1hgcm82633a004352");
    const right = saved("right", "East", "1HG CM82633 A004352");
    expect(possibleRevisions([left, saved("tail", "West", "004352"), right])).toEqual(["left", "right"]);
  });
  it("offers explicit updates to compatible saved cars even before the dealer name is typed", () => {
    const other = saved("different", "South Motors", "PS-416");
    const noId = saved("blank");
    expect(revisionChoices([other, noId, a, b], "ps-415")).toEqual([a, b, noId]);
    expect(revisionChoices([other, noId, a, b], "")).toEqual([other, noId, a, b]);
  });
});
