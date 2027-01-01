import { expect, it } from "vitest";

import { backup, readBackup } from "../garage/library";
import { blankListing, blankPlan, blankQuote, type Plan } from "../garage/model";
import { reviewOffers } from "../garage/paymentOptions";
import { importMail, pasteMail } from "./email";
import { correctable, decide, evidence, keepPrice, type Reading } from "./review";
import { addContact, beginShopping, capture, draftFor, getThread, holdPrice, logOutgoing, now } from "./workflow";

const stock = "QT-17";
const vin = "JM3KFBCM9V0123456";
const otherVin = "JM3KFBCM0V0123457";
const car = "2027 Mazda CX-5 Select AWD";
const dealer = "west@dealer.example";
const body = [
  "Registration ZIP 85004.", "Selling price $28,320", "Doc fee $225", "Sales tax $1,770",
  "Title and registration $185", "Out the door $30,500",
  "No required add-ons. No dealer financing or trade-in required.",
].join("\n");

function purchase(reference = stock, other = "QT-22") {
  const listings = [reference, other].map((reference, index) => {
    const listing = blankListing();
    return { ...listing, dealer: index ? "East" : "West", vehicle: car, offer: {
      ...listing.offer, id: index ? "east" : "west", reference,
    } };
  });
  const plan = beginShopping({ ...blankPlan(), name: "Shopping", listings },
    { mode: "manual", address: "buyer@inbox.example", zip: "85004" });
  return addContact(addContact(plan, "west", dealer), "east", "east@dealer.example");
}

function answer(header: string, start: Plan = purchase(), parsed = vin) {
  const next = pasteMail(dealer, header + "\n" + body);
  const plan = capture(start, [next]).plan;
  const thread = getThread(plan, "west");
  const mail = thread.messages[0];
  const reading: Reading = {
    id: mail.id, reference: parsed, day: now().slice(0, 10),
    quote: { ...blankQuote(), source: evidence(mail), selling_price: "28320", claimed_otd: "30500",
      terms: "cash", addons: "none", charges: [
        { name: "Doc fee", amount: "225", kind: "dealer" },
        { name: "Sales tax", amount: "1770", kind: "government" },
        { name: "Title and registration", amount: "185", kind: "government" },
      ] },
    check: { id: "west", status: "incomplete", effective_terms: "cash", valid_through: null,
      rank: null, calculated_total: "30500", difference: "0", delta_from_listing: null, budget_remaining: null,
      subtotals: { dealer: "225", government: "1955", addon: null, optional: null, credit: null },
      issues: [{ code: "review", detail: "Check the text", request: null }], evidence: {} },
  };
  return { plan, thread, reading };
}

function held({ plan, thread, reading }: ReturnType<typeof answer>) {
  expect(decide(plan, thread, reading)).toMatchObject({ kind: "hold", title: "Check the car" });
  expect(correctable(plan, thread, reading)).toBe(false);
  expect(() => keepPrice(plan, "west", reading)).toThrow();
  expect(holdPrice(plan, "west")).toBe(true);
}

