import { expect, it } from "vitest";
import { blankListing, blankPlan, blankQuote } from "../garage/model";
import { restoreSelection } from "../garage/privacy";
import { backup, readBackup } from "../garage/library";
import { readEmail } from "../garage/mailReader";
import { importMail } from "./email";
import { addContact, beginShopping, capture, checkVersions, getThread, holdPrice, markAside, pending, reviewFiles, sendBlock } from "./workflow";
import { aiPreview, evidence, newestSection } from "./review";
import { fileSections, separatePrices } from "./fileSections";
import { readingQuery } from "./useReadings";
import { versionCandidate } from "./versions";
import type { FileBatch } from "./documents";

const owner = "buy@inbox.example";
const seller = "alder@dealer.example";
const original = "Only with dealer financing.\r\n\r\nOn Thu, Buyer wrote:\r\n> Please quote.";
const transcript = "Stock AJ543. ZIP 85004.\nOut the door $32,300.";
function message(value = transcript, body = original, type = "text/plain") {
  const lines = [
    "From: Dealer <" + seller + ">", "To: " + owner, "Subject: Stock AJ543",
    "Message-ID: <offer@dealer.example>", "MIME-Version: 1.0", 'Content-Type: multipart/mixed; boundary="files"', "",
    ...(body ? ["--files", "Content-Type: text/plain", "", body] : []),
    "--files", "Content-Type: " + type, 'Content-Disposition: attachment; filename="Private-Buyer-Name.txt"',
    "Content-Transfer-Encoding: base64", "", btoa(value), "--files--", "",
  ];
  return new TextEncoder().encode(lines.join("\r\n")).buffer;
}

const car = { ...blankListing(), vehicle: "2027 Alder Cove", dealer: "Porter Motors",
  offer: { id: "car", quote: null, reference: "AJ543", advertised_price: null } };
const base = addContact(beginShopping({ ...blankPlan(), name: "Car", listings: [car] },
  { mode: "manual", address: owner, zip: "85004" }), "car", seller);

async function fromHTML(html: string, plain?: string) {
  const header = ["From: " + seller, "To: " + owner, "Subject: Reply", "MIME-Version: 1.0"];
  const parts = plain ? ['Content-Type: multipart/alternative; boundary="parts"', "",
    "--parts", "Content-Type: text/plain", "", plain, "--parts", "Content-Type: text/html", "", html, "--parts--"]
    : ["Content-Type: text/html", "", html];
  return importMail(new TextEncoder().encode([...header, ...parts].join("\r\n")).buffer, owner);
}

it("keeps a presentation hold separate from the text through filing, duplicate checks and restore", async () => {
  const line = "Stock AJ543. Out the door $32,300.";
  const banner = '<img src="https://dealer.example/banner" alt="Add $500">';
  const ordinary = await fromHTML("<p>" + line + "</p>");
  const accepted = capture(base, [ordinary]).plan;
  expect(JSON.parse(backup(accepted)).version).toBe(10);
  for (const [markup, warning] of [
    ["<s>" + line + "</s>", "struck"],
    ["<del>" + line + "</del>", "struck"],
    ["<strike>" + line + "</strike>", "struck"],
    ['<span style="TEXT-DECORATION-LINE: line-through">' + line + "</span>", "struck"],
    ['<head><style>.old { text-decoration: line-through red }</style></head><p class="old">' + line + "</p>", "struck"],
    ['<i style="text-decoration:/**/line-through">' + line + "</i>", "struck"],
    [line + '<svg><text>Add $500</text></svg>', "image"],
    [line + '<v:imagedata src="cid:banner"/>', "image"],
    ['<div style="background-image:url(https://dealer.example/banner)">' + line + "</div>", "image"],
    ['<table><tr><td background="cid:banner">' + line + "</td></tr></table>", "image"],
    [line + '<img src="cid:banner" width="1" height="1" style="width:300px;height:auto">', "image"],
    ['<style>img { height: 240px; width: 400px }</style>' + line + '<img width="1" height="1" src="cid:ad">', "image"],
    [line + '<picture><source srcset="cid:banner"></picture>', "image"],
    ["<p>" + line + "</p>" + banner, "image"],
    [line + "<p>[image: price needs our dealer financing]</p>", "image"],
    ["<s>" + line + "</s>" + banner, "both"],
  ] as const) {
    const mail = await fromHTML(markup, line);
    expect(mail.htmlWarning, markup).toBe(warning);
    expect(mail.body).toBe(line);
    const received = capture(accepted, [mail]);
    expect(received.duplicates).toBe(0);
    const copy = backup(received.plan);
    expect(JSON.parse(copy).version).toBe(11);
    expect(copy).not.toMatch(/banner|Add \$500/);
    const restored = readBackup(copy);
    const thread = getThread(restored, "car");
    expect(pending(thread)?.htmlWarning).toBe(warning);
    expect(holdPrice(restored, "car")).toBe(true);
    expect(readingQuery(restored, thread, "2026-12-30").enabled).toBe(false);
    expect(sendBlock(restored, thread)).toMatch(/original email/);
    expect(() => checkVersions(restored, "car", mail.id)).toThrow();
  }
});

