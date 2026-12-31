// @vitest-environment jsdom
// Puts the 80 made-up answers through the app's own import, filing, reading and decision code, in every mail format.
// With MAILS=FOLDER it takes real answers instead, saved as A04.eml and so on. people.py prints the papers for that.
// It holds no scoring rules and only records what the app says. run.sh copies it into the app and starts it.
import { beforeAll, it, vi } from "vitest";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { blankListing, blankPlan, type Plan } from "../garage/model";
import { importMail } from "../shopping/email";
import { versionCandidate, versionsPending } from "../shopping/versions";
import { addContact, beginShopping, capture, checkVersions, draftFor, getThread, logOutgoing, pending } from "../shopping/workflow";
import * as review from "../shopping/review";
import { vinWarning } from "../garage/vehicleReference";
import * as mail from "./mail_formats";

const { ANSWERS, OUT, MAILS, API = "http://127.0.0.1:8000" } = process.env as Record<string, string>;
// The quotes carry end dates in January 2027. On a later day the app gets December 31, 2026 as its date, and
// scripts/backend.py does the same for the backend.
const DAY = "2026-12-31", late = MAILS ? 0 : Math.max(0, Math.floor((Date.now() - Date.parse(DAY)) / 864e5)) * 864e5;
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
  if (!MAILS && today && today !== DAY) throw new Error(`The backend takes ${today} for today, and the quotes end in January 2027. Start it with scripts/backend.py.`);
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => real(String(url).replace(/^\/api/, API), init && { ...init, signal: undefined }));
});

// Real people group the lines as they like, and the buyer types what the mail prints. So lines are joined when their sum
// stands in the mail and the parts do not. The starting point is the worksheet, line by line.
type Charge = { kind: string; name: string; amount: string };
type Figures = { charges: Charge[] };
function asPrinted(lines: Figures, text: string): Figures {
  const printed = new Set([0, ...[...text.matchAll(/\d[\d,]*(?:\.\d\d?)?/g)].map(([n]) => Math.round(Number(n.replaceAll(",", "")) * 100))]);
  const cents = (group: Charge[]) => Math.round(group.reduce((sum, charge) => sum + Number(charge.amount), 0) * 100);
  let best: Charge[][] | undefined;
  const split = ([next, ...rest]: Charge[], groups: Charge[][]): void => {
    if (!next) { if (groups.length > (best?.length ?? 0) && groups.every((group) => printed.has(cents(group)))) best = groups; return; }
    groups.forEach((_, i) => split(rest, groups.map((group, j) => i === j ? [...group, next] : group)));
    split(rest, [...groups, [next]]);
  };
  split(lines.charges, []);
  return best ? { ...lines, charges: best.map((group) => ({ ...group[0], name: group.map(({ name }) => name).join(" and "), amount: (cents(group) / 100).toFixed(2) })) } : lines;
}

type Answer = { id: string; stock: string; zip: string; car: string; letter: string; top: string; inline: string; typed: object };
type Question = { code: string; ask: string; text?: string };
// Only a copy with buyer-decides.diff has this function.
const questions = (review as { wordQuestions?: (...args: unknown[]) => Question[] }).wordQuestions;

function start(a: Answer, owner = mail.owner, dealer = mail.dealer): Plan {
  const listing = blankListing();
  const item = { ...listing, dealer: "West Mazda", vehicle: a.car, offer: { ...listing.offer, reference: a.stock } };
  let plan = { ...blankPlan(), name: "Purchase", listings: [item] } as Plan;
  plan = addContact(beginShopping(plan, { mode: "manual", address: owner, zip: a.zip }), item.offer.id, dealer);
  return logOutgoing(plan, item.offer.id, { ...draftFor(plan, item.offer.id), body: a.letter, id: crypto.randomUUID(), status: "recorded",
    at: "2026-12-29T17:12:00.000Z", messageId: "<sent1@shopping.example>" });
}

