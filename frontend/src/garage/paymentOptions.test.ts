import { describe, expect, it } from "vitest";

import { savedPair, savePair } from "./lenders";
import { archiveOffer, restoreOffer } from "./archive";
import { currentRequest, draftSnapshot, logSent, withMessage } from "./contact";
import { quoteBasis, reviewBasis } from "./continuity";
import { recordDealerReply } from "./dealerNotes";
import { evidenceAlreadySaved } from "./inboxMatch";
import { possibleRevisions } from "./identity";
import { backup, readBackup } from "./library";
import { blankListing, blankPlan, blankQuote, listingSchema, planSchema, updateListing } from "./model";
import { clearHistoryText, restoreSelection } from "./privacy";
import { fileEarlierQuote, keepRevision } from "./quick";
import { activeOption, reviewOffers } from "./paymentOptions";
import { fileDealerOption, keepBothPrices, keepEnteredPrices, recheckOption } from "./paymentEdits";

const stamp = "2026-11-02T00:30:00.000Z";
const quote = {
  ...blankQuote(), claimed_otd: "27966", terms: "cash" as const, source: "Outside OK. OTD $27,966.", reviewed: true,
};
const car = {
  ...blankListing(), dealer: "Pine Auto", vehicle: "Civic Sport", color: "Blue", notes: "private ceiling", updated: stamp,
  offer: { id: "car", reference: "P812", advertised_price: "25920", quote },
};
const option = { ...quote, claimed_otd: "27554", terms: "finance" as const, source: "Dealer only $27,554 OTD." };
const incoming = { ...blankListing(), offer: { ...car.offer, id: "incoming", quote: option } };
const plan = { ...blankPlan(), name: "New Civic", listings: [car], revision: 1 };
const keep = () => keepBothPrices(plan, "car", incoming, "dealer", false);

