import { Parser } from "htmlparser2";
import PostalMime from "postal-mime";

const block = new Set(["p", "br", "div", "section", "header", "footer", "li", "table", "tr", "hr", "blockquote",
  "h1", "h2", "h3", "h4", "h5", "h6", "pre"]);
const skip = new Set(["head", "script", "style", "template", "svg", "iframe", "noscript"]);

// Parse as tokens. No browsing context, markup insertion, resource loads,
// link targets or attachment previews. Preserve common quote boundaries.
function plain(html: string) {
  const parts: string[] = [];
  let hidden = 0, quoted = 0;
  let crossed = false, image = false;
  let marked = false;
  const newline = () => { parts.push("\n"); marked = false; };
  const parser = new Parser({
    onopentag(name, attrs) {
      if (skip.has(name)) hidden++;
      if (hidden) return;
      // Never insert markers or attribute values into a seller's evidence.
      // A blank tracking pixel does not carry a visible price.
      if (["s", "strike", "del"].includes(name) ||
        /\btext-decoration(?:-line)?\s*:[^;]*\bline-through\b/i.test(attrs.style ?? "")) crossed = true;
      if (name === "img" && (attrs.width !== "1" || attrs.height !== "1" ||
        attrs.alt?.trim() || attrs.title?.trim() || attrs["aria-label"]?.trim())) image = true;
      if (block.has(name)) newline();
      if (name === "blockquote") quoted++;
      if (name === "td" || name === "th") parts.push(" ");
    },
    ontext(text) {
      if (hidden) return;
      if (quoted && !marked && text.trim()) {
        parts.push("> ");
        marked = true;
      }
      parts.push(text.replace(/\s+/g, " "));
    },
    onclosetag(name) {
      if (skip.has(name)) hidden--;
      if (!hidden && name === "blockquote") quoted = Math.max(0, quoted - 1);
      if (!hidden && block.has(name)) newline();
    },
  }, { decodeEntities: true });
  parser.end(html);
  const text = parts.join("").split(/\n+/).map((s) => s.trim()).filter(Boolean).join("\n");
  // Some clients replace an inline picture with an explicit description.
  image ||= /\[image\s*:/i.test(text);
  const warning = crossed ? image ? "both" : "struck" : image ? "image" : undefined;
  return { text, warning };
}

export async function decodeMail(data: ArrayBuffer, attachmentsOnly = false) {
  const email = await PostalMime.parse(data, {
    forceRfc822Attachments: true, maxRfc822NestingDepth: 0, maxPartCount: 120,
    maxHeadersSize: 100_000, maxNestingDepth: 24,
  }).catch(() => { throw new Error("This email couldn’t be decoded. Paste the dealer’s message instead."); });
  if (email.headers.some(({ key, value }) => key === "x-unsent" && /^(?:1|true|yes)$/i.test(value.trim()))) {
    throw new Error("This is an unsent draft. Choose a reply from the dealer instead.");
  }
  const text = email.text?.trim().replace(/\r\n?/g, "\n");
  const rendered = email.html ? plain(email.html) : undefined;
  const html = rendered?.text;
  if (!email.headers.length || !(text || html || attachmentsOnly && email.attachments.length)) {
    throw new Error("No readable email body. If the quote is attached, open that file in Check a quote.");
  }
  return { email, text, html, htmlWarning: rendered?.warning };
}

export async function readEmail(data: ArrayBuffer) {
  const { email, text, html } = await decodeMail(data);
  const subject = email.subject ? email.subject.trim() + "\n\n" : "";
  const timestamp = email.date ? Date.parse(email.date) : NaN;
  return {
    // Keep the unverified Date header in this tab only, separate from
    // evidence and quote terms. It never controls which price wins.
    mailDate: Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined,
    text: subject + (text || html),
    alternative: text && html && text.replace(/\s+/g, " ") !== html.replace(/\s+/g, " ") ? subject + html : undefined,
    html: !!email.html, attachments: email.attachments.length,
  };
}