it("retains an omitted picture notice in plain mail, even when the HTML lacks it", async () => {
  const message = "Out the door $29,500.\n[image: Add $900 for cash]";
  const raw = ["From: " + seller, "To: " + owner, "Content-type: text/plain", "", message].join("\r\n");
  const single = await importMail(new TextEncoder().encode(raw).buffer, owner);
  const both = await fromHTML("<p>Out the door $29,500.</p>", message);
  for (const mail of [single, both]) {
    expect(mail.htmlWarning).toBe("image");
    expect(mail.body).toBe(message);
    const plan = capture(base, [mail]).plan;
    expect(readingQuery(plan, getThread(plan, "car"), "2026-12-30").enabled).toBe(false);
  }
});

it("keeps a warning on an unmatched reply even when there are no matched messages", async () => {
  const mail = await fromHTML("<p><s>Stock AJ543. Out the door $32,300</s></p>");
  const flagged = capture(base, [{ ...mail, sender: "new@dealer.example" }]).plan;
  const saved = backup(flagged);
  expect(JSON.parse(saved).version).toBe(11);
  const copy = readBackup(saved);
  expect(copy.shopping?.held[0]?.message.htmlWarning).toBe("struck");
  expect(holdPrice(copy, "car")).toBe(true);
  const changed = JSON.parse(backup(capture(base, [mail]).plan));
  changed.plan.shopping.threads[0].messages[0].decision = "applied";
  expect(() => readBackup(JSON.stringify(changed))).toThrow();
});

it("stores only a single automatic reply hint, including when the original sender is unknown", async () => {
  const email = (value: string) => importMail(new TextEncoder().encode([
    "From: " + seller, "To: " + owner, "Subject: Thank you", ...value.split("\n"), "",
    "Your message was received. We will get back to you soon.", "602-555-0143",
  ].join("\r\n")).buffer, owner);
  const automatic = await email("Auto-Submitted: Auto-Replied; detail=private");
  expect(automatic.autoReply).toBe(true);
  expect(JSON.stringify(automatic)).not.toContain("private");
  for (const value of ["Auto-Submitted: no", "Auto-Submitted: auto-replied-tomorrow",
    "Auto-Submitted: auto-generated", "Auto-Submitted: auto-replied\nAuto-Submitted: no"]) {
    expect((await email(value)).autoReply).toBeUndefined();
  }
  const human = await email("Auto-Submitted: no");
  const { plan, duplicates } = capture(base, [human, automatic]);
  expect(duplicates).toBe(0);
  expect(JSON.parse(backup(plan)).version).toBe(11);
  expect(getThread(readBackup(backup(plan)), "car").messages.some((m) => m.autoReply)).toBe(true);
  const held = capture(base, [{ ...automatic, sender: "other@shop.example" }]).plan;
  expect(JSON.parse(backup(held)).version).toBe(11);
  expect(readBackup(backup(held)).shopping?.held[0].message.autoReply).toBe(true);
});

it("a plain text mention cannot hide a term and a tiny blank tracking image cannot erase a price", async () => {
  const text = "Stock AJ543. Image shown at delivery. Dealer financing required.";
  const mail = await fromHTML(text + '<img src="https://dealer.example/track" width="1" height="1" alt="">');
  expect(mail.htmlWarning).toBeUndefined();
  expect(mail.body).toBe(text);
  expect(JSON.stringify(mail)).not.toContain("dealer.example/track");
});

it("uses a wrapped reply header only when the entire excluded block consists of quotes", () => {
  const current = "Stock AJ543. This quote requires financing.";
  const history = "On Fri, 20 Nov 2026 at 10:55, Alex\n<buyer@shop.example> wrote:\n> Ask for a cash quote.\n>\n> Please.";
  expect(newestSection(current + "\n" + history)).toBe(current);
  for (const tail of ["\nTax is extra.", "\nPay a deposit.", "\nCan you stop by?"]) {
    expect(newestSection(current + "\n" + history + tail)).toBeNull();
  }
  expect(newestSection("On this price, we need dealer financing.\nBuyer wrote:\n> can you quote")).toBeNull();
});

