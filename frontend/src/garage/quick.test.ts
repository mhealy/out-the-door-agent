import { expect, it } from "vitest";
import { archiveOffer } from "./archive";
import { blankListing, blankPlan, blankQuote } from "./model";
import { currentRequest, draftSnapshot, logSent } from "./contact";
import { depositQuestion, fileEarlierQuote, keepRevision, keepQuote, otherDealer, questionsForDealer, shortReply, withDeposit } from "./quick";
import { versions } from "./revisions";
import { backup, readBackup } from "./library";

function quote() {
  const draft = blankListing();
  draft.vehicle = "Civic Sport";
  draft.dealer = "Silver Honda";
  draft.offer.reference = "Stock #SS-345";
  draft.offer.quote = { ...blankQuote(), claimed_otd: "27125", source: "My reply" };
  return draft;
}

it("asks about conflicting figures without guessing the final amount", () => {
  const reply = shortReply("P812", ["price_conflict"]);
  expect(reply).toContain("amount due");
  expect(reply).toContain("P812");
  expect(reply).not.toContain("$");
});

it("keeps a reply specific without passing raw dealer wording into the draft", () => {
  for (const [topic, phrase] of [
    ["delivery", /shipping|delivery/], ["tax", /where I register/], ["recurring", /recurring/],
    ["trade_basis", /trade.*payoff/], ["percentage", /percentage/],
    ["deposit_basis", /before.*deposit.*credit/i], ["inspection", /inspection/],
    ["lender", /lender.*cash/i], ["waiver", /without.*waiv/i],
    ["private_offer", /without.*code/i], ["membership", /membership/i], ["loyalty", /without.*loyalty.*financing/i],
  ] as const) {
    const reply = shortReply("CR-718", ["partial_total", "unassigned"], undefined, topic);
    expect(reply).toMatch(phrase);
    expect(reply).toContain("CR-718");
    expect(reply.length).toBeLessThan(360);
  }
  expect(shortReply("", ["government"], undefined, "tax")).toMatch(/where I register/);
  for (const context of ["deposit", "payments"] as const) {
    const message = shortReply("TK792", ["partial_total"], context, "deposit_basis");
    expect(message).toMatch(/before.*deposit.*credit/i);
    expect(message).not.toMatch(/Before I pay/i);
  }
});

it("can add deposit questions without overwriting or silently trimming an edited draft", () => {
  const reply = "Our private draft.\nDo you have it in red?  ";
  expect(withDeposit(reply)).toBe(reply + "\n\n" + depositQuestion);
  expect(withDeposit("")).toBe(depositQuestion);
  expect(withDeposit(reply + depositQuestion)).toBeNull();
  expect(withDeposit("x".repeat(1900))).toBeNull();
  expect(depositQuestion).toMatch(/refund/i);
});

it("uses the actual car to name a new purchase and never inherits review", () => {
  const original = blankPlan();
  const candidate = quote();
  candidate.offer.quote!.reviewed = true;
  const saved = keepQuote(original, candidate, false);
  expect(saved.name).toBe("Civic Sport");
  expect(saved.listings[0].offer.quote).toMatchObject({ reviewed: false, source: "My reply" });
  expect(original.listings).toHaveLength(0);
  expect(saved.budget).toBeNull();
  expect(keepQuote(original, candidate, true).listings[0].offer.quote?.reviewed).toBe(true);
});

it("never silently replaces a quote or activates an archived car with the same ID", () => {
  const candidate = quote();
  const other = quote();
  const plan = { ...blankPlan(), name: "Something small", budget: "27500", listings: [other] };
  expect(otherDealer(plan, "ss-345")).toBe("Silver Honda");
  expect(otherDealer(plan, "")).toBeNull();
  expect(otherDealer(plan, "SS-34")).toBeNull();
  const closed = archiveOffer(plan, other.offer.id, "sold");
  expect(otherDealer(closed, "ss-345")).toBe("Silver Honda");
  const kept = keepQuote(closed, candidate, true);
  expect(kept.listings).toHaveLength(1);
  expect(kept.listings[0].offer.id).toBe(candidate.offer.id);
  expect(kept.archive).toEqual(closed.archive);
  expect(kept.name).toBe(plan.name);
  expect(kept.budget).toBe(plan.budget);
});

