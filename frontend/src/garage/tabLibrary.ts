import { retainLinkedHolds } from "./linkedChanges";
import { planSchema, type Plan } from "./model";

export class ConflictError extends Error {}

// Keep this snapshot in the import dialog only. A missing record and an
// unreadable one require different treatment when assessing a backup.
export type RestoreOrigin = { id: string; current: Plan | null | undefined };

export function localRecord(value: unknown) {
  if (value === undefined) return undefined;
  return planSchema.safeParse(value).data ?? null;
}

export function checkOrigin(origin: RestoreOrigin, stored: unknown) {
  // Compare normalized records. A revision or timestamp alone cannot
  // establish that this is still the purchase the buyer saw at preview.
  if (JSON.stringify(localRecord(stored)) !== JSON.stringify(origin.current)) {
    throw new ConflictError("The saved purchase changed during restore. Cancel and choose the file again.");
  }
}

// Both storage adapters use the same revision rules. IndexedDB calls this
// inside its write transaction. The portable version operates synchronously.
export function nextRevision(plan: Plan, current: Plan | undefined, remove: boolean, independent?: readonly string[]) {
  if (!current && (remove || plan.revision !== 0)) {
    throw new ConflictError("This purchase was deleted. Reopen your garage.");
  }
  if (current && current.revision !== plan.revision) {
    throw new ConflictError("A newer version was saved. Reopen the purchase to see it.");
  }
  const protectedPlan = current && !remove ? retainLinkedHolds(current, plan, independent) : plan;
  return { ...protectedPlan, revision: plan.revision + 1, updated: new Date().toISOString() };
}

// Browsers disagree on storage isolation for file: URLs. Do not expose
// personal data to other files through a shared origin or rely on persistence.
export class TabLibrary {
  private records = new Map<string, Plan>();

  all() {
    return structuredClone(Array.from(this.records.values())).reverse();
  }

  get(id: string) {
    return structuredClone(this.records.get(id));
  }

  save(plan: Plan, independent?: readonly string[], origin?: RestoreOrigin) {
    if (origin) checkOrigin(origin, this.records.get(origin.id));
    const next = nextRevision(planSchema.parse(plan), this.records.get(plan.id), false, independent);
    this.records.delete(next.id);
    this.records.set(next.id, next);
    return structuredClone(next);
  }

  remove(plan: Plan) {
    nextRevision(plan, this.records.get(plan.id), true);
    this.records.delete(plan.id);
  }
}
