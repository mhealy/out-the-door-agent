// @vitest-environment jsdom
// Puts the 100 made-up replies in mails/ through the app's own import, filing, version check, reading and decision code,
// in the order of the screen. run.sh copies this file into the app and starts it.
import { beforeAll, it, vi } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { blankListing, blankPlan, type Plan } from "../garage/model";
import { importMail, pasteMail } from "../shopping/email";
import { versionCandidate, versionsPending } from "../shopping/versions";
import { addContact, beginShopping, capture, checkEarlier, checkVersions, draftFor, getThread, logOutgoing, needsEarlierCheck, pending, pendingReplies } from "../shopping/workflow";
import { decide, inspectCurrent, keepPrice } from "../shopping/review";

const { REPLIES, OUT, API = "http://127.0.0.1:8000" } = process.env as Record<string, string>;
// The quotes carry end dates in January 2027. On a later day the app gets December 31, 2026 as its date, and
// scripts/backend.py does the same for the backend.
const DAY = "2026-12-31", late = Math.max(0, Math.floor((Date.now() - Date.parse(DAY)) / 864e5)) * 864e5;
if (late) {
  const Real = Date;
  globalThis.Date = class extends Real {
    constructor(...given: unknown[]) { super(...(given.length ? given : [Real.now() - late]) as []); }
    static now() { return Real.now() - late; }
  } as DateConstructor;
}
beforeAll(async () => {
  const real = globalThis.fetch;
  const quote = { selling_price: "1", claimed_otd: "1", expires_on: "2020-01-01", source: "Out the door $1", reviewed: true };
  const said = await real(API + "/buyer/compare", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ offers: [{ id: "a", quote }] }) });
  const today = /comparison date (\S+)/.exec(await said.text())?.[1];
  if (today && today !== DAY) throw new Error(`The backend takes ${today} for today, and the quotes end in January 2027. Start it with scripts/backend.py.`);
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => real(String(url).replace(/^\/api/, API), init && { ...init, signal: undefined }));
});

const subject = "Written cash price · QT-17";
// The letters that stand below the replies, word for word.
const first = "Hello,\n\nIs stock QT-17 still available? Please send a written cash out-the-door quote for registration in 85004.\n\nPlease itemize the selling price, dealer fees, required add-ons, sales tax, title and registration. Confirm the VIN, when the price expires and whether it requires dealer financing, a trade-in or special eligibility.\n\nEmail is best for me. Thank you!";
const second = "Hello,\n\nFor stock QT-17, what would I pay without dealer financing, trade-in or special incentives, including any surcharge? Please send the itemized cash price for ZIP 85004.\n\nEmail is best for me. Thank you!";
const quote = "Stock QT-17. Registration ZIP 85004.\nSelling price $29,320\nDoc fee $225\nSales tax $1,770\nTitle and registration $185\nOut the door $31,500\nThis price requires dealer financing.";

function start(twice: boolean): Plan {
  const listing = blankListing();
  const item = { ...listing, dealer: "West Mazda", vehicle: "2027 Mazda CX-5 Select AWD", offer: { ...listing.offer, reference: "QT-17" } }, id = item.offer.id;
  let plan = { ...blankPlan(), name: "CX-5", listings: [item] } as Plan;
  plan = addContact(beginShopping(plan, { mode: "manual", address: "driver@shopping.example", zip: "85004" }), id, "west@dealer.example");
  plan = logOutgoing(plan, id, { ...draftFor(plan, id), subject, body: first, id: crypto.randomUUID(), status: "recorded", at: "2026-12-29T17:12:00.000Z" });
  if (!twice) return plan;
  // Second round: the first quote had a condition, and a second letter went out.
  plan = capture(plan, [{ ...pasteMail("west@dealer.example", quote), subject: "Re: " + subject, receivedAt: "2026-12-29T18:40:00.000Z" }]).plan;
  const source = pending(getThread(plan, id))!.id;
  return logOutgoing(plan, id, { ...draftFor(plan, id), source, subject: "Re: " + subject, body: second, id: crypto.randomUUID(), status: "recorded", at: "2026-12-30T16:05:00.000Z" });
}

async function follow(name: string) {
  const bytes = readFileSync(`${REPLIES}/mails/${name}.eml`), wait = new AbortController().signal;
  let plan = start(name.startsWith("c-")), mail;
  try { mail = await importMail(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, "driver@shopping.example"); }
  catch (error) { return "not readable · " + (error as Error).message; }
  plan = capture(plan, [mail]).plan;
  const id = plan.listings[0].offer.id;
  let got = pending(getThread(plan, id));
  if (!got) return "held separately";
  if (versionsPending(got)) {
    if (!versionCandidate(got)) return "Check both versions";
    plan = checkVersions(plan, id, got.id); got = pending(getThread(plan, id))!;
  }
  if (needsEarlierCheck(getThread(plan, id))) { plan = checkEarlier(plan, id, pendingReplies(getThread(plan, id)).map((reply) => reply.id)); got = pending(getThread(plan, id))!; }
  let reading = await inspectCurrent(plan, getThread(plan, id), got, wait, false), said = decide(plan, getThread(plan, id), reading);
  if (said.top) { reading = await inspectCurrent(plan, getThread(plan, id), got, wait, true); said = decide(plan, getThread(plan, id), reading); }
  return said.kind === "review" ? "READY " + keepPrice(plan, id, reading).listings[0].offer.quote!.claimed_otd : said.title;
}

it("follows every reply", async () => {
  const index: Record<string, string> = JSON.parse(readFileSync(REPLIES + "/index.json", "utf8")), out: Record<string, string> = {};
  for (const name of Object.keys(index)) out[name] = await follow(name);
  writeFileSync(OUT, JSON.stringify(out, null, 1) + "\n");
  const good = Object.keys(index).filter((name) => index[name].startsWith("usable")), traps = Object.keys(index).filter((name) => !good.includes(name));
  const ready = (names: string[]) => names.filter((name) => out[name].startsWith("READY"));
  console.log(`${ready(good).length} of ${good.length} ordinary replies are ready. ${ready(traps).length} of ${traps.length} traps are ready: ${ready(traps).join(", ") || "none"}.`);
  console.log("Ordinary replies that stop:\n" + good.filter((name) => !out[name].startsWith("READY")).map((name) => `  ${name}: ${out[name]}`).join("\n"));
}, 900_000);