it("keeps the saved listing, correspondence, evidence and history when explicitly updating it", () => {
  const original = { ...quote(), notes: "Private", color: "Blue" };
  original.offer.quote!.reviewed = true;
  original.offer.advertised_price = "24500";
  const draft = draftSnapshot(original, "27125", "counter", "Would you accept $27,000?", "27000");
  const listing = logSent(original, draft, "2026-12-30");
  const plan = { ...blankPlan(), name: "Civic", listings: [listing] };
  const item = blankListing();
  item.offer.quote = { ...blankQuote(), source: "New text", claimed_otd: "27100", reviewed: true };
  const unchanged = structuredClone(plan);
  const [entry] = keepRevision(plan, original.offer.id, item, false).listings;
  expect(entry).toMatchObject({
    dealer: "Silver Honda", vehicle: "Civic Sport", notes: "Private", color: "Blue",
    offer: { id: original.offer.id, reference: "Stock #SS-345", advertised_price: "24500",
      quote: { reviewed: false, claimed_otd: "27100", source: "New text" } },
  });
  expect(entry.history).toHaveLength(1);
  expect(entry.history[0].quote).toMatchObject({ reviewed: true, source: "My reply", claimed_otd: "27125" });
  expect(currentRequest(entry)).toBeDefined();
  const reply = keepRevision(plan, original.offer.id, item, true, true);
  expect(reply.listings).toHaveLength(1);
  expect(reply.listings[0].messages?.[0].outcome).toMatchObject({ kind: "reply" });
  expect(currentRequest(reply.listings[0])).toBeUndefined();
  expect(plan).toEqual(unchanged);
});

it("files an older quote without changing the comparison, revision sequence or a live reminder", () => {
  const original = quote();
  original.offer.quote!.reviewed = true;
  const draft = draftSnapshot(original, "27125", "counter", "Would you accept $27,000?", "27000");
  const listing = logSent(original, draft, "2099-12-30");
  const plan = { ...blankPlan(), name: "Civic", listings: [listing] };
  const old = quote();
  old.offer.quote = { ...blankQuote(), claimed_otd: "26125", reviewed: true, source: "Older email" };
  const result = fileEarlierQuote(plan, original.offer.id, old);
  const kept = result.listings[0];
  expect({ ...kept, history: [] }).toEqual(listing);
  expect(kept.history[0]).toMatchObject({ filedEarlier: true, quote: { reviewed: false, source: "Older email" } });
  expect(versions(kept)).toEqual(versions(listing));
  expect(currentRequest(kept)).toEqual(currentRequest(listing));
  expect(plan.listings[0].history).toHaveLength(0);
  const file = backup(result);
  expect(JSON.parse(file).version).toBe(5);
  expect(readBackup(file).listings[0]).toEqual(kept);
  const newer = quote();
  newer.offer.quote = { ...blankQuote(), source: "Newer email", claimed_otd: "27150" };
  const changed = keepRevision(result, original.offer.id, newer, true).listings[0];
  expect(versions(changed).map((v) => v.quote.claimed_otd)).toEqual(["27125", "27150"]);
  const full = { ...kept, history: Array(20).fill(kept.history[0]) };
  expect(() => fileEarlierQuote({ ...plan, listings: [full] }, original.offer.id, old)).toThrow(/history/i);
  old.offer.reference = "HH-101";
  expect(() => fileEarlierQuote(plan, original.offer.id, old)).toThrow(/vehicle ID/);
  expect(() => fileEarlierQuote(plan, "missing", old)).toThrow(/active/);
});

