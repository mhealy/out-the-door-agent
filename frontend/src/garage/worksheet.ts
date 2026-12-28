import { blankQuote, type Listing, type Quote } from "./model";

export function changed(previous: Listing, patch: Partial<Listing>): Listing {
  const next = { ...previous, ...patch };
  const reset = next.dealer !== previous.dealer || next.vehicle !== previous.vehicle ||
    next.color !== previous.color || next.offer.reference !== previous.offer.reference;
  if (reset && next.offer.quote?.reviewed) {
    next.offer = { ...next.offer, quote: { ...next.offer.quote, reviewed: false } };
  }
  return next;
}

export function applyReading(listing: Listing, reading: {
  quote: Quote; reference: string; advertised_price?: string | null;
}): Listing {
  const charges = [...reading.quote.charges];
  for (const empty of blankQuote().charges) {
    if (charges.length < 32 && !charges.some((item) => item.kind === empty.kind)) charges.push(empty);
  }
  return {
    ...listing,
    offer: {
      ...listing.offer, reference: listing.offer.reference.trim() || reading.reference,
      advertised_price: listing.offer.advertised_price ?? reading.advertised_price ?? null,
      quote: { ...reading.quote, charges, reviewed: false },
    },
  };
}

export function validateDocument(raw: string) {
  const text = raw.trim();
  if (!text || text.includes("\0") || text.includes("\uFFFD")) {
    throw new Error("No readable text found. Paste the quote or enter the amounts manually.");
  }
  if (text.length > 20_000) throw new Error("Use a single quote under 20,000 characters. Paste just the relevant pages.");
  return text;
}

export function exportRows(rows: (string | null)[][]) {
  const field = (value: string | null) => {
    const text = value ?? "";
    const safe = /^[\s\u0000-\u001f]*[=+\-@＝＋－＠]/.test(text) || /^[\t\r\n]/.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  return rows.map((row) => row.map(field).join(",") + "\r\n").join("");
}
