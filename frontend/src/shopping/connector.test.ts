import { afterEach, expect, it, vi } from "vitest";
import { blankListing, blankPlan, planSchema, type Plan } from "../garage/model";
import { backup, readBackup } from "../garage/library";
import { clearAside } from "./mailSpace";
import { checkBatches, privateMailbox, refreshMailbox, MailError } from "./connector";
import { addContact, beginShopping, capture, dismissHeld, draftFor, getThread, holdPrice, markAside, matchHeld, pause, recordDraft } from "./workflow";
import { buildBrief } from "./brief";
import { cashSummary } from "./attention";

const owner = "buyer@shopping.example";
const key = "A-very-long-fake-owner-key-for-this-test";
const seller = "west@dealer.example";
const id = "a";
const cursor = { uid: 20, validity: 7 };
const ticket = { id: crypto.randomUUID(), message_id: "<123@shopping.example>", expires_at: 2_100_000_000 };
const receipt = { ...ticket, listing_id: id, status: "submitted", updated_at: 1_900_000_000 };
function setup() {
  const car = { ...blankListing(), vehicle: "2027 Alder", dealer: "West",
    offer: { ...blankListing().offer, reference: "QT-17", id } };
  const empty = { ...blankPlan(), name: "Car shopping", listings: [car] };
  const plan = addContact(beginShopping(empty, { mode: "connected", address: owner, zip: "77002" }), id, seller);
  plan.shopping!.cursor = cursor;
  return plan;
}

const ok = (value: unknown) => ({ ok: true, json: async () => value });
afterEach(() => vi.unstubAllGlobals());

function runCheck(plan = setup(), restart = false) {
  const abort = new AbortController();
  const updates: Plan[] = [];
  const save = vi.fn(async (next: Plan) => {
    const saved = { ...next, revision: next.revision + 1 };
    updates.push(saved);
    return saved;
  });
  const progress = vi.fn();
  const read = privateMailbox(plan, key).check;
  const run = () => checkBatches(plan, { read, restart, signal: abort.signal, save, progress });
  return { run, updates, save, progress, abort };
}

it("limits one check to five pages, including empty UID windows, and persists the last good position", async () => {
  let uid = 20;
  const mock = vi.fn(async () => ok({ messages: [], cursor: { ...cursor, uid: ++uid }, more: true }));
  vi.stubGlobal("fetch", mock);
  const check = runCheck();
  expect(await check.run()).toMatchObject({ pages: 5, more: true });
  expect(check.updates.map((p) => [p.shopping!.cursor!.uid, p.revision, p.shopping!.more]))
    .toEqual([20, 21, 22, 23, 24, 25].map((value, i) => [value, i + 1, true]));
  expect(mock).toHaveBeenCalledTimes(5);
  expect(check.progress).toHaveBeenCalledTimes(5);
});

it("a failed second save cannot skip a page and a restart only affects the first read", async () => {
  const pages = [10, 15, 16].map((uid) => ok({ messages: [], cursor: { validity: 9, uid }, more: true }));
  const mock = vi.fn().mockImplementation(async () => pages.shift());
  vi.stubGlobal("fetch", mock);
  const plan = setup();
  plan.shopping!.more = true;
  const check = runCheck(plan, true);
  check.save.mockImplementationOnce(async (next) => { check.updates.push(next); return next; })
    .mockRejectedValueOnce(new Error("Out of space"));
  await expect(check.run()).rejects.toThrow("Out of space");
  expect(check.updates.map((p) => p.shopping!.cursor!.uid)).toEqual([10]);
  expect(check.updates[0].shopping!.more).toBe(true);
  expect(mock.mock.calls.map(([, config]) => JSON.parse(config.body).cursor)).toEqual([undefined, { validity: 9, uid: 10 }]);
});

it("recovers a mixed page only after the buyer makes room and preserves the cursor across two failures", async () => {
  const news = "bulletin@news.example";
  const previous = Array.from({ length: 100 }, (_, i) => ({
    id: crypto.randomUUID(), receivedAt: new Date().toISOString(), decision: "pending" as const,
    sender: news, subject: "Bulletin", body: "Weather " + i, messageId: "<letter" + i + "@news.example>",
    attachments: 0, position: { ...cursor, uid: i + 1 },
  }));
  const start = setup();
  start.shopping!.cursor = { ...cursor, uid: 100 };
  let full = capture(start, previous).plan;
  for (const mail of previous) full = dismissHeld(full, mail.id);
  const newMail = (from: string, uid: number, subject: string, body: string, mid: string) => ({ uid,
    raw: btoa("From: " + from + "\r\nTo: " + owner + "\r\nSubject: " + subject + "\r\nMessage-ID: <" + mid + ">\r\n\r\n" + body) });
  const quote = newMail(seller, 102, "Revised terms", "$30,000 replaces the earlier price.", "rev@dealer.example");
  const batch = { cursor: { ...cursor, uid: 102 }, more: false,
    messages: [newMail(news, 101, "Bulletin", "Weather 100", "letter100@news.example"), quote] };
  const mock = vi.fn().mockResolvedValueOnce(ok({ ...batch, messages: [quote] })).mockResolvedValue(ok(batch));
  vi.stubGlobal("fetch", mock);
  const alone = runCheck(full);
  expect(await alone.run()).toMatchObject({ added: 1, held: 0 });
  expect(alone.updates.at(-1)!.shopping!.held).toHaveLength(100);
  const once = runCheck(full);
  await expect(once.run()).rejects.toThrow(/100 held/);
  const saved = planSchema.parse(JSON.parse(JSON.stringify(once.updates.at(-1))));
  expect(saved.shopping).toEqual({ ...full.shopping!, more: true });
  expect(holdPrice(saved, id)).toBe(true);
  const twice = runCheck(saved);
  await expect(twice.run()).rejects.toThrow(/Make room/);
  expect(twice.updates).toEqual([]);
  const available = clearAside(saved, previous.map((m) => m.id));
  expect(available.shopping?.held).toHaveLength(0);
  expect(available.shopping?.cursor?.uid).toBe(100);
  expect(holdPrice(available, id)).toBe(true);
  const retry = runCheck(planSchema.parse(JSON.parse(JSON.stringify(available))));
  expect(await retry.run()).toMatchObject({ added: 1, held: 1, duplicates: 0, more: false });
  const result = retry.updates.at(-1)!;
  expect(result.shopping!.cursor).toEqual(batch.cursor);
  expect(getThread(result, id).messages).toMatchObject([{ decision: "pending", body: "$30,000 replaces the earlier price." }]);
  expect(holdPrice(result, id)).toBe(true);
  expect(mock.mock.calls.map(([, options]) => JSON.parse(options.body).cursor.uid)).toEqual([100, 100, 100, 100]);
  mock.mockResolvedValueOnce(ok({ ...batch, messages: [
    newMail(news, 1, "Bulletin", "Weather 0", "letter0@news.example"), ...batch.messages,
  ] }));
  const rescan = runCheck(planSchema.parse(JSON.parse(JSON.stringify(result))), true);
  expect(await rescan.run()).toMatchObject({ added: 0, held: 0, duplicates: 3, more: false });
  expect(rescan.updates.at(-1)!.shopping?.held).toEqual(result.shopping!.held);
});

