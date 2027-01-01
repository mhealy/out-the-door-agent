import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { z } from "zod/mini";
import { holdPrice } from "../shopping/schema";
import { changedApproval } from "../shopping/evidence";
import { missingFile } from "../shopping/fileHint";
import { needsCurrentReader, needsLayoutCheck } from "../shopping/replyHistory";

import {
  archivedSchema, blankPlan, exampleId, listingSchema, offerLimit, planSchema, type Archived, type Listing, type Plan,
} from "./model";
import { portable } from "./edition";
import { ConflictError, checkOrigin, localRecord, nextRevision, TabLibrary, type RestoreOrigin } from "./tabLibrary";
export { ConflictError };

const tab = portable ? new TabLibrary() : undefined;

interface GarageDB extends DBSchema {
  purchases: { key: string; value: unknown };
}

export type Library = { plans: Plan[]; unreadable: number };
export type Recovery = { candidate: Plan | null; file: string | null };

let connection: Promise<IDBPDatabase<GarageDB>> | undefined;
// A client that can't read a newer backup must not rewrite its fields in a
// shared garage either. Upgrading closes older writers without moving records.
const backupVersions = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13] as const;
const garageVersion = Math.max(...backupVersions);

function openGarage() {
  connection ??= openDB<GarageDB>("out-the-door", garageVersion, {
    upgrade(db, old) {
      if (!old) db.createObjectStore("purchases", { keyPath: "id" });
    },
    blocking() {
      void connection?.then((db) => db.close());
      connection = undefined;
    },
    terminated() { connection = undefined; },
  }).catch((reason) => {
    connection = undefined;
    throw reason;
  });
  return connection;
}

export async function loadLibrary(): Promise<Library> {
  if (tab) return { plans: tab.all(), unreadable: 0 };
  const db = await openGarage();
  const stored = await db.getAll("purchases");
  const plans: Plan[] = [];
  for (const row of stored) {
    const parsed = planSchema.safeParse(row);
    if (parsed.success) plans.push(parsed.data);
  }
  plans.sort((a, b) => b.updated.localeCompare(a.updated));
  return { plans, unreadable: stored.length - plans.length };
}

function recoverOffers(record: unknown): Plan | null {
  const candidates = z.catch(z.array(z.unknown()).check(z.maxLength(offerLimit)), []);
  const source = z.object({ listings: candidates, archive: candidates, shopping: z.optional(z.unknown()),
    contactLimits: z.optional(z.unknown()), outreach: z.optional(z.unknown()) }).safeParse(record);
  if (!source.success) return null;
  const active: Listing[] = [];
  const archived: Archived[] = [];
  for (const row of source.data.listings) {
    const parsed = listingSchema.safeParse(row);
    if (parsed.success) active.push(parsed.data);
  }
  for (const row of source.data.archive) {
    const parsed = archivedSchema.safeParse(row);
    if (parsed.success) archived.push(parsed.data);
  }
  const all = [...active, ...archived.map((item) => item.listing)];
  const unique = (item: Listing) => all.filter((v) => v.offer.id === item.offer.id).length === 1;
  const listings = active.filter(unique);
  const archive = archived.filter((item) => unique(item.listing));
  if (!listings.length && !archive.length) return null;
  const purchase = { ...blankPlan(), name: "Recovered purchase", listings, archive };
  // Recover offers independently of damaged mail. When we cannot establish
  // which cars it affected, require new terms before trusting any old price.
  const original = planSchema.safeParse({ ...purchase, shopping: source.data.shopping });
  for (const item of all) {
    const { offer, dealerOption } = item;
    if (source.data.shopping != null && (!original.success || holdPrice(original.data, offer.id))) {
      item.needsNewQuote = true;
      if (dealerOption) dealerOption.needsNewQuote = true;
    }
    if (dealerOption) {
      dealerOption.quote.reviewed = false;
      dealerOption.detached = true;
      dealerOption.id = crypto.randomUUID();
    }
    if (offer.quote) offer.quote.reviewed = false;
  }
  // With incomplete contact history, recover prices for review only.
  const mail = source.data.shopping != null || source.data.contactLimits != null || source.data.outreach != null;
  return planSchema.parse(mail ? { ...purchase, outreach: "stopped" } : purchase);
}

// Read raw records only for an explicit recovery request. Never return
// unparsed content to the normal garage cache or the comparison API.
export async function readRecovery(): Promise<Recovery[]> {
  if (tab) return [];
  const records = await (await openGarage()).getAll("purchases");
  return records.filter((record) => !planSchema.safeParse(record).success).map((record) => {
    let file = null;
    try {
      file = JSON.stringify({ format: "out-the-door-recovery", version: 1, record }, null, 2);
    } catch { /* Structured clones can include values JSON cannot serialize. */ }
    return { file, candidate: recoverOffers(record) };
  });
}

async function persist(plan: Plan, remove: boolean, independent?: readonly string[], origin?: RestoreOrigin): Promise<Plan> {
  const valid = planSchema.parse(plan);
  const db = await openGarage();
  const tx = db.transaction("purchases", "readwrite");
  // Check and insert in one transaction, including when the old and new
  // records have different IDs. Another tab can update the original.
  if (origin) checkOrigin(origin, await tx.store.get(origin.id));
  const current = z.optional(planSchema).safeParse(await tx.store.get(valid.id));
  if (!current.success) throw new ConflictError("This purchase needs recovery. Open My garage to review your options.");
  const next = nextRevision(valid, current.data, remove, independent);
  if (remove) await tx.store.delete(valid.id);
  else await tx.store.put(next);
  await tx.done;
  return next;
}