describe("different payment methods on one selected vehicle", () => {
  it.each([
    ["dealer", "rate"], ["outside", "rate"], ["dealer", "price"], ["outside", "price"],
  ])("rejects a different tax area on the %s sheet’s %s even after omitting mail", (side, field) => {
    const saved = structuredClone(keep());
    saved.shopping = { mode: "manual", address: "buyer@car.example", zip: "85004", threads: [], held: [], phase: "active" };
    const row = saved.listings[0];
    activeOption(row)!.quote.reviewed = true;
    const sheet = side === "dealer" ? activeOption(row)!.quote : row.offer.quote!;
    sheet.source += field === "rate" ? "\nSales tax: $1,875 (your rate in 85004)."
      : "\nOTD for 85004 is $" + sheet.claimed_otd + ".";
    expect(reviewOffers(saved)[0].dealer_option?.reviewed).toBe(true);
    sheet.source = sheet.source.replace("85004", "90047");
    expect(reviewOffers(saved)[0].dealer_option).toBeUndefined();
    expect(reviewOffers(saved)[0].quote?.reviewed).toBe(false);
    const copy = restoreSelection(saved, { excluded: [], omitBudget: false, omitMail: true, text: new Map() });
    expect(copy.listings[0].needsNewQuote).toBe(true);
    expect(reviewOffers(copy)[0].dealer_option).toBeUndefined();
    expect(reviewOffers(copy)[0].quote?.reviewed).toBe(false);
    expect(sheet.reviewed).toBe(true);
  });

  it.each(["dealer", "outside"])("preserves a registration check for a named positive tax on the %s sheet", (side) => {
    const saved = structuredClone(keep());
    saved.shopping = { mode: "manual", address: "buyer@car.example", zip: "85004", threads: [], held: [], phase: "active" };
    const row = saved.listings[0];
    activeOption(row)!.quote.reviewed = true;
    const sheet = side === "dealer" ? activeOption(row)!.quote : row.offer.quote!;
    const original = sheet.source;
    for (const label of ["Tax for Denver County", "Sales tax (7% Denver County)", "Maricopa County sales tax",
      "Denver\nCounty sales tax", "St. Mary\r\nParish sales tax", "Denver County\nsales tax",
      "Arizona sales tax", "TX tax", "New\nMexico use tax", "Virginia’s state sales tax", "DC: Tax",
      "Buyer address: Austin, TX\nSales tax", "Dealer address: Austin, TX Sales tax", "For registration in Texas\nSales tax"]) {
      sheet.source = original + "\n" + label + ": $1,770.\nTitle $50";
      for (const archive of [true, false]) {
        const input = archive ? archiveOffer(saved, "car", "paused") : saved;
        const copy = restoreSelection(input, { excluded: [], omitBudget: false, omitMail: true, text: new Map() });
        const reloaded = readBackup(backup(copy));
        expect(JSON.stringify(reloaded)).not.toMatch(/\b85004\b|buyer@car/);
        const restored = archive ? restoreOffer(reloaded, "car") : reloaded;
        expect(restored.listings[0].needsNewQuote, label).toBe(true);
        expect(reviewOffers(restored)[0].dealer_option).toBeUndefined();
        expect(reviewOffers(restored)[0].quote?.reviewed).toBe(false);
        expect(sheet.reviewed).toBe(true);
      }
    }
    for (const line of ["County sales tax $1,770", "$125 county tax", "Denver County Motors.\nSales tax $1,770",
      "West Texas Motors.\nSales tax $1,770", "Sales tax in writing $1,770",
      "Dealer address: Austin, TX\nSales tax $1,770.", "Our location: New Braunfels, Texas\r\nSales tax: $1,770.",
      "No trade or sales tax $1,770", "Texas has no sales tax.", "Texas sales tax $0.", "Tax $1770", "No sales tax is due in Oregon."]) {
      sheet.source = original + "\n" + line;
      const copy = restoreSelection(saved, { excluded: [], omitBudget: false, omitMail: true, text: new Map() });
      expect(copy.listings[0].needsNewQuote, line).toBeUndefined();
      expect(activeOption(copy.listings[0])?.quote.reviewed).toBe(true);
    }
  });

  it("protects both the old and the retained state tax text when redacting a copy", () => {
    const sheet = "\nTexas sales tax $1,770.";
    for (const [before, after] of [[sheet, "\nSales tax $1,770."], [sheet + " See dealer.", sheet]]) {
      const saved = structuredClone(planSchema.parse(plan));
      saved.shopping = { mode: "manual", address: "buyer@car.example", zip: "85004", threads: [], held: [], phase: "active" };
      const text = saved.listings[0].offer.quote!.source;
      saved.listings[0].offer.quote!.source += before;
      const copy = restoreSelection(saved, { excluded: [], omitBudget: false, omitMail: true,
        text: new Map([["car", text + after]]) });
      expect(copy.listings[0].needsNewQuote).toBe(true);
      expect(JSON.stringify(copy)).not.toMatch(/\b85004\b|buyer@car/);
    }
  });

  it("detaches an unsupported dealer option when restoring a shopping purchase without mail", () => {
    const saved = keep();
    saved.shopping = { mode: "manual", address: "buyer@car.example", zip: "85004", threads: [], held: [], phase: "active" };
    const previous = activeOption(saved.listings[0])!;
    previous.quote.source = "";
    previous.quote.reviewed = true;
    const copy = restoreSelection(saved, { excluded: [], omitBudget: false, omitMail: true, text: new Map() });
    expect(copy.listings[0].offer.quote?.reviewed).toBe(true);
    expect(copy.listings[0].dealerOption).toMatchObject({ detached: true, quote: { reviewed: false } });
    expect(activeOption(copy.listings[0])).toBeUndefined();
    expect(activeOption(saved.listings[0])?.quote.reviewed).toBe(true);
  });

  it("keeps the primary and its review intact, storing a separately dated dealer quote", () => {
    const saved = keep();
    expect(saved.listings).toHaveLength(1);
    expect(possibleRevisions(saved.listings)).toEqual([]);
    const row = saved.listings[0];
    expect(row.offer).toEqual(car.offer);
    expect(quoteBasis(row)).toBe(quoteBasis(car));
    expect(row.history).toEqual([]);
    expect(row.dealerOption).toMatchObject({
      quote: { ...option, reviewed: false }, reference: "P812", dealer: car.dealer, vehicle: car.vehicle,
      at: expect.any(String), id: expect.any(String),
    });
    expect(activeOption(row)).toEqual(row.dealerOption);
    expect(evidenceAlreadySaved([saved], option.source)).toBe(car.dealer);
    expect(plan.listings[0]).not.toHaveProperty("dealerOption");
    expect(keepBothPrices(plan, "car", incoming, "dealer", true).listings[0].dealerOption?.quote.reviewed).toBe(true);
  });

  it("works if the dealer price arrived first and never checks the incoming bank price automatically", () => {
    const first = withMessage(plan, { ...car, offer: { ...car.offer, quote: option } });
    const second = { ...incoming, offer: { ...incoming.offer, quote } };
    const saved = keepBothPrices(first, "car", second, "outside", false);
    const row = saved.listings[0];
    expect(row.offer).toEqual({ ...car.offer, quote: { ...quote, reviewed: false } });
    expect(row.history).toEqual([]);
    expect(row.dealerOption).toMatchObject({ at: stamp, quote: option });
    expect(activeOption(row)).toBeTruthy();
    expect(row.quoteAt ?? row.updated).not.toBe(stamp);
    expect(row.dealer).toBe("Pine Auto");
    expect(row.notes).toBe("private ceiling");
    expect(keepBothPrices(first, "car", second, "outside", true).listings[0].offer.quote?.reviewed).toBe(true);
  });

  it("prevents the dealer-only quote being filed as an outside lender price in either direction", () => {
    expect(() => keepBothPrices(plan, "car", incoming, "outside", false)).toThrow(/dealer financing/);
    const other = withMessage(plan, { ...car, offer: { ...car.offer, quote: option } });
    expect(() => keepBothPrices(other, "car", { ...incoming, offer: car.offer }, "dealer", true)).toThrow(/dealer financing/);
    const voided = { ...option, source: "New OTD $27,554 replaces yesterday’s price." };
    expect(() => keepBothPrices(plan, "car", { ...incoming, offer: { ...car.offer, quote: voided } }, "dealer", false)).toThrow(/replac/i);
  });

  it("keeps private worksheet edits on a direct reply without changing the dealer, vehicle or prior evidence", () => {
    const worksheet = { ...car, notes: "Inspect paint", miles_away: 42, url: "https://example.test/car",
      offer: { ...car.offer, advertised_price: "25800", quote: { ...option, reviewed: false } } };
    const paired = keepEnteredPrices(plan, worksheet, "dealer");
    const row = paired.listings[0];
    expect(row).toMatchObject({ notes: worksheet.notes, miles_away: 42, url: worksheet.url });
    expect(row.offer).toEqual({ ...car.offer, advertised_price: "25800" });
    expect(activeOption(row)?.quote).toEqual(worksheet.offer.quote);
    const open = logSent(car, draftSnapshot(car, "27966", "confirm", "Do you offer financing?"), "2099-01-04");
    const closed = keepEnteredPrices(withMessage(plan, open), worksheet, "dealer", true);
    expect(currentRequest(closed.listings[0])).toBeUndefined();
    expect(closed.listings[0].messages?.[0].outcome?.kind).toBe("closed");
    for (const patch of [{ dealer: "Paint" }, { vehicle: "Red Civic" }, { color: "Red" },
      { offer: { ...worksheet.offer, id: "different" } }, { offer: { ...worksheet.offer, reference: "" } },
      { offer: { ...worksheet.offer, reference: "P209" } }]) {
      expect(() => keepEnteredPrices(plan, { ...worksheet, ...patch }, "dealer")).toThrow();
    }
  });

  it("carries only the two checked sources into a fresh comparison and never includes names or notes", () => {
    const saved = keep();
    const withReply = recordDealerReply(saved, "car", "note", "Call me tomorrow.");
    const offers = reviewOffers(withReply);
    expect(offers).toEqual([{ ...car.offer, dealer_option: { ...option, reviewed: false } }]);
    expect(JSON.stringify(offers)).not.toMatch(/private|Pine|Civic|Call me|Blue/);
    const initial = reviewBasis(plan);
    const latest = reviewBasis(saved, initial);
    expect(latest).not.toBe(initial);
    expect(reviewBasis(withReply, latest)).toBe(latest);
    expect(reviewOffers(plan)).toEqual([car.offer]);
  });

  it("keeps follow-ups open unless chosen and never reports a different loan as a cash concession", () => {
    const sent = logSent(car, draftSnapshot(car, "27966", "confirm", "Can I use my bank?"), "2099-01-04");
    const waiting = withMessage(plan, sent);
    const open = keepBothPrices(waiting, "car", incoming, "dealer", false);
    expect(currentRequest(open.listings[0])).toEqual(currentRequest(sent));
    const closed = keepBothPrices(waiting, "car", incoming, "dealer", false, true);
    expect(currentRequest(closed.listings[0])).toBeUndefined();
    expect(closed.listings[0].messages?.[0].outcome?.kind).toBe("closed");
    expect(() => keepBothPrices(plan, "car", incoming, "dealer", false, true)).toThrow(/request/i);
  });

  it("requires a real matching vehicle and two distinct totals and makes no duplicate exception", () => {
    for (const patch of [
      { quote: null }, { quote: blankQuote() }, { quote }, { quote: { ...quote, claimed_otd: "27966.00" } },
      { reference: "P813" },
    ]) {
      expect(() => keepBothPrices(plan, "car", { ...incoming, offer: { ...incoming.offer, ...patch } }, "dealer", false)).toThrow();
    }
    const missing = withMessage(plan, { ...car, offer: { ...car.offer, quote: blankQuote() } });
    expect(() => keepBothPrices(missing, "car", incoming, "dealer", false)).toThrow();
    expect(() => keepBothPrices(plan, "missing", incoming, "dealer", false)).toThrow();
    expect(() => keepBothPrices(archiveOffer(plan, "car", "paused"), "car", incoming, "dealer", false)).toThrow();
    expect(() => keepBothPrices({ ...plan, id: "sample" }, "car", incoming, "dealer", false)).toThrow();
    const duplicate = { ...car, offer: { ...car.offer, id: "duplicate" } };
    const both = keepBothPrices({ ...plan, listings: [car, duplicate] }, "car", incoming, "dealer", false);
    expect(possibleRevisions(both.listings)).toEqual(["car", "duplicate"]);
    const noId = withMessage(plan, { ...car, offer: { ...car.offer, reference: "" } });
    const learned = keepBothPrices(noId, "car", incoming, "dealer", false).listings[0];
    expect(learned.offer.reference).toBe("P812");
    expect(learned.offer.quote?.reviewed).toBe(false);
    expect(activeOption(learned)?.reference).toBe("P812");
  });

  it("keeps earlier filings and private edits independent but turns off a changed or withdrawn pair", () => {
    const saved = keep();
    const current = saved.listings[0];
    const updated = { ...incoming, offer: { ...incoming.offer, quote: { ...quote, claimed_otd: "28000" } } };
    const earlier = fileEarlierQuote(saved, "car", updated);
    expect(activeOption(earlier.listings[0])).toBeTruthy();
    const privateEdit = updateListing(current, { ...current, notes: "Changed notes" });
    expect(activeOption(privateEdit)).toEqual(current.dealerOption);
    const changed = keepRevision(saved, "car", updated, false);
    const withdrawn = recordDealerReply(saved, "car", "withdrawn", "No longer available");
    for (const revision of [changed.listings[0], withdrawn.listings[0],
      ...[{ dealer: "East" }, { vehicle: "Cruze" }, { color: "Green" },
        { offer: { ...current.offer, reference: "P813" } },
        { offer: { ...current.offer, quote: { ...quote, source: "Different evidence" } } },
      ].map((patch) => updateListing(current, { ...current, ...patch }))]) {
      expect(activeOption(revision)).toBeUndefined();
      expect(reviewOffers(withMessage(plan, revision))[0]).not.toHaveProperty("dealer_option");
      expect(revision.dealerOption?.quote.source).toBe(option.source);
    }
    expect(changed.listings[0].history[0].quote).toEqual(quote);
    const cleared = clearHistoryText(changed.listings[0]);
    expect(cleared.dealerOption?.quote.source).toBe("");
    expect(clearHistoryText(current).dealerOption?.quote.source).toBe(option.source);
  });

  it("preserves both sources in a versioned archive and supports deliberate retirement", () => {
    const saved = keep();
    const archived = archiveOffer(saved, "car", "paused");
    const json = backup(archived);
    expect(JSON.parse(json).version).toBe(8);
    const restored = restoreOffer(readBackup(json), "car");
    expect(restored.id).not.toBe(plan.id);
    expect(reviewOffers(restored)).toEqual(reviewOffers(saved));
    expect(activeOption(restored.listings[0])).toEqual(saved.listings[0].dealerOption);
    const retired = fileDealerOption(restored, "car");
    expect(retired.listings[0].offer).toEqual(car.offer);
    expect(retired.listings[0].history[0]).toMatchObject({
      filedEarlier: true, dealerFinance: true, quote: { ...option, reviewed: false },
    });
    expect(activeOption(retired.listings[0])).toBeUndefined();
    expect(JSON.parse(backup(retired)).version).toBe(8);
    const next = { ...incoming, offer: { ...incoming.offer, quote: { ...option, claimed_otd: "26666" } } };
    const newer = keepBothPrices(restored, "car", next, "dealer", false);
    expect(newer.listings[0].history).toEqual(retired.listings[0].history);
    expect(newer.listings[0].dealerOption?.id).not.toBe(saved.listings[0].dealerOption?.id);
    const full = withMessage(restored, { ...restored.listings[0], history: Array(20).fill(retired.listings[0].history[0]) });
    expect(() => fileDealerOption(full, "car")).toThrow(/history/i);
    expect(() => keepBothPrices(full, "car", next, "dealer", false)).toThrow(/history/i);
  });

  it("offers privacy edits to either source before restore, without keeping a hidden unredacted copy", () => {
    const saved = keep();
    const edited = restoreSelection(saved, {
      excluded: [], omitBudget: true, text: new Map([["car:dealer", "Redacted OTD $27,554."]]),
    });
    expect(edited.listings[0].dealerOption?.quote.source).toEqual("Redacted OTD $27,554.");
    expect(edited.listings[0].dealerOption?.quote.reviewed).toBe(false);
    expect(edited.listings[0].offer).toEqual(car.offer);
    expect(backup(edited)).not.toContain(option.source);
    expect(reviewOffers(edited)[0]).not.toHaveProperty("dealer_option");
    expect(reviewOffers(saved)[0].dealer_option?.source).toBe(option.source);
    const original = restoreSelection(saved, {
      excluded: [], omitBudget: false, text: new Map([["car", "Redacted OTD $27,966."]]),
    });
    expect(reviewOffers(original)[0]).not.toHaveProperty("dealer_option");
    expect(backup(original)).not.toContain(quote.source);
  });

  it("only pairs an earlier message again after checking the same dealer, car and current totals", () => {
    const saved = keep();
    const old = saved.listings[0];
    const next = keepRevision(saved, "car", { ...incoming, offer: {
      ...incoming.offer, quote: { ...quote, claimed_otd: "28000" },
    } }, false);
    expect(activeOption(next.listings[0])).toBeUndefined();
    const again = recheckOption(next, "car");
    expect(activeOption(again.listings[0])?.id).not.toBe(old.dealerOption?.id);
    expect(activeOption(again.listings[0])?.quote).toEqual(old.dealerOption?.quote);
    expect(again.listings[0].offer.quote?.reviewed).toBe(false);
    expect(again.listings[0].history).toEqual(next.listings[0].history);
    expect(() => recheckOption(saved, "car")).toThrow();
    expect(() => recheckOption(recordDealerReply(saved, "car", "withdrawn", ""), "car")).toThrow();
    expect(() => recheckOption(withMessage(saved, { ...old, dealer: "Another" }), "car")).toThrow();
  });

  it("names both saved loans and never treats matching figures on a different pair as the same decision", () => {
    const saved = keep();
    const row = saved.listings[0];
    const pairId = row.dealerOption!.id;
    const same = { down: "6000", months: 60, extra: "0", trade_value: "0", trade_payoff: "0" };
    const dealer = { ...same, price: "27554", apr: "7.9" };
    const bank = { ...same, price: "27966", apr: "5.9" };
    const next = savePair(saved, [dealer, bank], pairId);
    expect(next.scenarios.map((item) => item.name)).toEqual(["Dealer loan · Pine Auto · P812", "My lender · Pine Auto · P812"]);
    expect(savedPair(next, [dealer, bank], pairId)).toBe(true);
    expect(savedPair(next, [dealer, bank], crypto.randomUUID())).toBe(false);
    expect(readBackup(backup(next)).scenarios[0].pairId).toBe(pairId);
    expect(() => savePair(saved, [bank, dealer], pairId)).toThrow();
    expect(() => savePair(saved, [dealer, bank], crypto.randomUUID())).toThrow();
    expect(() => savePair(recordDealerReply(saved, "car", "withdrawn", ""), [dealer, bank], pairId)).toThrow();
  });

  it("rejects malformed options or an ambiguous pair identifier even on restore", () => {
    const row = keep().listings[0];
    for (const patch of [{ id: "wrong" }, { at: "Tue" }, { basis: 0 }, { quote: blankQuote() }]) {
      expect(listingSchema.safeParse({ ...row, dealerOption: { ...row.dealerOption, ...patch } }).success).toBe(false);
    }
    const duplicate = { ...row, offer: { ...row.offer, id: "other" } };
    expect(planSchema.safeParse({ ...plan, listings: [row, duplicate] }).success).toBe(false);
    expect(planSchema.safeParse({ ...plan, archive: [{ listing: duplicate, at: stamp, reason: "sold" }], listings: [row] }).success).toBe(false);
  });
});