it("a stalled or unavailable provider leaves the old cursor and the incomplete flag in place", async () => {
  const mock = vi.fn().mockResolvedValueOnce(ok({ messages: [], cursor, more: true }))
    .mockRejectedValueOnce(new Error("offline"));
  vi.stubGlobal("fetch", mock);
  const check = runCheck();
  await expect(check.run()).rejects.toThrow();
  expect(mock).toHaveBeenCalledTimes(1);
  expect(check.updates.map((p) => p.shopping!.cursor)).toEqual([cursor]);
  expect(check.updates[0].shopping!.more).toBe(true);
  const next = runCheck(check.updates[0]);
  await expect(next.run()).rejects.toThrow();
  expect(next.updates).toHaveLength(0);
  expect(mock).toHaveBeenCalledTimes(2);
});

it("stopping while saving prevents any further read", async () => {
  const mock = vi.fn().mockResolvedValue(ok({ messages: [], cursor: { ...cursor, uid: 25 }, more: true }));
  vi.stubGlobal("fetch", mock);
  const query = runCheck();
  query.progress.mockImplementationOnce(() => query.abort.abort());
  expect(await query.run()).toMatchObject({ pages: 1, more: true });
  expect(mock).toHaveBeenCalledTimes(1);
  expect(query.updates.at(-1)?.shopping?.cursor?.uid).toBe(25);
});

it("keeps outreach paused on pairing and records dealer opt-outs before new approvals", async () => {
  const plan = pause(capture(setup(), [{
    id: crypto.randomUUID(), sender: seller, subject: "West Motors", body: "Please stop contacting us.",
    attachments: 0, receivedAt: new Date().toISOString(), decision: "pending",
  }]).plan);
  const initial = { address: owner, send_enabled: true, phase: "active" as const, closed: [], receipts: [] };
  const paused = { ...initial, phase: "paused" as const };
  const final = { ...paused, closed: [id] };
  const mock = vi.fn().mockResolvedValueOnce(ok(paused)).mockResolvedValueOnce(ok(final));
  vi.stubGlobal("fetch", mock);
  const api = privateMailbox(plan, key);
  const result = await api.syncStops(plan, initial);
  expect(result).toEqual(final);
  expect(mock.mock.calls.map(([url]) => url)).toEqual(["/api/shopping/control", "/api/shopping/control"]);
  expect(JSON.parse(mock.mock.calls[0][1].body)).toMatchObject({ action: "pause" });
  expect(JSON.parse(mock.mock.calls[1][1].body)).toMatchObject({ action: "close", recipient: seller, listing_id: id });
  await api.syncStops(plan, result);
  expect(mock).toHaveBeenCalledTimes(2);
});

it("never pairs a practice inbox or sends keys in a URL, body, local purchase or error message", async () => {
  const plan = setup();
  const mock = vi.fn().mockResolvedValue({ ok: false, json: async () => ({ detail: "raw " + key }) });
  vi.stubGlobal("fetch", mock);
  expect(() => privateMailbox({ ...plan, shopping: { ...plan.shopping!, mode: "practice" } }, key)).toThrow();
  const api = privateMailbox(plan, key);
  await expect(api.connect()).rejects.toThrow(/connection|mailbox/i);
  expect(mock).toHaveBeenCalledTimes(1);
  const [url, config] = mock.mock.calls[0];
  expect(url).toBe("/api/shopping/connect");
  expect(config.headers.Authorization).toBe("Bearer " + key);
  expect(config.redirect).toBe("error");
  expect(JSON.parse(config.body)).toEqual({ address: owner, purchase_id: plan.id });
  expect(JSON.stringify([plan, api])).not.toContain(key);
});

it("processes a page as one save and surfaces an oversized message to the buyer", async () => {
  const plan = setup();
  const raw = btoa("From: " + seller + "\r\nTo: " + owner + "\r\nSubject: New quote\r\n\r\nPlease see stock QT-17.");
  const mock = vi.fn().mockResolvedValue(ok({ cursor: { ...cursor, uid: 22 }, more: false,
    messages: [{ uid: 21, raw }, { uid: 22, raw: null }] }));
  vi.stubGlobal("fetch", mock);
  const api = privateMailbox(plan, key);
  const batch = await api.check(plan);
  expect(batch.added).toBe(1);
  expect(batch.held).toBe(1);
  expect(batch.plan.shopping?.held[0].reason).toBe("unreadable");
  expect(batch.plan.shopping?.cursor?.uid).toBe(22);
  expect(plan.shopping?.cursor?.uid).toBe(20);
  expect(JSON.stringify(batch.plan)).not.toContain(raw);
  await expect(api.check({ ...plan, id: crypto.randomUUID() })).rejects.toThrow();
  expect(mock).toHaveBeenCalledTimes(1);
});

