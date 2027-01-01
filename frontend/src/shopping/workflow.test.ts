import { describe, expect, it } from "vitest";
import { blankListing, blankPlan, blankQuote, planSchema, type Plan } from "../garage/model";
import { backup, readBackup } from "../garage/library";
import { reviewOffers } from "../garage/paymentOptions";
import { restoreSelection } from "../garage/privacy";
import { archiveOffer, removeArchivedOffer, removeOffer, restoreOffer } from "../garage/archive";
import {
  addContact, beginShopping, capture, checkEarlier, closeSeller, dismissHeld, draftFor, getThread, holdPrice, logOutgoing,
  markAside, markWithdrawn, matchHeld, matchSuggestion, pause, recordDraft, resume, reviewFiles, sendBlock,
  setDecision, stop, updateReceipt,
} from "./workflow";
import { canCorrectEmail, correctEmail } from "./addresses";
import { withControls } from "./connector";
import type { IncomingMail, Outgoing, Shopping } from "./schema";

const listing = {
  ...blankListing(), vehicle: "2027 Alder Cove", dealer: "West Motors",
  offer: {
    id: "west", advertised_price: "28080", reference: "QT-17",
    quote: { ...blankQuote(), reviewed: true, claimed_otd: "30400", source: "Old terms" },
  },
};
const buyer = { ...blankPlan(), name: "New car", budget: "32999", listings: [listing] };
const sender = "shop@buyer.example";
const seller = "west@dealer.example";

function setup(mode: "manual" | "connected" = "manual") {
  return addContact(beginShopping(buyer, { mode, address: sender, zip: "77002" }), "west", seller);
}

it("leaving mail out of a copy never silently promotes a price without its text", () => {
  const omit = { excluded: [], omitBudget: false, omitMail: true, text: new Map<string, string>() };
  const plan = setup();
  const extra = { ...listing, offer: { ...listing.offer, id: "other", quote: { ...listing.offer.quote, source: " " } } };
  plan.listings.push(extra);
  const copy = restoreSelection(plan, omit);
  expect(copy.shopping).toBeUndefined();
  expect(copy.listings.map((car) => car.offer.quote?.reviewed)).toEqual([true, false]);
  expect(plan.listings[1].offer.quote?.reviewed).toBe(true);
  const past = restoreSelection(archiveOffer(plan, "other", "sold"), omit);
  expect(restoreOffer(past, "other").listings.find((car) => car.offer.id === "other")?.offer.quote?.reviewed).toBe(false);
  expect(restoreSelection(plan, { ...omit, omitMail: false }).listings[1].offer.quote?.reviewed).toBe(true);
});

it("keeps every price on hold during a partial check even before a contact is selected", () => {
  const plan = beginShopping(buyer, { mode: "manual", address: sender, zip: "77002" });
  const clean = { ...plan.shopping!, mode: "connected" as const, cursor: { validity: 2, uid: 9 } };
  const unlinked = { ...listing, offer: { ...listing.offer, id: "unlinked", reference: "" } };
  const cars = [listing, unlinked];
  for (const shopping of [{ ...clean, more: true }, { ...clean, cursor: undefined }]) {
    const waiting = { ...plan, listings: cars, shopping };
    expect(reviewOffers(waiting).map((item) => item.quote?.reviewed)).toEqual([false, false]);
    expect(reviewOffers({ ...waiting, shopping: clean }).map((item) => item.quote?.reviewed)).toEqual([true, true]);
    const restored = readBackup(backup(waiting));
    expect(reviewOffers(restored).map((item) => item.quote?.reviewed)).toEqual([false, false]);
    const dropped = restoreSelection(restored, { omitMail: true, omitBudget: false, excluded: [], text: new Map() });
    expect(reviewOffers(dropped).map((item) => item.quote?.reviewed)).toEqual([false, false]);
  }
});