it("prevents a quote for a different model from backing a paired loan", () => {
  const saved = keep();
  const row = saved.listings[0];
  row.vehicle = row.dealerOption!.vehicle = "2027 Honda Civic Sport";
  row.dealerOption!.quote.source = "Vehicle: 2027 Honda Accord\n" + option.source;
  const restored = readBackup(backup(saved));
  expect(activeOption(restored.listings[0])).toBeUndefined();
  expect(reviewOffers(restored)[0]).not.toHaveProperty("dealer_option");
  expect(reviewOffers(restored)[0].quote?.reviewed).toBe(true);
  expect(restored.listings[0].dealerOption?.quote.source).toContain("Accord");
});

describe("when one message affects both prices", () => {
  const sale = "That car has already sold.";
  function pair() {
    const plan = keep();
    plan.listings[0].dealerOption!.quote.source += "\n" + sale;
    plan.listings[0].offer.quote!.source = "Stock P812. Outside OK. Cash OTD $27,966.";
    return plan;
  }

  it.each(["", option.source, "Contact details removed"])("keeps a missing second message private and holds the unchanged price", (text) => {
    const original = pair();
    const copy = restoreSelection(original, { excluded: [], omitBudget: false, text: new Map([["car:dealer", text]]) });
    const current = copy.listings[0];
    expect(current.needsNewQuote).toBe(true);
    expect(current.dealerOption).toMatchObject({ detached: true, needsNewQuote: true, quote: { source: text, reviewed: false } });
    expect(backup(copy)).not.toContain(sale);
    expect(JSON.parse(backup(copy)).version).toBe(12);
    expect(reviewOffers(copy)[0].quote?.reviewed).toBe(false);
    expect(reviewOffers(copy)[0].dealer_option).toBeUndefined();
    const next = readBackup(backup(copy));
    expect(reviewOffers(next)[0].quote?.reviewed).toBe(false);
    expect(() => recheckOption(next, "car")).toThrow();
    expect(() => keepRevision(next, "car", current, true)).toThrow(/new written quote/);
    const filed = fileDealerOption(next, "car");
    expect(reviewOffers(filed)[0].quote?.reviewed).toBe(false);
    const updated = { ...current, offer: { ...current.offer, quote: { ...quote, claimed_otd: "28500",
      source: "Stock P812. New quote. Cash OTD $28,500." } } };
    const fresh = keepRevision(next, "car", updated, true);
    expect(fresh.listings[0].needsNewQuote).toBeUndefined();
    expect(reviewOffers(fresh)[0].quote?.reviewed).toBe(true);
    expect(() => recheckOption(fresh, "car")).toThrow();
    expect(reviewOffers(original)[0].dealer_option?.source).toContain(sale);
    expect(reviewOffers(original)[0].quote?.reviewed).toBe(true);
  });

  it("cannot discard an unseen financing message by redacting only the primary text", () => {
    const original = pair();
    const source = original.listings[0].offer.quote!.source;
    const restore = (text: string) => restoreSelection(original, {
      excluded: [], omitBudget: false, text: new Map([["car", text]]),
    });
    const undone = restore(source);
    expect(undone.listings[0].needsNewQuote).toBeUndefined();
    expect(reviewOffers(undone)[0].dealer_option?.source).toContain(sale);
    const changed = restore(source.replace("Outside OK.", "Edited."));
    expect(changed.listings[0].needsNewQuote).toBe(true);
    expect(backup(changed)).not.toContain(source);
    expect(JSON.stringify(reviewOffers(changed))).not.toContain(sale);
    expect(() => keepRevision(changed, "car", changed.listings[0], true)).toThrow(/new written quote/);
  });

  it.each(["edited", "erased", "equal", "replaced"] as const)("protects the same worksheet in an old %s pair", (kind) => {
    const old = pair();
    const alt = old.listings[0].dealerOption!;
    if (kind === "edited" || kind === "erased") {
      alt.detached = true;
      if (kind === "erased") alt.quote.source = "";
    } else if (kind === "equal") alt.quote.claimed_otd = "27966";
    else alt.quote.source = "This replaces the previous offer.\n" + alt.quote.source;
    const json = JSON.stringify({ format: "out-the-door", version: 8, plan: old });
    for (const candidate of [readBackup(json), planSchema.parse(old)]) {
      expect(candidate.listings[0].needsNewQuote).toBe(true);
      expect(reviewOffers(candidate)[0].quote?.reviewed).toBe(false);
      expect(reviewOffers(candidate)[0].dealer_option).toBeUndefined();
      expect(() => recheckOption(candidate, "car")).toThrow();
    }
  });

  it("distinguishes a past loan for a different revision from a withheld message for this one", () => {
    const saved = pair();
    const row = saved.listings[0];
    const current = keepRevision(saved, "car", { ...row, offer: { ...row.offer, quote: { ...quote,
      claimed_otd: "28400", source: "P812 is available after all. OTD $28,400." } } }, true);
    const restored = readBackup(backup(current));
    expect(restored.listings[0].needsNewQuote).toBeUndefined();
    expect(reviewOffers(restored)[0].quote?.reviewed).toBe(true);
    expect(activeOption(restored.listings[0])).toBeUndefined();
  });
});