it("a phone reply and an unrelated joined emoji hold only the affected dealer's price", async () => {
  const initial = setup();
  const east = { ...initial.listings[0], dealer: "East",
    offer: { ...initial.listings[0].offer, id: "east", reference: "QT-22" } };
  const plan = addContact({ ...initial, listings: [...initial.listings, east] }, "east", "east@dealer.example");
  const message = (uid: number, from: string, subject: string, text: string) => {
    const raw = new TextEncoder().encode(["From: " + from, "To: " + owner, "Subject: " + subject,
      "Content-Type: text/plain; charset=UTF-8", "", text].join("\r\n"));
    return { uid, raw: btoa(String.fromCharCode(...raw)) };
  };
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok({ cursor: { ...cursor, uid: 22 }, more: false,
    messages: [
      message(21, seller, "Re: QT-17", "The car has sold.\r\n> \ufeff\r\n> Is this available?"),
      message(22, "news@tires.example", "Winter tires 👨\u200d🔧", "Weekend hours"),
    ] })));
  const batch = await privateMailbox(plan, key).check(plan);
  expect(batch).toMatchObject({ added: 1, held: 1 });
  expect(getThread(batch.plan, id).messages[0].body).toContain("The car has sold.");
  expect(batch.plan.shopping?.held[0]).toMatchObject({
    reason: "stranger", message: { sender: "news@tires.example", subject: "Winter tires 👨\u200d🔧" },
  });
  expect(holdPrice(batch.plan, id)).toBe(true);
  expect(holdPrice(batch.plan, "east")).toBe(false);
});

function partialPage(newer = false) {
  const sender = newer ? seller : "other@dealer.example";
  const hint = { sender: seller, subject: "Important revision", date: "2027-01-04T13:10:57Z",
    problem: "incomplete", header_key: "a".repeat(43) + "=" };
  const mail = (from: string, subject: string, body: string) => btoa("From: " + from + "\r\nTo: " + owner +
    "\r\nSubject: " + subject + "\r\nDate: Mon, 04 Jan 2027 06:10:57 -0700\r\n\r\n" + body);
  const initial = setup();
  const east = { ...initial.listings[0], dealer: "East", offer: { ...initial.listings[0].offer, id: "east", reference: "QT-22" } };
  const plan = addContact({ ...initial, listings: [...initial.listings, east] }, "east", "other@dealer.example");
  const page = { cursor: { ...cursor, uid: 22 }, more: false, messages: [
    { uid: 21, raw: null, incomplete: hint },
    { uid: 22, raw: mail(sender, "New terms", "Your new quote.") },
  ] };
  const full = { uid: 21, raw: mail(seller, hint.subject, "This car has sold. No more emails.") };
  const mock = vi.fn().mockResolvedValue(ok(page));
  vi.stubGlobal("fetch", mock);
  return { plan, api: privateMailbox(plan, key), page, mock, full, hint, mail };
}

it("holds a single failed message by position across restarts, rescan and restore, then imports it as new evidence", async () => {
  const { plan, api, mock, full, hint, page } = partialPage();
  const batch = await api.check(plan);
  expect(batch).toMatchObject({ added: 1, held: 1, duplicates: 0 });
  const saved = planSchema.parse(JSON.parse(JSON.stringify(batch.plan)));
  const mail = saved.shopping!.held[0].message;
  expect(mail).toMatchObject({ body: "", sender: seller, subject: hint.subject, date: hint.date,
    position: { ...cursor, uid: 21 }, incomplete: { problem: hint.problem, headerKey: hint.header_key } });
  expect(saved.shopping!.cursor).toEqual(page.cursor);
  expect(getThread(saved, "east").messages[0].body).toBe("Your new quote.");
  expect(getThread(saved, id).messages).toHaveLength(0);
  expect(holdPrice(saved, id)).toBe(true);
  expect(holdPrice(saved, "east")).toBe(true);
  const file = backup(saved);
  expect(JSON.parse(file).version).toBe(12);
  const restored = readBackup(file);
  expect(restored.shopping!.held[0].message).toEqual(mail);
  expect(restored.shopping!.mode).toBe("copy");
  expect(holdPrice(restored, id)).toBe(true);
  const again = await api.check(saved, true);
  expect(again).toMatchObject({ held: 0, added: 0, duplicates: 2 });
  expect(again.plan.shopping!.held[0].message.id).toBe(mail.id);
  expect(mock).toHaveBeenCalledTimes(2);
  mock.mockResolvedValueOnce(ok(full));
  const done = await api.readHeld(again.plan, mail.id);
  expect(done.listing).toBe(id);
  expect(done.plan.shopping?.cursor).toEqual(page.cursor);
  expect(done.plan.shopping?.held).toEqual([]);
  expect(getThread(done.plan, id)).toMatchObject({ closed: true, optedOut: true,
    messages: [{ decision: "pending", receivedAt: mail.receivedAt, position: mail.position }] });
  expect(JSON.parse(mock.mock.calls.at(-1)![1].body)).toEqual({
    address: owner, purchase_id: plan.id, position: mail.position, retry: "incomplete", header_key: hint.header_key,
  });
  expect(holdPrice(done.plan, id)).toBe(true);
  expect(holdPrice(done.plan, "east")).toBe(true);
});

it("the same unreadable header at a different UID generation cannot inherit a dismissal", async () => {
  const { plan, api, mock, hint } = partialPage();
  const saved = (await api.check(plan)).plan;
  const clear = dismissHeld(saved, saved.shopping!.held[0].message.id);
  expect(holdPrice(clear, id)).toBe(false);
  const repeat = await api.check(clear, true);
  expect(repeat.duplicates).toBe(2);
  for (const change of [
    { validity: 8, uid: 21, incomplete: hint },
    { validity: 7, uid: 21, incomplete: { ...hint, header_key: "r".repeat(43) + "=" } },
    { validity: 7, uid: 22, incomplete: hint },
  ]) {
    const { validity, uid, incomplete } = change;
    mock.mockResolvedValueOnce(ok({ cursor: { validity, uid: 22 }, more: false, messages: [{ uid, raw: null, incomplete }] }));
    const different = await api.check(clear, true);
    expect(different.held).toBe(1);
    expect(holdPrice(different.plan, id)).toBe(true);
  }
});

it("refuses to show or act on hidden identifying details and rejects mixed replies", async () => {
  const { plan, api, mock, page, hint, full } = partialPage();
  const unread = { uid: 21, raw: null, incomplete: { ...hint, sender: "fake", subject: "Private\u202e9000" } };
  mock.mockResolvedValueOnce(ok({ ...page, messages: [unread, page.messages[1]] }));
  const checked = await api.check(plan);
  expect(checked.added).toBe(1);
  const msg = checked.plan.shopping!.held[0].message;
  expect(msg.sender).toBe("");
  expect(msg.subject).toBe("");
  expect(msg.incomplete?.headerKey).toBeUndefined();
  expect(holdPrice(checked.plan, id)).toBe(true);
  for (const mail of [{ ...unread, raw: full.raw }, { ...unread, large: { ...hint, size: 2_100_000 } }]) {
    mock.mockResolvedValueOnce(ok({ ...page, messages: [mail] }));
    await expect(api.check(plan)).rejects.toThrow();
    expect(plan.shopping!.cursor).toEqual(cursor);
  }
});

