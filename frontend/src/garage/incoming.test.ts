import { expect, it } from "vitest";
import { draftEmail, inboxFiles, inboxPacket, mergeInbox, pastedReply } from "./incoming";

const encoder = new TextEncoder();
const quote = "Stock #A-2218\nOur cash total is $30,100.05.";
const second = "No trade required.";
const file = (text: string, name = "reply.eml") => {
  const bytes = encoder.encode(text);
  return { size: bytes.length, name, arrayBuffer: async () => bytes.buffer };
};
const packet = JSON.stringify({ format: "out-the-door-inbox", version: 1, messages: [quote, second] });

it("keeps one pasted text intact, disallows backups and directs JSON to assistant review", () => {
  const text = "Friday at noon?\nWe can do $29,500.\nOnly with financing.";
  expect(pastedReply(" " + text.replaceAll("\n", "\r\n"))).toMatchObject({ origin: "paste", text });
  expect(pastedReply("[Dealer] Back in stock!").text).toContain("Back in stock!");
  for (const invalid of [packet, "{ \"format\":\"out-the-door\"", "```json\n" + packet + "\n```", '["hello"]']) {
    expect(() => pastedReply(invalid)).toThrow(/JSON/);
  }
  for (const invalid of [" ", "x".repeat(20001), "a\u202E123"]) expect(() => pastedReply(invalid)).toThrow();
});

it("accepts only the narrow assistant handoff and imports one message at a time", async () => {
  const updates = inboxPacket(packet);
  expect(updates.map((m) => m.text)).toEqual([quote, second]);
  expect(updates[0].id).not.toBe(updates[1].id);
  expect(updates[0].origin).toBe("assistant");
  expect((await inboxFiles([file(packet, "replies.json")]))[0].text).toBe(quote);
  expect(inboxPacket("```json\n" + packet + "\n```")[0].text).toBe(quote);
  for (const patch of [
    { format: "out-the-door" }, { version: 2 }, { messages: [""] }, { messages: [] },
    { messages: [{ text: quote, reviewed: true, rank: 1 }] }, { messages: [quote, 3] },
    { messages: [quote, "x".repeat(20001)] }, { messages: Array(9).fill(quote) },
    { purchase: "mine" }, { reviewed: true }, { action: "send" },
    { messages: ["a\u0000b"] }, { messages: ["a\u202e100"] }, { messages: ["\ud800"] },
  ]) expect(() => inboxPacket(JSON.stringify({ ...JSON.parse(packet), ...patch }))).toThrow();
  expect(() => inboxPacket("")).toThrow();
  expect(() => inboxPacket("text\n" + packet)).toThrow();
});

it("stages a private email body and subject without routing headers, remote content or attachments", async () => {
  const raw = [
    "From: Alex <private@example.test>", "To: me@example.test", "Subject: =?UTF-8?Q?Offer_=C2=B7_A-2218?=",
    "Content-type: multipart/mixed; boundary=sep","", "--sep", "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: quoted-printable", "", "My price=3A $30,100.05", "--sep",
    "Content-Type: text/plain", "Content-Disposition: attachment; filename=other.txt", "", "Other price $900",
    "--sep", "Content-Type: message/rfc822", "", "From: someone@example.test", "", "Forwarded $10",
    "--sep--",
  ].join("\r\n");
  const [item] = await inboxFiles([file(raw)]);
  expect(item).toMatchObject({ origin: "email", attachments: 2, text: "Offer · A-2218\n\nMy price: $30,100.05" });
  expect(JSON.stringify({ ...item, id: "" })).not.toMatch(/@|900|Forwarded|other.txt|private/);
});

it("treats a message date as a local clue outside the checker text, never as proof of a newer quote", async () => {
  const stamp = "Sat, 26 Dec 2026 14:20:05 -0600";
  const [first, second] = await inboxFiles([
    file("Date: " + stamp + "\r\nContent-Type: text/plain\r\n\r\n" + quote),
    file("Date: Unclear\r\nContent-Type: text/plain\r\n\r\n" + quote + "\r\nNew price."),
  ]);
  expect(first.mailDate).toBe("2026-12-26T20:20:05.000Z");
  expect(first.text).toBe(quote);
  expect(second.mailDate).toBeUndefined();
});

