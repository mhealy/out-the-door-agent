import { z } from "zod";

import { amountSchema, cents } from "../garage/model";
import { request } from "../garage/transport";

const source = z.enum(["sample", "dealer", "autodev"]);
const group = z.enum(["match", "check", "outside"]);
const status = z.enum(["ok", "partial", "disabled", "unavailable", "rate_limited", "quota", "invalid", "access", "unsupported_area"]);
const count = z.number().int().nonnegative();
const bounded = z.string().trim().min(1).max(60);
const zip = z.string().regex(/^[0-9]{5}$/);
const amount = amountSchema.refine((value) => cents(value) > 0);
const year = z.number().int().min(1900).max(2100);
const reference = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9./_-]{0,39}$/);
export const vinPattern = /^[A-HJ-NPR-Z0-9]{17}$/i;
const time = z.iso.datetime({ offset: true });
const choice = z.object({
  min_year: year.nullable(), max_year: year.nullable(),
  make: bounded.nullable(), model: bounded.nullable(), trim: bounded.nullable(),
}).refine((v) => Object.values(v).some(Boolean) && (!v.min_year || !v.max_year || v.min_year <= v.max_year));
const filters = z.object({
  zip_code: zip, radius: z.number().int().min(1).max(500), under_radius: z.boolean(),
  condition: z.enum(["any", "new", "used", "cpo"]), max_mileage: count.max(9999999).nullable(),
  choices: z.array(choice).max(3), body: bounded.nullable(), reference: reference.nullable(),
  reference_kind: z.enum(["auto", "stock", "vin"]).default("auto"),
  price_basis: z.enum(["ad", "otd"]), price_limit: amount.nullable(), under_price: z.boolean(),
  required: z.array(bounded).max(10), preferred: z.array(bounded).max(10), avoided: z.array(bounded).max(10),
  exterior: bounded.nullable(), avoid_interior: bounded.nullable(),
}).refine((f) => f.reference_kind === "auto" ||
  !!f.reference && (f.reference_kind === "stock" || vinPattern.test(f.reference)));
export const searchSchema = z.object({ source, filters, pages: z.number().int().min(1).max(3) });
export type Source = z.infer<typeof source>;
export type Group = z.infer<typeof group>;
export type Search = z.infer<typeof searchSchema>;
export type Filters = Search["filters"];
export type Choice = Filters["choices"][number];

const sourceInfo = z.object({
  dealer: z.boolean(), dealer_save: z.boolean(), autodev: z.boolean(), practice_zip: zip,
  autodev_budget: z.object({ limit: count.min(1).max(1000), remaining: count })
    .refine((v) => v.remaining <= v.limit).optional(),
});
export type Sources = z.infer<typeof sourceInfo>;

const ad = z.object({
  dealer_id: z.string().min(1).max(160).nullable(), listing_id: z.string().min(1).max(160),
  dealer: z.string().min(1).max(120).nullable(), city: bounded.nullable(), state: bounded.nullable(),
  dealer_zip: zip.nullable(), vin: z.string().regex(/^[A-HJ-NPR-Z0-9]{17}$/).nullable(), stock: reference.nullable(),
  year: year.nullable(), make: bounded.nullable(), model: bounded.nullable(), trim: bounded.nullable(),
  body: bounded.nullable(), condition: z.enum(["used", "new"]).nullable(), certified: z.boolean().nullable(),
  mileage: count.nullable(), exterior: bounded.nullable(), interior: bounded.nullable(),
  features: z.array(bounded).max(64), absent_features: z.array(bounded).max(64),
  price: amount.nullable(), price_terms: z.enum(["conditional", "unconditional", "unknown"]),
  price_note: z.string().max(300).nullable(), msrp: amount.nullable(),
  distance_miles: z.number().nonnegative().max(15000).nullable(),
  distance_basis: z.enum(["zip", "location", "sample"]).nullable(),
  availability: z.enum(["listed", "sold", "removed", "in_transit", "unknown"]), updated_at: time.nullable(),
  url: z.url({ protocol: /^https$/ }).max(2048).pipe(z.string().refine((text) => {
    const link = new URL(text);
    return !link.username && !link.password && !link.port;
  })).nullable(),
});
export type Ad = z.infer<typeof ad>;

export const candidateSchema = z.object({
  ad, group, confirmed: z.array(z.string()), missing: z.array(z.string()), conflicts: z.array(z.string()),
  preferences: z.array(z.string()), reviewable: z.boolean(), shared_vin: z.boolean(),
  equipment: z.record(bounded, z.enum(["listed", "absent", "unknown"])).default({}),
  conflicting_ads: z.boolean(), example_total: amount.nullable(),
}).refine((row) => row.group === (row.conflicts.length ? "outside" : row.missing.length ? "check" : "match"));
export type Candidate = z.infer<typeof candidateSchema>;