it("a delayed retry cannot replace a more recent revision", async () => {
  const { plan, api, mock, full } = partialPage(true);
  const saved = (await api.check(plan)).plan;
  mock.mockResolvedValueOnce(ok(full));
  const batch = await api.readHeld(saved, saved.shopping!.held[0].message.id);
  expect(batch.plan.shopping!.held).toMatchObject([{ reason: "older", message: { body: "This car has sold. No more emails." } }]);
  expect(getThread(batch.plan, id).messages).toMatchObject([{ subject: "New terms" }]);
  expect(getThread(batch.plan, id).optedOut).toBe(true);
  expect(holdPrice(batch.plan, id)).toBe(true);
});

it("a retry needs a completed check, consistent hints and matching position before replacing a hold", async () => {
  const { plan, api, mock, full, hint, mail } = partialPage();
  const saved = (await api.check(plan)).plan;
  const original = JSON.stringify(saved);
  const source = saved.shopping!.held[0].message.id;
  for (const candidate of [dismissHeld(saved, source), { ...saved, shopping: { ...saved.shopping!, more: true } },
    { ...saved, shopping: { ...saved.shopping!, cursor: { validity: 8, uid: 22 } } }]) {
    await expect(api.readHeld(candidate, source)).rejects.toThrow(/original email/);
  }
  expect(mock).toHaveBeenCalledTimes(1);
  for (const bad of [{ ...full, uid: 22 }, { ...full, incomplete: hint }, { ...full, raw: null },
    { ...full, raw: mail(seller, "Changed", "Updated") }, { ...full, raw: mail("other@dealer.example", hint.subject, "Updated") },
    { ...full, raw: btoa(atob(full.raw).replace("2027", "2028")) }]) {
    mock.mockResolvedValueOnce(ok(bad));
    await expect(api.readHeld(saved, source)).rejects.toThrow(/original email/);
    expect(JSON.stringify(saved)).toBe(original);
    expect(holdPrice(saved, id)).toBe(true);
  }
});

it("keeps safe headers and UID but no hidden amounts, extra headers or imagined body for undecodable mail", async () => {
  const { plan, api, mock } = partialPage();
  const unreadable = (headers: string) => {
    const bytes = new TextEncoder().encode(headers + "\r\nTo: " + owner +
      "\r\nX-private: original-secret\r\nDate: Mon, 04 Jan 2027 06:10:57 -0700\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n$3\u202e9000.");
    return btoa(String.fromCharCode(...bytes));
  };
  const items = [
    unreadable("From: West <" + seller + ">\r\nSubject: An update"),
    unreadable("From: " + seller + "\r\nFrom: fake@shop.example\r\nSubject: Secret\u202eletter"),
    unreadable("From: " + seller + "\r\nSubject: A\r\nSubject: B"), null,
  ];
  mock.mockResolvedValue(ok({ cursor: { ...cursor, uid: 24 }, more: false,
    messages: items.map((raw, i) => ({ raw, uid: 21 + i })) }));
  const batch = await api.check(plan);
  expect(batch.held).toBe(4);
  const [one, two, three, four] = batch.plan.shopping!.held.map(({ message }) => message);
  expect(one).toMatchObject({ sender: seller, date: "2027-01-04T13:10:57.000Z", subject: "An update",
    body: "", position: { ...cursor, uid: 21 }, incomplete: { problem: "format" } });
  expect(two.sender).toBe("");
  expect(two.subject).not.toContain("Secret");
  expect(["A", "B"]).not.toContain(three.subject);
  expect(four.position).toEqual({ ...cursor, uid: 24 });
  expect(JSON.stringify(batch.plan)).not.toMatch(/9000\.|original-secret|fake@shop|\u202e/);
  expect(holdPrice(batch.plan, id)).toBe(true);
  expect((await api.check(batch.plan, true)).duplicates).toBe(4);
  await expect(api.readHeld(batch.plan, one.id)).rejects.toThrow(/original email/);
  expect(mock).toHaveBeenCalledTimes(2);
});

function largePage(newer = false) {
  const bytes = [
    "From: " + seller, "To: " + owner, "Subject: Paper offer", "MIME-Version: 1.0",
    'Content-Type: multipart/mixed; boundary="abc"', "", "--abc", "Content-Type: text/plain", "",
    "Your price for QT-17.", "--abc", "Content-Type: text/plain", "Content-Disposition: attachment", "",
    "Earlier worksheet" + "a".repeat(2_000_000), "--abc--", "",
  ].join("\r\n");
  const large = { size: bytes.length, header_key: "x".repeat(43) + "=", sender: seller, subject: "Paper offer", date: null };
  const later = { uid: 22, raw: btoa("From: " + seller + "\r\nTo: " + owner + "\r\nSubject: Revised\r\n\r\nA newer price for QT-17.") };
  const reply = { cursor: { ...cursor, uid: 22 }, more: false,
    messages: [{ uid: 21, raw: null, large }, ...(newer ? [later] : [])] };
  const mock = vi.fn().mockResolvedValueOnce(ok(reply));
  vi.stubGlobal("fetch", mock);
  return { mock, reply, large, full: { uid: 21, raw: btoa(bytes) } };
}