it.each([
  "Stock QT-17. VIN " + vin + ".",
  "Stock QT-17, confirm the VIN - " + vin,
  "Stock QT-17.\nVIN:\n" + vin,
  "Stock QT-17.\nVIN\n" + vin,
  "Stock QT-17.\n*VIN*\n" + vin,
  "Stock QT-17.\n**VIN:** " + vin,
  "Stock QT-17.\n**VIN**: " + vin,
  "Stock QT-17.\n*VIN:*\r\n" + vin + ".",
  "**VIN**\n" + vin + "\nStock #QT-17",
  "Stock QT-17.\nCan you confirm the VIN?\n" + vin,
  "2027 Mazda CX-5 Select AWD, stock QT-17 • VIN: " + vin,
  "VIN: " + vin + "\nStock #QT-17",
  "Stock QT-17\nVIN is " + vin.toLowerCase(),
  "Stock QT-17, VIN " + vin + ". Stock QT-17.",
  "Stock QT-17\nVIN " + vin + ".\nVIN " + vin + ".",
])("lets the buyer check one full VIN alongside the requested stock in %s", (header) => {
  for (const saved of [stock, vin]) {
    for (const parsed of [stock, vin, ""]) {
      const { plan, thread, reading } = answer(header, purchase(saved), parsed);
      const decision = decide(plan, thread, reading);
      expect(decision.kind, decision.reason).toBe("review");
      expect(decision.vehicleCheck).toEqual({ kind: "pair", stock, vin });
      expect(correctable(plan, thread, reading)).toBe(true);
      expect(() => keepPrice(plan, "west", reading)).toThrow(/vehicle/i);
      expect(() => keepPrice(plan, "west", reading, { kind: "pair", stock, vin: otherVin })).toThrow(/vehicle/i);
      const reviewed = keepPrice(plan, "west", reading, decision.vehicleCheck);
      const copy = readBackup(backup(reviewed));
      const car = reviewOffers(copy).find((item) => item.id === "west")!;
      expect(car.reference).toBe(saved);
      expect(car.quote).toMatchObject({ source: reading.quote.source, claimed_otd: "30500", reviewed: true });
      expect(getThread(copy, "west").recipient).toBe(dealer);
      const alias = saved === stock ? vin : stock;
      const alert = capture(copy, [pasteMail("east@dealer.example", alias + " sold today.")]).plan;
      expect(holdPrice(alert, "west")).toBe(true);
    }
  }
});

it.each([
  "VIN " + vin, "Stock QT-18. VIN " + vin, "Stock QT-17. Stock QT-18. VIN " + vin,
  "Stock QT-17. VIN " + vin + ". VIN " + otherVin,
  "Stock QT-17. VIN " + vin + ". Compare with " + otherVin,
  "Stock QT-17. VIN JM3KFBCM9V0123457", // wrong check digit
  "Stock QT-17. VIN JM3KFBCM2T0123456", // 2026
  "Stock QT-17. VIN JM3KFBCM9V01234I6",
  "Stock QT-17. VIN 0123456", "Stock QT-17. VIN QT-17",
  "Stock QT-17. Another option, VIN " + vin,
  "Stock QT-17 sold. Replacement VIN " + vin,
  "Stock QT-17. VIN for your trade: " + vin,
  "Stock QT-17.\n2027 Mazda CX-30, VIN " + vin,
  "Stock QT-17. Your other vehicle has VIN " + vin,
  "Stock QT-17. VIN " + vin + " belongs to another car.",
  "Stock QT-17. VIN " + vin + " is for your trade.",
  "Stock QT-17. VIN " + vin + ". QT-18 is also available.",
  "Stock QT-17 is gone. We have VIN " + vin + ".",
  "Stock QT-17. VIN " + vin + " is incorrect.",
  "Stock QT-17.\n*VIN*\n" + vin + "-OLD",
  "Stock QT-17.\n*VIN*\n" + vin + " is for your trade.",
  "Stock QT-17.\nTrade-in:\n*VIN*\n" + vin,
  "Stock QT-17.\nYour vehicle:\nVIN:\n" + vin,
  "Stock QT-17.\n**VIN:** " + vin + "\n**VIN:** " + otherVin,
  "Stock QT-17 sold.\n**VIN:** " + vin + " is here.",
  "Stock QT-17.\nReplacement:\n**VIN:** " + vin,
  "Stock QT-17.\n**VIN:** " + vin + " is incorrect.",
  "Stock QT-17.\n*VIN:*\n" + vin.replace("M9V", "M8V"),
  "Stock QT-17 sold. VIN " + vin + " is here.",
  "Stock QT-17. VIN " + vin + ". This price is for another vehicle.",
  "Stock QT-17. VIN " + vin + ". Replacement stock #QT-177.",
  "I think this is for QT-17. VIN " + vin,
  "Serial number QT-17. VIN " + vin,
])("does not infer a new vehicle link from %s", (header) => {
  held(answer(header));
  held(answer(header, purchase(), stock));
});

