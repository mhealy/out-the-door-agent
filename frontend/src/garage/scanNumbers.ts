import type { TextItem } from "tesseract-wasm";

export type RecognizedWord = Pick<TextItem, "text" | "confidence" | "rect">;
export type ScanNumber = {
  start: number;
  value: string;
  uncertain: boolean;
  amount?: "whole" | "fragment";
  box: { left: number; top: number; width: number; height: number };
};

export type ScanPreview = {
  file: Blob; page?: number; numbers: ScanNumber[];
  amounts?: { count: number; fragments: number; check: string[] };
  layers?: { native: string; scan: string; decision: "same" | "separate" | "uncertain" };
};

// The OCR engine returns a transcript and word boxes separately. Match the
// entire sequence in order, never by value alone. A repeated fee is common.
// If they disagree, keep the text editable without offering misleading links.
export function scanNumbers(text: string, words: RecognizedWord[], width: number, height: number) {
  const hits: ScanNumber[] = [];
  if (!(width > 0 && height > 0) || text.length > 20_000) return hits;
  const parts = text.matchAll(/\S+/gu);
  for (const { text: token, confidence, rect } of words) {
    const raw = token.trim();
    if (!raw) continue;
    const part = parts.next().value;
    if (!part || part[0] !== raw) return [];
    // Preserve punctuation outside the editable token. Treat letter/digit
    // confusion as a reason to check the original, never to invent a digit.
    const value = raw.replace(/^[("'“‘]+|[.,;:!?…"”’')]+$/gu, "");
    if (hits.length >= 120 || value.length > 64 || !/\d|\$[OoIl]/.test(value)) continue;
    const { left, top, right, bottom } = rect;
    if (!(0 <= left && left < right && right <= width && 0 <= top && top < bottom && bottom <= height)) continue;
    hits.push({
      value, start: part.index + raw.indexOf(value),
      uncertain: !Number.isFinite(confidence) || confidence < 0.85 ||
        /^(?:S(?=\d)|[$0-9,.]*[OoIl][0-9OoIl,.]*$)/.test(value),
      box: { left: left / width, top: top / height, width: (right - left) / width, height: (bottom - top) / height },
    });
  }
  return parts.next().done ? groupFragments(text, hits, width) : [];
}

// Let the buyer correct the whole damaged amount in one edit. Never join
// columns, cross lines, drop punctuation or silently choose replacement digits.
function groupFragments(text: string, hits: ScanNumber[], width: number) {
  const grouped: ScanNumber[] = [];
  for (const current of hits) {
    const first = grouped.at(-1);
    if (first?.value.startsWith("$")) {
      const a = first.box, b = current.box;
      const end = current.start + current.value.length;
      const original = text.slice(first.start, end);
      if (original.length <= 40 && !/[\r\n]/.test(original) &&
        b.left >= a.left && b.left - a.left - a.width <= 0.05 &&
        Math.abs(a.top - b.top) < Math.min(a.height, b.height) / 2 &&
        !/^\s*(?:%|(?:months?|days?|miles?|years?)\b)/i.test(text.slice(end, end + 16)) &&
        /^\$(?:\d{1,3}(?:\s*,\s*|\s+)\d{3}(?:\.\d{1,2})?|[\d,]+\s*\.\s*\d{1,2}|[\d,]+\.\d\s+\d)$/.test(original)) {
        const top = Math.min(a.top, b.top);
        first.value = original;
        first.uncertain = true;
        first.box = { left: a.left, top, height: Math.max(a.top + a.height, b.top + b.height) - top,
          width: Math.round((Math.max(a.left + a.width, b.left + b.width) - a.left) * width) / width };
        continue;
      }
    }
    grouped.push(current);
  }
  return grouped;
}

export function moveNumbers(hits: ScanNumber[], offset: number) {
  return hits.map((item) => ({ ...item, start: item.start + offset }));
}

// These offsets are UTF-16 positions into the current combined worksheet,
// including any preceding PDF pages and their already-selectable text.
export function editNumber(text: string, photos: ScanPreview[], target: ScanNumber, value: string) {
  const { start, value: original } = target;
  if (!photos.some((photo) => photo.numbers.includes(target)) || start < 0 || start > text.length ||
      text.slice(start, start + original.length) !== original) {
    throw new Error("The text changed. Edit the full transcription below.");
  }
  if (value.length > 64 || /[\r\n\0\uFFFD]/.test(value)) {
    throw new Error("Use the dealer text below to change more than one number.");
  }
  const delta = value.length - original.length;
  if (text.length + delta > 20_000) throw new Error("Keep the full text within 20,000 characters.");
  return {
    text: text.slice(0, start) + value + text.slice(start + original.length),
    photos: photos.map((photo) => ({
      ...photo,
      numbers: photo.numbers.map((item) => item === target ? { ...item, value }
        : item.start > start ? { ...item, start: item.start + delta } : item),
    })),
  };
}