it("holds a large header until the buyer reads that one full email and checks the attachment", async () => {
  const plan = setup();
  const { mock, reply, large, full } = largePage();
  const api = privateMailbox(plan, key);
  const held = (await api.check(plan)).plan;
  const mail = held.shopping!.held[0].message;
  expect(mail.large?.size).toBe(large.size);
  expect(mail.subject).toBe(large.subject);
  expect(getThread(held, id).messages).toHaveLength(0);
  await expect(api.prepare(held, id, draftFor(held, id))).rejects.toThrow();
  expect(mock).toHaveBeenCalledTimes(1);
  mock.mockResolvedValueOnce(ok(full));
  const batch = await api.readHeld(held, mail.id);
  const [current] = getThread(batch.plan, id).messages;
  expect(batch.plan.shopping?.held).toEqual([]);
  expect(batch.plan.shopping?.cursor).toEqual(held.shopping?.cursor);
  expect(held.shopping?.held[0].message).toEqual(mail);
  expect(current).toMatchObject({ decision: "pending", receivedAt: mail.receivedAt, position: mail.position, attachments: 1 });
  expect(current.large).toBeUndefined();
  expect(batch.files.get(current.fileKey!)?.[0].file?.size).toBeGreaterThan(2_000_000);
  expect(JSON.stringify(batch.plan)).not.toContain("Earlier worksheet");
  expect(JSON.parse(mock.mock.calls[1][1].body)).toEqual({
    address: owner, purchase_id: plan.id, position: { uid: 21, validity: 7 },
    size: large.size, header_key: large.header_key,
  });
  await expect(api.prepare(batch.plan, id, draftFor(batch.plan, id))).rejects.toThrow(/attachments/);
  mock.mockResolvedValueOnce(ok(full));
  expect(await api.reopen(batch.plan, id, current.id)).toHaveLength(1);
  mock.mockResolvedValueOnce(ok(reply));
  const again = await api.check(batch.plan, true);
  expect(again.duplicates).toBe(1);
  expect(again.held).toBe(0);
});

it("reading a large older message cannot make it the latest quote even without a Date header", async () => {
  const plan = setup();
  const { mock, full } = largePage(true);
  const api = privateMailbox(plan, key);
  const held = (await api.check(plan)).plan;
  mock.mockResolvedValueOnce(ok(full));
  const batch = await api.readHeld(held, held.shopping!.held[0].message.id);
  expect(batch.plan.shopping!.held[0].reason).toBe("older");
  expect(getThread(batch.plan, id).messages.map((m) => m.subject)).toEqual(["Revised"]);
});

it("limits explicit downloads to the selected item after the last batch and keeps failures on hold", async () => {
  const plan = setup();
  const { mock, full } = largePage();
  const api = privateMailbox(plan, key);
  const held = (await api.check(plan)).plan;
  const item = held.shopping!.held[0];
  const { message: mail } = item;
  expect(mail.large?.headerKey).toBeTruthy();
  const before = JSON.stringify(held);
  await expect(api.readHeld(held, crypto.randomUUID())).rejects.toThrow();
  for (const patch of [{ more: true }, { cursor }, { cursor: { uid: 21, validity: 8 } },
    { held: [{ ...item, dismissed: true }] },
    { held: [{ ...item, message: { ...mail, large: { ...mail.large!, size: 8_000_001 } } }] }]) {
    await expect(api.readHeld({ ...held, shopping: { ...held.shopping!, ...patch } }, mail.id)).rejects.toThrow();
  }
  expect(mock).toHaveBeenCalledTimes(1);
  for (const bad of [{ ...full, uid: 19 }, { uid: 21, raw: btoa("truncated") }, { uid: 21, raw: null }]) {
    mock.mockResolvedValueOnce(ok(bad));
    await expect(api.readHeld(held, mail.id)).rejects.toThrow(/original email/);
  }
  expect(JSON.stringify(held)).toBe(before);
});

it("keeps the staged download out of the server ledger and the saved purchase", async () => {
  const plan = setup();
  const raw = btoa([
    "From: " + seller, "To: " + owner, "Subject: Your purchase", "MIME-Version: 1.0",
    'Content-Type: multipart/mixed; boundary="abc"', "", "--abc", "Content-Type: text/plain", "",
    "Stock QT-17 attached.", "--abc", "Content-Type: text/plain", "Content-Disposition: attachment", "",
    "Confidential quote", "--abc--", "",
  ].join("\r\n"));
  const mock = vi.fn().mockResolvedValue(ok({ cursor: { ...cursor, uid: 21 }, more: false,
    messages: [{ uid: 21, raw }] }));
  vi.stubGlobal("fetch", mock);
  const api = privateMailbox(plan, key);
  const batch = await api.check(plan);
  const mail = getThread(batch.plan, id).messages[0];
  expect(batch.files.get(mail.fileKey!)?.[0].file?.size).toBe(18);
  expect(JSON.stringify(batch.plan)).not.toContain("Confidential");
  expect(JSON.stringify(mock.mock.calls)).not.toContain("Confidential");
  await expect(api.prepare(batch.plan, id, draftFor(batch.plan, id))).rejects.toThrow(/attachments/);
  expect(mock).toHaveBeenCalledTimes(1);
  expect(mail.position).toEqual({ uid: 21, validity: 7 });

  const before = JSON.stringify(batch.plan);
  mock.mockResolvedValueOnce(ok({ uid: 21, raw }));
  const files = await api.reopen(batch.plan, id, mail.id);
  expect(files[0].file?.size).toBe(18);
  const [url, options] = mock.mock.calls[1];
  expect(url).toMatch(/\/shopping\/reopen$/);
  expect(JSON.parse(options.body)).toEqual({
    purchase_id: plan.id, address: owner, position: mail.position, file_key: mail.fileKey,
  });
  await expect(api.reopen(batch.plan, id, crypto.randomUUID())).rejects.toThrow();
  await expect(api.reopen(plan, id, mail.id)).rejects.toThrow();
  expect(mock).toHaveBeenCalledTimes(2);

  for (const response of [
    { uid: 22, raw }, { uid: 21, raw: null },
    { uid: 21, raw: btoa(atob(raw).replace("Confidential", "Changed")) },
  ]) {
    mock.mockResolvedValueOnce(ok(response));
    await expect(api.reopen(batch.plan, id, mail.id)).rejects.toThrow(/original email/);
  }
  expect(JSON.stringify(batch.plan)).toBe(before);
});


