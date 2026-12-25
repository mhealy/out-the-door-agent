import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { z } from "zod";

import { exampleId, planSchema, type Plan } from "./model";

interface GarageDB extends DBSchema {
  purchases: { key: string; value: Plan };
}

let connection: Promise<IDBPDatabase<GarageDB>> | undefined;
function openGarage() {
  connection ??= openDB<GarageDB>("out-the-door", 1, {
    upgrade(db) { db.createObjectStore("purchases", { keyPath: "id" }); },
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

export async function loadPlans(): Promise<Plan[]> {
  const db = await openGarage();
  const stored = await db.getAll("purchases");
  return stored.map((p) => planSchema.parse(p)).sort((a, b) => b.updated.localeCompare(a.updated));
}

export class ConflictError extends Error {}

async function persist(plan: Plan, remove: boolean): Promise<Plan> {
  const valid = planSchema.parse(plan);
  const db = await openGarage();
  const tx = db.transaction("purchases", "readwrite");
  const current = await tx.store.get(valid.id);
  if (!current && (remove || valid.revision !== 0)) {
    throw new ConflictError("This purchase was deleted in another tab. Reopen your garage.");
  }
  if (current && current.revision !== valid.revision) {
    throw new ConflictError("A newer version was saved in another tab. Reopen the purchase to see it.");
  }
  const next = { ...valid, revision: valid.revision + 1, updated: new Date().toISOString() };
  if (remove) await tx.store.delete(valid.id);
  else await tx.store.put(next);
  await tx.done;
  return next;
}

export function save(plan: Plan) {
  return persist(plan, false);
}

export async function forget(plan: Plan) {
  await persist(plan, true);
}

export function backup(plan: Plan) {
  return JSON.stringify({
    format: "out-the-door", version: 1, plan: planSchema.parse(plan),
  }, null, 2);
}

const backupSchema = z.object({
  format: z.literal("out-the-door"),
  version: z.literal(1),
  plan: planSchema,
});

export function readBackup(text: string): Plan {
  const { plan } = backupSchema.parse(JSON.parse(text));
  // Restore into a fresh record, including when the original still exists.
  return { ...plan, id: crypto.randomUUID(), revision: 0 };
}

export const lastPlanKey = "otd:last-plan";
export function rememberedPlan(): string {
  try { return localStorage.getItem(lastPlanKey) ?? ""; }
  catch { return ""; }
}

export function remember(id: string) {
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
