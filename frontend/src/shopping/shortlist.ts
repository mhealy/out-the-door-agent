import { blankListing, offerLimit, type Listing, type Plan } from "../garage/model";
import { referenceKey, vinWarning } from "../garage/vehicleReference";
import { controlText, referenceSchema, type Thread } from "./schema";
import { changeBox, mailbox, newContact } from "./workflow";

// Only the buyer supplies contacts. No suggested addresses, matching on dealer
// names or merging new rows into saved listings that may carry quote evidence.
export function prepareContacts(plan: Plan, selected: ReadonlyMap<string, string>, input: string, vehicle: string) {
  const box = mailbox(plan);
  if (box.phase !== "active" || !["connected", "manual"].includes(box.mode)) {
    throw new Error("Choose an active shopping inbox.");
  }
  if (input.length > 16_000) throw new Error("Use a shorter list of up to " + offerLimit + " dealers.");
  const listings = [...plan.listings];
  const created: Thread[] = [];
  const threads = [...box.threads];
  const staged = { ...plan, listings, shopping: { ...box, threads } };
  function stage(car: Listing, address: string) {
    if (threads.length >= offerLimit) throw new Error("A purchase can have up to " + offerLimit + " contacts.");
    const warning = vinWarning(car.offer.reference, car.vehicle);
    if (warning) throw new Error(warning);
    const entry = newContact(staged, car.offer.id, address);
    created.push(entry);
    threads.push(entry);
  }

  for (const [id, email] of selected) {
    if (!email.trim()) continue;
    const existing = listings.find((item) => item.offer.id === id);
    if (!existing) throw new Error("This saved listing is no longer available.");
    try { stage(existing, email); }
    catch (error) { throw detail(existing.dealer, error); }
  }
  input.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    try {
      if (listings.length >= offerLimit) throw new Error("A purchase can have up to " + offerLimit + " cars.");
      const columns = line.split(line.includes("\t") ? "\t" : "|");
      if (![3, 4].includes(columns.length) || line.includes("\t") && line.includes("|")) {
        throw new Error("Use dealer, stock number, email and optional vehicle separated by tabs or |.");
      }
      if (controlText.test(line) || controlText.test(vehicle)) throw new Error("Remove hidden characters.");
      const [dealer, raw, email, model] = columns.map((cell) => cell.trim());
      const name = model || vehicle.trim();
      if (!dealer || dealer.length > 120) throw new Error("Give the dealer’s name in 120 characters or less.");
      if (!name || name.length > 120) throw new Error("Add a vehicle here or enter a shared vehicle of up to 120 characters.");
      const reference = referenceKey(raw);
      if (!referenceSchema.safeParse(reference).success) throw new Error("Use a single stock number or VIN without spaces.");
      const warning = vinWarning(raw, name);
      if (warning) throw new Error(warning);
      if (listings.some((item) => referenceKey(item.offer.reference) === reference) ||
        threads.some((item) => item.reference === reference)) {
        throw new Error(reference + " already appears in this purchase or list. Check that car separately.");
      }
      const car = blankListing();
      car.dealer = dealer;
      car.vehicle = name;
      car.offer.reference = reference;
      listings.push(car);
      stage(car, email);
    } catch (error) { throw detail("Line " + (i + 1), error); }
  });
  if (!created.length) throw new Error("Enter at least one dealer address.");
  return { plan: changeBox(staged, { threads }), created };
}

function detail(place: string, error: unknown) {
  return new Error(place + " · " + (error instanceof Error ? error.message : "Check this row."));
}