it("keeps an unverified quoted heading out of a vehicle pair", () => {
  const { plan, thread, reading } = answer("Stock QT-17.\n> *VIN*\n" + vin);
  expect(decide(plan, thread, reading)).toMatchObject({ kind: "hold", title: "Check the quoted text" });
  expect(correctable(plan, thread, reading)).toBe(false);
  expect(() => keepPrice(plan, "west", reading)).toThrow();
  expect(holdPrice(plan, "west")).toBe(true);
});

it("holds a VIN already tied to a second car or an incompatible previous quote", () => {
  const header = "Stock QT-17. VIN " + vin;
  held(answer(header, purchase(stock, vin)));
  const plan = purchase();
  plan.listings[0].offer.quote = { ...blankQuote(), reviewed: true, source: "Stock QT-17. VIN " + otherVin };
  held(answer(header, plan));
  held(answer(header, purchase(), otherVin));
  held(answer(header, purchase(vin), "QT-18"));
});

it("keeps ordinary single-stock replies available without adding an identifier", () => {
  const { plan, thread, reading } = answer("Stock QT-17.", purchase(), stock);
  const decision = decide(plan, thread, reading);
  expect(decision.kind).toBe("review");
  expect(decision.vehicleCheck).toBeUndefined();
  expect(holdPrice(keepPrice(plan, "west", reading), "west")).toBe(false);
});

it.each(["QT-17 is still here", "QT-17 is still available", "QT-17 is still with us",
  "QT-17 is here", "QT-17 is still in stock", "63219 is still available"])(
  "accepts an explicit statement of availability without a label only for the saved stock · %s", (sentence) => {
    const number = sentence.split(" ")[0];
    const { plan, thread, reading } = answer("Yes, " + sentence + ".\nVIN: " + vin, purchase(number));
    const decision = decide(plan, thread, reading);
    expect(decision.kind).toBe("review");
    expect(decision.vehicleCheck).toEqual({ kind: "pair", stock: number, vin });
    const saved = readBackup(backup(keepPrice(plan, "west", reading, decision.vehicleCheck)));
    const alert = capture(saved, [pasteMail("east@dealer.example", vin + " sold")]).plan;
    expect(holdPrice(alert, "west")).toBe(true);
    held(answer("Yes, " + sentence + ".\nVIN: " + vin, purchase(vin)));
    held(answer("Price $63219. VIN " + vin, purchase("63219")));
  });

it("keeps a checked VIN relevant after a revision that doesn't repeat the VIN", () => {
  const first = answer("Stock QT-17. VIN " + vin);
  const saved = keepPrice(first.plan, "west", first.reading, { kind: "pair", stock, vin });
  const update = answer("Stock QT-17, revised terms.", saved, stock);
  const current = readBackup(backup(keepPrice(update.plan, "west", update.reading)));
  expect(holdPrice(current, "west")).toBe(false);
  held(answer("Stock QT-17. VIN " + otherVin, current, otherVin));
  const note = capture(current, [pasteMail("east@dealer.example", "VIN " + vin + " withdrawn.")]).plan;
  expect(holdPrice(note, "west")).toBe(true);
  expect(holdPrice(readBackup(backup(note)), "west")).toBe(true);
});

it("refuses an incompatible stock for a saved dealer ad and VIN", () => {
  const plan = purchase(vin);
  const listing = plan.listings[0];
  listing.inventory = { source: "dealer", listingId: "123", dealerId: "west", observed: listing.updated,
    updated: listing.updated, vin, stock: "QT-177", price: "28000", terms: "unknown", note: null };
  held(answer("Stock QT-17. VIN " + vin, plan));
  listing.inventory.stock = stock;
  const match = answer("Stock QT-17. VIN " + vin, plan);
  expect(decide(match.plan, match.thread, match.reading).kind).toBe("review");
});

