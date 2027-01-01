import type { Listing, Plan } from "../garage/model";
import { referenceKey, vinWarning } from "../garage/vehicleReference";
import { fileSections } from "./fileSections";
import { savedCars } from "./priceHolds";
import type { IncomingMail } from "./schema";
import { pairedKeys, reviewedIdentifiers, writtenIdentifiers } from "./writtenIdentifiers";

export type VehicleCheck = { kind: "pair"; stock: string; vin: string };

const fullVin = /^[A-HJ-NPR-Z0-9]{17}$/;
const otherCar = /\b(?:another|other|different|second|alternate|alternative|replacement|previous|original|old)\s+(?:\w+\s+)?(?:vin|vehicle|car|stock|unit|option|model)\b/i;
const unrelated = /\b(?:instead of|belongs to|replace[ds]? by|trade[ -]?in|your trade|not for|doesn.t match)\b[^.!?\n]{0,60}\b(?:vin|stock)\b/i;
const wrongVin = /\bvin\b[^.!?\n]{0,70}\b(?:for your|belongs to|your trade|trade[ -]?in|instead|not this|wrong|incorrect)\b/i;
const unavailable = /\b(?:sold(?! with\b)|gone|no longer available|not available|swapped|replaced)\b/i;

function contradicts(car: Listing, pair: VehicleCheck) {
  const { inventory } = car;
  if (inventory && (inventory.vin && inventory.vin.toUpperCase() !== pair.vin ||
    inventory.stock && inventory.stock.toUpperCase() !== pair.stock)) return true;
  return reviewedIdentifiers(car).some(({ stocks, vins, loose }) =>
    [...stocks].some((id) => id !== pair.stock) || [...vins, ...loose].some((id) => id !== pair.vin));
}

// Stop on conflicts. One of each kind can go to the buyer for a check,
// never to auto-filing. The parser's guess cannot supply a missing number.
export function checkIdentifiers(plan: Plan, car: Listing, mail: IncomingMail, source: string,
  body: string, parsed: string): VehicleCheck | "conflict" | undefined {
  const key = referenceKey(car.offer.reference);
  const { stocks, vins, loose, labeled } = writtenIdentifiers(source);
  const ids = new Set([...stocks, ...vins, ...loose]);
  if (parsed) ids.add(referenceKey(parsed));
  if (!vins.size) return [...ids].some((id) => id !== key) ? "conflict" : undefined;
  const [vin] = vins;
  if (vins.size !== 1 || !fullVin.test(vin) || vinWarning("VIN " + vin, car.vehicle)) return "conflict";
  if (!stocks.size && ids.size === 1 && vin === key) return;
  const [stock] = stocks;
  if (stocks.size !== 1 || fullVin.test(stock) || ids.size !== 2 || !ids.has(key) ||
    (!labeled && stock !== key) || [otherCar, unrelated, wrongVin, unavailable].some((r) => r.test(source))) return "conflict";

  // A copied subject or a separate file cannot complete a pair.
  const file = mail.fileReview?.text;
  const files = mail.attachments > 1 ? fileSections(mail) : [file ?? ""];
  if (!files) return "conflict";
  const parts = file ? [body.slice(0, -file.length), ...files] : [body];
  if (!parts.some((part) => {
    const codes = writtenIdentifiers(part);
    return codes.stocks.has(stock) && codes.vins.has(vin) && (stock === key || codes.labeled);
  })) return "conflict";
  const pair = { kind: "pair", stock, vin } as const;
  if (contradicts(car, pair) || savedCars(plan).some((other) => other.offer.id !== car.offer.id &&
    (referenceKey(other.offer.reference) === vin || other.inventory?.vin?.toUpperCase() === vin ||
      pairedKeys(other).has(vin)))) return "conflict";
  return pair;
}