it("keeps a multipart offer on hold until the buyer checks the copy containing every line", async () => {
  const simple = "Stock AJ543.\nTotal $32,300";
  const fuller = simple + "\nDealer financing required.";
  for (const [body, alternative] of [[simple, fuller], [fuller, simple]]) {
    const mail = { ...await importMail(message(), owner), body, alternative };
    const { plan } = capture(base, [mail]);
    expect(sendBlock(plan, getThread(plan, "car"))).toMatch(/versions/);
    expect(() => reviewFiles(plan, "car", mail.id, transcript)).toThrow();
    expect(() => checkVersions(plan, "car", crypto.randomUUID())).toThrow();
    const checked = checkVersions(plan, "car", mail.id);
    expect(sendBlock(checked, getThread(checked, "car"))).toMatch(/attachment/);
    const done = reviewFiles(checked, "car", mail.id, transcript);
    const actual = pending(getThread(done, "car"))!;
    expect(actual.body).toEqual(body);
    expect(actual.alternative).toEqual(alternative);
    expect(evidence(actual)).toBe(mail.subject + "\n\n" + fuller + "\n\n" + transcript);
    expect(holdPrice(done, "car")).toBe(true);
    const replay = capture(base, [actual]).plan;
    expect(sendBlock(replay, getThread(replay, "car"))).toMatch(/versions/);
    expect(pending(getThread(readBackup(backup(done)), "car"))).toEqual(actual);
    expect(() => checkVersions(done, "car", mail.id)).toThrow();
  }
});

it("rejects a conflicting variant even if both versions refer to the same vehicle", async () => {
  const body = "Stock AJ543.\nCash OTD $32,300";
  const raw = await importMail(message(), owner);
  for (const alternative of [body.replace("32,300", "32,30"), body.replace("Cash", "Finance"),
    "Only a deposit.", "Stock AJ543.\nCash OTD $32,3000", "Stock AJ543.\nCash OTD $32,300 + tax",
    "Stock AJ543.\nNo restrictions.\nCash OTD $32,300"]) {
    const mail = { ...raw, body, alternative };
    const { plan } = capture(base, [mail]);
    expect(() => checkVersions(plan, "car", mail.id), alternative).toThrow();
    expect(sendBlock(plan, getThread(plan, "car"))).toMatch(/versions/);
  }
});

it("offers only a matching current section when both versions have fully quoted histories", async () => {
  const body = "Stock AJ543. OTD $32,300.";
  const raw = ["From: " + seller, "To: " + owner, "Subject: Reply", "MIME-Version: 1.0",
    "Content-Type: multipart/alternative; boundary=parts", "",
    "--parts", "Content-Type: text/plain", "", body, "On Thu, Driver wrote:", "> Prior price $31,000", "> Can you match?",
    "--parts", "Content-Type: text/html", "", "<div>" + body + "</div><p>On Thu, Driver wrote:</p>",
    "<blockquote><p>Prior price $31,000</p><div>Can you match that?</div></blockquote>", "--parts--"].join("\r\n");
  const mail = await importMail(new TextEncoder().encode(raw).buffer, owner);
  expect(mail.alternative).toContain("> Prior price $31,000\n> Can you match that?");
  const confirmed = checkVersions(capture(base, [mail]).plan, "car", mail.id);
  const reply = pending(getThread(confirmed, "car"))!;
  expect(evidence(reply)).toBe("Reply\n\n" + body);
  expect(reply.body).toContain("31,000");
  expect(reply.alternative).toContain("31,000");
  for (const alternative of [mail.alternative + "\nOnly with dealer financing.", "Different amount\nOn Thu, A wrote:\n> Prior price."]) {
    expect(() => checkVersions(capture(base, [{ ...mail, alternative }]).plan, "car", mail.id)).toThrow();
  }
});


it("prepares a preview with common contact details removed for a second reading and never falls back to raw mail on overflow", () => {
  const source = "Stock AJ543. ZIP 85004.\nSales tax $1,875.00\nCall 602 555 0110 or test@dealer.example. SSN: 000-00-0000";
  expect(aiPreview(source)).toEqual({
    count: 3,
    text: "Stock AJ543. ZIP 85004.\nSales tax $1,875.00\nCall [phone removed] or [email removed]. SSN: [SSN removed]",
  });
  expect(aiPreview(transcript)).toEqual({ count: 0, text: transcript });
  expect(aiPreview("a@b.co ".repeat(2400))).toBeNull();
});


it("retains only the text and a fingerprint in the purchase, with safe temporary names in a separate batch", async () => {
  const files: FileBatch = new Map();
  const mail = await importMail(message(), owner, files);
  expect(mail.attachments).toBe(1);
  expect(mail.fileKey).toBeTruthy();
  const staged = files.get(mail.fileKey!);
  expect(staged).toHaveLength(1);
  expect(staged?.[0].file?.name).toBe("attachment-1.txt");
  expect(staged?.[0].file?.size).toBe(transcript.length);
  const { plan } = capture(base, [mail]);
  const saved = backup(plan);
  expect(saved).not.toContain("Private-Buyer-Name");
  expect(saved).not.toContain(btoa(transcript));
  expect(saved).not.toContain("32,300");
  expect(holdPrice(plan, "car")).toBe(true);
  expect(sendBlock(plan, getThread(plan, "car"))).toMatch(/attachment/i);
  const html = await importMail(message("hidden", original, "text/html"), owner, files);
  expect(html.attachments).toBe(1);
  const unavailable = files.get(html.fileKey!)!;
  expect(unavailable[0]).toMatchObject({ kind: "HTML", label: "Private-Buyer-Name.txt" });
  expect(unavailable[0].file).toBeUndefined();
  expect(JSON.stringify(unavailable)).not.toContain("hidden");
});

