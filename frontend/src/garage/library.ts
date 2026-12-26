import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { z } from "zod";

import { blankPlan, exampleId, listingSchema, planSchema, type Listing, type Plan } from "./model";
import { portable } from "./edition";
import { ConflictError, nextRevision, TabLibrary } from "./tabLibrary";
export { ConflictError };

const tab = portable ? new TabLibrary() : undefined;

interface GarageDB extends DBSchema {
  purchases: { key: string; value: unknown };
}

export type Library = { plans: Plan[]; unreadable: number };
export type Recovery = { candidate: Plan | null; file: string | null };

let connection: Promise<IDBPDatabase<GarageDB>> | undefined;
function openGarage() {
  // Version 1 clients strip messages from a purchase when saving. Retain
  // the same records and prevent those clients from writing older shapes.
  connection ??= openDB<GarageDB>("out-the-door", 2, {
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
  const source = z.object({ listings: z.array(z.unknown()).max(25) }).safeParse(record);
  if (!source.success) return null;
  const valid: Listing[] = [];
  for (const row of source.data.listings) {
    const parsed = listingSchema.safeParse(row);
    if (parsed.success) valid.push(parsed.data);
  }
  const unique = valid.filter(({ offer }) => valid.filter((v) => v.offer.id === offer.id).length === 1);
  if (!unique.length) return null;
  for (const { offer } of unique) {
    if (offer.quote) offer.quote.reviewed = false;
  }
  return planSchema.parse({ ...blankPlan(), name: "Recovered purchase", listings: unique });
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

async function persist(plan: Plan, remove: boolean): Promise<Plan> {
  const valid = planSchema.parse(plan);
  const db = await openGarage();
  const tx = db.transaction("purchases", "readwrite");
  const current = planSchema.optional().safeParse(await tx.store.get(valid.id));
  if (!current.success) throw new ConflictError("This purchase needs recovery. Open My garage to review your options.");
  const next = nextRevision(valid, current.data, remove);
  if (remove) await tx.store.delete(valid.id);
  else await tx.store.put(next);
  await tx.done;
  return next;
}

export async function save(plan: Plan) {
  return tab ? tab.save(plan) : persist(plan, false);
}

export async function forget(plan: Plan) {
  if (tab) return tab.remove(plan);
  await persist(plan, true);
}

export function backup(plan: Plan) {
  // Older releases cannot round-trip correspondence. Don't let a downgrade
  // appear to restore a complete purchase while silently dropping it.
  const version = plan.listings.some((item) => item.draft || item.messages?.length) ? 2 : 1;
  return JSON.stringify({
    format: "out-the-door", version, plan: planSchema.parse(plan),
  }, null, 2);
}

const backupSchema = z.object({
  format: z.literal("out-the-door"),
  version: z.literal([1, 2]),
  plan: planSchema,
});

export function readBackup(text: string): Plan {
  const { plan } = backupSchema.parse(JSON.parse(text));
  // Restore into a fresh record, including when the original still exists.
  return { ...plan, id: crypto.randomUUID(), revision: 0 };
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
