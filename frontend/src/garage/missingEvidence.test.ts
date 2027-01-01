import "fake-indexeddb/auto";
import { openDB } from "idb";
import { describe, expect, it } from "vitest";
import { pasteMail } from "../shopping/email";
import { sendBlock, addContact, beginShopping, capture, holdPrice, markWithdrawn } from "../shopping/workflow";
import { archiveOffer, removeOffer, restoreOffer } from "./archive";
import { backup, loadLibrary, readBackup, readRecovery } from "./library";
import { blankListing, blankPlan, blankQuote, updateListing, type Listing, type Plan } from "./model";
import { keepBothPrices, recheckOption } from "./paymentEdits";
import { activeOption, mayRecheck, reviewOffers } from "./paymentOptions";
import { restoreSelection } from "./privacy";
import { fileEarlierQuote, keepRevision } from "./quick";

const west = "west@dealer.example";
const east = "east@dealer.example";
const omit = { omitBudget: false, excluded: [], text: new Map<string, string>(), omitMail: true };
const copy = (plan: Plan) => readBackup(backup(plan));
const reviewed = (plan: Plan) => reviewOffers(plan).filter((row) => row.quote?.reviewed).map((row) => row.id);

function car(id = "West", stock = "QT-17", amount = "30500"): Listing {
  return {
    ...blankListing(), vehicle: "2027 Alder Cove", dealer: id,
    offer: { id, reference: stock, advertised_price: null, quote: { ...blankQuote(),
      source: "Stock " + stock + ". OTD $" + amount + ".", claimed_otd: amount, reviewed: true, terms: "cash" } },
  };
}

function purchase() {
  const two = { ...blankPlan(), name: "SUV", listings: [car(), car("East", "QT-22", "31000")] };
  const inbox = beginShopping(two, { address: "private@buyer.example", zip: "85004", mode: "manual" });
  return addContact(addContact(inbox, "West", west), "East", east);
}

const revision = () => pasteMail(west, "PRIVATE-CORRECTION. Stock QT-17 now $31,500.");

for (const version of [10, 11]) it("withholds a v" + version + " price through edits, archive and further copies", () => {
  const newest = { ...revision(), ...(version === 11 && { autoReply: true as const }) };
  const before = capture(purchase(), [newest]).plan;
  const file = backup(before);
  expect(JSON.parse(file).version).toBe(version);
  const original = readBackup(file);
  expect(reviewed(original)).toEqual(["East"]);
  expect(reviewed(restoreSelection(original, { ...omit, omitMail: false }))).toEqual(["East"]);
  const selected = restoreSelection(original, omit);
  expect(selected.shopping).toBeUndefined();
  expect(holdPrice(selected, "West")).toBe(true);
  expect(holdPrice(selected, "East")).toBe(false);
  expect(reviewed(selected)).toEqual(["East"]);
  expect(selected.listings[0].offer.quote?.reviewed).toBe(false);
  const next = backup(selected);
  expect(JSON.parse(next).version).toBe(12);
  expect(next).not.toMatch(/CORRECTION|private@|dealer\.example|31,500|31500/);
  expect(next).not.toContain(newest.id);

  const item = selected.listings[0];
  for (const source of [item.offer.quote!.source, "Minor correction", ""]) {
    const edited = updateListing(item, { ...item, offer: { ...item.offer,
      quote: { ...item.offer.quote!, reviewed: true, claimed_otd: "30000", source } } });
    const plan = { ...selected, listings: [edited, selected.listings[1]] };
    expect(reviewed(plan)).toEqual(["East"]);
    const archived = archiveOffer(plan, "West", "paused");
    expect(reviewed(restoreOffer(copy(archived), "West"))).toEqual(["East"]);
  }
  expect(reviewed(copy(copy(selected)))).toEqual(["East"]);
  expect(backup(before)).toBe(file);
});