async function follow(first: Plan, raw: ArrayBuffer, typed: object, owner = mail.owner) {
  const clicks: string[] = [];
  let imported;
  try { imported = await importMail(raw, owner); } catch (error) { return { end: "not readable · " + (error as Error).message, clicks }; }
  let plan = capture(first, [imported]).plan;
  const id = plan.shopping!.threads[0].listingId;
  let thread = getThread(plan, id), got = pending(thread);
  if (!got) return { end: "held separately · " + plan.shopping!.held.map((h) => h.reason).join(), clicks };
  if (versionsPending(got)) {
    if (!versionCandidate(got)) return { end: "hold · Check both versions", clicks };
    plan = checkVersions(plan, id, got.id); clicks.push("Check complete text"); thread = getThread(plan, id); got = pending(thread)!;
  }
  if (got.attachments) return { end: "hold · attachments", clicks };
  const wait = new AbortController().signal;
  let reading = await review.inspectCurrent(plan, thread, got, wait, false), said = review.decide(plan, thread, reading);
  if (said.top) { clicks.push("Check only the top reply"); reading = await review.inspectCurrent(plan, thread, got, wait, true); said = review.decide(plan, thread, reading); }
  const asked: Question[] = [];
  let after = "no place to type";
  if (said.kind === "review") after = "not needed";
  else if (review.correctable(plan, thread, reading)) try {
    const figures = { ...reading.quote, ...(MAILS ? asPrinted(typed as Figures, reading.quote.source ?? "") : typed) } as never;
    let answered: string[] = [], next = await (review.checkEdits as (...args: unknown[]) => ReturnType<typeof review.checkEdits>)(plan, thread, reading, figures, answered);
    for (let round = 0; questions && round < 6; round++) {
      const open = questions(plan, thread, next);
      if (!open.length) break;
      asked.push(...open); answered = [...answered, ...open.map((q) => q.code)];
      next = await (review.checkEdits as (...args: unknown[]) => ReturnType<typeof review.checkEdits>)(plan, thread, reading, figures, answered);
    }
    const then = review.decide(plan, thread, next);
    after = then.kind + " · " + then.title + " · " + then.reason;
  } catch (error) { after = "refused · " + (error as Error).message; }
  return { end: said.kind + " · " + said.title, reason: said.reason, total: reading.quote.claimed_otd, price: reading.quote.selling_price, after, asked, clicks };
}

// make_deals.py drew the VINs at random. On a real car position 10 names the model year and position 9 is a check digit,
// and a repair may look at them. So both are set here. The answers stay as they were written.
const realVin = (a: Answer): Answer => JSON.parse(JSON.stringify(a).replace(/\b[A-HJ-NPR-Z0-9]{17}\b/g, (vin) => {
  const year = "ABCDEFGHJKLMNPRSTVWXY123456789"[(Number(a.car.slice(0, 4)) - 1980) % 30];
  return [..."0123456789X"].map((digit) => vin.slice(0, 8) + digit + year + vin.slice(10)).find((each) => !vinWarning(each, a.car)) ?? vin;
}));

// Each deal has two made-up answers, and at least one of them names every line of the worksheet by itself.
const worksheet = (answers: Answer[], a: Answer) => answers.filter(({ id }) => id.slice(1) === a.id.slice(1)).map(({ typed }) => typed as Figures)
  .sort((p, q) => q.charges.length - p.charges.length)[0];

it("follows every answer in every mail format", async () => {
  const answers = (JSON.parse(readFileSync(ANSWERS, "utf8")) as Answer[]).map(realVin), out: object[] = [];
  const real = MAILS && JSON.parse(readFileSync(MAILS + "/letters.json", "utf8")) as { until: string; sent: Record<string, string> };
  for (const a of answers) {
    if (real) {
      if (!existsSync(`${MAILS}/${a.id}.eml`)) continue;
      const file = readFileSync(`${MAILS}/${a.id}.eml`), raw = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
      const head = file.toString("latin1").split(/\r?\n\r?\n/)[0].replace(/\r?\n[ \t]+/g, " ");
      const address = (field: string) => new RegExp(`^${field}:.*?([^\\s<>,:;"]+@[^\\s<>,;"]+)`, "im").exec(head)?.[1] ?? "";
      out.push({ id: a.id, form: "the saved mail", ...(await follow(start({ ...a, letter: real.sent[a.id] }, address("To"), address("From")), raw, { ...worksheet(answers, a), expires_on: real.until }, address("To"))) });
      continue;
    }
    const o = { reply: "<sent1@shopping.example>", subject: "Re: Written cash price · " + a.stock };
    const forms: Record<string, ArrayBuffer> = {};
    if (a.inline.trim()) {
      const above = a.top.trim() ? a.top.trim() + "\n\n" : "";
      forms["typed between the lines"] = mail.single(o, above + "On Tue, Dec 29, 2026 at 10:12 AM Driver <" + mail.owner + "> wrote:\n\n" + a.inline);
    } else {
      const lines = a.top.split("\n");
      forms["plain text, nothing quoted"] = mail.single(o, a.top);
      forms.Gmail = mail.gmailTyped(o, lines, a.letter); forms.Outlook = mail.outlookTyped(o, lines, a.letter); forms.iPhone = mail.iphoneTyped(o, lines, a.letter);
    }
    for (const [form, raw] of Object.entries(forms)) out.push({ id: a.id, form, ...(await follow(start(a), raw, a.typed)) });
  }
  writeFileSync(OUT, JSON.stringify(out, null, 1));
}, 900_000);
