import "fake-indexeddb/auto";
import { openDB } from "idb";
import { expect, it } from "vitest";
import { z } from "zod";
import { $ZodError } from "zod/v4/core";
import { pasteMail } from "../shopping/email";
import { addContact, beginShopping, capture, closeSeller, holdPrice } from "../shopping/workflow";
import { backup, backupSchema, loadLibrary, readBackup, save } from "./library";
import { blankListing, blankPlan, blankQuote, planSchema } from "./model";

it("closes a live v9 writer before it can drop an inbox during a budget edit", async () => {
  // Both the pre-inbox app and the first inbox build wrote version 9.
  const old = await openDB("out-the-door", 9, {
    upgrade(db) { db.createObjectStore("purchases", { keyPath: "id" }); },
    blocking() { old.close(); },
  });
  const car = { ...blankListing(), dealer: "West", vehicle: "2027 Alder" };
  car.offer.reference = "QT-17";
  const id = car.offer.id;
  const seller = "west@dealer.example";
  const original = { ...blankPlan(), name: "First car", revision: 1 };
  const started = beginShopping({ ...original, id: crypto.randomUUID(), listings: [car] },
    { mode: "manual", address: "buyer@shop.example", zip: "85004" });
  const reply = pasteMail(seller, "Stock QT-17 is no longer available.");
  const inbox = closeSeller(capture(addContact(started, id, seller), [reply]).plan, id);
  await old.put("purchases", original);
  await old.put("purchases", inbox);

  const { plans } = await loadLibrary();
  expect(plans).toEqual(expect.arrayContaining([original, inbox]));
  expect(() => old.transaction("purchases", "readwrite")).toThrow();
  await expect(openDB("out-the-door", 9)).rejects.toHaveProperty("name", "VersionError");
  await expect(openDB("out-the-door", 10)).rejects.toHaveProperty("name", "VersionError");
  await expect(openDB("out-the-door", 11)).rejects.toHaveProperty("name", "VersionError");
  await expect(openDB("out-the-door", 12)).rejects.toHaveProperty("name", "VersionError");
  const db = await openDB("out-the-door");
  db.close();
  expect(db.version).toBe(Math.max(...backupSchema.shape.version.def.values));

  const edited = await save({ ...inbox, budget: "32000" });
  const reloaded = (await loadLibrary()).plans.find((item) => item.id === edited.id)!;
  expect(reloaded.budget).toBe("32000");
  expect(reloaded.shopping?.threads[0]).toMatchObject({ closed: true, recipient: seller, messages: [reply] });
  expect(reloaded.shopping).toEqual(inbox.shopping);
  expect(holdPrice(reloaded, id)).toBe(true);
  expect(readBackup(backup(reloaded)).shopping).toEqual(inbox.shopping);
});

// Older clients strip fields outside their schema on the next save. Review the
// database and backup versions when adding even a nested, optional property.
it("pins the stored field sets to their writer version", () => {
  const fields = new Set<string>();
  z.toJSONSchema(planSchema, {
    io: "input",
    override({ jsonSchema }) {
      if (jsonSchema.properties) fields.add(Object.keys(jsonSchema.properties).sort().join(" "));
    },
  });
  expect(Math.max(...backupSchema.shape.version.def.values)).toBe(13);
  expect([...fields].sort()).toEqual([
    "addons charges claimed_otd expires_on reviewed selling_price source terms",
    "address checkIssue checkedAt cleared cursor held mode more phase threads zip",
    "advertised_price id quote reference",
    "alternative ambiguous attachments autoReply body byHand confirmationOf contactPause copiedRequest date decision earlierCheckedAt fileKey fileReview formatting htmlWarning id inReplyTo incomplete large matchedAt messageId position priceChecks receivedAt replyTo sender subject versionsCheckedAt",
    "amount kind name",
    "apr down extra months price trade_payoff trade_value",
    "archive budget contactLimits id listings location name outreach revision scenarios shopping updated",
    "at basePrice basis body dealer due goal id outcome reference sentAt target vehicle",
    "at basePrice basis body dealer goal match reference target vehicle",
    "at basis color dealer detached id needsNewQuote quote reference vehicle",
    "at body id messageId source status subject",
    "at checkedPages lengths recheckingPrice text",
    "at dealer dealerFinance filedEarlier quote reference vehicle",
    "at dealer id kind note reference vehicle",
    "at kind note",
    "at listing reason",
    "basis id",
    "body source subject",
    "body subject",
    "checkLatest color dealer dealerOption draft history inventory messages miles_away needsNewQuote noOutreach notes offer quoteAt replies updated url vehicle",
    "closed dealer draft garageCount listingId messages optedOut outgoing previousDraft readOnly recipient reference skipped vehicle withdrawn",
    "content messageId sender",
    "dealerId listingId note observed price source stock terms updated vin",
    "dismissed message reason",
    "headerKey problem",
    "headerKey size",
    "id loan name pairId priceFrom saved",
    "limited salt stopped",
    "listingId method quoteAt",
    "listingId reviewed",
    "records salt",
    "uid validity",
  ]);
});

it("keeps normalization, limits and rejected field paths stable across validation builds", () => {
  const car = { ...blankListing(), dealer: "  West  ", vehicle: "Cove", miles_away: 0 };
  car.offer.quote = { ...blankQuote(), claimed_otd: "29999.50", source: "  Terms in writing  " };
  const saved = { ...blankPlan(), name: "  My purchase ", listings: [car], scenarios: undefined, unexpected: true };
  const read = planSchema.parse(saved);
  expect(read.name).toBe("My purchase");
  expect(read.listings[0].dealer).toBe("West");
  expect(read.listings[0].offer.quote).toEqual(car.offer.quote);
  expect(read.scenarios).toEqual([]);
  expect(read).not.toHaveProperty("unexpected");
  expect(saved.listings[0].dealer).toBe("  West  ");
  for (const [record, path] of [
    [{ ...saved, revision: 2.5 }, ["revision"]],
    [{ ...saved, budget: "0" }, ["budget"]],
    [{ ...saved, name: " ".repeat(10) }, ["name"]],
    [{ ...saved, listings: [{ ...car, url: "https://buyer@dealer.example" }] }, ["listings", 0, "url"]],
    [{ ...saved, listings: [{ ...car, miles_away: -1 }] }, ["listings", 0, "miles_away"]],
    [{ ...saved, listings: [{ ...car, offer: { ...car.offer, quote: {
      ...car.offer.quote, source: "x".repeat(20_001) } } }] }, ["listings", 0, "offer", "quote", "source"]],
  ] as const) {
    const result = planSchema.safeParse(record);
    expect(result.error).toBeInstanceOf($ZodError);
    expect(result.error?.issues[0].path).toEqual(path);
  }
});
