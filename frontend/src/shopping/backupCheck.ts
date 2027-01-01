import { z } from "zod/mini";
import { backup, backupCheckKey, backupSchema, loadLibrary } from "../garage/library";
import type { Plan } from "../garage/model";

// This is a reminder about a past file check. It is never approval, a
// guarantee that the file still exists or authority over the paired account.
const stamp = z.object({
  revision: z.int().check(z.nonnegative()), updated: z.iso.datetime(), at: z.iso.datetime(),
});

export function lastCheck(plan: Plan) {
  try {
    const stored = localStorage.getItem(backupCheckKey(plan.id));
    if (!stored) return;
    const value = stamp.parse(JSON.parse(stored));
    if (value.revision > plan.revision || Date.parse(value.at) > Date.now()) return;
    return { at: value.at, current: value.revision === plan.revision && value.updated === plan.updated };
  } catch { return; }
}

export type BackupMatch = "match" | "temporary" | "stale" | "other" | "older" | "invalid" | "different";

export async function checkBackup(plan: Plan, file: File): Promise<BackupMatch> {
  if (!file.size || file.size > 50 * 1024 * 1024) return "invalid";
  let text;
  try {
    text = await file.text();
    const input = backupSchema.parse(JSON.parse(text)).plan;
    if (input.id !== plan.id) return "other";
    if (input.revision < plan.revision) return "older";
    // Compare the full export. A matching ID and revision can hide deleted
    // messages, modified figures, changed stops or unrecognized fields.
    if (text !== backup(plan)) return "different";
  } catch { return "invalid"; }
  const latest = (await loadLibrary()).plans.find((item) => item.id === plan.id);
  if (!latest || backup(latest) !== text) return "stale";
  try {
    const { revision, updated } = plan;
    localStorage.setItem(backupCheckKey(plan.id), JSON.stringify({ revision, updated, at: new Date().toISOString() }));
    return "match";
  } catch { return "temporary"; }
}