it("never loses a changed document behind repeated words, nor processes a duplicate twice", async () => {
  const first = await importMail(message(), owner);
  const repeat = await importMail(message(), owner);
  const changed = await importMail(message("Stock AJ543. New price."), owner);
  const batch = capture(base, [first, repeat, changed]);
  expect(batch).toMatchObject({ added: 1, duplicates: 1, held: 1 });
  expect(batch.plan.shopping?.held[0].reason).toBe("conflict");
  expect(capture(base, [first, { ...changed, messageId: "<update@dealer.example>" }]).added).toBe(2);
});

it("restores exactly the matching file after import without creating a second reply", async () => {
  const saved = readBackup(backup(capture(base, [await importMail(message(), owner)]).plan));
  const files: FileBatch = new Map();
  const again = await importMail(message(), owner, files);
  const prior = pending(getThread(saved, "car"))!;
  expect(again.id).not.toBe(prior.id);
  const batch = capture(saved, [again]);
  expect(batch).toMatchObject({ added: 0, duplicates: 1, held: 0 });
  const restored = files.get(prior.fileKey!)!;
  expect(restored).toHaveLength(1);
  expect(restored[0].file?.size).toBe(transcript.length);
  const other = await importMail(message("Changed."), owner, files);
  expect(files.get(other.fileKey!)).not.toBe(restored);
  expect(files.get(prior.fileKey!)).toBe(restored);
  expect(() => reviewFiles(saved, "car", prior.id, "Price\u200b$39,000")).toThrow(/hidden characters/i);
});


it("checks a manually selected transcript with the covering terms without editing the original email", async () => {
  const mail = await importMail(message(), owner);
  const { plan } = capture(base, [mail]);
  const attached = reviewFiles(plan, "car", mail.id, transcript);
  const latest = pending(getThread(attached, "car"))!;
  expect(latest.body).toEqual(mail.body);
  expect(latest.fileReview?.text).toEqual(transcript);
  expect(evidence(latest)).toBe(mail.subject + "\n\n" + mail.body + "\n\n" + transcript);
  expect(evidence(latest, true)).toBe("Stock AJ543\n\nOnly with dealer financing.\n\n" + transcript);
  expect(latest.decision).toBe("pending");
  expect(holdPrice(attached, "car")).toBe(true);
  expect(getThread(attached, "car").outgoing).toHaveLength(0);
  expect(pending(getThread(readBackup(backup(attached)), "car"))).toEqual(latest);
  expect(capture(attached, [await importMail(message(), owner)]).duplicates).toBe(1);
  expect(pending(getThread(capture(base, [latest]).plan, "car"))?.fileReview).toBeUndefined();
  const logo = reviewFiles(plan, "car", mail.id, "");
  expect(evidence(pending(getThread(logo, "car"))!)).toBe(mail.subject + "\n\n" + mail.body);
  expect(getThread(reviewFiles(plan, "car", mail.id, "Stop emailing us."), "car").closed).toBe(true);
});

it("keeps a quote, an empty logo and eligibility terms separate over a backup and recheck", async () => {
  const mail = { ...await importMail(message(), owner), attachments: 3 };
  const { plan } = capture(base, [mail]);
  const terms = "Must finance with us.\nZIP 85004. Ends Dec 31, 2027.";
  for (const incomplete of [transcript, [transcript, ""], [transcript, "", null], [transcript, "   ", terms],
    [transcript, "", '{"format":"out-the-door"}'], [transcript, "", "\u200bhidden"]]) {
    expect(() => reviewFiles(plan, "car", mail.id, incomplete)).toThrow();
  }
  const done = reviewFiles(plan, "car", mail.id, [" \n" + transcript, "", terms]);
  const restored = readBackup(backup(done));
  const thread = getThread(restored, "car");
  const checked = pending(thread)!;
  expect(checked.fileReview?.text).toBe(transcript + "\n\n" + terms);
  expect(fileSections(checked)).toEqual([transcript, "", terms]);
  expect(separatePrices(checked)).toBe(false);
  expect(evidence(checked, true)).toBe("Stock AJ543\n\nOnly with dealer financing.\n\n" + transcript + "\n\n" + terms);
  expect(readingQuery(restored, thread, "2026-12-30").enabled).toBe(true);
  expect(holdPrice(restored, "car")).toBe(true);
  checked.fileReview!.lengths = [1, 0, terms.length];
  expect(() => readBackup(backup(restored))).toThrow();
});