it("withholds a cross-car sale when its sender alone is omitted or removed, even behind a second hold", () => {
  const first = pasteMail(east, "Stock QT-17 sold today.");
  const pending = capture(purchase(), [first]).plan;
  const withoutEast = { ...omit, omitMail: false, excluded: ["East"] };
  const retired = markWithdrawn(pending, "East", first.id);
  for (const plan of [
    removeOffer(pending, "East"), restoreSelection(copy(pending), withoutEast),
    restoreSelection(retired, omit),
    restoreSelection(pending, { ...withoutEast, excluded: [], text: new Map([["East", "Redacted"]]) }),
  ]) {
    expect(backup(plan)).not.toContain(first.body);
    expect(holdPrice(copy(plan), "West")).toBe(true);
    expect(reviewed(copy(plan))).not.toContain("West");
  }
  const both = capture(pending, [revision()]).plan;
  expect(restoreSelection(both, withoutEast).listings[0].needsNewQuote).toBe(true);
  const edited = restoreSelection(both, { ...omit, text: new Map([["West", "Redacted"]]) });
  expect(holdPrice(edited, "West")).toBe(true);
  expect(edited.listings[0].offer.quote?.source).toBe("Redacted");
  expect(edited.listings[0].history).toEqual([]);
});

it("leaves out held mail about a car without a contact, without clearing the other price", () => {
  const original = purchase();
  original.shopping!.threads = original.shopping!.threads.filter((thread) => thread.listingId === "West");
  const mail = pasteMail("unfamiliar@dealer.example", "Stock QT-22 sold. Stock QT-17 withdrawn too.");
  const incoming = capture(original, [mail]).plan;
  expect(holdPrice(incoming, "West")).toBe(true);
  expect(holdPrice(incoming, "East")).toBe(true);
  for (const next of [removeOffer(incoming, "East"),
    restoreSelection(incoming, { ...omit, omitMail: false, excluded: ["East"] })]) {
    expect(backup(next)).not.toContain("unfamiliar@");
    expect(holdPrice(copy(next), "West")).toBe(true);
    expect(next.listings[0].needsNewQuote).toBe(true);
  }
  expect(backup(incoming)).toContain(mail.body);
});

it("removing unrelated evidence cannot unset a good review or create a new hold", () => {
  const next = capture(purchase(), [revision()]).plan;
  const left = restoreSelection(copy(next), { ...omit, omitMail: false, excluded: ["West"] });
  expect(reviewed(copy(left))).toEqual(["East"]);
  expect(holdPrice(left, "East")).toBe(false);
  expect(reviewed(restoreSelection(copy(purchase()), omit))).toEqual(["West", "East"]);
});

it("only a fresh written revision for this car can replace an omitted update", () => {
  const selected = restoreSelection(capture(purchase(), [revision()]).plan, omit);
  const fresh = car("West", "QT-17", "31500");
  const earlier = fileEarlierQuote(selected, "West", fresh);
  expect(reviewed(earlier)).toEqual(["East"]);
  expect(() => keepRevision(earlier, "West", fresh, true)).toThrow(/new written/i);
  const saved = car();
  for (const source of [saved.offer.quote!.source, " \n STOCK qt-17 · otd $30,500. ", "", "No price.",
    "Stock QT-170. Out the door $31,500.", "Stock QT-17. Out the door $30,500."]) {
    const attempt = { ...fresh, offer: { ...fresh.offer, quote: { ...fresh.offer.quote!, source } } };
    expect(() => keepRevision(selected, "West", attempt, true), source).toThrow(/new written/i);
  }
  const restyled = car();
  restyled.offer.quote!.source = "  STOCK qt-17   · OTD $30,500. ";
  expect(() => keepRevision(selected, "West", restyled, true)).toThrow(/new written/i);
  for (const source of [
    "Stock QT-17. Price $31500. Out the door $32500.",
    "Stock QT-17. Taxes $31500.",
    "Stock QT-17. OTD $31500.75.",
  ]) {
    const attempt = { ...fresh, offer: { ...fresh.offer, quote: { ...fresh.offer.quote!, source } } };
    expect(() => keepRevision(selected, "West", attempt, true), source).toThrow(/new written/i);
  }
  expect(() => keepRevision(selected, "West", fresh, false)).toThrow(/new written/i);
  expect(() => keepRevision(selected, "West", saved, true)).toThrow(/new written/i);
  const accepted = copy(keepRevision(selected, "West", fresh, true));
  expect(holdPrice(accepted, "West")).toBe(false);
  expect(reviewed(accepted)).toEqual(["West", "East"]);
  expect(accepted.listings[0].offer.quote?.claimed_otd).toBe("31500");
  expect(accepted.listings[0].history[0].quote.claimed_otd).toBe("30500");
  expect(holdPrice(selected, "West")).toBe(true);
});