function files(cover: string, parts: string[]) {
  const sample = answer("Hello.");
  const mail = sample.thread.messages[0];
  mail.body = cover;
  mail.attachments = parts.length;
  mail.fileReview = { text: parts.join("\n\n"), at: now(), checkedPages: true,
    lengths: parts.length > 1 ? parts.map((s) => s.length) : undefined };
  sample.reading.quote.source = evidence(mail);
  return sample;
}

it("keeps the two numbers together on one page set, separate from unrelated clues", () => {
  const together = files("Please see attached", ["Stock QT-17. VIN " + vin + ".\n" + body]);
  const result = decide(together.plan, together.thread, together.reading);
  expect(result.vehicleCheck).toEqual({ kind: "pair", stock, vin });
  expect(holdPrice(keepPrice(together.plan, "west", together.reading, result.vehicleCheck), "west")).toBe(false);
  held(files("Stock QT-17", ["VIN " + vin + ".\n" + body]));
  held(files("Please see attached", ["Stock QT-17", "VIN " + vin + ".\n" + body]));
  held(files("Please see attached", ["Stock QT-17. VIN " + vin + ".\nVehicle: 2027 Mazda CX-30\n" + body]));
  held(files("Stock QT-17. VIN " + vin, ["Vehicle: 2027 Mazda CX-30\n" + body]));
  const lost = files("Please see attached", ["Stock QT-17", "VIN " + vin + ".\n" + body]);
  delete lost.thread.messages[0].fileReview?.lengths;
  held(lost);
});

it("does not fill a missing stock from a subject when the body supplies an unfamiliar VIN", () => {
  const sample = answer("VIN " + vin);
  const mail = sample.thread.messages[0];
  mail.subject = "Re: Stock QT-17";
  sample.reading.quote.source = evidence(mail);
  held(sample);
});

const subject = "Re: Written cash price · QT-17";
const messageId = "<request@inbox.example>";

async function subjectReply(description = car + ".", title = subject, parent = "", start = purchase()) {
  const raw = [
    "From: West <" + dealer + ">", "To: buyer@inbox.example",
    "Subject: =?utf-8?B?" + Buffer.from(title).toString("base64") + "?=",
    "Message-ID: <current@dealer.example>", ...(parent ? ["In-Reply-To: " + parent] : []),
    "Content-Type: text/plain; charset=utf-8", "", description, body, "",
  ].join("\r\n");
  const reply = await importMail(new TextEncoder().encode(raw).buffer, "buyer@inbox.example");
  const plan = capture(start, [reply]).plan;
  const thread = getThread(plan, "west");
  const reading = answer("Stock QT-17", purchase(), stock).reading;
  reading.id = reply.id;
  reading.quote.source = evidence(thread.messages[0]);
  return { plan, thread, reading };
}

function sent() {
  const plan = purchase();
  return logOutgoing(plan, "west", { ...draftFor(plan, "west"), status: "recorded",
    messageId, id: crypto.randomUUID(), at: new Date(Date.now() - 30_000).toISOString() });
}

for (const key of ["same description", "same request"]) {
  it("asks once about an original subject that has independent support in the " + key, async () => {
    const { plan, thread, reading } = key === "same description" ?
      await subjectReply() : await subjectReply("Here is the quote.", subject, messageId, sent());
    const result = decide(plan, thread, reading);
    expect(result.kind, result.reason).toBe("review");
    expect(result.vehicleCheck).toEqual({ kind: "subject", subject, id: reading.id, reference: stock });
    expect(result.question).toBeUndefined();
    expect(correctable(plan, thread, reading)).toBe(true);
    expect(() => keepPrice(plan, "west", reading)).toThrow(/vehicle/i);
    expect(() => keepPrice(plan, "west", reading, { kind: "subject", subject, id: "another", reference: stock }))
      .toThrow(/vehicle/i);
    const saved = readBackup(backup(keepPrice(plan, "west", reading, result.vehicleCheck)));
    expect(getThread(saved, "west").outgoing).toHaveLength(thread.outgoing.length);
    expect(holdPrice(saved, "west")).toBe(false);
    expect(reviewOffers(saved)[0].quote).toMatchObject({ reviewed: true, source: reading.quote.source });
    const next = await subjectReply();
    expect(() => keepPrice(next.plan, "west", next.reading, result.vehicleCheck)).toThrow(/vehicle/i);
    thread.messages[0].subject = "Re: Written cash price · QT-18";
    expect(() => keepPrice(plan, "west", reading, result.vehicleCheck)).toThrow();
  });
}

