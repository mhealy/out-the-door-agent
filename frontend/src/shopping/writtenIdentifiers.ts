import type { Listing, Quote } from "../garage/model";
import { referenceKey, referenceMentions } from "../garage/vehicleReference";

const fullVin = /^[A-HJ-NPR-Z0-9]{17}$/;

// Only in a reply that contains a VIN. A bare stock code in an explicit
// availability statement is more specific than a number in a price or ZIP.
const available = /(?:^|[\s,:])([A-Z0-9][A-Z0-9./_-]{3,31})[ \t]+IS[ \t]+(?:(?:STILL|ALSO)[ \t]+)?(?:HERE|AVAILABLE|IN STOCK|WITH US)\b/g;
const answer = /\bVIN[ \t]*(?:-[ \t]*|\?[ \t]*\r?\n[ \t]*)([A-Z0-9]{17})\b/g;

// Keep a line heading with its own code. Only accept one matched pair
// of emphasis marks or an unadorned field on the preceding line.
const vinRow = /^[ \t]*(?:VIN:?[ \t]*\r?\n|(\*{1,2})VIN:?\1:?(?:[ \t]*\r?\n|[ \t]+))[ \t]*([A-Z0-9]{17})(?=$|[ \t,;]|[.!?](?:\s|$))/gim;

// Used for context checks only. Source text and file boundaries always
// come from the original message.
export function vinContext(text: string) {
  return text.replace(vinRow, "VIN $2");
}

// A field answer can be on the next line. Reuse the same stock syntax
// as a single line. Only consider the first token of that answer.
export function formStocks(text: string) {
  const codes: string[] = [];
  const field = /^[ \t]*(?:>[ \t]+)?STOCK NUMBER:[ \t]*\r?\n[ \t]*(\S+)/gim;
  for (const [, token] of text.matchAll(field)) {
    const [match] = referenceMentions("Stock number: " + token);
    if (match?.kind === "stock") codes.push(match.key);
  }
  return codes;
}

export function writtenIdentifiers(text: string) {
  const stocks = new Set(formStocks(text)), vins = new Set<string>(), loose = new Set<string>();
  for (const { kind, key } of referenceMentions(text)) (kind === "vin" ? vins : stocks).add(key);
  const upper = text.toUpperCase();
  for (const [, code] of upper.matchAll(answer)) vins.add(code);
  for (const [, , code] of upper.matchAll(vinRow)) vins.add(code);
  for (const [code] of upper.matchAll(/\b[A-Z0-9]{17}\b/g)) {
    if (code.replace(/\D/g, "").length >= 4 && !vins.has(code)) loose.add(code);
  }
  const labeled = stocks.size > 0;
  if (vins.size) {
    for (const [, code] of upper.matchAll(available)) {
      if (/\d/.test(code) && !vins.has(code)) stocks.add(code);
    }
  }
  return { stocks, vins, loose, labeled };
}

type Codes = ReturnType<typeof writtenIdentifiers>;
const cache = new WeakMap<Quote, { source: string; codes: Codes }>();

function reviewed(quote: Quote) {
  const cached = cache.get(quote);
  if (cached?.source === quote.source) return cached.codes;
  const codes = writtenIdentifiers(quote.source);
  cache.set(quote, { source: quote.source, codes });
  return codes;
}

// A reviewed worksheet can pause another price. Never use these keys to
// suggest a recipient, file an email or combine two listings.
export function reviewedIdentifiers(car: Listing) {
  const key = referenceKey(car.offer.reference);
  const quotes = [car.offer.quote];
  for (const row of car.history) {
    if (row.dealer === car.dealer && row.vehicle === car.vehicle &&
      referenceKey(row.reference ?? "") === key) quotes.push(row.quote);
  }
  return quotes.flatMap((quote) => quote?.reviewed ? [reviewed(quote)] : []);
}

export function pairedKeys(car: Listing) {
  const keys = new Set<string>();
  const key = referenceKey(car.offer.reference);
  for (const { stocks, vins, loose, labeled } of reviewedIdentifiers(car)) {
    if (loose.size || stocks.size !== 1 || vins.size !== 1) continue;
    const [vin] = vins, [stock] = stocks;
    if (!fullVin.test(vin) || (stock !== key && (vin !== key || !labeled))) continue;
    keys.add(stock);
    keys.add(vin);
  }
  return keys;
}
