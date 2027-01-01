import { retainLinkedHolds } from "./linkedChanges";
import { planSchema, type Plan } from "./model";

export class ConflictError extends Error {}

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

  save(plan: Plan, independent?: readonly string[]) {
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