it("holds repeated text across different replies before contacting the server, without blocking refused attempts", async () => {
  const mock = vi.fn().mockResolvedValue(ok(ticket));
  vi.stubGlobal("fetch", mock);
  const reply = { id: crypto.randomUUID(), receivedAt: new Date().toISOString(), decision: "pending" as const,
    sender: seller, subject: "Quoted again", attachments: 0, body: "Stock QT-17 price." };
  const plan = capture(setup(), [reply]).plan;
  const draft = draftFor(plan, id, "Can you itemize the doc fee?");
  const outgoing = getThread(plan, id).outgoing;
  const api = privateMailbox(plan, key);
  for (const status of ["submitted", "verified_sent", "recorded", "refused", "verified_not_sent"] as const) {
    outgoing[0] = { ...draft, id: crypto.randomUUID(), at: new Date().toISOString(), source: crypto.randomUUID(), status };
    mock.mockClear();
    if (status === "refused" || status === "verified_not_sent") {
      await expect(api.prepare(plan, id, draft)).resolves.toMatchObject({ id: ticket.id });
    } else {
      const same = { ...draft, subject: "Another subject", body: "  " + draft.body.replace(/\s+/g, " ").toLowerCase() };
      await expect(api.prepare(plan, id, same)).rejects.toThrow(/already/);
      expect(mock).not.toHaveBeenCalled();
      await expect(api.prepare(plan, id, { ...draft, body: "Would you remove the $225 fee?" })).resolves.toMatchObject({ id: ticket.id });
    }
  }
});


it("keeps previous saved wording out of the price brief and the exact connected proposal", async () => {
  const saved = recordDraft(setup(), id, { source: null, subject: "Old wording", body: "Private note for West" });
  const reply = { id: crypto.randomUUID(), receivedAt: new Date().toISOString(), decision: "pending" as const,
    sender: seller, messageId: "<later@dealer.example>", subject: "Quote", attachments: 0, body: "Stock QT-17 price." };
  const plan = capture(saved, [reply]).plan;
  expect(getThread(plan, id).previousDraft?.subject).toBe("Old wording");
  const mock = vi.fn().mockResolvedValue(ok(ticket));
  vi.stubGlobal("fetch", mock);
  const draft = draftFor(plan, id, "Please confirm total for cash.");
  const preview = await privateMailbox(plan, key).prepare(plan, id, draft);
  expect(preview.mail).toMatchObject({ recipient: seller, in_reply_to: reply.messageId, source_id: reply.id, body: draft.body });
  const brief = buildBrief(plan, cashSummary(plan, [], []), []);
  expect(JSON.stringify([preview, mock.mock.calls[0][1].body, brief])).not.toMatch(/Old wording|Private note/);
});

it("answers the exact set-aside question once and rechecks the source on approval", async () => {
  const received = { id: crypto.randomUUID(), receivedAt: new Date().toISOString(), decision: "pending" as const,
    sender: seller, messageId: "<questions@dealer.example>", subject: "Phone?", attachments: 0,
    body: "What is the best phone number to reach you?" };
  const plan = markAside(capture(setup(), [received]).plan, id, received.id);
  const api = privateMailbox(plan, key);
  const draft = { ...draftFor(plan, id), body: "Please keep this by email." };
  const mock = vi.fn().mockResolvedValueOnce(ok(ticket)).mockResolvedValueOnce(ok(receipt));
  vi.stubGlobal("fetch", mock);
  for (const body of ["602-555-0123", "I agree to the deposit.", "SSN 000-00-0000"]) {
    await expect(api.prepare(plan, id, { ...draft, body })).rejects.toThrow();
  }
  expect(mock).not.toHaveBeenCalled();
  const preview = await api.prepare(plan, id, draft);
  expect(preview.mail).toMatchObject({ recipient: seller, in_reply_to: received.messageId, source_id: received.id });
  expect(JSON.stringify(preview.mail)).not.toMatch(/Phone|number|602-555-0123/);
  const newer = { ...received, body: "What is your address?", id: crypto.randomUUID(), messageId: "<follow@dealer.example>" };
  for (const stale of [pause(plan), capture(plan, [newer]).plan]) {
    await expect(api.submit(stale, preview, async (next) => next)).rejects.toThrow();
  }
  expect(mock).toHaveBeenCalledTimes(1);
  const sent = await api.submit(plan, preview, async (next) => next);
  expect(getThread(sent, id).outgoing[0].status).toBe("submitted");
  await expect(api.prepare(sent, id, draft)).rejects.toThrow(/Waiting/);
  expect(mock).toHaveBeenCalledTimes(2);
});

it("never follows a new sender, Reply-To or Message-ID after a manual match", async () => {
  const reply = { id: crypto.randomUUID(), receivedAt: new Date().toISOString(), decision: "pending" as const,
    sender: "new@dealer.example", replyTo: "crm@dealer.example", messageId: "<other@dealer.example>",
    subject: "Quote", attachments: 0, body: "Stock QT-17 price." };
  const plan = matchHeld(capture(setup(), [reply]).plan, reply.id, id);
  const mock = vi.fn().mockResolvedValue(ok(ticket));
  vi.stubGlobal("fetch", mock);
  await privateMailbox(plan, key).prepare(plan, id, draftFor(plan, id));
  const mail = JSON.parse(mock.mock.calls[0][1].body);
  expect(mail).toMatchObject({ recipient: seller, in_reply_to: null, source_id: reply.id });
  expect(JSON.stringify(mail)).not.toMatch(/(new|crm|other)@dealer/);
});

it("persists the exact reviewed text before calling approve, never retries a lost result, then reconciles", async () => {
  const plan = setup();
  const states: Plan[] = [];
  const save = vi.fn(async (p: Plan) => {
    const next = { ...p, revision: p.revision + 1 };
    states.push(next);
    return next;
  });
  const mock = vi.fn().mockResolvedValueOnce(ok(ticket)).mockImplementationOnce(() => {
    expect(getThread(states[0], id).outgoing[0].status).toBe("submitting");
    throw new Error("private network error");
  }).mockResolvedValueOnce(ok(receipt));
  vi.stubGlobal("fetch", mock);
  const api = privateMailbox(plan, key);
  const draft = draftFor(plan, id);
  const preview = await api.prepare(plan, id, draft);
  expect(preview.mail.recipient).toBe(seller);
  expect(preview.mail.body).toBe(draft.body);
  await expect(api.submit({ ...plan, revision: 99 }, preview, save)).rejects.toThrow(/changed/i);
  await expect(api.submit(plan, { ...preview, expires_at: 0 }, save)).rejects.toThrow(/approval/i);
  expect(save).not.toHaveBeenCalled();
  expect(mock).toHaveBeenCalledTimes(1);
  const waiting = await api.submit(plan, preview, save);
  expect(getThread(waiting, id).outgoing[0].status).toBe("unknown");
  const body = JSON.parse(mock.mock.calls[1][1].body);
  expect(body).toEqual({ id: ticket.id, approved: true, mail: preview.mail });
  expect(mock).toHaveBeenCalledTimes(2);
  const restored = await api.reconcile(waiting, id);
  expect(getThread(restored, id).outgoing[0].status).toBe("submitted");
  expect(mock.mock.calls.map(([url]) => url)).toEqual(["/api/shopping/prepare", "/api/shopping/approve", "/api/shopping/receipt"]);
});

