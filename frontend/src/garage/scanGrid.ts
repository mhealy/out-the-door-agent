/** Recognize simple ruled, two-column price tables in a temporary OCR image. */
import type { RecognizedWord } from "./scanNumbers";

type Raster = Pick<ImageData, "width" | "height" | "data">;
type Alignment = { width: number; height: number; alignedWidth: number; alignedHeight: number; radians: number };
export type Grid = { rows: number[]; columns: number[] };

// Sample narrow runs of ink in 128 columns. Long parallel rules remain at
// the same height after subtracting their slope. A letter, shadow or a
// single strike-through must never be enough to change the scanned image.
export function findRules({ width, height, data }: Raster) {
  if (width < 360 || height < 360) return null;
  const points: number[] = [];
  const step = Math.ceil(width / 128);
  for (let x = 0; x < width; x += step) {
    for (let y = 0; y < height; y++) {
      if (data[4 * (y * width + x) + 1] >= 154) continue;
      const start = y;
      while (y < height && data[4 * (y * width + x) + 1] < 154) y++;
      if (y - start <= 7) points.push(x, (y - 1 + start) / 2);
      if (points.length > 32_000) return null;
    }
  }

  const counts = new Uint16Array(height);
  const minimum = Math.ceil(0.6 * width / step);
  let best: { radians: number; rows: number[]; score: number } | null = null;
  // Search up to eight degrees either way. A wider canvas keeps every
  // corner in view. The same gutter and cell checks still apply.
  const limit = 8 * 20; // 20 samples per degree
  for (let tick = -limit; tick <= limit; tick++) {
    const radians = tick * Math.PI / 3600;
    const slope = Math.tan(radians);
    counts.fill(0);
    for (let i = 0; i < points.length; i += 2) {
      const y = Math.round(points[i + 1] - slope * (points[i] - width / 2));
      if (y >= 0 && y < height) counts[y]++;
    }
    const rows: number[] = [];
    // For identical peaks keep the smallest rotation, including an upright scan.
    let score = -Math.abs(tick) / 100;
    for (let y = 1; y < height - 1; y++) {
      const total = counts[y - 1] + counts[y] + counts[y + 1];
      if (total < minimum || counts[y] < counts[y - 1] || counts[y] <= counts[y + 1]) continue;
      rows.push(y + (counts[y + 1] - counts[y - 1]) / total);
      score += counts[y] * 2 + total;
      y += 2;
    }
    if (rows.length < 5 || rows.length > 35 || score <= (best?.score ?? 0)) continue;
    const pitch = (rows.at(-1)! - rows[0]) / (rows.length - 1);
    if (pitch < 24 || rows.some((v, i) => Math.abs(v - rows[0] - pitch * i) > 0.13 * pitch)) continue;
    best = { radians, rows, score };
  }
  return best;
}

// Work on a disposable copy. Preserve the whole page and reject extra
// columns, broad bands of ink, table edges touching text or broken rules.
export function clearRules({ data, width, height }: Raster, rows: number[]) {
  const first = rows[0], last = rows.at(-1)!;
  const ink = (x: number, y: number) => data[4 * (y * width + x) + 1] < 170;
  if (first < 6 || last >= height - 6) return null;
  const columns: number[] = [];
  let start = -1;
  for (let x = 0; x <= width; x++) {
    let dark = 0;
    if (x < width) for (let y = first; y <= last; y++) if (ink(x, y)) dark++;
    if (dark > 0.72 * (last - first)) {
      if (start < 0) start = x;
    } else if (start >= 0) {
      if (x - start > 7) return null;
      columns.push(Math.round((start + x - 1) / 2));
      start = -1;
    }
  }
  const [left, divider, right] = columns;
  if (columns.length !== 3 || left < 6 || right >= width - 6 || right - left < width * 0.55 ||
      Math.min(right - divider, divider - left) < width * 0.12) return null;

  // The band just outside each erased strip must be clear except at the
  // intersecting rules. Do not erase a stroke that might be part of a digit.
  for (const y of rows) {
    let dark = 0;
    for (let x = left; x <= right; x++) {
      if (ink(x, y) || ink(x, y - 1) || ink(x, y + 1)) dark++;
      if (columns.every((v) => Math.abs(v - x) > 4) && (ink(x, y - 5) || ink(x, y + 5))) return null;
    }
    if (dark < 0.9 * (right - left)) return null;
  }
  for (const x of columns) {
    for (let y = first; y <= last; y++) {
      if (rows.every((v) => Math.abs(v - y) > 4) && (ink(x - 5, y) || ink(x + 5, y))) return null;
    }
  }

  function erase(x1: number, y1: number, x2: number, y2: number) {
    for (let y = y1; y <= y2; y++) data.fill(255, 4 * (y * width + x1), 4 * (y * width + x2 + 1));
  }
  for (const y of rows) erase(left - 4, y - 4, right + 4, y + 4);
  for (const x of columns) erase(x - 4, first, x + 4, last);
  return columns;
}