it("converts HTML to inert text, separating rows and keeping older messages distinct", async () => {
  const html = '<html><head><title>unused</title><style>.x{}</style></head><body><p>Stock #A</p>' +
    '<table><tr><td>Doc fee</td><td>$225</td></tr></table><script>leak()</script>' +
    '<a href="https://example.test">Tax &amp; title</a><img src="https://example.test/image">' +
    '<blockquote>Old quote: $19,000</blockquote></body></html>';
  const [item] = await inboxFiles([file("Content-type: text/html; charset=utf-8\r\n\r\n" + html)]);
  expect(item.text).toMatch(/Stock #A\n+Doc fee\s+\$225\n+Tax & title\n+> Old quote/);
  expect(JSON.stringify(item)).not.toMatch(/unused|\.x|leak|example\.test|<img/);
  expect(item.html).toBe(true);
});

it("allows a choice when plain and HTML alternatives differ and never adds the two quotes together", async () => {
  const raw = ["Content-type: multipart/alternative; boundary=sep", "", "--sep", "Content-Type: text/plain", "", quote,
    "--sep", "Content-Type: text/html", "", "<p>Different price $30,700</p>", "--sep--"].join("\r\n");
  const [item] = await inboxFiles([file(raw)]);
  expect(item.text).toBe(quote);
  expect(item.alternative).toBe("Different price $30,700");
});

it("keeps separate sources with the same wording, holds limits atomically, and never truncates a footer", async () => {
  const first = inboxPacket(packet);
  const both = mergeInbox(first, await inboxFiles([file('Content-Type: text/plain\r\n\r\n' + quote.replace("\n", "\r\n"))]));
  expect(both.map(({ origin }) => origin)).toEqual(["assistant", "assistant", "email"]);
  expect(both[0].text).toEqual(both[2].text);
  expect(mergeInbox(both, first)).toEqual(both);
  expect(first).toHaveLength(2);
  const lots = Array.from({ length: 8 }, (_, i) => ({ ...first[0], id: "n" + i, text: String(i) }));
  expect(() => mergeInbox(first, lots)).toThrow(/8/);
  expect(first).toHaveLength(2);
  for (const bad of [file("Content-Type: text/plain\n\n" + "x".repeat(20001)), file("raw", "unsafe.zip"),
    file("Content-Type: text/plain\n\n"), file("x".repeat(2100000)), file("not an email")]) {
    await expect(inboxFiles([file(packet, "one.json"), bad])).rejects.toThrow();
  }
});

it("roundtrips a Unicode unsent mail draft as plain text with no recipient and no injected header", async () => {
  const body = "Hello!\nBcc: private@example.test\n\nI’m asking for $27,125.10.\n" + "Vehicle ✓ ".repeat(120);
  const eml = draftEmail(body);
  const header = eml.split("\r\n\r\n")[0];
  expect(header).toContain("X-Unsent: 1");
  expect(header).toContain("Content-Type: text/plain");
  expect(header).not.toMatch(/(?:^|\n)(?:From|To|Cc|Bcc|Reply-To|Sender):|private/i);
  expect(eml.split("\r\n").every((line) => line.length <= 78)).toBe(true);
  const { default: PostalMime } = await import("postal-mime");
  const result = await PostalMime.parse(eml);
  expect(result.text?.trim().replace(/\r\n/g, "\n")).toBe(body.trim());
  expect(result.attachments).toHaveLength(0);
});

it("keeps lost presentation separate from either version of a local message", async () => {
  const text = "Cash out the door $29,500";
  for (const [markup, warning, hold] of [
    ["<p>" + text + "</p>", undefined, false],
    [text + '<img width="1" height="1" alt="" src="cid:private">', undefined, false],
    [text + '<img src="cid:private">', "image", false],
    [text + '<img src="cid:private" alt="Add $900">', "image", true],
    [text + '<svg><text>Add $900</text></svg>', "image", true],
    [text + '<img width="350" src="cid:private">', "image", true],
    ["<s>" + text + "</s>", "struck", true],
    ['<style>.old{text-decoration:line-through}</style><span class="old">' + text + '</span><img src="cid:private">', "both", true],
  ] as const) {
    const raw = ["Content-type: multipart/alternative; boundary=parts", "", "--parts", "Content-Type: text/plain", "",
      text, "--parts", "Content-Type: text/html", "", markup, "--parts--"].join("\r\n");
    const [item] = await inboxFiles([file(raw)]);
    expect(item.htmlWarning, markup).toBe(warning);
    expect(!!item.referenceOnly, markup).toBe(hold);
    expect(item.text).toBe(text);
    expect(JSON.stringify(item)).not.toMatch(/\$900|private|cid:|<img|<svg/);
  }
});

it("keeps a cover note out of local review when a dealer attachment is skipped or missing", async () => {
  const body = "Content-Type: text/plain\r\n\r\n" + quote;
  const mixed = ["Content-type: multipart/mixed; boundary=sep", "", "--sep", body, "--sep",
    "Content-type: text/plain", "Content-Disposition: attachment; filename=dealer.txt", "", "Add $450", "--sep--"].join("\r\n");
  for (const raw of [mixed, "Subject: See attached.\r\n" + body, body + " See attached for details."]) {
    const [staged] = await inboxFiles([file(raw)]);
    expect(staged.referenceOnly).toBe(true);
    expect(staged.text).toContain(quote);
    expect(staged.text).not.toContain("$450");
  }
  const [clean] = await inboxFiles([file(body + " No strings attached.")]);
  expect(clean.referenceOnly).toBeFalsy();
});

it("keeps missing-file warnings visible when a cover is pasted, supplied by an assistant or staged again", () => {
  const body = quote + " See attached for mandatory charges.";
  const packet = inboxPacket(JSON.stringify({ format: "out-the-door-inbox", version: 1,
    messages: [body, quote + " The hitch is attached to the frame."] }));
  const pending = mergeInbox([], [pastedReply(body), ...packet]);
  for (const item of pending.slice(0, 2)) {
    expect(item).toMatchObject({ missingFile: true, referenceOnly: true, text: body });
    expect(mergeInbox([], [item])).toEqual([item]);
  }
  expect(pending[2].referenceOnly).toBeFalsy();
});
