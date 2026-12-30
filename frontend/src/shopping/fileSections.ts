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

export function mayContainSeparatePrices(parts: (string | null)[]) {
  let count = 0;
  for (const part of parts) {
    if (!part) continue;
    const text = part.replace(/\bzip(?: code)?\s*[:#-]?\s*\d{5}(?:-\d{4})?\b/gi, "");
    if (/[$€£¥]|\b\d+,\d{3}\b|\b\d+\.\d{2}\b(?!%)|\b\d{5,}\b|(?:^|\b(?:price|otd|fee|tax|total|down|offer|door|cost|due|payment)\b)\s*[:=-]?\s*\d{2,}\b/im.test(text) &&
        ++count >= 2) return true;
  }
  return false;
}

export const filesPending = (mail: IncomingMail) =>
  !!mail.attachments && (!mail.fileReview || separatePrices(mail));