it("checks unreadable messages and exact stock references for a car with no email address", () => {
  const plan = setup();
  const add = (id: string, reference: string) => ({ ...listing, dealer: "East", offer: { ...listing.offer, id, reference } });
  plan.listings.push(add("east", "Stock #QT-170"), add("north", ""), add("south", "QT-1701"));
  for (const sender of ["unfamiliar@dealer.example", seller]) {
    const mail = letter({ sender, subject: "Stock QT-170 has changed", body: "Still interested?" });
    const batch = capture(plan, [mail]);
    expect(holdPrice(batch.plan, "east")).toBe(true);
    expect(holdPrice(batch.plan, "west")).toBe(sender === seller);
    expect(holdPrice(batch.plan, "north")).toBe(false);
    expect(holdPrice(batch.plan, "south")).toBe(false);
    expect(batch.plan.shopping!.threads).toHaveLength(1);
    expect(batch.plan.listings[1].offer.quote?.reviewed).toBe(true);
    if (batch.held) {
      expect(matchSuggestion(batch.plan, batch.plan.shopping!.held[0])).toBeUndefined();
      expect(holdPrice(dismissHeld(batch.plan, mail.id), "east")).toBe(false);
    } else {
      expect(sendBlock(batch.plan, thread(batch.plan))).toMatch(/stock number/);
      expect(() => send(batch.plan)).toThrow(/stock number/);
      expect(holdPrice(markAside(batch.plan, "west", mail.id, { revision: batch.plan.revision, prices: ["west"] }), "east")).toBe(true);
      expect(holdPrice(markAside(batch.plan, "west", mail.id, { revision: batch.plan.revision, prices: ["west", "east"] }), "east")).toBe(false);
      const removed = removeOffer(batch.plan, "west");
      expect(removed.listings[0].offer.quote?.reviewed).toBe(false);
      expect(removed.listings[1].offer.quote?.reviewed).toBe(true);
    }
  }
  const unreadable = capture(plan, [letter({ sender: "", subject: "", body: "" })]).plan;
  expect(reviewOffers(unreadable).every((item) => !item.quote?.reviewed)).toBe(true);
  const archived = archiveOffer(unreadable, "east", "other");
  const reduced = restoreSelection(archived, { omitMail: true, omitBudget: false, excluded: [], text: new Map() });
  expect(restoreOffer(reduced, "east").listings.find((item) => item.offer.id === "east")?.offer.quote?.reviewed).toBe(false);
});

it("new dealer mail cannot claim to have confirmed an earlier worksheet", () => {
  const current = setup();
  const received = capture(current, [letter({ confirmationOf: crypto.randomUUID(), copiedRequest: crypto.randomUUID() })]);
  expect(received.added).toBe(1);
  expect(thread(received.plan).messages[0].confirmationOf).toBeUndefined();
  expect(thread(received.plan).messages[0].copiedRequest).toBeUndefined();
});

function thread(plan: Plan) {
  return plan.shopping!.threads[0];
}
function letter(patch: Partial<IncomingMail> = {}): IncomingMail {
  return {
    id: crypto.randomUUID(), receivedAt: new Date().toISOString(), subject: "Price · QT-17",
    sender: seller, messageId: "<new@dealer.example>", body: "New cash quote. Stock QT-17.",
    attachments: 0, decision: "pending", ...patch,
  };
}

function send(plan: Plan, patch: Partial<Outgoing> = {}) {
  const draft = draftFor(plan, "west", "Could you clarify the written price?");
  return logOutgoing(plan, "west", {
    ...draft, id: crypto.randomUUID(), at: new Date().toISOString(), status: "recorded", ...patch,
  });
}