it("revokes a preview blocked by new mail only after verifying the same ticket never reached submission", async () => {
  const plan = setup();
  const mock = vi.fn().mockResolvedValueOnce(ok(ticket))
    .mockResolvedValueOnce({ ok: false, json: async () => ({ detail: "check_mail" }) })
    .mockResolvedValueOnce(ok({ ...receipt, status: "prepared" }))
    .mockResolvedValueOnce(ok({ ...receipt, status: "discarded" }))
    .mockResolvedValueOnce(ok({ cursor: { ...cursor, uid: 21 }, more: false, messages: [] }));
  vi.stubGlobal("fetch", mock);
  const api = privateMailbox(plan, key);
  const preview = await api.prepare(plan, id, draftFor(plan, id));
  const result = await api.submit(plan, preview, async (value) => value);
  expect(getThread(result, id).outgoing[0].status).toBe("discarded");
  expect(result.shopping?.more).toBe(true);
  await expect(api.prepare(result, id, draftFor(result, id))).rejects.toThrow(/check mail/i);
  const refreshed = await api.check(result);
  expect(refreshed.plan.shopping?.more).toBe(false);
  expect(mock.mock.calls.map(([url]) => url)).toEqual([
    "/api/shopping/prepare", "/api/shopping/approve", "/api/shopping/receipt",
    "/api/shopping/resolve", "/api/shopping/check",
  ]);
  expect(JSON.parse(mock.mock.calls[3][1].body)).toMatchObject({ id: ticket.id, decision: "discard" });
});

it("never infers failure from a conflict when the matching receipt is still uncertain", async () => {
  const plan = setup();
  const mock = vi.fn().mockResolvedValueOnce(ok(ticket))
    .mockResolvedValueOnce({ ok: false, json: async () => ({ detail: "stale_preview" }) })
    .mockResolvedValueOnce(ok({ ...receipt, status: "submitting" }));
  vi.stubGlobal("fetch", mock);
  const api = privateMailbox(plan, key);
  const preview = await api.prepare(plan, id, draftFor(plan, id));
  const result = await api.submit(plan, preview, async (value) => value);
  expect(getThread(result, id).outgoing[0].status).toBe("unknown");
  expect(mock.mock.calls.map(([url]) => url)).toEqual([
    "/api/shopping/prepare", "/api/shopping/approve", "/api/shopping/receipt",
  ]);
});


it("never submits if local storage conflicts and never trusts another action’s receipt", async () => {
  const plan = setup();
  const mock = vi.fn().mockResolvedValueOnce(ok(ticket)).mockResolvedValueOnce(ok({ ...receipt, id: crypto.randomUUID() }));
  vi.stubGlobal("fetch", mock);
  const api = privateMailbox(plan, key);
  const preview = await api.prepare(plan, id, draftFor(plan, id));
  await expect(api.submit(plan, preview, async () => { throw new Error("Conflict"); })).rejects.toThrow("Conflict");
  expect(mock).toHaveBeenCalledTimes(1);
  const next = await api.submit(plan, preview, async (p) => p);
  expect(getThread(next, id).outgoing[0].status).toBe("unknown");
});

it("keeps a temporary contact limit local and blocks preparation without sending a permanent server stop", async () => {
  const plan = capture(setup(), [{
    id: crypto.randomUUID(), sender: seller, subject: "West Motors", body: "Don't email us until Monday.",
    attachments: 0, receivedAt: new Date().toISOString(), decision: "pending",
  }]).plan;
  const current = { address: owner, send_enabled: true, phase: "active" as const, closed: [], receipts: [] };
  const mock = vi.fn();
  vi.stubGlobal("fetch", mock);
  const api = privateMailbox(plan, key);
  expect(await api.syncStops(plan, current)).toEqual(current);
  await expect(api.prepare(plan, id, draftFor(plan, id))).rejects.toThrow(/Contact paused/);
  expect(mock).not.toHaveBeenCalled();
});

const active = { address: owner, send_enabled: true, phase: "active", closed: [], receipts: [] };
const problem = (detail: string) => ({ ok: false, json: async () => ({ detail }) });

function refresh(plan: Plan) {
  const updates: Plan[] = [];
  const save = vi.fn(async (next: Plan) => {
    const saved = { ...next, revision: next.revision + 1 };
    updates.push(saved);
    return saved;
  });
  const signal = new AbortController().signal;
  const api = privateMailbox(plan, key);
  const run = () => refreshMailbox(plan, { api, save, signal, access: vi.fn(), progress: vi.fn() });
  return { run, updates, save };
}

