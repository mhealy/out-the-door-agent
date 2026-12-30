// Normalize only a single pasted field. The server evaluates the full dealer
// correspondence and owns the decision to include the quote in comparisons.
const vinLabel = /^VIN\b(?:\s+(?:NUMBER|NO\b\.?|IS))?\s*(?:[:#.-]\s*){0,2}/;
const stockLabel = /^(?:STOCK|STK)\b(?=[\s#:.])\.?\s*(?:(?:NUMBER|NO\b\.?|IS)(?=[\s#:.])\s*)?(?:[:#]\s*){0,2}/;
const unitLabel = /^UNIT\b(?=[\s#:.])\.?\s*(?:(?:NUMBER|NO\b\.?|IS)(?=[\s#:.])\s*)?(?:[:#]\s*){0,2}/;

function printed(value: string) {
  return value.trim().replace(/[‑‐–—−]/g, "-").replace(/[a-z]/g, (c) => c.toUpperCase());
}

function looksLikeVin(text: string) {
  return /^[A-Z0-9]{17}$/.test(text) && text.replace(/\D/g, "").length >= 4;
}

export function referenceKey(raw: string) {
  const text = printed(raw);
  if (stockLabel.test(text)) return text.replace(stockLabel, "") || text;
  if (unitLabel.test(text)) {
    const unit = text.replace(unitLabel, "");
    if (/[A-Z]/.test(unit) && /\d/.test(unit)) return unit;
  }
  const number = text.replace(vinLabel, "").replace(/^#\s*/, "") || text;
  const compact = number.replace(/[\s-]/g, "");
  return looksLikeVin(compact) ? compact : number;
}

export function differingPositions(first: string, second: string) {
  const before = Array.from(referenceKey(first));
  const after = Array.from(referenceKey(second));
  if (before.length !== after.length) return [];
  return before.flatMap((char, i) => char === after[i] ? [] : [i + 1]);
}

// Clues for private inbox and order review only. No guessing a reference
// from isolated numbers, no matching on a suffix and no automatic filing.
export function mentionedReferences(text: string) {
  return orderIdentifiers(text).ids;
}

export function orderIdentifiers(text: string) {
  const mentions = referenceMentions(text);
  const ids = [...new Set(mentions.map(({ key }) => key))];
  const incomplete = mentions.some(({ kind, key }) => kind === "vin" && !looksLikeVin(key));
  return { ids, incomplete };
}

export type ReferenceMention = {
  kind: "vin" | "stock"; raw: string; key: string;
  // An ordinary word or number only matters if the saved ad supplies
  // that exact stock code. It is never a clue on buyer paperwork.
  exactOnly?: boolean;
};

const label = /\b(?:VIN|STOCK|(?:STK|UNIT)\b\.?)(?=[ \t#:])[ \t]*(?:(?:NUMBER|NO\b\.?|IS)(?=[ \t#:])[ \t]*)?(?:[:#][ \t]*){0,2}/;
const ordinary = new RegExp(label.source + "([A-Z0-9]+(?:[./_-][A-Z0-9]+)*)", "g");
const dealerCode = new RegExp(label.source + "([A-Z0-9][A-Z0-9./_-]*)", "g");

export function referenceMentions(text: string, context: "ordinary" | "ad" = "ordinary") {
  const mentions: ReferenceMention[] = [];
  const source = printed(text);
  for (const match of source.matchAll(context === "ad" ? dealerCode : ordinary)) {
    const raw = match[1];
    const kind = match[0].startsWith("VIN") ? "vin" : "stock";
    if (match[0].startsWith("UNIT") && !/[A-Z]/.test(raw)) continue;
    if (/IN[ \t]+$/.test(source.slice(Math.max(0, match.index - 8), match.index)) &&
      (context === "ad" ? /^STOCK\s+[A-Z0-9]/ : /^STOCK\s+\d/).test(match[0])) continue;
    if (/^[,.:]\d/.test(source.slice(match.index + match[0].length))) continue;
    if (context === "ad") {
      const code = raw.replace(/\.$/, "");
      const explicit = match[0].includes("#") || kind === "vin" && /^[A-Z0-9]{17}$/.test(code);
      const exactOnly = !explicit && (!/\d/.test(code) || /^\d+\.\d{2}$/.test(code) || code.length === 1);
      mentions.push({ kind, raw, key: referenceKey(code), exactOnly });
      continue;
    }
    if (raw.length < 2 || raw.length > 32 || !/\d/.test(raw)) continue;
    if (/^\d+\.\d{2}$/.test(raw)) continue;
    mentions.push({ kind, raw, key: referenceKey(raw) });
  }
  return mentions;
}

// 49 CFR Part 565. A matching check digit is no guarantee of authenticity.
// Other markets and stock numbers may intentionally follow different conventions.
const transliteration: Record<string, number> = {
  A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8,
  J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2,
  T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9,
};
const weights = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];
const modelYears = "ABCDEFGHJKLMNPRSTVWXY123456789";

export function vinWarning(raw: string, vehicle: string): string | null {
  const text = printed(raw);
  if (stockLabel.test(text)) return null;
  const vin = referenceKey(raw);
  if (!looksLikeVin(vin)) {
    return vinLabel.test(text) ? "A modern VIN has 17 letters and digits. Check for a missing or extra character." : null;
  }
  if (/[IOQ]/.test(vin)) return "A VIN cannot contain I, O or Q. Check the original before copying any digits.";
  const total = weights.reduce((sum, weight, i) => sum + weight * (transliteration[vin[i]] ?? Number(vin[i])), 0);
  const digit = total % 11;
  if (vin[8] !== (digit === 10 ? "X" : String(digit))) {
    return "The U.S. VIN check digit doesn’t match. Check all 17 characters against the car.";
  }
  const year = Number(vehicle.trim().match(/^(19\d\d|20\d\d)\b/)?.[1]);
  if (year >= 1981 && vin[9] !== modelYears[(year - 1980) % 30]) {
    return "The U.S. model year code in this VIN differs from " + year + ". Check the year and trim.";
  }
  return null;
}
