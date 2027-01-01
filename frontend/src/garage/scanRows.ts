import type { RecognizedWord } from "./scanNumbers";

const amount = /^(?:[-−(])?\$?(?:\d{1,3}(?:,\d{3}){1,2}|\d{1,8})\.\d{2}\)?$/;

export function separatedColumns(text: string) {
  if (text.length > 20_000) return false;
  let count = 0;
  for (const line of text.split("\n")) if (amount.test(line.trim()) && ++count >= 2) return true;
  return false;
}

// Never merge guesses from different layouts. Prefer the complete page
// unless a second reading retains its words, terms and complete amounts,
// including the sign and every occurrence of a repeated charge.
function retainsSource(page: string, lines: string) {
  // A price is allowed to move next to its label. A multi-word label or
  // condition cannot be rearranged. Whitespace here is *only* for checking
  // continuity. The returned transcript always comes from the OCR engine.
  const compact = (s: string) => s.toLowerCase().replace(/[ \t\r]/g, "");
  const candidate = compact(lines);
  if (compact(page).split("\n").some((line) => !candidate.includes(line))) return false;
  const parts = (value: string) => [
    ...(value.toLowerCase().match(/\p{L}+[\p{L}\d]*|\d+%|[$%−-]|\d/gu) ?? []),
    ...(value.match(/[-−(]?\$?(?:\d{1,3}(?:,\d{3}){1,2}|\d{1,8})\.\d{2}\)?(?!\d)/gu) ?? []),
  ];
  const available = new Map<string, number>();
  for (const token of parts(lines)) available.set(token, (available.get(token) ?? 0) + 1);
  for (const token of parts(page)) {
    const count = available.get(token);
    if (!count) return false;
    available.set(token, count - 1);
  }
  return true;
}

// Use the by-line pass only on worksheets with a repeated price column.
// Each amount needs a label on the same physical line. Preserve word order
// and every digit exactly as the engine produced them in that reading.
export function rowReading(page: string, lines: string, boxes: RecognizedWord[]) {
  if (!lines || lines.length > 20_000 || !retainsSource(page, lines)) return 0;
  const words = boxes.filter((item) => item.text.trim());
  const prices: number[] = [];
  let i = 0;
  for (const line of lines.split("\n")) {
    const labels: RecognizedWord[] = [];
    const tokens = line.match(/\S+/gu) ?? [];
    for (const [n, token] of tokens.entries()) {
      const word = words[i++];
      if (word?.text.trim() !== token) return 0;
      if (!amount.test(token)) {
        labels.push(word);
        continue;
      }
      if (n !== tokens.length - 1 || !labels.some((item) => /\p{L}/u.test(item.text))) return 0;
      const { left, top, bottom, right } = word.rect;
      if (!(left < right && top < bottom)) return 0;
      for (const { rect } of labels) {
        if (rect.right > left || Math.abs(rect.top + rect.bottom - top - bottom) > bottom - top) return 0;
      }
      prices.push(right);
    }
  }
  if (i !== words.length || prices.length < 4 || prices.length > 120) return 0;
  prices.sort((a, b) => a - b);
  return prices.some((v, n) => prices[n + 3] - v <= 20) ? prices.length : 0;
}