function unconfirmed({ plan, thread, reading }: ReturnType<typeof answer>) {
  expect(decide(plan, thread, reading).kind).not.toBe("review");
  expect(correctable(plan, thread, reading)).toBe(false);
  expect(() => keepPrice(plan, "west", reading)).toThrow();
  expect(holdPrice(plan, "west")).toBe(true);
}

it("never promotes a copied subject or a bare model alone to an exact match", async () => {
  for (const title of ["", "Re: Written cash price · QT-170", "Fw: Written cash price · QT-17",
    subject + " + QT-18", "QT-17", "Re: Price for stock QT-17"]) unconfirmed(await subjectReply(car + ".", title));
  unconfirmed(await subjectReply("Here it is."));
  unconfirmed(await subjectReply("Here it is.", subject, "", sent()));
  unconfirmed(await subjectReply(car + ".", subject, "<other@dealer.example>", sent()));
  unconfirmed(answer("Subject: " + subject + "\n" + car + ".", purchase(), stock));
  unconfirmed(answer(subject + "\n" + car + ".", purchase(), stock));
});

it.each(["Stock QT-18.", "QT-18 is available.", "For stock #QT-170 instead.", "This is a different car.",
  "VIN " + vin, "Vehicle: 2027 Mazda CX-30.", "Price for ZX0231.", "This is for our replacement unit."])(
  "does not accept a subject over contradictory text · %s", async (detail) => {
    unconfirmed(await subjectReply(car + ".\n" + detail));
  });

it("does not use a subject to waive a routing, delivery or message check", async () => {
  for (const change of [{ byHand: true as const }, { autoReply: true as const }, { matchedAt: now() },
    { messageId: undefined }, { ambiguous: true as const }, { sender: "other@dealer.example" },
    { replyTo: "desk@dealer.example" }]) {
    const sample = await subjectReply();
    Object.assign(sample.thread.messages[0], change);
    unconfirmed(sample);
  }
  const pending = await subjectReply(car + ".", subject, messageId, sent());
  pending.thread.outgoing[0].status = "unknown";
  unconfirmed(pending);
});

it("recognizes an independent, exact description on a first letter logged after receipt and flags the date", async () => {
  const first = await subjectReply(car + ".", subject, "", sent());
  const mail = first.thread.messages[0];
  mail.date = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const review = decide(first.plan, first.thread, first.reading);
  expect(review.kind).toBe("review");
  expect(review.vehicleCheck).toMatchObject({ kind: "subject", predatesLog: true });
  expect(review.reason).toMatch(/dated before/i);
  expect(() => keepPrice(first.plan, "west", first.reading)).toThrow(/vehicle/i);
  const saved = keepPrice(first.plan, "west", first.reading, review.vehicleCheck);
  expect(holdPrice(saved, "west")).toBe(false);
  // An ID purporting to reply to a future request cannot be the corroborating fact.
  mail.inReplyTo = messageId;
  unconfirmed(first);
  delete mail.inReplyTo;
  first.plan.listings[0].needsNewQuote = true;
  unconfirmed(first);
  delete first.plan.listings[0].needsNewQuote;
  first.plan.listings[0].offer.quote = { ...blankQuote(), reviewed: true, source: "Newer terms." };
  unconfirmed(first);
});

