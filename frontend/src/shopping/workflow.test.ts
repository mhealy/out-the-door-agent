import { describe, expect, it } from "vitest";
import { blankListing, blankPlan, blankQuote, planSchema, type Plan } from "../garage/model";
import { backup, readBackup } from "../garage/library";
import { reviewOffers } from "../garage/paymentOptions";
import {
  addContact, beginShopping, capture, closeSeller, draftFor, holdPrice, logOutgoing,
  markAside, markWithdrawn, pause, recordDraft, resume, setDecision, stop, updateReceipt,
} from "./workflow";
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

  it("holds previous prices as soon as a reply arrives and never edits the saved worksheet implicitly", () => {
    const plan = setup();
    const email = letter();
    const incoming = capture(plan, [email]).plan;
    expect(holdPrice(incoming, "west")).toBe(true);
    expect(reviewOffers(incoming)[0].quote?.reviewed).toBe(false);
    expect(incoming.listings[0]).toEqual(listing);
    expect(reviewOffers(send(incoming))[0].quote?.reviewed).toBe(false);
    const aside = markAside(incoming, "west", email.id);
    expect(holdPrice(aside, "west")).toBe(false);
    expect(reviewOffers(aside)[0].quote?.reviewed).toBe(true);
    const withdrawn = markWithdrawn(incoming, "west", email.id);
    expect(thread(withdrawn).closed).toBe(true);
    expect(holdPrice(withdrawn, "west")).toBe(true);
    expect(reviewOffers(withdrawn)[0].quote?.reviewed).toBe(false);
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
