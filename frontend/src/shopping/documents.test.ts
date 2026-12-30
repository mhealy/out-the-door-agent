import { expect, it } from "vitest";
import { blankListing, blankPlan } from "../garage/model";
import { backup, readBackup } from "../garage/library";
import { readEmail } from "../garage/mailReader";
import { importMail } from "./email";
import { addContact, beginShopping, capture, getThread, holdPrice, pending, reviewFiles, sendBlock } from "./workflow";
import { evidence } from "./review";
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

it("retains only the text and a fingerprint in the purchase, with safe temporary names in a separate batch", async () => {
  const files: FileBatch = new Map();
  const mail = await importMail(message(), owner, files);
  expect(mail.attachments).toBe(1);
  expect(mail.fileKey).toBeTruthy();
  const staged = files.get(mail.fileKey!);
  expect(staged).toHaveLength(1);
  expect(staged?.[0].file.name).toBe("attachment-1.txt");
  expect(staged?.[0].file.size).toBe(transcript.length);
  const { plan } = capture(base, [mail]);
  const saved = backup(plan);
  expect(saved).not.toContain("Private-Buyer-Name");
  expect(saved).not.toContain(btoa(transcript));
  expect(saved).not.toContain("32,300");
  expect(holdPrice(plan, "car")).toBe(true);
  expect(sendBlock(plan, getThread(plan, "car"))).toMatch(/attachment/i);
  const html = await importMail(message("hidden", original, "text/html"), owner, files);
  expect(html.attachments).toBe(1);
  expect(files.has(html.fileKey!)).toBe(false);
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
  expect(restored[0].file.size).toBe(transcript.length);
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
