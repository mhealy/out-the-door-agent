import type { Listing } from "./model";
import { referenceKey } from "./vehicleReference";

// A model name is never evidence that a price applies. It can contradict
// the stock number in another part of a reply. Keep private listing text
// on this device and never infer a different recipient from these clues.
const fields = /^(?:vehicle(?: quoted)?|car|(?:year\s*\/\s*)?make\s*\/\s*model|model)\s*[:=-]\s*/i;
const year = /^(?:19|20)\d{2}\b/;
const skip = /^(?:NEW|USED|DEALER|AWARD|SALES|TAX(?:ES)?|GOLD CUP|FINANCIAL|WARRANTY|CUSTOMER|MODEL YEAR|COMES WITH|IS|HAS|WILL|OFFERS?)\b/;

function description(text: string, modelOnly = false) {
  let value = text.normalize("NFKC").toUpperCase().replace(/[‑‐–—−]/g, "-")
    .replace(/^(?:NEW|USED|CERTIFIED(?: PRE[ -]OWNED)?|CPO|PRE[ -]OWNED)\s+/, "");
  const date = value.match(year)?.[0];
  value = value.replace(year, "").trim().replace(/^MAZDA(?=\d)/, "MAZDA ");
  if (skip.test(value)) return;
  const brand = !modelOnly && value.match(/^(LAND ROVER|MERCEDES[ -]BENZ|[A-Z][A-Z-]+)\s+/);
  if (brand) value = value.slice(brand[0].length);
  if (!value || skip.test(value)) return;
  const model = value.match(/^(?:MODEL [A-Z0-9]+|GRAND [A-Z]+|[A-Z]{1,4} \d+[A-Z]*|[A-Z0-9]+(?:-[A-Z0-9]+)*)\b/)?.[0];
  if (!model) return;
  const make = brand ? brand[1].replace(/[ -]/g, "").replace(/^VW$/, "VOLKSWAGEN") : "";
  return { date, make, model: model.replace(/[ -]/g, "") };
}

type Car = Pick<Listing, "vehicle" | "offer">;

export function vehicleConflict(car: Car, source = car.offer.quote?.source) {
  if (!source) return;
  const saved = description(car.vehicle.trim());
  for (const original of source.split(/[\r\n]+/)) {
    const line = original.trim().slice(0, 160);
    const stock = line.match(/^(?:inventory\s*(?:number|no\.?)?\s*[:#]|#)\s*([a-z0-9][a-z0-9._/-]*)/i);
    if (stock && /\d/.test(stock[1]) && /[a-z]/i.test(stock[1]) && car.offer.reference &&
      referenceKey(stock[1].replace(/\.$/, "")) !== referenceKey(car.offer.reference)) return line;
    if (!saved) continue;
    const field = line.match(fields)?.[0];
    const value = field ? line.slice(field.length) : line.replace(/^(?:(?:cash )?(?:price|quote|offer|worksheet) for (?:a |the )?)/i, "");
    const modelOnly = !!field && /^model\b/i.test(field) && !year.test(value) &&
      !value.toUpperCase().startsWith(saved.make + " ");
    const written = description(value, modelOnly);
    if (!written || (!field && !written.date)) continue;
    // A buyer may have entered only “Civic Sport”, or the dealer may
    // have shortened the model field in the same way. Ignore trim here.
    if (!saved.date && saved.make === written.model || !written.date && written.make === saved.model) continue;
    if (saved.date && written.date && saved.date !== written.date ||
        saved.make && written.make && saved.make !== written.make ||
        saved.model !== written.model) return line;
  }
}

export function vehicleWarning(car: Car, line: string) {
  return "The dealer wrote “" + line + "”. Your saved car is " + car.vehicle +
    (car.offer.reference ? " (" + car.offer.reference + ")" : "") + ". Check the vehicle before using this price.";
}