it("keeps the outside price on hold across filing, editing or replacing a loan that conflicts", async () => {
  const { TabLibrary } = await import("./tabLibrary");
  const { holdPrice } = await import("../shopping/priceHolds");
  const start = keep();
  start.revision = 0;
  const old = start.listings[0];
  old.offer.quote!.source = "Stock P812. Outside OK. OTD $27,966.";
  old.dealerOption!.quote.source += "\nIt sold last night.";
  const edits = [
    fileDealerOption(start, "car"),
    withMessage(start, updateListing(old, { ...old, offer: { ...old.offer,
      quote: { ...old.offer.quote!, source: "Hello!\n" + old.offer.quote!.source } } })),
    withMessage(start, updateListing(old, { ...old, color: "Black" })),
    withMessage(start, updateListing(old, { ...old, offer: { ...old.offer,
      quote: { ...old.offer.quote!, expires_on: "2031-01-01" } } })),
    keepBothPrices(start, "car", incoming, "dealer", true),
  ];
  for (const edit of edits) {
    const db = new TabLibrary();
    const original = db.save(start);
    const saved = db.save({ ...edit, revision: original.revision });
    expect(holdPrice(saved, "car")).toBe(true);
    expect(saved.listings[0].needsNewQuote).toBe(true);
    expect(reviewOffers(saved)[0].quote?.reviewed).toBe(false);
    expect(reviewOffers(saved)[0].dealer_option).toBeUndefined();
    expect(() => keepRevision(saved, "car", old, true)).toThrow(/new written quote/);
    expect(holdPrice(db.all()[0], "car")).toBe(true);
    expect(holdPrice(readBackup(backup(saved)), "car")).toBe(true);
    expect(holdPrice(original, "car")).toBe(false);
  }
  const db = new TabLibrary();
  const original = db.save(start);
  const changed = db.save(withMessage(original, updateListing(old, { ...old, notes: "Private" })));
  expect(activeOption(changed.listings[0])).toBeDefined();
  const fresh = keepRevision(changed, "car", { ...incoming, offer: { ...car.offer,
    quote: { ...quote, source: "Stock P812 is available. New terms. OTD $27,966." } } }, true);
  const saved = db.save(fresh);
  expect(saved.listings[0].needsNewQuote).toBeUndefined();
  expect(reviewOffers(saved)[0].quote?.reviewed).toBe(true);
});