export function prepareGrid(original: ImageData) {
  const rules = findRules(original);
  if (!rules) return null;
  const { width, height } = original;
  const { radians } = rules;
  const c = Math.cos(radians), s = Math.abs(Math.sin(radians));
  const alignedWidth = Math.ceil(width * c + height * s);
  const alignedHeight = Math.ceil(height * c + width * s);
  const rows = rules.rows.map((y) => Math.round(alignedHeight / 2 + (y - height / 2) * c));
  const source = new OffscreenCanvas(width, height);
  const dest = new OffscreenCanvas(alignedWidth, alignedHeight);
  try {
    const src = source.getContext("2d"), ctx = dest.getContext("2d");
    if (!src || !ctx) return null;
    src.putImageData(original, 0, 0);
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, alignedWidth, alignedHeight);
    ctx.translate(alignedWidth / 2, alignedHeight / 2);
    ctx.rotate(-radians);
    ctx.drawImage(source, -width / 2, -height / 2);
    const image = ctx.getImageData(0, 0, alignedWidth, alignedHeight);
    const columns = clearRules(image, rows);
    const alignment = { width, height, alignedWidth, alignedHeight, radians };
    return columns ? { image, alignment, grid: { rows, columns } } : null;
  } finally {
    source.width = source.height = dest.width = dest.height = 0;
  }
}


// Never zip two lists by index. A dropped figure would move every remaining
// price up one line. Require a complete table with a single amount per row.
export function joinGrid(text: string, items: RecognizedWord[], { rows, columns }: Grid) {
  if (text.length > 20_000 || rows.length < 5 || columns.length !== 3) return null;
  const [left, divider, right] = columns;
  const tokens = [...text.matchAll(/\S+/gu)];
  const words = items.filter((item) => item.text.trim());
  if (words.length !== tokens.length) return null;
  const cells = rows.slice(1).map((): RecognizedWord[] => []);
  const above: RecognizedWord[] = [], below: RecognizedWord[] = [];
  const margins = new Map<RecognizedWord[], string>();
  for (const [i, word] of words.entries()) {
    const box = word.rect;
    if (tokens[i][0] !== word.text.trim() || !(box.left < box.right && box.top < box.bottom)) return null;
    const outside = box.bottom < rows[0] ? above : box.top > rows.at(-1)! ? below : null;
    if (outside) {
      const previous = tokens[i - 1];
      const gap = outside.at(-1) === words[i - 1] && previous
        ? text.slice(previous.index! + previous[0].length, tokens[i].index) : "\n\n";
      margins.set(outside, (margins.get(outside) ?? "") + gap + tokens[i][0]);
      outside.push(word);
      continue;
    }
    const row = rows.findIndex((y, n) => box.top > y && box.bottom < rows[n + 1]);
    if (row < 0 || box.left <= left || box.right >= right ||
        (box.left <= divider && box.right >= divider)) return null;
    cells[row].push(word);
  }

  const lines: string[] = [];
  for (const row of cells) {
    row.sort((a, b) => a.rect.left - b.rect.left);
    const price = row.at(-1);
    if (!price || price.rect.left <= divider ||
        !/^(?:[-−(])?\$?(?:\d{1,8}|\d{1,3}(?:,\d{3}){1,2})(?:\.\d{2})?[)*†‡¹²³]*$/u.test(price.text.trim())) return null;
    const label = row.slice(0, -1);
    for (const [i, { rect }] of label.entries()) {
      const amount = price.rect;
      if (rect.right >= divider || (i && label[i - 1].rect.right > rect.left) ||
          Math.abs(rect.top + rect.bottom - amount.top - amount.bottom) >
            Math.min(rect.bottom - rect.top, amount.bottom - amount.top)) return null;
    }
    const name = label.map((v) => v.text.trim()).join(" ");
    if (name.length > 120 || !/\p{L}/u.test(name) || /\$|\d[.,]\d/u.test(name)) return null;
    lines.push(name + " " + price.text.trim());
  }
  const blocks = [margins.get(above)?.trim(), lines.join("\n"), margins.get(below)?.trim()];
  return { text: blocks.filter(Boolean).join("\n\n"), words: [...above, ...cells.flat(), ...below], rows: cells.length };
}

// Tesseract reports the aligned canvas. Restore all four corners before
// showing a highlight on the original photograph, including repeated fees.
export function projectWords(words: RecognizedWord[], a: Alignment): RecognizedWord[] {
  const c = Math.cos(a.radians), s = Math.sin(a.radians);
  return words.map((word) => {
    const { left, right, top, bottom } = word.rect;
    const xs: number[] = [], ys: number[] = [];
    for (const x of [left, right]) for (const y of [top, bottom]) {
      const dx = x - a.alignedWidth / 2, dy = y - a.alignedHeight / 2;
      xs.push(a.width / 2 + c * dx - s * dy);
      ys.push(a.height / 2 + s * dx + c * dy);
    }
    return { ...word, rect: {
      left: Math.floor(Math.min(...xs)), right: Math.ceil(Math.max(...xs)),
      top: Math.floor(Math.min(...ys)), bottom: Math.ceil(Math.max(...ys)),
    } };
  });
}
