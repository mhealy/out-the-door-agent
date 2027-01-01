// Fixed page boundaries only. A matching amount or even an identical line
// might be two real charges. Count a search layer once only if a multi-line
// worksheet matches in full, including order, punctuation and repeated rows.
function rows(text: string) {
  return text.split(/\r?\n/).map((line) => line.trim().replace(/[ \t]+/g, " ")).filter(Boolean);
}

function possibleAmount(text: string) {
  if (/[$€£¥]|\bUSD\b/i.test(text)) return true;
  const rest = text
    .replace(/\bzip(?: code)?\s*[:#-]?\s*\d{5}(?:-\d{4})?\b/gi, "")
    .replace(/\b(?:stock|vin)\s*[:#-]?\s*[\w-]+/gi, "")
    .replace(/\b(?:vehicle|model year)\s*:?\s*20\d\d\b/gi, "")
    .replace(/\b[a-z]{3,9}\.?\s+\d{1,2},\s*20\d\d\b/gi, "")
    .replace(/\b\d+(?:\.\d+)?\s*(?:%|months?\b)/gi, "");
  return /\d[.,]\d{2}|\d{3}|(?:^|\b(?:price|otd|fee|tax|total|down|offer|door|cost|due|payment|package)\b)\s*[:=-]?\s*\d+/im.test(rest);
}

// Native PDF coordinates measure up from the bottom. Scan boxes use
// fractions from the top. Resolve only upright runs with a complete set of
// number links, leaving a full character's margin for OCR alignment error.
export function differentRows(
  runs: { str: string; height: number; transform: number[] }[],
  scan: string,
  hits: { value: string; box: { top: number; height: number } }[],
  view: number[],
) {
  const native = runs.filter((run) => /\d/.test(run.str));
  const height = view[3] - view[1];
  if (!native.length || !hits.length || height <= 0 ||
      hits.map((item) => item.value).join("").replace(/\D/g, "") !== scan.replace(/\D/g, "")) return false;
  return native.every(({ transform, height: size }) => {
    const [a, b, c, d, , y] = transform;
    if (!(a > 0 && d > 0 && !b && !c && size > 0)) return false;
    const baseline = view[3] - y;
    return hits.every(({ box }) => (box.top + box.height) * height < baseline - 2 * size ||
      box.top * height > baseline + size);
  });
}

export function pageLayers(native: string, scan: string, hidden: boolean, apart = false) {
  if (!native) return "separate";
  if (hidden) {
    const lines = rows(native);
    if (lines.filter(possibleAmount).length > 1 && lines.join("\n") === rows(scan).join("\n")) return "same";
    return "uncertain";
  }
  if (!possibleAmount(native) || !possibleAmount(scan)) return "separate";
  if (apart) {
    const printed = new Set(rows(native).map((line) => line.toLowerCase()));
    if (!rows(scan).some((line) => possibleAmount(line) && printed.has(line.toLowerCase()))) return "separate";
  }
  return "uncertain";
}

// Customer and dealer copies can have different headers. Different pages
// never authorize dropping a charge. Require a review of the original.
export function repeatedPage(previous: string[], text: string) {
  const prices = (page: string) => rows(page).filter(possibleAmount).map((line) => line.toLowerCase());
  const current = new Set(prices(text));
  if (current.size < 2) return 0;
  const repeated = previous.findIndex((page) =>
    new Set(prices(page).filter((line) => current.has(line))).size > 1);
  return repeated + 1;
}
