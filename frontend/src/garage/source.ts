export type Anchor = { field: string; start: number; end: number; labeled: boolean };

type Locations = Record<string, { start: number; labeled: boolean }>;

// Python positions count Unicode code points starting at the trimmed source.
// Convert to JS string indices once. A stale or overlapping link can point to
// the wrong fee even when the exact dollar amount appears on this page.
export function anchors(text: string, evidence: Record<string, string>, locations?: Locations): Anchor[] | null {
  if (!locations) return [];
  const keys = Object.keys(locations);
  if (keys.length !== Object.keys(evidence).length) return null;
  if (!keys.length) return [];
  // Pydantic trims Unicode White_Space. JavaScript trimStart also drops
  // a byte order mark and leaves a next-line control in place.
  const trimmed = text.replace(/^\p{White_Space}+/u, "");
  let index = text.length - trimmed.length;
  const offsets: number[] = [];
  for (const point of trimmed) {
    offsets.push(index);
    index += point.length;
  }
  const result: Anchor[] = [];
  let last = 0;
  for (const field of keys.sort((a, b) => locations[a].start - locations[b].start)) {
    const location = locations[field];
    const start = offsets[location.start];
    const value = evidence[field];
    if (start === undefined || start < last || typeof value !== "string" || !value || !text.startsWith(value, start)) return null;
    const end = start + value.length;
    if (/^\d/.test(value) && /(?:[\w$]|\d[,.])$/.test(text.slice(Math.max(0, start - 2), start))) return null;
    if (/\d$/.test(value) && /^(?:\w|[,.]\d)/.test(text.slice(end, end + 2))) return null;
    result.push({ field, start, end, labeled: location.labeled });
    last = end;
  }
  return result;
}

export function contextFor(text: string, { start, end }: Anchor) {
  const previous = text.slice(0, start).split("\n");
  let before = previous.pop() ?? "";
  const after = text.slice(end).split("\n", 1)[0];
  if (!before.trim() && !after.trim() && previous.length) before = previous.pop() + "\n" + before;
  const left = Array.from(before), right = Array.from(after);
  return {
    before: left.length > 90 ? "…" + left.slice(-90).join("") : before,
    value: text.slice(start, end),
    after: right.length > 90 ? right.slice(0, 90).join("") + "…" : after,
  };
}