it("rejects a recycled subject on a replacement or a later conflicting description", async () => {
  for (const sentence of ["This is for a 2027 Honda Civic.", "The other one is available instead.", "Here’s the other quote."]) {
    unconfirmed(await subjectReply(sentence, subject, messageId, sent()));
  }
});

it("a subject cannot replace a saved price with a reply of unknown age or an older one", async () => {
  const sample = await subjectReply();
  const listing = sample.plan.listings[0];
  listing.offer.quote = { ...blankQuote(), reviewed: true, source: "Existing written price." };
  listing.quoteAt = new Date(Date.now() - 7_200_000).toISOString();
  const mail = sample.thread.messages[0];
  unconfirmed(sample);
  mail.date = new Date(Date.now() - 8_200_000).toISOString();
  unconfirmed(sample);
  mail.date = listing.quoteAt;
  unconfirmed(sample);
  mail.date = new Date(Date.now() - 60_000).toISOString();
  expect(decide(sample.plan, sample.thread, sample.reading)).toMatchObject({
    kind: "review", vehicleCheck: { kind: "subject", id: mail.id },
  });
  mail.date = new Date(Date.now() + 86_400_000).toISOString();
  unconfirmed(sample);
});

it("separates a VIN without a confirmed stock from a contradictory pair", () => {
  for (const header of ["VIN: " + vin, "*VIN*\n" + vin, "**VIN:** " + vin]) {
    const one = answer(header);
    held(one);
    const result = decide(one.plan, one.thread, one.reading);
    expect(result.reason).toContain("couldn’t link this VIN to stock QT-17");
    expect(result.reply).toBe("stock");
    expect(result.reason).not.toContain(vin);
    expect(result.vehicleCheck).toBeUndefined();
  }
  for (const header of ["Stock QT-18. VIN " + vin, "VIN " + vin + ". VIN " + otherVin,
    "Trade-in:\n*VIN*\n" + vin, "VIN " + vin.replace("M9V", "M8V")]) {
    const sample = answer(header);
    held(sample);
    expect(decide(sample.plan, sample.thread, sample.reading).reason).not.toContain("couldn’t link");
  }
});

it("shows differing characters for two clear dealer pairs in the same stock conversation", () => {
  const start = purchase();
  start.listings[0].offer.quote = { ...blankQuote(), reviewed: true,
    source: "Stock QT-17.\n*VIN*\n" + vin, claimed_otd: "30500" };
  const fresh = answer("Stock QT-17.\n**VIN:** " + otherVin, start, otherVin);
  held(fresh);
  expect(decide(fresh.plan, fresh.thread, fresh.reading).vinChange)
    .toEqual({ quoted: vin, supplied: otherVin });
  for (const source of [
    "Stock QT-18. VIN " + otherVin,
    "VIN " + otherVin,
    "Stock QT-17. VIN " + otherVin + ". Another VIN " + vin,
    "Stock QT-17. VIN " + otherVin.replace("M0V", "M8V"),
    "Stock QT-17. Your trade-in VIN " + otherVin,
    "Stock QT-17.\nReplacement:\n*VIN*\n" + otherVin,
    "Stock QT-17 is no longer available. Here’s an option. VIN " + otherVin,
    "Stock QT-17 was sold. Consider this one. VIN " + otherVin,
    "Stock QT-17.\nYour trade:\n*VIN*\n" + otherVin,
  ]) {
    const test = answer(source, start, otherVin);
    held(test);
    expect(decide(test.plan, test.thread, test.reading).vinChange).toBeUndefined();
  }
  const car = fresh.plan.listings[0];
  const old = car.offer.quote!;
  for (const quote of [{ ...old, reviewed: false }, { ...old, source: vin },
    { ...old, source: "Stock QT-17. VIN " + vin + ". Trade-in VIN " + otherVin }]) {
    car.offer.quote = quote;
    expect(decide(fresh.plan, fresh.thread, fresh.reading).vinChange).toBeUndefined();
  }
});