it("cannot use a ZIP or price as the only evidence for a numeric stock", () => {
  const selected = { ...blankPlan(), name: "Number as stock", listings: [
    { ...car("West", "85004"), needsNewQuote: true as const },
  ] };
  const incoming = car("West", "85004", "31500");
  incoming.offer.quote!.source = "Registration ZIP 85004. OTD $31,500.";
  expect(() => keepRevision(selected, "West", incoming, true)).toThrow(/new written/i);
  incoming.offer.quote!.source = "Stock #85004. OTD $31,500.";
  expect(holdPrice(keepRevision(selected, "West", incoming, true), "West")).toBe(false);
});

it("keeps omitted holds in recovered offers from damaged purchases", async () => {
  await loadLibrary();
  const db = await openDB("out-the-door");
  const broken = { ...capture(purchase(), [revision()]).plan, name: "" };
  try {
    await db.put("purchases", broken);
    const [{ candidate }] = await readRecovery();
    expect(candidate?.shopping).toBeUndefined();
    expect(candidate?.listings[0].needsNewQuote).toBe(true);
    expect(candidate?.listings[1].needsNewQuote).toBeUndefined();
    await db.put("purchases", { ...broken, shopping: { threads: [false] } });
    const [partial] = await readRecovery();
    expect(partial.candidate?.listings.map((row) => row.needsNewQuote)).toEqual([true, true]);
    expect(backup(partial.candidate!)).not.toContain("dealer.example");
  } finally {
    await db.delete("purchases", broken.id);
    db.close();
  }
});

it("allows a new reply while keeping follow-ups off an old quote", () => {
  const plan = restoreSelection(capture(purchase(), [revision()]).plan, omit);
  const box = beginShopping(plan, { address: "new@buyer.example", zip: "85004", mode: "manual" });
  const restarted = addContact(box, "West", west);
  const thread = restarted.shopping!.threads[0];
  expect(sendBlock(restarted, thread)).toMatch(/new written quote/i);
  const waiting = capture(restarted, [revision()]).plan;
  expect(waiting.shopping!.threads[0].messages[0].decision).toBe("pending");
  expect(holdPrice(waiting, "West")).toBe(true);
});

it("leaves older dealer financing prices as evidence without offering a relink", () => {
  const loan = car("West", "QT-17", "29800");
  loan.offer.quote!.terms = "finance";
  const paired = keepBothPrices(purchase(), "West", loan, "dealer", true);
  expect(activeOption(paired.listings[0])).toBeDefined();
  const plan = restoreSelection(capture(paired, [revision()]).plan, omit);
  expect(mayRecheck(plan.listings[0])).toBe(false);
  expect(() => recheckOption(plan, "West")).toThrow();
  expect(() => keepBothPrices(plan, "West", loan, "dealer", true)).toThrow();
  const accepted = copy(keepRevision(plan, "West", car("West", "QT-17", "31500"), true));
  expect(activeOption(accepted.listings[0])).toBeUndefined();
  expect(() => recheckOption(accepted, "West")).toThrow();
  expect(backup(accepted)).toContain("29800");
});

