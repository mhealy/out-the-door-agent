import type { Incoming } from "./incoming";
import { exampleId, type Listing, type Plan } from "./model";
import { referenceKey, referenceMentions, type ReferenceMention } from "./vehicleReference";

// The ad describes the original listing. An edited primary reference must
// never inherit a secondary stock number, even from an imported backup.
function attached(entry: Listing) {
  const ad = entry.inventory;
  if (ad && (ad.vin ?? ad.stock) === entry.offer.reference) return ad;
}

export function replyReference(entry: Listing) {
  const ad = attached(entry);
  return ad ? [ad.vin && "VIN " + ad.vin, ad.stock && "Stock " + ad.stock].filter(Boolean).join(" · ")
    : entry.offer.reference;
}

function matches(entry: Listing, mention: ReferenceMention) {
  const ad = attached(entry);
  if (!ad) {
    const reference = referenceKey(entry.offer.reference);
    return mention.key === reference || mention.raw === reference;
  }
  // A stock number can look exactly like a VIN. Only compare like labels,
  // and never compact a hyphenated stock number as if it were a VIN.
  const code = mention.raw.replace(/\.$/, "");
  if (mention.kind === "vin") return ad.vin === code;
  const stock = ad.stock?.toUpperCase();
  // A terminal full stop may itself belong to the stock code. Hold both
  // offers for review if the garage actually contains both spellings.
  return stock === mention.raw || stock === code;
}

function shared(plans: Plan[], planId: string, entry: Listing, stock: ReferenceMention) {
  return plans.some((plan) => {
    if (plan.id === exampleId) return false;
    return plan.listings.some((row) =>
      (plan.id !== planId || row.offer.id !== entry.offer.id) && matches(row, stock)) ||
      !!plan.archive?.some(({ listing }) => matches(listing, stock));
  });
}

export function replyEvidence(plans: Plan[], planId: string, entry: Listing, incoming: string, note = "") {
  const ad = attached(entry);
  const read = (text: string) => entry.offer.reference ? referenceMentions(text, ad ? "ad" : "ordinary") : [];
  const source = read(incoming);
  const mentions = [...source, ...read(note)];
  const conflicts = [...new Set(mentions.filter((m) => !m.exactOnly && !matches(entry, m))
    .map((m) => ad ? (m.kind === "vin" ? "VIN " : "Stock ") + m.raw : m.key))];
  const stock = ad && mentions.find((m) => m.kind === "stock" && matches(entry, m));
  // Adding a VIN in the buyer's own note cannot verify a stock-only message.
  const evidence = source.length ? source : mentions;
  const stockOnly = stock && !evidence.some((m) => m.kind === "vin" && matches(entry, m)) ? ad?.stock ?? "" : "";
  const reused = !!stock && shared(plans, planId, entry, stock);
  return { conflicts, stockOnly, reused };
}

// Parse an inbox once even when a buyer has multiple purchases. A possible
// correction holds every related offer for review. It never selects one.
export function pendingReply(items: Incoming[]) {
  const parts = items.flatMap((item) => item.alternative ? [item.text, item.alternative] : [item.text]);
  const cache: Partial<Record<"ad" | "ordinary", ReferenceMention[]>> = {};
  return (row: Listing) => {
    const context = attached(row) ? "ad" : "ordinary";
    const mentions = cache[context] ??= parts.flatMap((text) => referenceMentions(text, context));
    return mentions.some((mention) => matches(row, mention));
  };
}
