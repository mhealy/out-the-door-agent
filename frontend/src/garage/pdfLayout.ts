/** Work only with PDF.js layout data. Never evaluate code embedded in a PDF. */
export type PdfRun = {
  str: string; dir: string; width: number; height: number; hasEOL: boolean; transform: number[];
};

type Cell = { text: string; index: number; x: number; right: number; y: number; height: number };
type Row = { left: Cell; right: Cell; amount: Cell; label: Cell };

const moneyCell = /^(?:[-−(]\s*)?\$?\s*(?:\d{1,8}|\d{1,3}(?:,\d{3}){1,2})(?:\.\d{1,2})?\s*[)*†‡¹²³]*$/u;

function cell(runs: PdfRun[], text: string, index: number): Cell | null {
  const ink = runs.filter((item) => item.str.trim());
  if (!ink.length) return null;
  const { transform, height } = ink[0];
  const y = transform[5];
  let x = Infinity, right = -Infinity;
  for (const item of ink) {
    const [a, b, c, d, left, baseline] = item.transform;
    if (item.dir !== "ltr" || !(a > 0 && d > 0 && item.width > 0 && height > 0) ||
        Math.abs(b) + Math.abs(c) > 0.05 * height || Math.abs(baseline - y) > height / 3) return null;
    x = Math.min(x, left);
    right = Math.max(right, left + item.width);
  }
  if (![x, right, height, y].every(Number.isFinite)) return null;
  return { text, index, x, right, height, y };
}

function priceRow(line: Cell[]): Row | null {
  if (line.length !== 2) return null;
  const [left, right] = line.sort((a, b) => a.x - b.x);
  const size = Math.min(left.height, right.height);
  if (right.x - left.right < size || Math.abs(left.y - right.y) > Math.min(3, size / 4)) return null;
  const [amount, label] = moneyCell.test(right.text) ? [right, left] : [left, right];
  if (!moneyCell.test(amount.text) || !/\p{L}/u.test(label.text) ||
      /[$\r\n]/.test(label.text) || label.text.length > 120) return null;
  return { left, right, amount, label };
}

function sameColumn(a: Cell, b: Cell) {
  const tolerance = Math.min(a.height, b.height);
  return Math.min(Math.abs(a.x - b.x), Math.abs(a.right - b.right)) <= tolerance;
}

function adjacent(a: Row, b?: Row | null) {
  if (!b || (a.amount === a.left) !== (b.amount === b.left)) return false;
  const distance = Math.abs(a.left.y - b.left.y) / Math.max(a.left.height, b.left.height);
  return distance >= 0.75 && distance <= 4 && sameColumn(a.left, b.left) && sameColumn(a.right, b.right);
}

// Some PDF generators write all of the labels before all of the prices.
// Rejoin only repeated two-column rows with an isolated amount on the same
// physical baseline. Keep unrelated paragraphs in their original order.
export function pageText(items: PdfRun[]) {
  const lines: (string | null)[] = [];
  const cells: Cell[] = [];
  let parts: PdfRun[] = [];
  function finish() {
    const text = parts.map((item) => item.str).join("");
    const box = cell(parts, text.trim(), lines.length);
    if (box) cells.push(box);
    lines.push(text);
    parts = [];
  }
  for (const item of items) {
    parts.push(item);
    if (item.hasEOL) finish();
  }
  if (parts.length) finish();

  const visual: Cell[][] = [];
  for (const item of cells.sort((a, b) => b.y - a.y)) {
    const row = visual.at(-1);
    if (row && row[0].y - item.y < 0.55 * Math.max(item.height, row[0].height)) row.push(item);
    else visual.push([item]);
  }
  const matches = visual.map(priceRow);
  let rows = 0;
  for (const [i, row] of matches.entries()) {
    if (!row || !(adjacent(row, matches[i - 1]) || adjacent(row, matches[i + 1]))) continue;
    lines[row.label.index] = row.left.text + " " + row.right.text;
    lines[row.amount.index] = null;
    rows++;
  }
  return { text: lines.filter((line) => line !== null).join("\n").trim(), rows };
}

type Ops = Pick<typeof import("pdfjs-dist").OPS,
  "save" | "restore" | "transform" | "paintFormXObjectBegin" | "paintFormXObjectEnd" |
  "paintImageXObject" | "paintInlineImageXObject" | "paintImageMaskXObject" |
  "paintImageXObjectRepeat" | "paintImageMaskXObjectRepeat">;

// A PDF paints each image into a transformed unit square. Track the linear
// part of that transform so a small, high-resolution logo doesn't look like
// a whole page, and a long, narrow strip of fine print doesn't disappear.
type Matrix = [number, number, number, number];
const identity: Matrix = [1, 0, 0, 1];
function compose([a, b, c, d]: Matrix, next: unknown): Matrix {
  if (!Array.isArray(next) || next.length < 4) return [a, b, c, d];
  const [e, f, g, h] = next;
  return [a * e + c * f, b * e + d * f, a * g + c * h, b * g + d * h];
}

export function requiresScan(text: string, view: number[], ops: Ops, fns: number[], args: unknown[]) {
  if (!text.trim()) return true;
  const sparse = text.replace(/\s/g, "").length <= 120;
  const short = Math.min(view[2] - view[0], view[3] - view[1]);
  let matrix = identity;
  const stack: Matrix[] = [];
  for (const [i, fn] of fns.entries()) {
    const item = args[i];
    const params = Array.isArray(item) ? item : [];
    if (fn === ops.save || fn === ops.paintFormXObjectBegin) {
      stack.push(matrix);
      if (fn === ops.paintFormXObjectBegin) matrix = compose(matrix, params[0]);
    } else if (fn === ops.restore || fn === ops.paintFormXObjectEnd) matrix = stack.pop() ?? identity;
    else if (fn === ops.transform) matrix = compose(matrix, params);
    else {
      let drawing = matrix;
      let pixels: number | undefined;
      if (fn === ops.paintImageXObject) pixels = params[1] * params[2];
      else if (fn === ops.paintInlineImageXObject || fn === ops.paintImageMaskXObject) {
        pixels = params[0]?.width * params[0]?.height;
      } else if (fn === ops.paintImageXObjectRepeat) drawing = compose(matrix, [params[1], 0, 0, params[2]]);
      else if (fn === ops.paintImageMaskXObjectRepeat) drawing = compose(matrix, params.slice(1, 5));
      else continue;
      if (sparse && (pixels == null || pixels >= 64_000)) return true;
      if (pixels != null && pixels < 8000) continue;
      const width = Math.hypot(drawing[0], drawing[1]);
      const height = Math.hypot(drawing[2], drawing[3]);
      if (Math.max(width, height) >= short * 0.35 && Math.min(width, height) >= short * 0.012 ||
          width * height >= short * short * 0.05) return true;
    }
  }
  return false;
}
