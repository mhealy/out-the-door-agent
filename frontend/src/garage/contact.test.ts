import { describe, expect, it } from "vitest";

import { currentFollowUps, isCurrentMatch, evidenceAlreadySaved, linkRevision } from "./inboxMatch";
import { restoreOffer } from "./archive";
import { backup, readBackup } from "./library";
import { blankListing, blankPlan, blankQuote, listingSchema, updateListing, type Listing } from "./model";
import {
  addDays, closeRequest, collectFollowUps, currentDraft, currentRequest, draftSnapshot, logSent,
  moveReminder, recordResponse, replyResult, saveDraft, withMessage, counterAmount, trackedTarget,
} from "./contact";

const stamp = "2026-09-28T15:01:00.000Z";
const sent = "2026-09-28T16:30:00.000Z";
const due = "2026-09-30";
const listing = {
  ...blankListing(), updated: stamp, dealer: "Hilltop", vehicle: "Civic", notes: "Private $30,000 ceiling",
  offer: { id: "a", advertised_price: "21000", reference: "AB123",
    quote: { ...blankQuote(), reviewed: true, claimed_otd: "27000" } },
};
const draft = draftSnapshot(listing, "27000", "counter", "Can we agree on $26,900?", "26900", stamp);
const offer = { ...blankPlan(), name: "Family", listings: [listing], budget: "30000" };