it("holds before asking for controls, keeps the last check and refreshes only after one complete check", async () => {
  const original = setup();
  const checkedAt = "2025-05-02T14:32:00Z";
  original.shopping!.checkedAt = checkedAt;
  const check = refresh(original);
  const mock = vi.fn().mockRejectedValueOnce(new Error("private server and connection details"));
  vi.stubGlobal("fetch", mock);
  await expect(check.run()).rejects.toMatchObject({ code: "network" });
  expect(check.save.mock.invocationCallOrder[0]).toBeLessThan(mock.mock.invocationCallOrder[0]);
  expect(holdPrice(check.updates[0], id)).toBe(true);
  expect(check.updates[0].shopping!.cursor).toEqual(cursor);
  const held = check.updates.at(-1)!;
  expect(held.shopping).toMatchObject({ more: true, checkIssue: "network", checkedAt, cursor });
  const file = backup(held);
  expect(JSON.parse(file).version).toBe(12);
  expect(file).not.toContain("private server");
  expect(readBackup(file).shopping).toMatchObject({ mode: "copy", more: true, checkIssue: "network" });
  expect(holdPrice(readBackup(file), id)).toBe(true);
  expect(mock).toHaveBeenCalledTimes(1);
  const bad = planSchema.safeParse({ ...held, shopping: { ...held.shopping, more: false } });
  expect(bad.success).toBe(false);

  const second = refresh(held);
  const checkpoint = { validity: 7, uid: 21 };
  mock.mockResolvedValueOnce(ok(active))
    .mockResolvedValueOnce(ok({ cursor: checkpoint, more: true, messages: [] }))
    .mockResolvedValueOnce(problem("mail_sign_in"));
  await expect(second.run()).rejects.toThrow(/sign-in/i);
  expect(second.updates[0].shopping).toMatchObject({ more: true, checkedAt, cursor: checkpoint });
  expect(second.updates[0].shopping?.checkIssue).toBeUndefined();
  const resumed = planSchema.parse(second.updates.at(-1));
  expect(resumed.shopping).toMatchObject({ more: true, checkIssue: "mail_sign_in", checkedAt, cursor: checkpoint });
  expect(holdPrice(resumed, id)).toBe(true);

  mock.mockResolvedValueOnce(ok(active)).mockResolvedValueOnce(ok({ cursor: checkpoint, more: false, messages: [] }));
  const complete = refresh(resumed);
  await expect(complete.run()).resolves.toMatchObject({ more: false });
  const updated = complete.updates.at(-1)!;
  expect(updated.shopping!.checkedAt).not.toBe(checkedAt);
  expect(updated.shopping!.checkIssue).toBeUndefined();
  expect(updated.shopping!.more).toBe(false);
  expect(JSON.parse(mock.mock.calls.at(-1)![1].body).cursor).toEqual(checkpoint);
});

it("a lost pairing cannot connect again, and an index reset survives reopening", async () => {
  const mock = vi.fn().mockResolvedValueOnce(problem("pairing_missing"))
    .mockResolvedValueOnce(ok(active)).mockResolvedValueOnce(problem("mailbox_changed"))
    .mockResolvedValueOnce(ok(active)).mockResolvedValueOnce(ok({ cursor: { validity: 8, uid: 0 }, more: false, messages: [] }));
  vi.stubGlobal("fetch", mock);
  const start = refresh(setup());
  await expect(start.run()).rejects.toThrow(/original server database/i);
  expect(start.updates.at(-1)!.shopping?.checkIssue).toBe("pairing_missing");
  const reset = refresh(start.updates.at(-1)!);
  await expect(reset.run()).rejects.toThrow(/index/);
  const after = planSchema.parse(reset.updates.at(-1));
  expect(after.shopping).toMatchObject({ more: true, checkIssue: "mailbox_changed" });
  await refresh(after).run();
  expect(mock.mock.calls.map(([url]) => url.split("/").at(-1))).toEqual(["status", "status", "check", "status", "check"]);
  expect(JSON.parse(mock.mock.calls[4][1].body)).not.toHaveProperty("cursor");
});

it.each([
  ["mail_sign_in", /sign-in/i], ["mail_folder", /access to the Inbox/i],
  ["mail_host", /server name/i], ["mail_port", /port/i],
  ["mail_certificate", /certificate/i], ["mail_tls", /TLS/i],
  ["mail_unavailable", /couldn’t be reached/], ["network", /private server/i],
] as const)("shows fixed recovery advice for %s", (code, hint) => {
  expect(new MailError(code).message).toMatch(hint);
  expect(new MailError("private server sent secret value").message).not.toContain("secret value");
});

it.each(["discarded", "unreachable"])("a failed inbox recheck keeps prices held even if the receipt is %s", async (state) => {
  const plan = setup();
  const mock = vi.fn().mockResolvedValueOnce(ok(ticket)).mockResolvedValueOnce(problem("mail_sign_in"))
    .mockResolvedValueOnce(state === "discarded" ? ok({ ...receipt, status: state }) : problem("private provider detail"));
  vi.stubGlobal("fetch", mock);
  const api = privateMailbox(plan, key);
  const review = await api.prepare(plan, id, draftFor(plan, id));
  const saved = await api.submit(plan, review, async (p) => p);
  expect(saved.shopping).toMatchObject({ checkIssue: "mail_sign_in", more: true, cursor });
  expect(getThread(saved, id).outgoing[0].status).toBe(state === "discarded" ? state : "unknown");
  expect(holdPrice(saved, id)).toBe(true);
  expect(mock.mock.calls.map(([url]) => url.split("/").at(-1))).toEqual(["prepare", "approve", "receipt"]);
});

it("keeps a newly received server stop even when the same mail outage repeats", async () => {
  const draft = draftFor(setup(), id);
  const plan = recordDraft(setup(), id, draft);
  const stopped = { ...active, phase: "stopped", send_enabled: false, closed: [id] };
  const mock = vi.fn().mockResolvedValueOnce(ok(active)).mockResolvedValueOnce(problem("mail_sign_in"))
    .mockResolvedValueOnce(ok(stopped)).mockResolvedValueOnce(problem("mail_sign_in"));
  vi.stubGlobal("fetch", mock);
  const first = refresh(plan);
  await expect(first.run()).rejects.toThrow(/sign-in/i);
  const outage = first.updates.at(-1)!;
  expect(getThread(outage, id).draft).toEqual(draft);
  const next = refresh(outage);
  await expect(next.run()).rejects.toThrow(/sign-in/i);
  expect(next.updates).toHaveLength(1);
  const stoppedPlan = planSchema.parse(next.updates[0]);
  expect(stoppedPlan.shopping).toMatchObject({ checkIssue: "mail_sign_in", more: true, phase: "stopped", cursor });
  expect(getThread(stoppedPlan, id)).toMatchObject({ closed: true });
  expect(getThread(stoppedPlan, id).draft).toBeUndefined();
  expect(mock.mock.calls.map(([url]) => url.split("/").at(-1))).toEqual(["status", "check", "status", "check"]);
});

it("stores no provider text when a malformed check interrupts a completed mailbox", async () => {
  const mock = vi.fn().mockResolvedValueOnce(ok(active)).mockResolvedValueOnce(ok({ detail: "secret reply" }));
  vi.stubGlobal("fetch", mock);
  const next = refresh(setup());
  await expect(next.run()).rejects.toThrow(/response/i);
  const held = next.updates.at(-1)!;
  expect(held.shopping).toMatchObject({ more: true, checkIssue: "malformed", cursor });
  expect(backup(held)).not.toContain("secret reply");
});