describe("correct an unused contact", () => {
  const other = "shop@third.example";
  it("keeps an unsent draft but never redirects earlier mail, holds, or a stopped contact", async () => {
    const plan = setup();
    const draft = { ...draftFor(plan, "west"), body: "Please confirm line by line." };
    const saved = recordDraft(plan, "west", draft);
    const fixed = await correctEmail(saved, other, "west");
    expect(thread(fixed).recipient).toBe(other);
    expect(thread(fixed).draft).toEqual(draft);
    expect((await correctEmail(saved, other)).shopping!.address).toBe(other);
    expect(thread(saved).recipient).toBe(seller);
    for (const started of [send(plan), capture(plan, [letter()]).plan, closeSeller(plan, "west"),
      stop(plan), pause(plan), capture(plan, [letter({ sender: other })]).plan]) {
      expect(canCorrectEmail(started)).toBe(false);
      await expect(correctEmail(started, other, "west")).rejects.toThrow();
      await expect(correctEmail(started, other)).rejects.toThrow();
    }
  });

  it("will not reuse an address or take one from the held pile", async () => {
    const plan = setup();
    await expect(correctEmail(plan, seller.toUpperCase())).rejects.toThrow();
    for (const address of [sender, seller, "wrong", " ", other + "," + seller]) {
      await expect(correctEmail(plan, address, "west")).rejects.toThrow();
    }
    const { plan: stranger } = capture(plan, [letter({ sender: other, subject: "", body: "Hello" })]);
    await expect(correctEmail(stranger, other, "west")).rejects.toThrow();
  });

  it("a connected dealer needs a fresh server check, with no account changes or pinned contacts", async () => {
    const plan = setup("connected");
    const ok = { address: sender, send_enabled: true, phase: "active" as const, closed: [], pinned: [], receipts: [] };
    await expect(correctEmail(plan, other)).rejects.toThrow();
    await expect(correctEmail(plan, other, "west")).rejects.toThrow();
    for (const state of [{ ...ok, pinned: undefined }, { ...ok, address: other }, { ...ok, closed: ["west"] },
      { ...ok, phase: "paused" as const }, { ...ok, pinned: ["west"] }]) {
      await expect(correctEmail(plan, other, "west", async () => state)).rejects.toThrow();
    }
    const fixed = await correctEmail(plan, other, "west", async () => ok);
    expect(thread(fixed).recipient).toEqual(other);
    expect(fixed.shopping!.address).toEqual(sender);
  });
});

