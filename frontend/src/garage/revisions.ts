import type { Check } from "./api";
import { cents, chargeLabels, termsLabels, termsText, type Listing, type Quote } from "./model";
import { dateText, money } from "./ui";
import { referenceKey } from "./vehicleReference";

type Revision = Listing["history"][number];
type Difference = { label: string; from: string; to: string; cents: number | null };
type Amount = string | null | undefined;

export function sameVehicle(item: Listing, prior: Revision) {
  return item.dealer === prior.dealer && item.vehicle === prior.vehicle &&
    prior.reference !== undefined && referenceKey(item.offer.reference) === referenceKey(prior.reference);
}

function formatted(value: Amount) {
  if (value === undefined) return "Not listed";
  return value === null ? "Unknown" : money(value, true);
}

function indexedCharges(quote: Quote) {
  const charges = new Map<string, Quote["charges"][number]>();
  for (const line of quote.charges) {
    const name = line.kind + "/" + line.name.trim().toLowerCase().replace(/\s+/g, " ");
    // Keep repeated labels distinct. Pair occurrences in their stated order.
    let occurrence = 0;
    while (charges.has(`${name}/${occurrence}`)) occurrence++;
    charges.set(`${name}/${occurrence}`, line);
  }
  return charges;
}

const products = { unknown: "Not confirmed", listed: "Listed in quote", none: "None required" };

export function changes(prior: Quote, next: Quote, checked?: Check) {
  const result: Difference[] = [];

  function compare(label: string, from: string, to: string, delta: number | null = null) {
    if (from !== to) result.push({ label, from, to, cents: delta });
  }
  function amount(label: string, from: Amount, to: Amount) {
    const delta = from != null && to != null ? cents(to) - cents(from) : null;
    compare(label, formatted(from), formatted(to), delta);
  }

  amount("Written total", prior.claimed_otd, next.claimed_otd);
  compare("Purchase conditions", termsLabels[prior.terms], termsText(checked?.effective_terms ?? next.terms, checked?.restrictions));
  compare("Required add-ons", products[prior.addons], products[next.addons]);
  amount("Selling price", prior.selling_price, next.selling_price);
  const previous = indexedCharges(prior);
  const current = indexedCharges(next);
  for (const id of new Set([...previous.keys(), ...current.keys()])) {
    const before = previous.get(id);
    const after = current.get(id);
    const line = after ?? before!;
    amount(`${line.name} · ${chargeLabels[line.kind]}`, before?.amount, after?.amount);
  }
  const through = checked?.valid_through ?? next.expires_on;
  compare("Valid through", prior.expires_on ? dateText(prior.expires_on) : "Unknown",
    through ? dateText(through) : "Unknown");
  return result;
}
