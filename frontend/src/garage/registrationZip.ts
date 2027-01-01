import type { Listing } from "./model";
import states from "./registrationNames.json";

const registration = /\b(?:ZIP(?:\s+code)?|postal\s+code|regist(?:ration|ered|ering)\s+(?:in|for))(?:\s*(?:of|is|[:#-]))?\s*(\d{5})\b/gi;
const rate = /\b(?:your|(?:sales\s+)?tax|local|city|county|state)\s+rate\s+(?:in|for)\s+(\d{5})\b(?![.,]\d)/gi;

// Keep the location in “$30,500 OTD for 12207” and “OTD for 12207
// is $30,500” for the same contradiction check as registration_tax.py.
// Without a separate amount, the five digits might be the price itself.
const pricedArea = new RegExp(
  String.raw`\b(?:(\d[\d,]{0,10}(?:\.\d{1,2})?)\s+(?:cash\s+)?)?` +
  String.raw`(?:out(?:\s+|[-‑‐–—−])the(?:\s+|[-‑‐–—−])door|o\.?t\.?d\.?|drive(?:\s+|[-‑‐–—−])away)` +
  String.raw`(?:\s+(?:total|price|amount|cost))?\s+for\s+` +
  String.raw`(?:(postal(?:\s+code)?)\s*[:#]?\s*)?(\d{5})(?:-\d{4})?(?![\w-]|[.,]\d)` +
  String.raw`(?:(\s+(?:is|would\s+be|will\s+be|comes\s+to)|\s*[:=])(?=\s*\$?\s*\d))?`,
  "gi",
);

// The full "ZIP" and "postal code" labels above are already explicit.
// A short "(postal 12345)" note on a price can flag a contradiction.
const postalNote = /\((?:registration[ \t]+)?postal[ \t]*[:#]?[ \t]*(\d{5})(?:-\d{4})?\)/gi;

// A full, separate contact line naming the saved seller is different
// from "Registration ZIP". A partial address is not enough to tell.
function contactLine(source: string, at: number, end: number, dealer: string) {
  if (!dealer) return false;
  const before = source.slice(Math.max(0, at - 250), at);
  const start = before.lastIndexOf("\n");
  if (start < 0 && at > before.length) return false;
  const parts = before.slice(start + 1).split("|").map((s) => s.trim());
  return parts.length === 4 && parts[0].toLowerCase() === dealer.trim().toLowerCase() &&
    /^\d{1,6} [a-z0-9 .'-]{1,65} (?:st|street|rd|road|ln|lane|ave|avenue|blvd|boulevard|dr|drive)\.?$/i.test(parts[1]) &&
    /^[a-z .'-]{1,45},? [A-Z]{2}$/i.test(parts[2]) && !parts[3] &&
    !/\b(?:tax|rate|registration|title|fees?|price|offer|quote|valid|delivery|buyer|customer)\b/i.test(parts.slice(1).join(" ")) &&
    /^(?:-\d{4})?[ \t]{0,15}\r?(?:\n|$)/.test(source.slice(end, end + 24));
}

export function checkZip(source: string, zip: string, dealer = "") {
  let match = false;
  let other: string | undefined;
  let address: string | undefined;
  for (const hit of source.matchAll(registration)) {
    if (contactLine(source, hit.index, hit.index + hit[0].length, dealer)) {
      if (hit[1] !== zip) address ??= hit[1];
    } else if (hit[1] === zip) match = true;
    else other ??= hit[1];
  }
  // A tax rate can contradict the registration. It cannot establish it.
  for (const hit of source.matchAll(rate)) if (hit[1] !== zip) other ??= hit[1];
  for (const hit of source.matchAll(postalNote)) if (hit[1] !== zip) other ??= hit[1];
  for (const [, before, postal, area, after] of source.matchAll(pricedArea)) {
    if ((before || postal || after) && area !== zip) other ??= area;
  }
  if (!match) other ??= address;
  return { match, conflict: !!other, other };
}

export function differentArea(car: Listing, zip?: string) {
  if (!zip) return false;
  const option = car.dealerOption;
  const current = option && !option.detached && option.basis === (car.quoteAt ?? car.updated);
  return checkZip(car.offer.quote?.source ?? "", zip, car.dealer).conflict ||
    !!(current && checkZip(option.quote.source, zip, car.dealer).conflict);
}

export const areaWarning = "The written terms mention a different ZIP. Get a new itemized total for your registration ZIP before comparing.";

// The exception for standalone itemized charges in registration_tax.py
// must not start applying when the buyer omits their inbox. A copy
// can retain the hold without retaining the ZIP.
const taxLabel = "(?:['’‘]s|:|\\s+[-–—]|\\s+\\(state\\))?\\s+(?:no\\s+)?" +
  "(?:tavt|(?:(?:state|local)\\s+)?(?:(?:sales\\s+(?:and|&)\\s+use|sales|use)\\s+)?tax(?:es)?|" +
  "(?:(?:motor\\s+)?vehicle|registration|government|auto\\s+sales|highway\\s+use|" +
  "title\\s+ad\\s+valorem|excise)\\s+tax(?:es)?)\\b";
export const startsTaxLabel = new RegExp("^" + taxLabel, "i");
const taxedIn = new RegExp(
  "\\b(" + Object.values(states).join("|").replaceAll(" ", "\\s+") + "|[a-z]{2})" + taxLabel +
  "(?:[ \\t]+\\(\\d{1,2}(?:\\.\\d{1,5})? *%\\))?" +
  "[ \\t]*(?:[:=][ \\t]*)?\\$?(\\d[\\d,]{0,10}(?:\\.\\d{1,2})?)\\.?[ \\t]*\\r?$",
  "gim",
);

function sellerLine(source: string, start: number, area: string) {
  if (!/^[ \t]*[\r\n]/.test(source.slice(start + area.length))) return false;
  const from = source.lastIndexOf("\n", start) + 1;
  if (start - from > 90) return false;
  const line = source.slice(from, start);
  const city = line.match(/^[ \t]*(?:dealer|seller|our) (?:address|location):[ \t]+([a-z][a-z .'-]{0,47}),[ \t]*$/i);
  return !!city && !/\b(?:tax|rate|registration|buyer|title|fees?|price|customer|for|in|use)\b/i.test(city[1]);
}

// Full county labels can be used on standalone worksheets. Keep the
// restriction when a shopping copy loses the inbox and registration ZIP.
const afterTaxLabel = /\btax\s+(?:for\s+|\(\s*\d{1,2}(?:\.\d{1,5})?\s*%,?\s+)[\p{L}.'’‘‐‑–—−\s-]{1,154}\b(?:county|cty|parish)\b/iu;
// A name can wrap above its suffix. A generic "your county tax" or
// "County tax" on a new line after a sentence is not a named area.
const beforeTaxLabel = /\b(?!(?:a|an|the|our|your|local|and|additional|required|includes?)\b)[\p{L}'’‘‐‑–—−-]+\s+(?:county|cty|parish)\s+(?:(?:sales|use)\s+)?tax\b/iu;

export function itemizedAreaTax(source?: string) {
  if (!source || !/tax|tavt/i.test(source)) return false;
  if (beforeTaxLabel.test(source) || afterTaxLabel.test(source)) return true;
  for (const hit of source.matchAll(taxedIn)) {
    const [, area, amount] = hit;
    if ((area.length > 2 || Object.hasOwn(states, area)) && /[1-9]/.test(amount) &&
      !sellerLine(source, hit.index, area)) return true;
  }
  return false;
}

export function includesAreaTax(car: Listing) {
  return itemizedAreaTax(car.offer.quote?.source) || itemizedAreaTax(car.dealerOption?.quote.source);
}

export function missingTerms(car: Listing) {
  return includesAreaTax(car)
    ? "We can’t verify the tax for your registration address."
    : "A dealer update is missing.";
}