describe("one purchase, one dedicated mailbox", () => {
  it("keeps contact and original evidence on reload, ignores unknown secrets in backups and detaches a connected copy", () => {
    const plan = capture(setup("connected"), [letter()]).plan;
    const contents = backup({ ...plan, shopping: { ...plan.shopping, key: "secret" } as Shopping });
    expect(JSON.parse(contents).version).toBe(10);
    expect(contents).not.toContain("secret");
    expect(planSchema.parse(JSON.parse(contents).plan)).toEqual(plan);
    const restored = readBackup(contents);
    expect(restored.id).not.toBe(plan.id);
    expect(restored.shopping?.mode).toBe("copy");
    expect(restored.shopping?.phase).toBe("stopped");
    expect(thread(restored).messages[0].body).toBe("New cash quote. Stock QT-17.");
    expect(() => send(restored)).toThrow();
    expect(() => resume(restored)).toThrow();
  });

  it("does not duplicate dealer addresses or let a changed car inherit an approval", () => {
    const plan = setup();
    const other = { ...listing, offer: { ...listing.offer, id: "other" } };
    expect(() => addContact({ ...plan, listings: [listing, other] }, "other", seller.toUpperCase())).toThrow();
    expect(() => addContact(plan, "west", "another@dealer.example")).toThrow();
    expect(() => addContact(plan, "other", seller)).toThrow();
    expect(() => send({ ...plan, listings: [{ ...listing, vehicle: "Different car" }] })).toThrow();
    expect(() => send({ ...plan, listings: [] })).toThrow();
    expect(() => beginShopping(plan, { mode: "manual", address: sender, zip: "77002" })).toThrow();
  });

  it("uses a labeled listing stock number without editing the saved car", () => {
    const car = { ...listing, offer: { ...listing.offer, reference: "Stock #QT-17" } };
    const plan = addContact(beginShopping({ ...buyer, listings: [car] }, { mode: "manual", address: sender, zip: "77002" }), "west", seller);
    expect(draftFor(plan, "west").subject).toContain("QT-17");
    expect(plan.listings[0].offer.reference).toBe("Stock #QT-17");
    expect(() => send(plan)).not.toThrow();
  });

  it("never introduces private context in an initial request", () => {
    const draft = draftFor(setup(), "west");
    expect(draft.body).toContain("QT-17");
    expect(draft.body).toContain("77002");
    expect(draft.body).not.toMatch(/32999|32,999|Old terms|30,400|30400|28080/);
    expect(draft.source).toBeNull();
    expect(() => send(pause(setup()))).toThrow();
    expect(() => send(stop(setup()))).toThrow();
    expect(() => send(closeSeller(setup(), "west"))).toThrow();
    expect(() => resume(stop(setup()))).toThrow();
    expect(thread(send(resume(pause(setup())))).outgoing).toHaveLength(1);
  });

  it("records edits and rejection without indicating submission or replacing the buyer's decisions", () => {
    const plan = setup();
    const edited = { ...draftFor(plan, "west"), body: "Please give me a written quote." };
    const saved = recordDraft(plan, "west", edited);
    expect(draftFor(saved, "west").body).toEqual(edited.body);
    const skipped = setDecision(saved, "west", true);
    expect(thread(skipped).outgoing).toHaveLength(0);
    expect(() => send(skipped)).toThrow();
    expect(() => send(setDecision(skipped, "west", false))).not.toThrow();
    const updated = capture(saved, [letter()]).plan;
    expect(thread(updated).draft).toBeUndefined();
    expect(() => send(updated, edited)).toThrow();
    expect(() => send(plan, { subject: "QT-17\nBcc: hidden@dealer.example" })).toThrow();
  });

  it("keeps one replaced draft as plain text without reply authority through repeated arrivals", () => {
    const plan = setup();
    const words = { subject: "A question for West", body: "Can you share the cost of the winter mats?" };
    const saved = recordDraft(plan, "west", { ...words, source: null });
    const first = letter();
    const different = letter({ body: "Another quote for stock QT-17.", messageId: "<later@dealer.example>" });
    const updated = capture(saved, [first, first, different]).plan;
    expect(thread(saved).draft).toEqual({ ...words, source: null });
    expect(thread(updated).previousDraft).toEqual(words);
    expect(thread(updated).draft).toBeUndefined();
    const reloaded = readBackup(backup(updated));
    expect(thread(reloaded).previousDraft).toEqual(words);
    const current = draftFor(reloaded, "west");
    expect(current.source).toBe(different.id);
    expect(JSON.stringify(current)).not.toContain("mats");
    expect(() => recordDraft(reloaded, "west", { ...words, source: null })).toThrow();
    expect(() => send(updated)).toThrow(/earlier/);
    const checked = checkEarlier(updated, "west", [different.id, first.id]);
    expect(thread(recordDraft(checked, "west", current)).previousDraft).toBeUndefined();
    expect(thread(send(checked)).previousDraft).toBeUndefined();
    expect(thread(resume(pause(updated))).previousDraft).toEqual(words);
  });

  it("clears retired draft text on a stop, opt-out, withdrawal or restoration of connected mail", () => {
    const plan = setup("connected");
    const saved = recordDraft(plan, "west", { ...draftFor(plan, "west"), body: "Earlier request" });
    const mail = letter();
    const updated = capture(saved, [mail]).plan;
    expect(thread(updated).previousDraft?.body).toBe("Earlier request");
    const off = capture(updated, [letter({ messageId: "<off@example.com>", body: "Stop emailing me." })]).plan;
    expect(thread(off).optedOut).toBe(true);
    const state = { address: sender, send_enabled: true, phase: "active" as const, closed: [], receipts: [] };
    for (const closed of [off, readBackup(backup(updated)), stop(updated), closeSeller(updated, "west"),
      withControls(updated, { ...state, closed: ["west"] }),
      withControls(updated, { ...state, phase: "stopped" }),
      markWithdrawn(updated, "west", mail.id)]) {
      expect(thread(closed).draft).toBeUndefined();
      expect(thread(closed).previousDraft).toBeUndefined();
    }
  });

  it("holds previous prices as soon as a reply arrives and never edits the saved worksheet implicitly", () => {
    const plan = setup();
    const email = letter();
    const incoming = capture(plan, [email]).plan;
    expect(holdPrice(incoming, "west")).toBe(true);
    expect(reviewOffers(incoming)[0].quote?.reviewed).toBe(false);
    expect(incoming.listings[0]).toEqual(listing);
    expect(reviewOffers(send(incoming))[0].quote?.reviewed).toBe(false);
    const aside = markAside(incoming, "west", email.id, { revision: incoming.revision, prices: ["west"] });
    expect(holdPrice(aside, "west")).toBe(false);
    expect(reviewOffers(aside)[0].quote?.reviewed).toBe(true);
    const withdrawn = markWithdrawn(incoming, "west", email.id);
    expect(thread(withdrawn).closed).toBe(true);
    expect(holdPrice(withdrawn, "west")).toBe(true);
    expect(reviewOffers(withdrawn)).toEqual([]);
    expect(withdrawn.archive?.[0].listing.offer.quote?.claimed_otd).toBe("30400");
    expect(reviewOffers(restoreOffer(withdrawn, "west"))[0].quote?.reviewed).toBe(false);
  });

  it("deduplicates message IDs and copies, holds redirects, conflicting IDs, old replies and unfamiliar senders", () => {
    const now = letter({ date: "2027-03-03T00:00:00.000Z" });
    const older = letter({ date: "2027-03-01T00:00:00.000Z", body: "Old price", messageId: "<old@dealer.example>" });
    const batch = capture(setup(), [
      now, letter({ id: crypto.randomUUID() }), letter({ messageId: undefined }),
      letter({ body: "Different car" }), older,
      letter({ sender: "new@dealer.example", messageId: undefined }),
      letter({ replyTo: "elsewhere@dealer.example", messageId: undefined }),
    ]);
    expect(batch.duplicates).toBe(2);
    expect(batch.added).toBe(1);
    expect(thread(batch.plan).messages).toEqual([now]);
    expect(batch.plan.shopping!.held.map((item) => item.reason)).toEqual(["conflict", "older", "stranger", "redirect"]);
    expect(batch.plan.shopping!.threads).toHaveLength(1);
    expect(() => send(batch.plan)).toThrow();
  });

  it("holds a changed sender tied to the request, and releases the price only after the buyer checks", () => {
    const prior = send(setup(), { messageId: "<my-request@buyer.example>" });
    for (const link of [{ inReplyTo: "<my-request@buyer.example>" }, { replyTo: seller }]) {
      const mail = letter({ sender: "unverified@dealer.example", body: "This car has sold.", ...link });
      const batch = capture(prior, [mail]);
      expect(batch.held).toBe(1);
      expect(thread(batch.plan).messages).toHaveLength(0);
      expect(holdPrice(batch.plan, "west")).toBe(true);
      expect(reviewOffers(batch.plan)[0].quote?.reviewed).toBe(false);
      expect(holdPrice(dismissHeld(batch.plan, mail.id), "west")).toBe(false);
    }
    const stranger = capture(prior, [letter({ sender: "other@unrelated.example", subject: "News", body: "Stock sale this week." })]);
    expect(holdPrice(stranger.plan, "west")).toBe(false);
  });

it("holds prices until the last mailbox batch and clearance of any unreadable item", () => {
    const plan = setup("connected");
    const waiting: Plan = { ...plan, shopping: { ...plan.shopping!, cursor: { uid: 12, validity: 5 }, more: true } };
    const caughtUp = { ...waiting, shopping: { ...waiting.shopping!, more: false } };
    const bad = letter({ sender: "", subject: "Open the original", body: "" });
    const unknown = capture(caughtUp, [bad]).plan;
    for (const held of [waiting, unknown]) {
      expect(holdPrice(held, "west")).toBe(true);
      expect(reviewOffers(held)[0].quote?.reviewed).toBe(false);
      expect(held.listings[0].offer.quote?.reviewed).toBe(true);
      expect(() => send(held)).toThrow();
      expect(holdPrice(readBackup(backup(held)), "west")).toBe(true);
    }
    expect(holdPrice(caughtUp, "west")).toBe(false);
    expect(holdPrice(dismissHeld(unknown, bad.id), "west")).toBe(false);
  });

  it("also pauses the named car when a saved contact replies about a different purchase listing", () => {
    const other = { ...listing, dealer: "East", offer: { ...listing.offer, id: "east", reference: "QT-170" } };
    const both = addContact({ ...setup(), listings: [listing, other] }, "east", "east@dealer.example");
    for (const patch of [
      { subject: "Update for stock QT-170" }, { body: "Stock QT-170 sold yesterday." },
      { alternative: "Stock QT-170 now costs more." }, { attachments: 1 }, { body: "QT-170" },
    ]) {
      const mail = letter(patch);
      let plan: Plan = capture(both, [mail]).plan;
      if (mail.attachments) {
        expect(holdPrice(plan, "east")).toBe(false);
        plan = reviewFiles(plan, "west", mail.id, "Only with dealer financing on stock QT-170.");
      }
      expect(holdPrice(plan, "east")).toBe(true);
      expect(holdPrice(plan, "west")).toBe(true);
      expect(reviewOffers(plan).map((o) => o.quote?.reviewed)).toEqual([false, false]);
      expect(getThread(plan, "east").messages).toHaveLength(0);
      expect(getThread(plan, "west").messages[0].id).toBe(mail.id);
      expect(sendBlock(plan, getThread(plan, "east"))).toMatch(/West Motors/);
      expect(getThread(plan, "east").recipient).toBe("east@dealer.example");
      expect(holdPrice(readBackup(backup(plan)), "east")).toBe(true);
      expect(removeOffer(plan, "west").listings[0].offer.quote?.reviewed).toBe(false);
      expect(holdPrice(markAside(plan, "west", mail.id, { revision: plan.revision, prices: ["west"] }), "east")).toBe(true);
      expect(holdPrice(markAside(plan, "west", mail.id, { revision: plan.revision, prices: ["west", "east"] }), "east")).toBe(false);
    }
    // A partial reference, a different unrelated code or the same stock
    // number used by two dealers is not evidence of a mix-up.
    for (const text of ["Stock QT-17.", "Stock QT-1701.", "Stock AB123", "QT-1701"]) {
      expect(holdPrice(capture(both, [letter({ body: text })]).plan, "east")).toBe(false);
    }
    const twin = addContact({ ...setup(), listings: [listing, { ...other,
      offer: { ...other.offer, reference: "QT-17" } }] }, "east", "east@dealer.example");
    expect(holdPrice(capture(twin, [letter()]).plan, "east")).toBe(false);
  });

  it("a stranger naming the exact stock pauses its price and outreach pending review, never routes mail", () => {
    const original = setup();
    const other = { ...listing, dealer: "East", offer: { ...listing.offer, id: "east", reference: "QT-170" } };
    const both = addContact({ ...original, listings: [listing, other] }, "east", "east@dealer.example");
    for (const patch of [
      { body: "We sold stock QT-17 just now." }, { subject: "Stock #QT-17 unavailable" },
      { alternative: "Stock QT-17 now requires our financing" },
    ]) {
      const update = letter({ sender: "rep@elsewhere.example", subject: "Update", body: "Please call", ...patch });
      const { plan, held } = capture(both, [update]);
      expect(held).toBe(1);
      expect(thread(plan).messages).toEqual([]);
      expect(thread(plan).recipient).toBe(seller);
      expect(holdPrice(plan, "west")).toBe(true);
      expect(holdPrice(plan, "east")).toBe(false);
      expect(() => send(plan)).toThrow();
      expect(holdPrice(dismissHeld(plan, update.id), "west")).toBe(false);
    }
  });


  it("lets a buyer link a verified salesperson without changing the saved recipient, evidence or accepted quote", () => {
    const prior = setup();
    const saved = recordDraft(prior, "west", draftFor(prior, "west"));
    const reply = letter({ sender: "rep@dealer.example", replyTo: "desk@dealer.example" });
    const batch = capture(saved, [reply]);
    expect(batch.added).toBe(0);
    const held = batch.plan.shopping!.held[0];
    expect(matchSuggestion(batch.plan, held)?.listingId).toBe("west");
    expect(() => matchHeld(batch.plan, reply.id, "east")).toThrow();
    const matched = matchHeld(batch.plan, reply.id, "west");
    expect(matched.shopping!.held).toHaveLength(0);
    expect(thread(matched).messages[0]).toMatchObject({ ...reply, matchedAt: expect.any(String) });
    expect(thread(matched).recipient).toBe(seller);
    expect(thread(matched).draft).toBeUndefined();
    expect(matched.listings).toEqual(prior.listings);
    expect(holdPrice(matched, "west")).toBe(true);
    expect(capture(matched, [{ ...reply, id: crypto.randomUUID() }]).duplicates).toBe(1);
    expect(() => matchHeld(matched, reply.id, "west")).toThrow();
    const restored = readBackup(backup(matched));
    expect(thread(restored).messages).toEqual(thread(matched).messages);
    expect(thread(restored).recipient).toBe(seller);
    expect(holdPrice(restored, "west")).toBe(true);
    expect(() => send(matched, thread(saved).draft)).toThrow();
  });

  it("honors verified requests to stop from a different sender and preserves the original Message ID", () => {
    const previous = send(setup(), { messageId: "<request@buyer.example>" });
    const reply = letter({ sender: "rep@dealer.example", inReplyTo: "<request@buyer.example>", body: "Please stop emailing us." });
    const { plan } = capture(previous, [reply]);
    const matched = matchHeld(plan, reply.id, "west");
    expect(thread(matched).messages[0].messageId).toBe(reply.messageId);
    expect(thread(matched).optedOut).toBe(true);
    expect(() => send(matched)).toThrow();
  });

  it("doesn't accept contradictory routing clues, older mail, ambiguous identity or a repeated message ID as a handoff", () => {
    const prior = send(setup(), { messageId: "<first@buyer.example>" });
    const second = { ...listing, dealer: "East", offer: { ...listing.offer, id: "east", reference: "EA99" } };
    const both = addContact({ ...prior, listings: [listing, second] }, "east", "east@dealer.example");
    const known = capture(both, [letter({ body: "First price", date: "2027-02-01T00:00:00.000Z" })]).plan;
    for (const change of [
      { replyTo: "east@dealer.example" }, { body: "This is for stock EA99", inReplyTo: "<first@buyer.example>" },
      { body: "Unrelated" }, { date: "2027-01-15T00:00:00.000Z" }, { ambiguous: true as const },
      { sender }, { messageId: "<new@dealer.example>" }, { subject: "Delivery failure" },
      { body: "Stock QT-17 and stock EA99" },
    ]) {
      const reply = letter({ sender: "rep@dealer.example", messageId: "<another@dealer.example>", ...change });
      const { plan } = capture(known, [reply]);
      expect(matchSuggestion(plan, plan.shopping!.held[0])).toBeUndefined();
      expect(() => matchHeld(plan, reply.id, "west")).toThrow();
    }
  });

  it("keeps conflicting reply references visible even when the message text was repeated", () => {
    const initial = letter();
    const batch = capture(setup(), [initial, { ...initial, id: crypto.randomUUID(), inReplyTo: "<other@dealer.example>" }]);
    expect(batch.held).toBe(1);
    expect(batch.plan.shopping!.held[0].reason).toBe("conflict");
  });

  it("erases the associated messages on permanent removal but keeps them on archive and restore", () => {
    const plan = capture(send(setup()), [letter(), letter({ body: "Earlier terms" })]).plan;
    const archived = archiveOffer(plan, "west", "paused");
    expect(thread(restoreOffer(archived, "west"))).toEqual(thread(plan));
    for (const erased of [
      removeOffer(plan, "west"), removeArchivedOffer(archived, "west"),
      restoreSelection(plan, { excluded: ["west"], omitBudget: false, text: new Map() }),
    ]) {
      expect(erased.shopping?.threads).toEqual([]);
      expect(erased.shopping?.held).toEqual([]);
      expect(JSON.stringify(erased)).not.toContain(seller);
    }
  });

  it("removing mail that references two sellers never reinstates the other seller’s held quote", () => {
    const prior = send(setup(), { messageId: "<west-request@buyer.example>" });
    const second = { ...listing, dealer: "East", offer: { ...listing.offer, id: "east", reference: "EA99" } };
    const east = "east@dealer.example";
    const paired = addContact({ ...prior, listings: [listing, second] }, "east", east);
    const batch = capture(paired, [letter({ sender: east, inReplyTo: "<west-request@buyer.example>" })]);
    expect(batch.held).toBe(1);
    for (const id of ["west", "east"]) {
      expect(holdPrice(batch.plan, id)).toBe(true);
      const one = removeOffer(batch.plan, id);
      expect(one.shopping?.held).toEqual([]);
      expect(reviewOffers(one)[0].quote?.reviewed).toBe(false);
    }
  });

  it("never restores a held offer into the ranking by leaving out emails or editing the source", () => {
    const pending = capture(setup(), [letter()]).plan;
    const archived = markWithdrawn(pending, "west", thread(pending).messages[0].id);
    const omit = { excluded: [], omitBudget: false, omitMail: true, text: new Map<string, string>() };
    const copy = restoreSelection(pending, omit);
    expect(copy.shopping).toBeUndefined();
    expect(copy.listings[0].offer.quote?.reviewed).toBe(false);
    expect(restoreOffer(restoreSelection(archived, omit), "west").listings[0].offer.quote?.reviewed).toBe(false);
    const clean = restoreSelection(pending, { ...omit, omitMail: false, text: new Map([["west", "Edited terms"]]) });
    expect(clean.listings[0].offer.quote?.reviewed).toBe(false);
    expect(JSON.stringify(clean)).not.toContain(seller);
  });

  it("honors an explicit request for no further mail, even when older terms were approved", () => {
    const prior = send(setup());
    for (const body of ["Please do not email me again.", "Stop contacting us.", "Take me off your list."]) {
      const plan = capture(prior, [letter({ body })]).plan;
      expect(thread(plan).closed).toBe(true);
      expect(() => send(plan)).toThrow();
    }
    const footer = capture(prior, [letter({ body: "To unsubscribe, click here." })]).plan;
    expect(thread(footer).closed).toBe(false);
  });

it("honors a direct stop across email versions without acting on footers or quoted requests", () => {
    for (const directive of ["STOP", "Don't contact this address again.", "Please remove me from your email list.",
      "I’m not your contact. Please stop sending us emails.", "No more email please.", "Do not reach out to me again.",
      "Please, stop emailing me.", "Unsubscribe me.", "Please stop.", "Stop sending messages to this address."]) {
      for (const field of ["body", "subject", "alternative"] as const) {
        const message = letter({ [field]: directive });
        const { plan } = capture(setup(), [message]);
        expect(thread(plan).optedOut, directive).toBe(true);
        expect(() => send(plan)).toThrow();
      }
    }
    for (const body of ["Reply STOP to opt out.", "To unsubscribe me, use your preferences.",
      "Stop by when you have time.", "Stop calling. Email only.", "Do not contact me by phone.",
      "There are no more email offers.", "Thanks.\nOn Friday, Driver wrote:\n> Stop emailing us.",
      "Please click here to unsubscribe.", "> Do not email us.", "No more emails are required from you."]) {
      const { plan } = capture(setup(), [letter({ body })]);
      expect(thread(plan).closed, body).toBe(false);
    }
  });


  it("keeps a fresh message with identical words and a new ID but never counts a reimport", () => {
    const first = letter({ date: "2027-02-19T04:00:00.000Z" });
    const next = letter({ messageId: "<repeated@dealer.example>", date: "2027-02-22T04:00:00.000Z" });
    const { plan, added, duplicates } = capture(setup(), [first, next, { ...next, id: crypto.randomUUID() }]);
    expect(added).toBe(2);
    expect(duplicates).toBe(1);
    expect(thread(plan).messages[0].id).toBe(next.id);
  });

  it("never spends two rounds on one source or more than three on a seller", () => {
    let plan = send(setup());
    expect(() => send(plan)).toThrow();
    for (let index = 0; index < 3; index++) {
      const msg = letter({ body: "Revision " + index, messageId: undefined });
      plan = capture(plan, [msg]).plan;
      if (index < 2) plan = send(plan);
    }
    expect(thread(plan).outgoing).toHaveLength(3);
    expect(() => send(plan)).toThrow();
  });

  it("holds a disconnected submission through reload and ignores a late or unrelated receipt", () => {
    const id = crypto.randomUUID();
    const plan = send(setup("connected"), { id, status: "submitting" });
    const held = updateReceipt(plan, id, "unknown");
    expect(() => send(held)).toThrow();
    const next = capture(held, [letter()]).plan;
    expect(() => send(next)).toThrow();
    expect(() => updateReceipt(next, crypto.randomUUID(), "submitted")).toThrow();
    const resolved = updateReceipt(next, id, "verified_sent");
    expect(thread(resolved).outgoing[0].status).toBe("verified_sent");
    expect(() => updateReceipt(resolved, id, "refused")).toThrow();
    expect(() => send(resolved, { status: "submitting" })).not.toThrow();
  });
});