const impact = { matches: count, checks: count, example: count.nullable(), example_group: z.enum(["match", "check"]).nullable() };
const adjustment = z.discriminatedUnion("kind", [
  z.object({ ...impact, kind: z.literal("radius"), value: count.min(1).max(500) }),
  z.object({ ...impact, kind: z.literal("year"), value: year }),
  z.object({ ...impact, kind: z.literal("prefer"), value: bounded }),
]);
export type Adjustment = z.infer<typeof adjustment>;

const tally = { matches: count, checks: count };
const variant = z.object({ ...tally, year, trim: bounded });
const family = z.object({
  ...tally, make: bounded, model: bounded, variants: count, options: z.array(variant).max(12),
}).refine((m) => m.options.length === Math.min(m.variants, 12) &&
  m.options.reduce((n, v) => n + v.matches, 0) <= m.matches &&
  m.options.reduce((n, v) => n + v.checks, 0) <= m.checks);
const catalog = z.object({ models: count, unnamed: count, items: z.array(family).max(100) })
  .refine((table) => table.items.length === Math.min(table.models, 100));
export type Catalog = z.infer<typeof catalog>;

const results = z.object({
  source, status, observed_at: time, total: count.nullable(), pages: count,
  skipped: count, interrupted: status.nullable(), can_save: z.boolean(),
  results: z.object({
    rows: z.array(candidateSchema).max(180),
    counts: z.object({ match: count, check: count, outside: count }),
    repeated: count, distinct_vins: count, extend_to: count.nullable(), extend_count: count,
    alternatives: z.array(adjustment).max(12).default([]),
    catalog: catalog.nullable().default(null),
  }),
});
export type Report = z.infer<typeof results>;

const reviewSchema = z.object({
  state: z.union([status, z.enum(["ready", "changed", "blocked", "display_only", "not_found", "removed", "replaced"])]),
  can_save: z.boolean(), candidate: candidateSchema.nullable(), draft: z.string().max(6000).nullable(), observed_at: time,
});
export type Review = z.infer<typeof reviewSchema>;

function invalid(): never {
  throw new Error("We couldn’t verify these listings. Try the search again.");
}

export function readResults(value: unknown, expected: Source): Report {
  const result = results.safeParse(value);
  if (!result.success) return invalid();
  const report = result.data;
  const { rows, counts } = report.results;
  const models = report.results.catalog;
  if (models) {
    const total = models.items.reduce((n, m) => n + m.matches + m.checks, models.unnamed);
    if (total > counts.match + counts.check ||
      (models.models <= 100 && total !== counts.match + counts.check)) return invalid();
  }
  for (const edit of report.results.alternatives) {
    const leads = edit.matches + edit.checks;
    if (edit.matches < counts.match || leads < counts.match + counts.check ||
      leads > counts.match + counts.check + counts.outside ||
      (edit.example === null) !== (edit.example_group === null) ||
      (edit.example !== null && (!rows[edit.example] || rows[edit.example].group === "match" ||
        rows[edit.example].group === edit.example_group))) return invalid();
  }
  if (report.source !== expected || (report.can_save && (expected !== "dealer" || report.status !== "ok")) ||
    (expected !== "sample" && rows.some((row) => row.example_total || row.ad.distance_basis === "sample")) ||
    (!["ok", "partial"].includes(report.status) && rows.length) ||
    group.options.some((name) => Math.min(counts[name], 60) !== rows.filter((r) => r.group === name).length)) {
    return invalid();
  }
  return report;
}

export async function inventorySources() {
  const parsed = sourceInfo.safeParse(await request("/inventory/sources"));
  return parsed.success ? parsed.data : invalid();
}

export const sourceOptions = {
  queryKey: ["inventory-sources"], queryFn: inventorySources, retry: false, gcTime: 0,
  refetchOnWindowFocus: false, refetchOnReconnect: false,
};

export async function runSearch(search: Search, signal: AbortSignal, approved = false) {
  const fields = searchSchema.parse(search);
  if (fields.source === "autodev" && !approved) throw new Error("Review what goes to Auto.dev and confirm this search.");
  const report = await request("/inventory/search", { ...fields, allow_external: fields.source === "autodev" && approved }, signal);
  return readResults(report, fields.source);
}

export async function recheck(search: Search, previous: Ad) {
  if (search.source === "autodev") return invalid();
  const response = await request("/inventory/recheck", { search: searchSchema.parse(search), previous });
  const parsed = reviewSchema.safeParse(response);
  if (!parsed.success) return invalid();
  const result = parsed.data;
  if (result.can_save && (result.state !== "ready" || search.source !== "dealer")) return invalid();
  if (result.state === "ready" && (!result.candidate?.reviewable || !result.draft ||
    JSON.stringify(result.candidate.ad) !== JSON.stringify(previous))) return invalid();
  return result;
}
