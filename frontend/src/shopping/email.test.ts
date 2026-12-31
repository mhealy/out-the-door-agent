import { expect, it } from "vitest";
import PostalMime from "postal-mime";
import { emailDraft, importMail, pasteMail } from "./email";
import { readEmail } from "../garage/mailReader";

const owner = "driver@shop.example";
const dealer = "west@dealer.example";
function file(extra = "", body = "Cash quote for stock QT-17.") {
  return new TextEncoder().encode("From: West <" + dealer + ">\r\nTo: " + owner + "\r\nSubject: QT-17\r\n" +
    "Message-ID: <qt-17@dealer.example>\r\nDate: Mon, 5 Oct 2026 10:00:00 -0400\r\n" +
    extra + "\r\n" + body).buffer;
}

it("retains routing information only for an explicit purchase inbox", async () => {
  const raw = file("Reply-To: Elsewhere <another@dealer.example>\r\n");
  expect(await importMail(raw, owner)).toMatchObject({
    sender: dealer, replyTo: "another@dealer.example", subject: "QT-17", body: "Cash quote for stock QT-17.",
    messageId: "<qt-17@dealer.example>", date: "2026-10-05T14:00:00.000Z",
  });
  expect(JSON.stringify(await readEmail(raw))).not.toContain("@");
  expect((await importMail(file(), owner)).ambiguous).toBeUndefined();
  for (const extra of ["From: another@dealer.example", "Reply-To: one@x.example, two@x.example",
    "Message-ID: <extra@x.example>", "Subject: One more", "To: another@dealer.example"]) {
    expect((await importMail(file(extra + "\r\n"), owner)).ambiguous).toBe(true);
  }
  expect((await importMail(file(), "other@shop.example")).ambiguous).toBe(true);
});

it("keeps differing HTML as text and leaves attachments in the original mailbox", async () => {
  const raw = file('Content-Type: multipart/mixed; boundary=SEP\r\n',
    ['--SEP', 'Content-Type: multipart/alternative; boundary=ALT', '',
      '--ALT', 'Content-Type: text/plain', '', 'No extra fees.',
      '--ALT', 'Content-Type: text/html', '', '<p>Only with financing.</p><img src="https://tracker.example">',
      '--ALT--',
      '--SEP', 'Content-Type: text/plain', 'Content-Disposition: attachment; filename=fees.txt', '', 'Extra $42',
      '--SEP--'].join("\r\n"));
  const email = await importMail(raw, owner);
  expect(email.body).toBe("No extra fees.");
  expect(email.alternative).toContain("Only with financing.");
  expect(email.attachments).toBe(1);
  expect(JSON.stringify(email)).not.toMatch(/tracker|Extra \$42|fees.txt/);
});

it("reads a phone's quoted line markers and preserves joined emoji and differing terms", async () => {
  const reply = "QT-17 is $30,500 👩🏽\u200d🔧\n> \ufeff\n> \ufeffIs this available?";
  const expected = "QT-17 is $30,500 👩🏽\u200d🔧\n> \n> Is this available?";
  const raw = file("Content-Type: multipart/alternative; boundary=ALT\r\n",
    ["--ALT", "Content-Type: text/plain; charset=utf-8", "", reply,
      "--ALT", "Content-Type: text/html; charset=utf-8", "",
      "<p>Only with financing 👨\u200d👩\u200d👧</p>", "--ALT--"].join("\r\n"));
  expect(await importMail(raw, owner)).toMatchObject({
    sender: dealer, body: expected, alternative: "Only with financing 👨\u200d👩\u200d👧",
  });
  expect(pasteMail(dealer, reply).body).toBe(expected);
});

it("does not join amounts, references or words or remove direction controls to admit mail", async () => {
  for (const text of ["$30\ufeff500", "$30\u200d500", "QT-\u200b17", "fi\u200cnancing",
    "👨\u200d500", "1\u200d2", "👨\u200d🔧\u202e200", ">\u200fHello", ">\ufeff\u2066$50"]) {
    await expect(importMail(file("Content-Type: text/plain; charset=utf-8\r\n", text), owner)).rejects.toThrow();
    expect(() => pasteMail(dealer, text)).toThrow();
  }
  const odd = file("Reply-To: we\u200dst@dealer.example\r\n", "Price update 👨\u200d🔧");
  expect((await importMail(odd, owner)).ambiguous).toBe(true);
  expect(() => emailDraft(owner, dealer, { subject: "Hello", body: "👨\u200d🔧", source: null })).toThrow();
});

it("exports an editable unsent addressed message with no injected headers", async () => {
  const draft = { source: null, subject: "A written price · QT-17 — " + "Thank you ".repeat(11),
    body: "Hello,\nBcc: private@other.example\nOnly this dealer.\n$24,500." };
  const output = emailDraft(owner, dealer, draft);
  const parsed = await PostalMime.parse(output);
  expect(parsed.from?.address).toBe(owner);
  expect(parsed.to?.[0]?.address).toBe(dealer);
  expect(parsed.subject?.trim()).toBe(draft.subject.trim());
  expect(parsed.text?.trim().replaceAll("\r\n", "\n")).toBe(draft.body);
  expect(parsed.bcc).toBeUndefined();
  expect(output).toContain("X-Unsent: 1");
  await expect(importMail(new TextEncoder().encode(output).buffer, owner)).rejects.toThrow(/unsent/);
  expect(() => emailDraft(owner, dealer + "\nCc: other@dealer.example", draft)).toThrow();
  expect(() => emailDraft(owner, dealer, { ...draft, subject: "Price\nCc: other@dealer.example" })).toThrow();
});

it("rejects unreadable, excessively large and non-mail payloads", async () => {
  await expect(importMail(new ArrayBuffer(8_000_001), owner)).rejects.toThrow(/8 MB/);
  await expect(importMail(file("", "Pay \u202e200"), owner)).rejects.toThrow();
  expect(() => pasteMail(dealer, '{"format":"out-the-door"}')).toThrow();
  expect(pasteMail(dealer, "Test response")).toMatchObject({ byHand: true, body: "Test response", sender: dealer });
});