describe("requests the buyer tracks in the garage", () => {
  it("matches a reply only to a buyer-selected open request in the same version of a personal purchase", () => {
    const entry = logSent(listing, draft, due);
    const waiting = { ...offer, listings: [entry] };
    const other = { ...waiting, id: crypto.randomUUID() };
    const closed = recordResponse(waiting, "a", "closed", "Thursday at 3.");
    const all = currentFollowUps([{ ...waiting, id: "sample" }, waiting, other]);
    expect(all.map((match) => match.plan.id)).toEqual([waiting.id, other.id]);
    expect(currentFollowUps([closed])).toEqual([]);
    expect(isCurrentMatch(all[0], [waiting])).toBe(true);
    expect(isCurrentMatch(all[0], [other])).toBe(false);
    expect(isCurrentMatch(all[0], [closed])).toBe(false);
    expect(isCurrentMatch(all[0], [{ ...waiting, revision: 9 }])).toBe(false);
    expect(linkRevision(waiting, listing, "a")).toBe("a");
    expect(linkRevision(closed, listing, "a")).toBe("");
    expect(linkRevision(waiting, { ...listing, offer: { ...listing.offer, reference: "AB124" } }, "a")).toBe("");
    expect(linkRevision(waiting, { ...listing, offer: { ...listing.offer, quote: blankQuote() } }, "a")).toBe("");
    expect(evidenceAlreadySaved([closed], "Thursday at 3.")).toBe("Hilltop");
    expect(evidenceAlreadySaved([closed], "Thursday at 3. Price changed.")).toBeNull();
    expect(evidenceAlreadySaved([closed], listing.notes)).toBeNull();
    expect(evidenceAlreadySaved([closed], "")).toBeNull();
  });

  it("recognizes a previous exact source even after a new revision, without matching a fragment", () => {
    const quote = { ...listing.offer.quote, source: "Cash OTD $27,000.\nNo add-ons." };
    const first = { ...listing, offer: { ...listing.offer, quote } };
    const revised = updateListing(first, listing);
    expect(evidenceAlreadySaved([{ ...offer, listings: [revised] }], quote.source)).toBe("Hilltop");
    expect(evidenceAlreadySaved([{ ...offer, listings: [first] }], "Cash OTD $27,000.")).toBeNull();
    expect(evidenceAlreadySaved([{ ...offer, listings: [first] }], quote.source)).toBe("Hilltop");
  });

  it("only tracks one explicit dollar offer below the original total, preserving exact cents", () => {
    for (const value of ["$26,900.00", "$26900", "$ 26,900", "$26,900.00."]) {
      const body = "Thanks for the $27,000 quote. Can you do " + value + " out the door?";
      expect(trackedTarget({ ...draft, body })).toBe("26900");
    }
    for (const body of ["Maybe $26,500?", "No amount", "$26,900.234", "$26,900 or $26,500?",
      "$26,900k", "$26,900/mo", "$26,900+tax", "$26,900.00–$29,900", "CAD$26,900", "$26900.00%"]) {
      expect(trackedTarget({ ...draft, body })).toBeNull();
    }
    expect(counterAmount("Thanks. $26,500.19 out the door?", "27000")).toBe("26500.19");
  });

  it("checks the actual message when logging an edit and withholds misleading comparisons in old backups", () => {
    const body = "Could you do $26,500 out the door?";
    const changed = { ...draft, body };
    expect(() => logSent(listing, changed, due)).toThrow(/amount/i);
    const item = logSent(listing, draft, due);
    const legacy = { ...item, messages: [{ ...item.messages![0], body }] };
    const received = closeRequest({ ...legacy, updated: sent }, "reply", sent);
    expect(replyResult(received, "26700")).toEqual({ priceChange: -30000, targetGap: null });
    expect(currentRequest(legacy)?.body).toBe(body);
    const corrected = logSent(listing, { ...changed, target: "26500" }, due);
    const updated = closeRequest({ ...corrected, updated: sent }, "reply", sent);
    expect(replyResult(updated, "26700")?.targetGap).toBe(20000);
  });

  it("distinguishes unsent drafts, open requests, a reminder and a closed conversation", () => {
    const prepared = saveDraft(listing, draft);
    expect(currentRequest(prepared)).toBeUndefined();
    expect(currentDraft(prepared, "27000")).toEqual(draft);
    expect(currentDraft(prepared, null)).toBeUndefined();
    expect(currentDraft({ ...prepared, dealer: "Another store" }, "27000")).toBeUndefined();
    const waiting = logSent(prepared, draft, due, sent);
    expect(waiting.draft).toBeUndefined();
    expect(currentRequest(waiting)).toMatchObject({ sentAt: sent, due, body: draft.body, outcome: null });
    expect(waiting.updated).toBe(stamp);
    const moved = moveReminder(waiting, "2026-10-02");
    const complete = closeRequest(moved, "closed", "2026-10-01T12:00:00.000Z", "Car sold");
    expect(currentRequest(complete)).toBeUndefined();
    expect(complete.messages?.[0]).toMatchObject({ due: "2026-10-02", outcome: { kind: "closed", note: "Car sold" } });
    expect(complete.offer).toBe(listing.offer);
    const next = withMessage(offer, complete);
    expect(next.listings[0]).toBe(complete);
    expect(JSON.stringify(next.listings[0].offer)).not.toContain("Can we agree");
    expect(offer.listings[0]).not.toHaveProperty("messages");
  });

  it("records unchanged terms as correspondence without accepting a counter, changing dates or renewing eligibility", () => {
    for (const reviewed of [true, false]) {
      const car = { ...listing, offer: { ...listing.offer, quote: { ...listing.offer.quote, reviewed, expires_on: "2026-09-29" } } };
      const waiting = logSent(car, draft, due, sent);
      const plan = withMessage(offer, waiting);
      const next = recordResponse(plan, "a", "confirmed", "Still available at noon", sent);
      const [confirmed] = next.listings;
      expect(confirmed.offer).toEqual(waiting.offer);
      expect(confirmed.updated).toBe(stamp);
      expect(confirmed.history).toHaveLength(0);
      expect(confirmed.messages?.[0].outcome).toEqual({ kind: "confirmed", at: sent, note: "Still available at noon" });
      expect(currentRequest(confirmed)).toBeUndefined();
      expect(currentRequest(waiting)).toBeDefined();
      expect(replyResult(confirmed, "27000")).toBeNull();
      expect(JSON.parse(backup(next)).version).toBe(4);
      expect(readBackup(backup(next)).listings).toEqual(next.listings);
    }
  });

  it("moves a withdrawn price into history and leaves a listing ready to request a new price", () => {
    const plan = withMessage(offer, logSent(listing, draft, due, sent));
    const [next] = recordResponse(plan, "a", "withdrawn", "Rebate ended", sent).listings;
    expect(next.offer.quote).toBeNull();
    expect(next.history[0].quote).toEqual(listing.offer.quote);
    expect(next.offer.advertised_price).toBe("21000");
    expect(next.messages?.[0].outcome?.kind).toBe("withdrawn");
    expect(currentRequest(next)).toBeUndefined();
    expect(offer.listings[0].offer.quote.reviewed).toBe(true);
    expect(next.notes).toBe(listing.notes);
  });

  it("archives a sold car with its reply and allows restoring it without a stale reminder", () => {
    const plan = withMessage(offer, logSent(listing, draft, due, sent));
    const next = recordResponse(plan, "a", "sold", "Sold yesterday", sent);
    expect(next.listings).toHaveLength(0);
    expect(next.archive?.[0]).toMatchObject({ reason: "sold", at: sent });
    expect(JSON.parse(backup(next)).version).toBe(4);
    const [copy] = restoreOffer(readBackup(backup(next)), "a").listings;
    expect(copy.offer).toEqual(listing.offer);
    expect(copy.messages?.[0].outcome).toEqual({ kind: "sold", at: sent, note: "Sold yesterday" });
    expect(currentRequest(copy)).toBeUndefined();
    expect(recordResponse(plan, "a", "closed", "Sold yesterday", sent).listings[0].offer).toEqual(listing.offer);
  });

  it("never applies a response to a missing request or confirms a price edited since sending", () => {
    const waiting = logSent(listing, draft, due, sent);
    const changed = updateListing(waiting, { ...waiting, offer: { ...waiting.offer, quote: blankQuote() } });
    const plan = withMessage(offer, changed);
    expect(() => recordResponse(plan, "a", "confirmed", "")).toThrow(/changed/);
    expect(() => recordResponse(plan, "different", "sold", "")).toThrow(/current/);
    expect(() => recordResponse(offer, "a", "sold", "")).toThrow(/request/);
    expect(() => recordResponse(plan, "a", "withdrawn", ".".repeat(501))).toThrow();
    const noQuote = withMessage(offer, { ...waiting, offer: { ...waiting.offer, quote: null } });
    expect(() => recordResponse(noQuote, "a", "withdrawn", "")).toThrow(/quote/);
    expect(() => recordResponse(noQuote, "a", "confirmed", "")).toThrow(/quote/);
  });

  it("ties a counteroffer result to a specific, still eligible reply and identity", () => {
    const open = logSent(listing, draft, due, sent);
    expect(currentRequest({ ...open, offer: { ...open.offer, reference: "Stock #AB123" } })).toBeDefined();
    expect(currentRequest({ ...open, offer: { ...open.offer, reference: "Stock #AB123/1" } })).toBeUndefined();
    const response = { ...open, offer: { ...open.offer, quote: { ...listing.offer.quote, claimed_otd: "26925.35" } } };
    const updated = updateListing(open, response);
    expect(currentRequest(updated)).toBeDefined();
    const received = closeRequest(updated, "reply", updated.updated);
    expect(replyResult(received, "26925.35")).toEqual({ priceChange: -7465, targetGap: 2535 });
    expect(replyResult(received, null)).toBeNull();
    expect(replyResult({ ...received, dealer: "Other" }, "26925.35")).toBeNull();
    expect(replyResult({ ...received, updated: "2026-10-01T00:00:00.000Z" }, "26925.35")).toBeNull();
    expect(currentRequest({ ...open, vehicle: "Accord" })).toBeUndefined();
  });

  it("keeps a reply attached when a buyer edits notes or confirms their review later", () => {
    const open = logSent(listing, draft, due, sent);
    const reply = { ...open, offer: { ...open.offer, quote: {
      ...listing.offer.quote, reviewed: false, claimed_otd: "26900",
    } } };
    const received = closeRequest({ ...reply, updated: sent }, "reply", sent);
    const checked = updateListing(received, {
      ...received, offer: { ...received.offer, quote: { ...reply.offer.quote, reviewed: true } },
    });
    const noted = updateListing(checked, { ...checked, notes: "Talk to my lender today" });
    expect(noted.history).toHaveLength(0);
    expect(replyResult(noted, "26900")).toEqual({ priceChange: -10000, targetGap: 0 });
    const corrected = updateListing(noted, { ...noted, offer: { ...noted.offer, quote: {
      ...reply.offer.quote, reviewed: true, claimed_otd: "27123",
    } } });
    expect(replyResult(corrected, "27123")).toBeNull();
    expect(corrected.history[0].at).toBe(sent);
    const saved = saveDraft(listing, draft);
    expect(currentDraft(updateListing(saved, { ...saved, notes: "call me" }), "27000.00")).toEqual(draft);
  });

  it("can sort due reminders, drafts and upcoming follow-ups by day across month boundaries", () => {
    expect(addDays("2028-02-28", 2)).toBe("2028-03-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    const future = logSent(listing, draft, "2026-10-02", sent);
    const today = logSent(listing, draft, due, sent);
    const late = logSent(listing, draft, "2026-09-29", sent);
    const pending = saveDraft(listing, draft);
    const rows = collectFollowUps([future, listing, pending, today, late], due);
    expect(rows.map(x => x.item)).toEqual([late, today, pending, future]);
    expect(rows.map(x => x.kind)).toEqual(["overdue", "today", "draft", "waiting"]);
    expect(collectFollowUps([saveDraft(late, draft)], due)).toHaveLength(1);
  });

  it("keeps an exact local record through a backup, including a replaced request, without multiple open requests", () => {
    const first = logSent(listing, draft, due, sent);
    const next = logSent(first, { ...draft, goal: "followup", target: null, body: "Following up" }, "2026-10-03", "2026-10-01T12:00:00.000Z");
    const plan = withMessage(offer, next);
    expect(JSON.parse(backup(offer)).version).toBe(1);
    expect(JSON.parse(backup(plan)).version).toBe(2);
    const restored = readBackup(backup(plan)).listings[0];
    expect(restored.messages?.[0]).toMatchObject({ body: "Following up", target: null, goal: "followup" });
    expect(restored.messages?.[1]).toMatchObject({ body: draft.body, outcome: { kind: "replaced" } });
    expect(() => listingSchema.parse({ ...restored, messages: [...restored.messages!, ...first.messages!] })).toThrow();
    expect(() => saveDraft(listing, { ...draft, body: " " })).toThrow();
    expect(() => logSent(listing, draft, "2026-02-30", sent)).toThrow();
    expect(() => logSent({ ...listing, dealer: "Other" }, draft, due, sent)).toThrow();
  });

  it("does not move a pending request to a different car or overwrite a full history", () => {
    let item: Listing = listing;
    for (let i = 0; i < 20; i++) item = logSent(item, draft, due, sent);
    expect(() => logSent(item, draft, due, sent)).toThrow();
    expect(currentRequest({ ...item, offer: { ...item.offer, reference: "WRONG" } })).toBeUndefined();
    expect(item.messages?.at(-1)?.body).toBe(draft.body);
    expect(JSON.stringify(item.messages)).not.toMatch(/ceiling|30,000/);
  });
});