it("stores multiple worksheets as separate evidence without using a merged price, draft or reading", async () => {
  const mail = { ...await importMail(message(transcript, "Here they are"), owner), attachments: 2 };
  const { plan } = capture(base, [mail]);
  for (const other of ["Cash offer $30,000", "Down 1200.00", "OTD 33,000", "Title $89", "Selling price 28000"]) {
    const done = readBackup(backup(reviewFiles(plan, "car", mail.id, [other, transcript])));
    const thread = getThread(done, "car");
    const checked = pending(thread)!;
    expect(fileSections(checked)).toEqual([other, transcript]);
    expect(separatePrices(checked)).toBe(true);
    expect(holdPrice(done, "car")).toBe(true);
    expect(sendBlock(done, thread)).toMatch(/separate|multiple/i);
    expect(readingQuery(done, thread, "2026-12-30").enabled).toBe(false);
    expect(() => evidence(checked)).toThrow();
    checked.decision = "applied";
    expect(() => readBackup(backup(done))).toThrow();
  }
});

it("keeps the same stop request and cumulative limit when checking separate files", async () => {
  const mail = { ...await importMail(message(transcript, ""), owner), attachments: 2 };
  const { plan } = capture(base, [mail]);
  expect(() => reviewFiles(plan, "car", mail.id, ["", ""])).toThrow();
  expect(() => reviewFiles(plan, "car", mail.id, [transcript, "a".repeat(19_999)])).toThrow();
  const stopped = reviewFiles(plan, "car", mail.id, ["Please stop contacting us.", transcript]);
  expect(getThread(stopped, "car").optedOut).toBe(true);
});


it("rejects a restored purchase that claims to have applied an unreadable attachment", async () => {
  const mail = await importMail(message(transcript, ""), owner);
  const { plan } = capture(base, [mail]);
  pending(getThread(plan, "car"))!.decision = "applied";
  expect(() => readBackup(backup(plan))).toThrow();
});


it("never treats an attachment-only email as an empty price or silently loses the bottom of a quote", async () => {
  const raw = message(transcript, "");
  await expect(readEmail(raw)).rejects.toThrow(/no readable/i);
  const mail = await importMail(raw, owner);
  const batch = capture(base, [mail]);
  expect(batch.added).toBe(1);
  expect(() => reviewFiles(batch.plan, "car", mail.id, "")).toThrow();
  const attached = reviewFiles(batch.plan, "car", mail.id, transcript);
  expect(evidence(pending(getThread(attached, "car"))!)).toBe("Stock AJ543\n\n" + transcript);
  const next = capture(batch.plan, [{ ...mail, messageId: undefined, id: crypto.randomUUID(), body: "Sold" }]);
  expect(() => reviewFiles(next.plan, "car", mail.id, transcript)).toThrow();
  for (const input of ["x".repeat(20_000), "hello\u202e", '{"format":"out-the-door"}']) {
    expect(() => reviewFiles(batch.plan, "car", mail.id, input)).toThrow();
  }
});

it.each([10, 11])("keeps the approved numbers but reopens a v%i attachment review once", async (version) => {
  const mail = await importMail(message(transcript, "See attached."), owner);
  const { plan } = capture(base, [mail]);
  const older = JSON.parse(backup(plan));
  older.version = version;
  const thread = older.plan.shopping.threads[0];
  const saved = thread.messages[0];
  saved.fileReview = { text: transcript, at: mail.receivedAt };
  saved.decision = "applied";
  thread.draft = { source: saved.id, subject: "Check", body: "Old arithmetic." };
  older.plan.listings[0].offer.quote = { ...blankQuote(), reviewed: true, source: transcript, claimed_otd: "32300" };
  const restored = readBackup(JSON.stringify(older));
  const current = getThread(restored, "car");
  expect(holdPrice(restored, "car")).toBe(true);
  expect(current.draft).toBeUndefined();
  expect(current.previousDraft?.body).toBe("Old arithmetic.");
  expect(pending(current)?.fileReview?.text).toBe(transcript);
  expect(readingQuery(restored, current, "2026-12-30").enabled).toBe(false);
  expect(sendBlock(restored, current)).toMatch(/attachment/i);
  expect(() => markAside(restored, "car", saved.id)).toThrow();
  const omitted = restoreSelection(restored, { excluded: [], text: new Map(), omitBudget: false, omitMail: true });
  expect(omitted.listings[0].needsNewQuote).toBe(true);
  const next = readBackup(backup(restored));
  expect(holdPrice(next, "car")).toBe(true);
  expect(pending(getThread(next, "car"))?.id).toEqual(saved.id);
  const checked = reviewFiles(next, "car", mail.id, transcript);
  const checkedThread = getThread(checked, "car");
  expect(readingQuery(checked, checkedThread, "2026-12-30").enabled).toBe(true);
  expect(holdPrice(checked, "car")).toBe(true);
  expect(() => markAside(checked, "car", saved.id)).toThrow();
  const approved = JSON.parse(backup(checked));
  expect(approved.version).toBe(12);
  approved.plan.shopping.threads[0].messages[0].decision = "applied";
  // The decision flag alone still points at an older transcript. A real
  // reapproval saves the reviewed cover, subject and file together.
  expect(holdPrice(readBackup(JSON.stringify(approved)), "car")).toBe(true);
  const source = evidence(pending(checkedThread)!);
  expect(source).toBe("Stock AJ543\n\nSee attached.\n\n" + transcript);
  approved.plan.listings[0].offer.quote.source = source;
  expect(holdPrice(readBackup(JSON.stringify(approved)), "car")).toBe(false);
});