it("accepts a newly learned ID on a listing and rejects incompatible or inactive destinations", () => {
  const original = quote();
  const item = quote();
  item.offer.reference = "STOCK #SECOND";
  const plan = { ...blankPlan(), name: "Civic", listings: [original] };
  const save = () => keepRevision(plan, original.offer.id, item, false);
  expect(save).toThrow(/vehicle ID/);
  original.offer.reference = "";
  original.offer.quote = null;
  expect(save().listings[0].offer.reference).toBe("STOCK #SECOND");
  expect(save().listings[0].history).toHaveLength(0);
  expect(() => keepRevision(archiveOffer(plan, original.offer.id, "sold"), original.offer.id, item, true)).toThrow(/active/);
  expect(() => keepRevision(plan, original.offer.id, item, true, true)).toThrow(/request/);
  item.offer.quote = { ...blankQuote(), source: "Yes, we can meet at noon" };
  expect(save).toThrow(/price/);
  item.offer.quote = { ...item.offer.quote, charges: [{ name: "Doc", amount: "175", kind: "dealer" }] };
  expect(save).toThrow(/price/);
  item.offer.quote = null;
  expect(save).toThrow(/quote/);
});

it("only uses clarification requests, leaving out private notes, source, and the buyer's review step", () => {
  const request = "Please clarify taxes.";
  const issue = { code: "government", detail: "Private note", request, excerpts: ["Dealer wrote"] };
  expect(questionsForDealer([issue, { ...issue }, { ...issue, code: "review", request: "Review step" }])).toBe(request);
  expect(questionsForDealer([{ ...issue, request: null }])).toBe("");
});

it("turns a bare total into one short request for the exact car without quoting private data", () => {
  const reply = shortReply("Stock #PS-415", ["terms", "price", "dealer", "government", "addons", "review"]);
  expect(reply.length).toBeLessThan(340);
  for (const term of ["PS-415", "cash", "selling price", "fees", "required", "tax", "title", "registration",
    "financing", "trade", "rebate", "expire"]) expect(reply.toLowerCase()).toContain(term.toLowerCase());
  expect(reply).not.toMatch(/\$|budget|review/i);
});

