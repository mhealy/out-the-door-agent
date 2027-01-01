import { Parser } from "htmlparser2";
import PostalMime from "postal-mime";
import { missingFile as referencesMissingFile } from "../shopping/fileHint";
import type { Incoming } from "./incoming";

const block = new Set(["p", "br", "div", "section", "header", "footer", "li", "table", "tr", "hr", "blockquote",
  "h1", "h2", "h3", "h4", "h5", "h6", "pre"]);
const skip = new Set(["head", "script", "style", "template", "svg", "iframe", "noscript"]);

// Parse as tokens. No browsing context, markup insertion, resource loads,
// link targets or attachment previews. Preserve common quote boundaries.
function plain(html: string, other = ""): { text: string; warning: Incoming["htmlWarning"]; referenceOnly: boolean } {
  const parts: string[] = [];
  let hidden = 0, quoted = 0;
  let stylesheet = false, crossed = false, unlabelled = false;
  let pixel = false, resizes = false;
  const description = /\[image\s*:/i;
  let image = description.test(other);
  function inspectStyle(css: string) {
    // A text-only reader cannot establish which selectors applied. Look for
    // cues, without evaluating stylesheets or resolving any references.
    crossed ||= /\bline-through\b/i.test(css);
    resizes ||= stylesheet && /\bimg\b[^{}]{0,256}\{[^{}]{0,2048}\b(?:width|height|transform)\s*:/i.test(css);
    image ||= /\b(?:background(?:-image)?|content)\s*:[^;{}]{0,256}\b(?:url|image-set)\s*\(/i.test(css);
  }
  let marked = false;
  const newline = () => { parts.push("\n"); marked = false; };
  const parser = new Parser({
    onopentag(name, attrs) {
      if (name === "style") stylesheet = true;
      if (!hidden && name === "svg") image = true;
      if (skip.has(name)) hidden++;
      if (hidden) return;
      // Never insert markers or attribute values into a seller's evidence.
      crossed ||= ["s", "strike", "del"].includes(name);
      if (attrs.style) inspectStyle(attrs.style);
      image ||= name === "picture" || name === "v:imagedata" || !!attrs.background;
      if (name === "img") {
        // Exempt only a blank, unstyled pixel. A label or an override
        // can carry a condition even if both dimensions say 1.
        if (attrs.alt?.trim() || attrs.title?.trim() || attrs["aria-label"]?.trim() ||
          attrs.style || attrs.class || attrs.id || attrs.srcset) image = true;
        else if (!attrs.width && !attrs.height) unlabelled = true;
        else if (attrs.width === "1" && attrs.height === "1") pixel = true;
        else image = true;
      }
      if (block.has(name)) newline();
      if (name === "blockquote") quoted++;
      if (name === "td" || name === "th") parts.push(" ");
    },
    ontext(text) {
      if (stylesheet) inspectStyle(text);
      if (hidden) return;
      if (quoted && !marked && text.trim()) {
        parts.push("> ");
        marked = true;
      }
      parts.push(text.replace(/\s+/g, " "));
    },
    onclosetag(name) {
      if (name === "style") stylesheet = false;
      if (skip.has(name)) hidden--;
      if (!hidden && name === "blockquote") quoted = Math.max(0, quoted - 1);
      if (!hidden && block.has(name)) newline();
    },
  }, { decodeEntities: true });
  parser.end(html);
  const text = parts.join("").split(/\n+/).map((s) => s.trim()).filter(Boolean).join("\n");
  // Some clients replace an inline picture with an explicit description.
  image ||= pixel && resizes || description.test(text);
  const picture = image || unlabelled;
  const warning = crossed ? picture ? "both" : "struck" : picture ? "image" : undefined;
  return { text, warning, referenceOnly: crossed || image };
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
  const { text: rendered, warning: htmlWarning, referenceOnly } = plain(email.html ?? "", text);
  const html = email.html ? rendered : undefined;
  if (!email.headers.length || !(text || html || attachmentsOnly && email.attachments.length)) {
    throw new Error("No readable email body. If the quote is attached, open that file in Check a quote.");
  }
  return { email, text, html, htmlWarning, referenceOnly };
}

export async function readEmail(data: ArrayBuffer) {
  const { email, text, html, htmlWarning, referenceOnly } = await decodeMail(data);
  const subject = email.subject ? email.subject.trim() + "\n\n" : "";
  const timestamp = email.date ? Date.parse(email.date) : NaN;
  const attachments = email.attachments.length;
  const missingFile = referencesMissingFile({ attachments, subject, body: text ?? "", alternative: html });
  return {
    // Keep the unverified Date header in this tab only, separate from
    // evidence and quote terms. It never controls which price wins.
    mailDate: Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined,
    text: subject + (text || html),
    alternative: text && html && text.replace(/\s+/g, " ") !== html.replace(/\s+/g, " ") ? subject + html : undefined,
    html: !!email.html, htmlWarning, attachments, missingFile,
    referenceOnly: referenceOnly || !!attachments || missingFile,
  };
}
