import { forgetConversations, protectRemovedEvidence } from "./archive";
import { activeOption, missingOption } from "./paymentOptions";
import { updateListing, type Listing, type Plan, type Scenario } from "./model";

export type Detail = {
  type: "Email" | "Phone" | "Social Security number";
  start: number;
  end: number;
  value: string;
};

// Only offer edits for recognizable patterns. A buyer may want to keep the
// dealership's phone number and remove just one address from a conversation.
const email = /(?<![\w%+.-])[\w%+.-]{1,64}@(?:[a-z0-9-]{1,63}\.){1,8}[a-z]{2,24}(?![\w-])/gi;
const phone = /(?<![\w$+-])(?:\+?1[ .-]?)?(?:\([2-9]\d{2}\)|[2-9]\d{2})[ .-]?[2-9]\d{2}[ .-]?\d{4}(?:[ \t]*(?:x|ext\.?|extension)[ \t]*\d{1,6})?(?![\w%-])/gi;
const ssn = /(?<![\w-])\d{3}-?\d{2}-?\d{4}(?![\w-])/g;
const vehicleLabel = /\b(?:stock|stk|vin)\.?\s*(?:no\.?|number)?\s*[:#]?\s*#?\s*$/i;
const ssnLabel = /\b(?:ssn|social security)(?:\s*(?:no\.?|number))?\s*[:#]?\s*$/i;

export function findDetails(text: string): Detail[] {
  const hits: Detail[] = [];
  function scan(pattern: RegExp, type: Detail["type"]) {
    for (const { 0: value, index: start } of text.matchAll(pattern)) {
      const end = start + value.length;
      const prefix = text.slice(Math.max(0, start - 45), start);
      if (type !== "Email" && (vehicleLabel.test(prefix) || /\$\s*$/.test(prefix))) continue;
      if (type === "Social Security number" && !ssnLabel.test(prefix)) continue;
      hits.push({ type, start, end, value });
    }
  }
  scan(email, "Email");
  scan(phone, "Phone");
  scan(ssn, "Social Security number");
  // Keep a complete email address if its local part looks like a phone.
  hits.sort((a, b) => a.start - b.start || b.end - a.end);
  const found: Detail[] = [];
  for (const hit of hits) if (hit.start >= (found.at(-1)?.end ?? 0)) found.push(hit);
  return found;
}

export function removeDetails(text: string, chosen: Detail[]) {
  let from = 0;
  let result = "";
  for (const hit of [...chosen].sort((a, b) => a.start - b.start)) {
    if (from > hit.start || hit.end > text.length || text.slice(hit.start, hit.end) !== hit.value) {
      throw new Error("The text changed. Review these details again.");
    }
    const label = hit.type === "Social Security number" ? "SSN" : hit.type.toLowerCase();
    result += text.slice(from, hit.start) + "[" + label + " removed]";
    from = hit.end;
  }
  result += text.slice(from);
  if (result.length > 20_000) throw new Error("Edit the full text instead to stay within 20,000 characters.");
  return result;
}

export function clearHistoryText(listing: Listing): Listing {
  const previous = listing.dealerOption;
  return {
    ...listing,
    ...(previous && !activeOption(listing) && { dealerOption: {
      ...previous, quote: { ...previous.quote, source: "", reviewed: false }, detached: true as const,
    } }),
    history: listing.history.map((item) => item.quote.source
      ? { ...item, quote: { ...item.quote, source: "" } } : item),
  };
}

export type ImportEdits = {
  excluded: string[]; omitBudget: boolean; omitMail?: boolean; text: Map<string, string>;
  keepOlder?: string[]; skipEstimates?: string[];
};

// Never guess provenance by comparing digits. For older files only the
// existing pair can reliably identify a car. A deliberately excluded car or
// ceiling takes precedence over any earlier checkbox choice.
export function estimateChoice(plan: Plan, edits: ImportEdits, option: Scenario) {
  const { priceFrom, pairId, id } = option;
  const quote = typeof priceFrom === "object" && priceFrom;
  const paired = pairId && [...plan.listings, ...plan.archive?.map((row) => row.listing) ?? []]
    .find((row) => row.dealerOption?.id === pairId);
  if ((quote && edits.excluded.includes(quote.listingId)) || (paired && edits.excluded.includes(paired.offer.id)) ||
    (pairId && !paired && !quote && edits.excluded.length) || (priceFrom === "limit" && edits.omitBudget)) {
    return { locked: true, older: false, include: false };
  }
  const older = !priceFrom && !pairId && (edits.omitBudget || edits.excluded.length > 0);
  const include = older ? !!edits.keepOlder?.includes(id) : !edits.skipEstimates?.includes(id);
  return { locked: false, older, include };
}

// Make edits before a new record exists. Never copy the original transcript
// into the new quote's history or inherit buyer review on altered evidence.
export function restoreSelection(plan: Plan, edits: ImportEdits): Plan {
  const removed = new Set(edits.excluded);
  const listings = plan.listings.filter(({ offer }) => !edits.excluded.includes(offer.id)).map((item) => {
    const { offer } = item;
    const dealerOption = activeOption(item);
    const dealerText = edits.text.get(offer.id + ":dealer");
    const next = dealerOption && dealerText != null && dealerText !== dealerOption.quote.source ? {
      ...item, dealerOption: {
        ...dealerOption, detached: true as const, quote: { ...dealerOption.quote, reviewed: false, source: dealerText },
      },
    } : item;
    const source = edits.text.get(offer.id);
    if (next !== item || (source != null && source !== offer.quote?.source)) removed.add(offer.id);
    if (source == null || !offer.quote || source === offer.quote.source) {
      return next === item ? item : missingOption(next);
    }
    const edited = { ...offer, quote: { ...offer.quote, source, reviewed: false } };
    const updated = updateListing(item, { ...next, offer: edited });
    return { ...(dealerOption ? missingOption(updated) : updated), history: item.history };
  });
  const scenarios = plan.scenarios.filter((item) => estimateChoice(plan, edits, item).include);
  const copy: Plan = { ...plan, budget: edits.omitBudget ? null : plan.budget, listings, scenarios };
  if (!plan.shopping) return copy;
  if (edits.omitMail) {
    delete copy.shopping;
    return protectRemovedEvidence(plan, copy);
  }
  return forgetConversations(plan, copy, removed);
}