it("rechecks every file in a historical shared transcript without discarding the buyer's text", async () => {
  const incoming = await importMail(message(transcript, "Offer"), owner);
  const old = JSON.parse(backup(capture(base, [incoming]).plan));
  const mail = old.plan.shopping.threads[0].messages[0];
  mail.attachments = 2;
  mail.fileReview = { text: transcript, at: mail.receivedAt };
  const plan = readBackup(JSON.stringify(old));
  const thread = getThread(plan, "car");
  expect(pending(thread)?.fileReview?.text).toBe(transcript);
  expect(readingQuery(plan, thread, "2026-12-30").enabled).toBe(false);
  expect(() => reviewFiles(plan, "car", mail.id, transcript)).toThrow();
  const next = reviewFiles(plan, "car", mail.id, [transcript, ""]);
  expect(readingQuery(next, getThread(next, "car"), "2026-12-30").enabled).toBe(true);
});

it("a second apparent price stays separate even when the addendum omits currency marks", async () => {
  const incoming = { ...await importMail(message(transcript, "Offer"), owner), attachments: 2 };
  const { plan } = capture(base, [incoming]);
  for (const other of ["DEALER ADDENDUM\nInstalled on this vehicle\nTheft package   900",
    "Window tint 395", "Wheel locks 99", "895.00", "Option fee: 10", "900 protection package",
    "Accessories – 1495", "Trade credit 500", "Plus tax 1800", "Ceramic coat 949", "GPS 99",
    "Anti-theft: 899.00", "Added window film 385. Installed by dealer", "Wheel and Tire 72/mo",
    "2027 Protection Package", "Dealer fuel 65 each", "Total 2027"]) {
    const next = readBackup(backup(reviewFiles(plan, "car", incoming.id, [transcript, other])));
    const thread = getThread(next, "car");
    expect(separatePrices(pending(thread)!), other).toBe(true);
    expect(readingQuery(next, thread, "2026-12-30").enabled).toBe(false);
    expect(sendBlock(next, thread)).toMatch(/separate|multiple/i);
    expect(() => evidence(pending(thread)!)).toThrow();
  }
});

it("does not mistake labeled weights for a second offer or remove the terms surrounding them", async () => {
  const incoming = { ...await importMail(message(transcript, "Offer"), owner), attachments: 2 };
  const { plan } = capture(base, [incoming]);
  for (const other of ["2027 Mazda CX-5\nTowing capacity 2,000 lb\nHeated front seats", "Towing capacity 2,000 lbs. Requires dealer financing.",
    "No options required. Expires December 31, 2027.", "APR 3.99% for 72 months", "Page 2 of 2. ZIP 85004",
    "Vehicle: 2027 Mazda CX-5\nStock QT-17\nTowing capacity 2000 lb", "Sales department closes at 6:30 PM.",
    "Stock QT-17\nCredit approval required", "Tax based on ZIP 85004\n2027 Mazda CX-5"]) {
    const next = reviewFiles(plan, "car", incoming.id, [transcript, other]);
    const current = pending(getThread(next, "car"))!;
    expect(separatePrices(current), other).toBe(false);
    expect(evidence(current)).toContain(other);
  }
  for (const other of ["Towing capacity 2,000 lb\nTow package 900", "Towing $2,000 lb", "Price 2,000 lbs"]) {
    const next = reviewFiles(plan, "car", incoming.id, [transcript, other]);
    expect(separatePrices(pending(getThread(next, "car"))!)).toBe(true);
  }
});

it("does not let setting a later reply aside reinstate a price from the earlier reader", async () => {
  const incoming = await importMail(message(transcript, "Offer"), owner);
  const current = reviewFiles(capture(base, [incoming]).plan, "car", incoming.id, transcript);
  const old = JSON.parse(backup(current));
  const messages = old.plan.shopping.threads[0].messages;
  const first = messages[0];
  first.decision = "applied";
  delete first.fileReview.checkedPages;
  const id = crypto.randomUUID();
  messages.unshift({ ...first, id, attachments: 0, fileReview: undefined, body: "Thanks.", decision: "pending" });
  const reopened = markAside(readBackup(JSON.stringify(old)), "car", id);
  const thread = getThread(reopened, "car");
  const mail = pending(thread)!;
  expect(mail.id).toBe(first.id);
  expect(holdPrice(reopened, "car")).toBe(true);
  expect(() => markAside(reopened, "car", first.id)).toThrow();
  expect(() => evidence(mail)).toThrow(/attachment/i);
});