export async function save(plan: Plan, independent?: readonly string[], origin?: RestoreOrigin) {
  return tab ? tab.save(plan, independent, origin) : persist(plan, false, independent, origin);
}

export const backupCheckKey = (id: string) => "otd:backup-check:" + id;

export async function forget(plan: Plan) {
  if (tab) return tab.remove(plan);
  await persist(plan, true);
  try { localStorage.removeItem(backupCheckKey(plan.id)); } catch { /* Storage is disabled. */ }
}

export function backup(original: Plan) {
  const plan = planSchema.parse(original);
  // Older releases cannot round-trip the archive or correspondence. Don't let a downgrade
  // appear to restore a complete purchase while silently dropping it.
  const items = [...plan.listings, ...(plan.archive ?? []).map((row) => row.listing)];
  const responses = items.some((item) => item.messages?.some(({ outcome }) =>
    outcome && ["confirmed", "withdrawn", "sold"].includes(outcome.kind)));
  const twoPrices = items.some((item) => item.dealerOption || item.history.some((h) => h.dealerFinance)) ||
    plan.scenarios.some((scenario) => scenario.pairId);
  const protectedMail = plan.shopping?.held.some(({ message }) => needsCurrentReader(message)) ||
    plan.shopping?.threads.some((thread) => thread.messages.some(needsCurrentReader));
  const box = plan.shopping;
  // An earlier reader can offer to file a held historical message as new.
  const requireEvidence = box && (box.held.some(({ message }) =>
    message.copiedRequest || message.formatting || message.decision === "superseded") ||
    // Older readers can lose a confirmation on selective restore, or
    // answer an earlier message after a dealer request was set aside.
    box.threads.some((thread) => thread.messages.some((mail) =>
      mail.confirmationOf || mail.formatting || needsLayoutCheck(mail, thread) ||
      mail.decision === "ignored" && (thread.draft?.source === mail.id || thread.skipped === mail.id ||
        thread.outgoing.some((item) => item.source === mail.id))) ||
      changedApproval(box, thread, items.find((item) => item.offer.id === thread.listingId))));
  const checks = plan.shopping?.checkIssue || plan.shopping?.cleared || plan.contactLimits || plan.outreach || items.some((item) => item.noOutreach) ||
    plan.shopping?.threads.some((t) => t.readOnly || t.garageCount) || plan.scenarios.some((s) => s.priceFrom) ||
    items.some((row) => row.needsNewQuote || row.dealerOption?.needsNewQuote) ||
    plan.shopping?.held.some(({ message }) => message.incomplete || message.priceChecks?.length || message.contactPause || missingFile(message)) ||
    plan.shopping?.threads.some((t) => t.messages.some((m) => m.priceChecks?.length || m.contactPause || m.fileReview || missingFile(m)));
  const version: typeof backupVersions[number] = requireEvidence ? 13 : checks ? 12 : protectedMail ? 11 :
    plan.shopping ? 10 : items.some((item) => item.inventory) ? 9 :
    twoPrices ? 8 : items.some((item) => item.replies?.length) ? 7 : items.some((item) => item.checkLatest) ? 6 :
    items.some((item) => item.draft?.match || item.history.some((row) => row.filedEarlier)) ? 5 : responses ? 4 :
    plan.archive?.length ? 3 : items.some((item) => item.draft || item.messages?.length) ? 2 : 1;
  return JSON.stringify({
    format: "out-the-door", version, plan,
  }, null, 2);
}

export const backupSchema = z.object({
  format: z.literal("out-the-door"),
  version: z.literal(backupVersions),
  plan: planSchema,
});

function restoredPlan(file: Plan): Plan {
  const plan = { ...file, id: crypto.randomUUID(), revision: 0 };
  // Restore into a fresh record, including when the original still exists.
  // A backup cannot grant mail access or carry approval into a new purchase.
  if (plan.shopping?.mode === "connected") {
    plan.shopping = { ...plan.shopping, mode: "copy", phase: "stopped",
      threads: plan.shopping.threads.map(({ draft, previousDraft, ...thread }) => thread) };
  }
  return plan;
}

export function readBackup(text: string) {
  return restoredPlan(backupSchema.parse(JSON.parse(text)).plan);
}

export type BackupPreview = { file: Plan; copy: Plan; origin: RestoreOrigin };

export async function openBackup(text: string): Promise<BackupPreview> {
  const { plan: file } = backupSchema.parse(JSON.parse(text));
  const { id } = file;
  const stored = tab ? tab.get(id) : await (await openGarage()).get("purchases", id);
  return { file, copy: restoredPlan(file), origin: { id, current: localRecord(stored) } };
}

export const lastPlanKey = "otd:last-plan";
export function rememberedPlan(): string {
  if (portable) return "";
  try { return localStorage.getItem(lastPlanKey) ?? ""; }
  catch { return ""; }
}

export function remember(id: string) {
  if (portable) return;
  try { localStorage.setItem(lastPlanKey, id || exampleId); }
  catch { /* The URL still identifies this purchase when storage is restricted. */ }
}

export function download(content: string, filename: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
