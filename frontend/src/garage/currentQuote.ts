import { cents, updateListing, type Listing, type Quote } from "./model";
import { referenceKey, referenceMentions } from "./vehicleReference";

// There is no excluded text to compare against. Require a new submission,
// a fresh buyer review and written support for the car and amount. The
// normal comparison still owns eligibility, arithmetic and dates.
const normalized = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

// A new subject, greeting, signature or edited fee label cannot renew the
// old amount. For an unchanged price require a new statement *at that
// price*, never an unrelated "confirmed" somewhere in the email.
function renewal(source: string, label: RegExpMatchArray) {
  const at = label.index!;
  const before = (at > 100 ? "…" : "") + source.slice(Math.max(0, at - 100), at).toLowerCase();
  const after = source.slice(at + label[0].length, at + label[0].length + 60).toLowerCase();
  const end = after.match(/^[ \t]*(?:(?:is )?(?:still valid|still current|confirmed)|still stands)?[ \t]*(?=$|[.!]\s|[.!]$|\r?\n)/);
  if (!end) return "";
  const lead = before.match(/(?:^|[.!;\n])[ \t]*((?:(?:(?:we|i) (?:re)?confirm|(?:re)?confirmed)(?: the)?|(?:our |the )?(?:current|updated|revised)|new terms\.)[ \t]+(?:cash )?)$/);
  if (lead) return normalized(lead[1]);
  return /(?:^|[.!;\n])[ \t]*(?:the |our )?(?:cash )?$/.test(before) ? normalized(end[0]) : "";
}

function writtenTotals(source: string) {
  // A selling price or fee that happens to match the old total is insufficient.
  const amount = /(?:\b(?:otd|out[ -]the[ -]door)(?: price| total)?|^[ \t]*(?:grand )?total)(?: is)?[\s:=]*(?:USD\s*)?\$?[ \t]*(\d{1,3}(?:,\d{3})+|\d{1,8})(\.\d{1,2})?(?![\w%/]|[.,]\d|[ \t]+\d)/gim;
  return Array.from(source.matchAll(amount), (m) => ({
    value: cents(m[1].replaceAll(",", "") + (m[2] ?? "")),
    // Keep the original offset so a previous "not confirmed" or "Re:"
    // cannot be trimmed off and presented as new confirmation.
    match: m,
  }));
}

function identifiesCar(text: string, key: string) {
  if (referenceMentions(text, "ad").some((mention) => mention.key === key)) return true;
  if (!/[A-Z]/.test(key) || !/\d/.test(key) || key.length < 4) return false;
  return text.toUpperCase().replace(/[‑‐–—−]/g, "-").split(/[^\p{L}\p{N}./_@-]+/u)
    .some((word) => referenceKey(word.replace(/\.$/, "")) === key);
}

function newPriceEvidence(prior: Listing, quote: Quote) {
  if (!quote.claimed_otd) return false;
  const total = cents(quote.claimed_otd);
  const written = writtenTotals(quote.source);
  if (!written.length || written.some(({ value }) => value !== total)) return false;
  const key = normalized(quote.source);
  const confirmations = new Set(written.map(({ match }) => renewal(quote.source, match)).filter(Boolean));
  let repeated = false;
  for (const previous of [prior.offer.quote, prior.dealerOption?.quote, ...prior.history.map((item) => item.quote)]) {
    if (!previous) continue;
    if (normalized(previous.source) === key) return false;
    if (previous.claimed_otd && cents(previous.claimed_otd) === total) repeated = true;
    for (const { value, match } of writtenTotals(previous.source)) {
      if (value !== total) continue;
      repeated = true;
      const start = match.index!;
      const before = normalized(previous.source.slice(Math.max(0, start - 100), start));
      const end = start + match[0].length;
      const after = normalized(previous.source.slice(end, end + 60));
      for (const phrase of confirmations) {
        if (before.endsWith(phrase) || after.startsWith(phrase)) confirmations.delete(phrase);
      }
    }
  }
  return !repeated || confirmations.size > 0;
}

export function hasNewWrittenTerms(previous: Listing, next: Listing) {
  const { quote } = next.offer;
  const key = referenceKey(previous.offer.reference || next.offer.reference);
  const sameCar = key && previous.dealer === next.dealer && previous.vehicle === next.vehicle &&
    key === referenceKey(next.offer.reference);
  return !!(quote?.reviewed && sameCar && newPriceEvidence(previous, quote) &&
    identifiesCar(quote.source, key));
}

// Only call when the buyer is filing a new written revision. Editing a
// price, changing a note or checking the original worksheet cannot do this.
export function saveRevision(previous: Listing, next: Listing): Listing {
  if (!previous.needsNewQuote) return updateListing(previous, next);
  const { quote } = next.offer;
  if (!hasNewWrittenTerms(previous, next)) {
    throw new Error("Use a new written quote with this car’s stock number or VIN and a labeled out-the-door total. If the price stayed the same, ask the dealer to confirm it on the total line.");
  }
  const { needsNewQuote, ...updated } = updateListing(previous, next);
  return { ...updated, offer: { ...updated.offer, quote } };
}