it("requires separate reviews when a saved record claims the current multi-file check", async () => {
  const incoming = { ...await importMail(message(transcript, "Offer"), owner), attachments: 2 };
  const plan = reviewFiles(capture(base, [incoming]).plan, "car", incoming.id, [transcript, "Theft package 900"]);
  const edited = JSON.parse(backup(plan));
  const mail = edited.plan.shopping.threads[0].messages[0];
  delete mail.fileReview.lengths;
  mail.decision = "applied";
  expect(() => readBackup(JSON.stringify(edited))).toThrow();
});

it("requires the absent worksheet mentioned by a saved email, including older approvals and either version", async () => {
  const line = "Stock AJ543. Cash out the door $32,300.";
  const only = await fromHTML("<p>" + line + "</p>");
  const hint = " See attached for the required fees.";
  const input = await fromHTML("<p>" + line + hint + "</p>");
  const both = await fromHTML("<p>" + line + "</p><p>" + hint + "</p>", line);
  for (const mail of [input, { ...only, subject: "See attached." }, both, { ...input, position: { validity: 12, uid: 123 } }]) {
    expect(mail.attachments).toBe(0);
    expect(mail.fileKey).toBeUndefined();
    let plan = capture(base, [mail]).plan;
    if (mail.alternative) plan = checkVersions(plan, "car", mail.id);
    let thread = getThread(plan, "car");
    expect(readingQuery(plan, thread, "2026-12-30").enabled).toBe(false);
    expect(sendBlock(plan, thread)).toMatch(/attachment/i);
    expect(() => reviewFiles(plan, "car", mail.id, "")).toThrow();
    expect(() => reviewFiles(plan, "car", mail.id, ["Terms", ""])).toThrow();
    expect(() => markAside(plan, "car", mail.id)).toThrow();
    const original = "Dealer financing is required.";
    const checked = readBackup(backup(reviewFiles(plan, "car", mail.id, original)));
    thread = getThread(checked, "car");
    expect(pending(thread)?.attachments).toBe(0);
    expect(pending(thread)?.fileReview?.text).toBe(original);
    expect(readingQuery(checked, thread, "2026-12-30").enabled).toBe(true);
    expect(evidence(pending(thread)!)).toContain(original);
    expect(evidence(pending(thread)!)).toContain(line);
  }
  const restored = JSON.parse(backup(capture(base, [input]).plan));
  restored.version = 10;
  restored.plan.shopping.threads[0].messages[0].decision = "applied";
  const previous = readBackup(JSON.stringify(restored));
  expect(holdPrice(previous, "car")).toBe(true);
  expect(sendBlock(previous, getThread(previous, "car"))).toMatch(/attachment/i);
  expect(JSON.parse(backup(previous)).version).toBe(12);
  expect(holdPrice(readBackup(backup(previous)), "car")).toBe(true);
  const corrected = capture(previous, [only]).plan;
  expect(readingQuery(corrected, getThread(corrected, "car"), "2026-12-30").enabled).toBe(true);
});

it("keeps a bare file reference distinct from a real file and an unrelated phrase", async () => {
  const plain = await fromHTML("<p>Stock AJ543. No strings attached. The hitch is attached to the vehicle.</p>");
  const plan = capture(base, [plain]).plan;
  expect(readingQuery(plan, getThread(plan, "car"), "2026-12-30").enabled).toBe(true);
  expect(() => reviewFiles(plan, "car", plain.id, "extra text")).toThrow();
  const actual = await importMail(message(transcript, "See attached for terms"), owner);
  expect(actual.attachments).toBe(1);
  expect(actual.fileKey).toBeTruthy();
  const received = capture(base, [actual]).plan;
  expect(readingQuery(received, getThread(received, "car"), "2026-12-30").enabled).toBe(false);
});

const fullText = "Stock AJ543. ZIP 85004.\nOut the door $32,300";
const heading = "<div>Stock AJ543. ZIP 85004.</div>";
const htmlQuote = heading + "<div>Out the door $32,300</div>";
const store = "https://west-alder.example/";
const email = "west@alder.example";
const site = (url: string) => '<div><a href="' + url + '">West Alder</a></div>';