describe("a repeated price after losing a dealer update", () => {
  const body = "Stock QT-17. Registration ZIP 85004.\nSelling price $28,320\nDoc fee $225\nSales tax $1,770\nTitle $185\nOut the door $30,500";
  function held(source = "Requested quote for QT-17\n\n" + body) {
    const current = purchase();
    current.listings[0].offer.quote!.source = source;
    return copy(restoreSelection(capture(current, [revision()]).plan, omit));
  }
  function apply(text: string, plan = held(), total = "30500") {
    const update = car("West", "QT-17", total);
    update.offer.quote!.source = text;
    return keepRevision(plan, "West", update, true);
  }

  it.each([
    body, "Good morning!\n" + body, body + "\nThanks, Sam", "Fwd: Price for QT-17\n\n" + body,
    "New quote\n\n" + body, body.replace("Out the door", "OTD").replace("30,500", "30500.00"),
    body.replace("QT-17.", "QT-17. Hi!"), body.replace("Doc fee", "Documentation charge"),
    "Stock QT-17. OTD $30500.", "Stock QT-17. OTD $30500.\nAvailable today.",
    "Stock QT-17. OTD $30500.\nYou received a new email.",
    "Stock QT-17. Not confirmed OTD $30500.", "Stock QT-17. Can you confirm OTD $30500?",
    "Stock QT-17. Confirm OTD $30500.", "Stock QT-17. Reconfirm the cash OTD $30500.",
    "Stock QT-17. Confirmed OTD $30500?", "Stock QT-17. Subject to approval. New quote: OTD $30500?",
    "Stock QT-17. OTD $30,500 is not confirmed.", "Stock QT-17. OTD $30,500.\nConfirmed appointment for tomorrow.",
    "Stock QT-17. OTD $30,500.\nYour email address is confirmed.",
  ])("keeps the missing price on hold for a reused worksheet %s", (text) => {
    expect(() => apply(text)).toThrow(/new written quote/);
  });

  it.each([
    "We confirm the cash out-the-door price is $30,500.", "Our current cash OTD is $30500.",
    "Confirmed OTD $30,500.00.", "The cash OTD $30,500 still stands.",
    "OTD $30,500 is still valid.", "The updated out the door total is $30,500.",
  ])("allows a reviewed written reaffirmation for this car %s", (text) => {
    const actual = body.replace("Out the door $30,500", text);
    const current = copy(apply(actual));
    expect(reviewed(current)).toEqual(["West", "East"]);
    expect(current.listings[0].offer.quote!.source).toBe(actual);
    expect(() => apply("Hello!\n" + actual, held("Last week\n\n" + actual))).toThrow(/new written quote/);
    expect(() => apply(actual.replace("QT-17", "QT-18"))).toThrow(/new written quote/);
  });

  it("does not treat an earlier subject line as a newly confirmed amount", () => {
    const old = held("Re: Confirmed OTD $30,500.\n\n" + body);
    expect(() => apply("Stock QT-17. Confirmed OTD $30,500.", old)).toThrow(/new written quote/);
    expect(() => apply("Stock QT-17. Confirmed OTD $30,500.", held("Not confirmed OTD $30,500.\n" + body)))
      .toThrow(/new written quote/);
  });

  it("checks the amount in the original text even after the saved figure was changed", () => {
    const plan = held();
    plan.listings[0].offer.quote!.claimed_otd = "29800";
    expect(() => apply("Thanks!\n" + body, copy(plan))).toThrow(/new written quote/);
  });

  it("checks prior quotes, protects the older amount but permits a new total even by one cent", () => {
    const earlier = car("West", "QT-17", "28500");
    earlier.offer.quote!.source = "Yesterday\n\nStock QT-17. OTD $28,500.";
    const plan = fileEarlierQuote(held(), "West", earlier);
    expect(() => apply("Stock QT-17. OTD $28500.", plan, "28500")).toThrow(/new written quote/);
    const result = apply(body.replace("30,500", "30,500.01"), plan, "30500.01");
    expect(reviewed(result)).toEqual(["West", "East"]);
  });
});
