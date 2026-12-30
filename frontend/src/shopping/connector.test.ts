import { afterEach, expect, it, vi } from "vitest";
import { blankListing, blankPlan, type Plan } from "../garage/model";
import { checkBatches, privateMailbox } from "./connector";
import { addContact, beginShopping, capture, draftFor, getThread, matchHeld, pause } from "./workflow";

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
  expect(batch.files.get(mail.fileKey!)?.[0].file.size).toBe(18);
  expect(JSON.stringify(batch.plan)).not.toContain("Confidential");
  expect(JSON.stringify(mock.mock.calls)).not.toContain("Confidential");
  await expect(api.prepare(batch.plan, id, draftFor(batch.plan, id))).rejects.toThrow(/attachments/);
  expect(mock).toHaveBeenCalledTimes(1);
  expect(mail.position).toEqual({ uid: 21, validity: 7 });

  const before = JSON.stringify(batch.plan);
  mock.mockResolvedValueOnce(ok({ uid: 21, raw }));
  const files = await api.reopen(batch.plan, id, mail.id);
  expect(files[0].file.size).toBe(18);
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