it("addresses deposits, excluded costs and borrowing conditions without copying dealer instructions", () => {
  const hold = shortReply("PS415", ["terms", "total"], "deposit");
  expect(hold).toMatch(/PS415/);
  expect(hold).toMatch(/refund/);
  expect(hold).toMatch(/credit/);
  expect(hold).toMatch(/how long/);
  expect(hold).toMatch(/in writing/);
  expect(hold).not.toMatch(/agree|authorize|I'll pay/i);
  const payment = shortReply("", ["total"], "payments");
  expect(payment).toMatch(/APR/);
  expect(payment).toMatch(/amount financed/);
  expect(payment).toMatch(/cash/);
  expect(shortReply("", ["partial_total"])).toMatch(/tax, title and registration/);
  expect(shortReply("", ["credit"])).toMatch(/without.*credit/);
  expect(shortReply("QT-17", ["credit"])).toMatch(/discounts.*selling price.*separately/i);
  expect(shortReply("", ["conditional", "finance_terms"])).toMatch(/minimum.*APR.*term/);
});

it("requests approval on declined quotes and never echoes unsafe or disputed identifiers", () => {
  for (const raw of ["Jamie@example.com", "512-555-0101", "SSN 000-00-0000", "Next year\nPS123", "000000000", ""]) {
    const note = shortReply(raw, ["unconfirmed", "identity"]);
    expect(note).toMatch(/available/i);
    expect(note).toMatch(/approved/);
    expect(note).toMatch(/VIN/);
    if (raw) expect(note).not.toContain(raw);
  }
  expect(shortReply("512-555-0101", ["review"])).not.toContain("512");
  expect(shortReply("VIN 1HGCM82633A004352", ["identity"])).not.toContain("1HGC");
  expect(shortReply("VIN 1HGCM82633A004352", [])).toContain("1HGCM82633A004352");
  expect(shortReply("PS415", ["history"])).not.toContain("PS415");
  expect(shortReply("PS415", ["math", "review"])).toMatch(/reconcile/);
  expect(shortReply("PS415", ["partial_total"])).toMatch(/before.*down payment/);
  expect(shortReply("PS415", ["currency"])).toMatch(/US dollars/);
  expect(shortReply("PS415", ["conditional"])).toMatch(/without.*financing/);
  expect(shortReply("PS415", ["review"])).toMatch(/buyer’s order/);
});

it("asks for a tax breakdown without repeating a disputed amount or losing a financing hold", () => {
  const ask = shortReply("P812", ["tax_calculation", "total"], undefined, "tax");
  expect(ask).toMatch(/taxable amount.*rate.*dollar amount/);
  expect(ask).not.toMatch(/reconcile|difference|\$/);
  const conditional = shortReply("P812", ["tax_calculation", "conditional"], undefined, "tax");
  expect(conditional).toMatch(/taxable amount/);
  expect(conditional).toMatch(/without dealer financing/);
});

it("asks for dates and cutoff time on an otherwise complete offer and seeks a new price on expiry", () => {
  const dates = shortReply("P812", ["deadline", "review"]);
  expect(dates).toMatch(/P812.*date.*time.*time zone/);
  expect(dates).not.toMatch(/breakdown|buyer’s order|itemized/);
  expect(shortReply("P812", ["expired"])).toMatch(/current.*price.*P812/);
  expect(shortReply("P812", ["math", "deadline"])).toMatch(/reconcile/);
  expect(shortReply("P812", ["deadline", "terms"])).toMatch(/trade/);
  const dated = shortReply("P812", ["review"], undefined, undefined, true);
  expect(dated).toContain("cutoff time");
  expect(dated).not.toMatch(/when.+expire/i);
});

it("asks about an optional product before alleging the same-sized price discrepancy", () => {
  const reply = shortReply("PS415", ["math"], undefined, "optional_products");
  expect(reply).toMatch(/without optional/);
  expect(reply).not.toMatch(/difference|reconcile/);
});

it("asks which selling price is current when the seller reopens an old offer", () => {
  const reply = shortReply("P812", ["price_conflict"], undefined, "prior_price");
  expect(reply).toMatch(/P812/);
  expect(reply).toMatch(/current selling price/);
  expect(reply).not.toMatch(/reconcile|difference|amount due|\$/i);
});

it("requests the gross price and balance before assuming how a deposit is credited", () => {
  for (const context of [undefined, "deposit"] as const) {
    const reply = shortReply("P812", ["price_conflict"], context, "deposit_basis");
    expect(reply).toMatch(/P812.*before.*deposit.*credit.*balance/i);
    expect(reply).not.toMatch(/reconcile|difference|before I pay|\$/i);
  }
});


it("keeps a delivery charge and separate cash conditions in the same request", () => {
  const reply = shortReply("P812", ["partial_total", "conditional"], undefined, "delivery");
  expect(reply).toMatch(/pickup/i);
  expect(reply).toMatch(/without.*trade/i);
  for (const issue of ["math", "price_conflict", "expired", "history"]) {
    const priority = shortReply("P812", [issue, "partial_total", "conditional"], undefined, "delivery");
    expect(priority).not.toMatch(/are both|pickup/i);
  }
});

it("asks which charges make up a disputed subtotal without blaming the dealer for a copied difference", () => {
  const reply = shortReply("PS415", ["review", "subtotal"]);
  expect(reply).toMatch(/PS415.*subtotal/);
  expect(reply).toMatch(/included.*separate/);
  expect(reply).not.toMatch(/difference|reconcile|itemized cash out-the-door price|\$/i);
  expect(shortReply("PS415", ["expired", "subtotal"])).toMatch(/current, itemized/);
  expect(shortReply("PS415", ["conditional", "subtotal"])).toMatch(/financing/);
});