it.each([
  ["bold", fullText.replace("Out the door $32,300", "*Out the door $32,300*"),
    heading + "<div><b>Out the door $32,300</b></div>"],
  ["link", fullText + "\n\nSam\nWest Alder <" + store + ">", htmlQuote + "<div>Sam</div>" + site(store)],
  ["email", fullText + "\nSam\n" + email + "<mailto:" + email + ">",
    htmlQuote + '<div>Sam</div><a href="mailto:' + email + '">' + email + "</a>"],
  ["bullets", "Stock AJ543. ZIP 85004.\n   - Doc fee $225\n   - Out the door $32,300",
    heading + "<ul><li>Doc fee $225</li><li>Out the door $32,300</li></ul>"],
])("requires review of both versions and keeps the entire plain text for a matched %s", async (_kind, text, html) => {
  const mail = await fromHTML(html, text);
  expect(versionCandidate(mail)).toEqual({ kind: "formatted", text });
  const { plan } = capture(base, [mail]);
  expect(JSON.parse(backup(plan)).version).toBe(13);
  expect(sendBlock(plan, getThread(plan, "car"))).toMatch(/versions/);
  const reread = readBackup(backup(plan));
  const checked = checkVersions(reread, "car", mail.id);
  const actual = pending(getThread(readBackup(backup(checked)), "car"))!;
  expect(actual.alternative).toBe(mail.alternative);
  expect(evidence(actual)).toBe("Reply\n\n" + text);
  expect(holdPrice(checked, "car")).toBe(true);
  const other = { ...actual, alternative: actual.alternative!.replace("32,300", "32,900") };
  expect(versionCandidate(other)).toBeUndefined();
  expect(() => readBackup(backup({ ...checked, shopping: { ...checked.shopping!,
    threads: [{ ...getThread(checked, "car"), messages: [other] }] } }))).toThrow();
  expect(capture(plan, [mail])).toMatchObject({ duplicates: 1, added: 0 });
});

it("holds unexplained formatting, new words, signs and link differences without saving link targets", async () => {
  const bold = fullText.replace("Out the door $32,300", "*Out the door $32,300*");
  const emphasized = heading + "<p><strong>Out the door $32,300</strong></p>";
  const list = "<ul><li>Doc fee $225</li><li>Sales tax $800</li></ul>";
  const bullets = fullText + "\n- Doc fee $225\n- Sales tax $800";
  const url = fullText + "\nWest Alder <" + store + ">";
  const history = "\nOn Thu, Buyer wrote:\n> Can I pay cash?";
  for (const [text, html] of [
    [bold, htmlQuote], [bold, emphasized.replace("32,300", "32,301")],
    [bold, emphasized + "<p>Plus fees.</p>"], [bold, emphasized + "<img src='cid:one'>"],
    [bold, emphasized.replace("Out the door", "<del>Out the door</del>")],
    [bold + history, emphasized + "<p>On Thu, Buyer wrote:</p><p>&gt; Can I pay cash?</p>"],
    [fullText + "\n- $500 trade assist", htmlQuote + "<ul><li>$500 trade assist</li></ul>"],
    [fullText + "\n- Doc fee $225", htmlQuote + "<ul><li>Doc fee $225</li></ul>"],
    [bullets, htmlQuote + "<div>Doc fee $225</div><div>Sales tax $800</div>"],
    [bullets.replace("- Sales", "Sales"), htmlQuote + list],
    [bullets + "\n- Trade assist $500", htmlQuote + list + "<ul><li>Trade assist $500</li></ul>"],
    [bullets.replace("$800", "-$800"), htmlQuote + list],
    [bullets.replace("- Sales", "Next option\n- Sales"),
      htmlQuote + list.replace("</li><li>", "</li></ul><p>Next option</p><ul><li>")],
    [bullets + "\nTitle and registration $175",
      htmlQuote + list.replace("</ul>", "<li>Title and registration $175</li></ul>")],
    [bullets + "\n- Out the door $32,300", htmlQuote + list + "<div>Out the door $32,300</div>"],
    [url, htmlQuote + "<div>West Alder</div>"],
    [url, htmlQuote + site("https://hidden.example/")],
    [url, htmlQuote + site(store + "?trade=required")],
    [url.replace(store, store + "plus-fees"), htmlQuote + site(store + "plus-fees")],
    [url.replace(store, store + "?fee=500"), htmlQuote + site(store + "?fee=500")],
    [fullText + "\n" + email + "<mailto:" + email + ">",
      htmlQuote + '<a href="mailto:other@hidden.example">' + email + "</a>"],
    ["View in browser " + store, htmlQuote],
  ]) {
    const mail = await fromHTML(html, text);
    expect(mail.alternative).toBeTruthy();
    expect(JSON.stringify(mail)).not.toContain("hidden.example");
    expect(versionCandidate(mail), text).toBeUndefined();
    const { plan } = capture(base, [mail]);
    expect(() => checkVersions(plan, "car", mail.id)).toThrow();
    expect(holdPrice(plan, "car")).toBe(true);
  }
});

it("keeps a formatting mismatch visible when another delivery has identical words", async () => {
  const text = fullText + "\nWest Alder <" + store + ">";
  const aligned = await fromHTML(htmlQuote + site(store), text);
  const mismatch = await fromHTML(htmlQuote + site(store + "fees-extra"), text);
  expect(mismatch.alternative).toEqual(aligned.alternative);
  const { plan, added } = capture(base, [aligned, mismatch]);
  expect(added).toBe(2);
  expect(() => checkVersions(plan, "car", mismatch.id)).toThrow();
});
