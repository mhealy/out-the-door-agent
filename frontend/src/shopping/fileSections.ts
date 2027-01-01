import { missingFile } from "./fileHint";
import type { IncomingMail } from "./schema";

// Keep the checked text once. Offsets refer to the ordered MIME attachments,
// including unsupported files. Zero means the buyer checked it for terms.
// Never infer boundaries from a file name or a marker in dealer content.
export function fileSections(mail: IncomingMail) {
  const review = mail.fileReview;
  const lengths = review?.lengths;
  if (!review || !lengths || lengths.length !== mail.attachments) return;
  let offset = 0;
  const parts = lengths.map((length) => {
    if (!length) return "";
    if (offset) offset += 2;
    offset += length;
    return review.text.slice(offset - length, offset);
  });
  if (offset === review.text.length && parts.every((s, i) => s.trim().length === lengths[i]) &&
      parts.filter(Boolean).join("\n\n") === review.text) return parts;
}

// Multiple documents with possible prices could describe different offers.
// Hold both. An approval cannot authorize splicing the worksheets together.
export function separatePrices(mail: IncomingMail) {
  return mayContainSeparatePrices(fileSections(mail) ?? []);
}

// Keep both transcripts intact. Ignore only clear non-price numbers in
// this check. The transcription still goes through the usual review of
// conditions, identity, dates and itemized prices.
function possiblePrice(part: string) {
  if (/[$€£¥]|\bUSD\b/i.test(part)) return true;
  const text = part
    .replace(/\bzip(?: code)?\s*[:#-]?\s*\d{5}(?:-\d{4})?\b/gi, "")
    .replace(/\b(?:towing|payload) capacity\s*[:=-]?\s*\d{1,3}(?:,?\d{3})?\s*(?:lbs?|pounds?|kg)\b/gi, "")
    .replace(/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? +\d{1,2}(?:,? +20\d\d)?\b/gi, "")
    .replace(/\b\d{1,2}(?:\.\d+)? *(?:%|months?\b|years?\b)|\b\d{1,2}:\d{2} *(?:am|pm)\b/gi, "");
  if (text.split("\n").some((line) =>
    /\b(?:package|fee|price|credit|discount|rebate|payment|option|due|cost|total|tax|otd|add-?on|charge)\b/i.test(line) &&
    /\b\d{2,}\b/.test(line))) return true;
  const rest = text.replace(/^[ \t]*(?:(?:[Vv]ehicle|VEHICLE|[Mm]odel|MODEL):\s*)?(?:19[89]\d|20[0-3]\d)[ \t]+(?=[A-Z][A-Za-z-]+[ \t]+[A-Z])/gm, "");
  // Unmarked fees in an addendum often say only "Ceramic coat 949".
  return /\b\d+,\d{3}\b|\b\d+\.\d{2}\b|\b\d{5,}\b|(?:^|[\s:=–—])-?\d{2,}\b/.test(rest);
}

export function mayContainSeparatePrices(parts: (string | null)[]) {
  let count = 0;
  for (const part of parts) {
    if (part && possiblePrice(part) && ++count === 2) return true;
  }
  return false;
}

export function filesPending(mail: IncomingMail) {
  if (!mail.attachments) return !mail.fileReview?.checkedPages && missingFile(mail);
  return !mail.fileReview?.checkedPages || separatePrices(mail);
}
