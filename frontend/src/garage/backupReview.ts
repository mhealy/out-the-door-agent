import { holdPrice, savedCars } from "../shopping/priceHolds";
import type { Thread } from "../shopping/schema";
import type { BackupPreview } from "./library";
import type { Listing, Plan } from "./model";
import { missingOption } from "./paymentOptions";

// Compare the parsed file before redaction, changing its ID or disabling a
// connected inbox. Buyer-only settings cannot settle a dealer decision.
function listingTerms({ notes, miles_away, url, updated, quoteAt, ...terms }: Listing) {
  return { ...terms, quoteAt: quoteAt ?? updated };
}

function evidence({ name, updated, revision, budget, scenarios, listings, archive, ...records }: Plan) {
  return JSON.stringify({ ...records, listings: listings.map(listingTerms),
    archive: archive?.map(({ listing, ...entry }) => ({ ...entry, listing: listingTerms(listing) })) });
}

export function backupStatus({ file, origin: { current } }: BackupPreview) {
  if (current === undefined) return "unknown";
  if (current === null) return "unreadable";
  if (JSON.stringify(file) === JSON.stringify(current)) return "match";
  if (evidence(file) === evidence(current)) return "settings";
  return file.revision < current.revision ? "older" : "different";
}

function threadPrices(plan: Plan, id: string) {
  const thread = plan.shopping?.threads.find((item) => item.listingId === id);
  if (!thread) return;
  // A buyer can end contact without invalidating an existing written offer.
  const { closed, draft, previousDraft, skipped, readOnly, ...terms } = thread;
  return JSON.stringify(terms);
}

// An unrelated offer may still be complete. Match it by the existing
// listing ID and its entire evidence, including the side of the archive.
// The local purchase might have a cross-car notice even if this particular
// conversation hasn't changed. Evaluate that before any buyer exclusions.
export function pricesAtRisk({ file, origin: { current } }: BackupPreview) {
  const all = savedCars(file);
  if (!current || file.location !== current.location || file.shopping?.zip !== current.shopping?.zip) {
    return new Set(all.map((row) => row.offer.id));
  }
  const local = savedCars(current);
  const archived = (plan: Plan, id: string) => plan.archive?.find((item) => item.listing.offer.id === id);
  const held = new Set<string>();
  for (const item of all) {
    const { id } = item.offer;
    const saved = local.find((row) => row.offer.id === id);
    const prior = archived(file, id), now = archived(current, id);
    if (!saved || prior?.reason !== now?.reason || prior?.at !== now?.at || holdPrice(current, id) ||
        JSON.stringify(listingTerms(item)) !== JSON.stringify(listingTerms(saved)) ||
        threadPrices(file, id) !== threadPrices(current, id)) held.add(id);
  }
  return held;
}

function unconfirmed(item: Listing, affected: Set<string>): Listing {
  const { draft, ...kept } = item;
  if (!affected.has(item.offer.id)) return kept;
  const { quote } = kept.offer;
  const held = missingOption(kept);
  if (quote) held.offer = { ...kept.offer, quote: { ...quote, reviewed: false } };
  return held;
}

function historyOnly({ draft, previousDraft, ...thread }: Thread, affected: Set<string>): Thread {
  if (!affected.has(thread.listingId)) return thread;
  // An earlier pending price must not become "new" just because the car
  // wasn't approved at backup time. Keep the text in conversation history.
  return { ...thread, messages: thread.messages.map((mail) =>
    mail.decision === "pending" || mail.decision === "ignored" ? { ...mail, decision: "superseded" } : mail) };
}

// A missing message could affect several sellers. Keep the old evidence,
// without merging any text, addresses or decisions from the local record.
// Apply these holds after the buyer's exclusions and before first save.
export function forReference(plan: Plan, affected: Set<string>): Plan {
  const copy: Plan = {
    ...plan,
    name: ("Backup · " + plan.name).slice(0, 120).trimEnd(),
    listings: plan.listings.map((item) => unconfirmed(item, affected)),
    archive: plan.archive?.map((row) => ({ ...row, listing: unconfirmed(row.listing, affected) })),
  };
  if (plan.shopping) {
    copy.shopping = { ...plan.shopping, phase: "stopped",
      // An unfiled sender could be linked to a different car later. Keep
      // the reason and message, without offering them as a fresh reply.
      held: plan.shopping.held.map((item) => item.reason === "stranger" || item.reason === "redirect" ?
        { ...item, message: { ...item.message, decision: "superseded" } } : item),
      threads: plan.shopping.threads.map((thread) => historyOnly(thread, affected)) };
  } else copy.outreach = "stopped";
  return copy;
}
