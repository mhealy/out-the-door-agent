import { diffArrays } from "diff";

export type Passage = { text: string; change?: number; gap?: number };

function words(value: string) {
  // Keep an amount or percentage together. Preserve spaces, line endings,
  // punctuation, Unicode and literal markup exactly as saved by the buyer.
  return value.match(/(?:(?:\$[ \t]*)?\d+(?:[,.]\d+)*%?|[\p{L}\p{M}\d]+)[ \t]*|[ \t]+|\r\n|[\s\S]/gu) ?? [];
}

export function wording(earlier: string, later: string): {
  before: Passage[]; after: Passage[]; count: number | null;
} {
  // Bound the edit search on long, unrelated quotes. Retain both originals
  // for manual inspection if the messages differ too much to align.
  const parts = diffArrays(words(earlier), words(later), { maxEditLength: 160 });
  if (!parts) return { before: [{ text: earlier }], after: [{ text: later }], count: null };
  const before: Passage[] = [];
  const after: Passage[] = [];
  let count = 0;
  let removed = "";
  let added = "";
  function flush() {
    if (!removed && !added) return;
    count++;
    // Whitespace belongs to its preceding word for matching. Put the part
    // shared between replacements back outside the highlight.
    let common = 0;
    while (common < Math.min(removed.length, added.length) &&
           removed.at(-1 - common) === added.at(-1 - common) && /[ \t]/.test(added.at(-1 - common)!)) common++;
    if (removed.length > common) before.push({ text: removed.slice(0, removed.length - common), change: count });
    else before.push({ text: "", gap: count });
    if (added.length > common) after.push({ text: added.slice(0, added.length - common), change: count });
    else after.push({ text: "", gap: count });
    if (common) {
      const space = { text: added.slice(-common) };
      before.push(space);
      after.push(space);
    }
    removed = added = "";
  }
  for (const part of parts) {
    const text = part.value.join("");
    if (part.added) added += text;
    else if (part.removed) removed += text;
    else {
      flush();
      before.push({ text });
      after.push({ text });
    }
  }
  flush();
  return { before, after, count };
}
