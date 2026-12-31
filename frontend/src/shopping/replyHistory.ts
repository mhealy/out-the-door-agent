import { addressSchema, type IncomingMail, type Thread } from "./schema";
import { attributed, newestSection, sentDate } from "./versions";
import { submitted } from "./workflow";

// A mail client may add > and wrap lines. Preserve every word, number
// and punctuation mark. Never search for just a substring of a request.
const flat = (text: string) => text.trim().replace(/\s+/g, " ");

// A structured header block is useful only for finding a boundary. It
// cannot establish who sent a message or change the saved contact.
function recordedCopy(mail: IncomingMail, thread: Thread) {
  const sent = submitted(thread).filter((item) => (!mail.inReplyTo || !item.messageId ||
    mail.inReplyTo === item.messageId) && flat(item.body).length >= 24);
  if (!sent.length) return;
  const lines = mail.body.trimEnd().split("\n");
  const before = (n: number) => lines.slice(0, n).join("\n").trim();

  // Some clients use an unquoted copy after a fixed header block. Extra
  // lines, added conditions, unknown dates and forwarded subjects stay put.
  const marker = lines.lastIndexOf("-----Original Message-----");
  if (marker > 0) {
    const [from, when, to, subject, blank, ...rest] = lines.slice(marker + 1);
    const author = /^From: (?:[A-Za-z'-]{1,40} <([^<> ]+)>|([^<> ]+))$/.exec(from || "");
    const recipient = thread.recipient.toLowerCase();
    const expected = ["to: " + recipient, "to: " + thread.dealer.toLowerCase() + " <" + recipient + ">"];
    if (blank === "" && author && addressSchema.safeParse(author[1] || author[2]).success &&
      sentDate.test(when) && expected.includes(to.toLowerCase())) {
      const text = flat(rest.join("\n"));
      if (sent.some((item) => "Subject: " + item.subject === subject && flat(item.body) === text)) return before(marker);
    }
    return;
  }

  let cut = lines.length;
  while (cut && (!lines[cut - 1].trim() || lines[cut - 1].trimStart().startsWith(">"))) cut--;
  if (!cut || cut === lines.length) return;
  const tail = lines.slice(cut).map((s) => s.trim().slice(1).trim()).filter(Boolean);
  if (attributed(tail[0] || "")) tail.shift();
  const text = flat(tail.join(" "));
  if (!sent.some((item) => flat(item.body) === text)) return;
  if (attributed(lines[cut - 1].trim())) cut--;
  else if (cut > 1 && attributed(flat(lines[cut - 2] + " " + lines[cut - 1]))) cut -= 2;
  return before(cut);
}

export function topReply(mail: IncomingMail, thread?: Thread) {
  if (mail.htmlWarning || mail.alternative) return;
  const own = thread && recordedCopy(mail, thread);
  const text = own || newestSection(mail.body);
  if (text) return { text, own: !!own };
}
