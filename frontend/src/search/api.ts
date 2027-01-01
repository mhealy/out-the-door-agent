import { z } from "zod/mini";

import { amountSchema, cents } from "../garage/model";
import { request } from "../garage/transport";
import { features } from "./features";
import type { Sort } from "./sort";

const source = z.enum(["sample", "dealer", "autodev"]);
const group = z.enum(["match", "check", "outside"]);
export const pageSize = 60;
const fileLimit = 5000;
const status = z.enum(["ok", "partial", "disabled", "unavailable", "rate_limited", "quota", "invalid", "access", "unsupported_area"]);
const count = z.int().check(z.nonnegative());
const bounded = z.string().check(z.trim(), z.minLength(1), z.maxLength(60));
const zip = z.string().check(z.regex(/^[0-9]{5}$/));
const amount = amountSchema.check(z.refine((value) => cents(value) > 0));
const year = z.int().check(z.gte(1900), z.lte(2100));
const reference = z.string().check(z.regex(/^[A-Za-z0-9][A-Za-z0-9./_-]{0,39}$/));
export const vinPattern = /^[A-HJ-NPR-Z0-9]{17}$/i;
const time = z.iso.datetime({ offset: true });
const choice = z.object({
  min_year: z.nullable(year), max_year: z.nullable(year),
  make: z.nullable(bounded), model: z.nullable(bounded), trim: z.nullable(bounded),
}).check(z.refine((v) => Object.values(v).some(Boolean) && (!v.min_year || !v.max_year || v.min_year <= v.max_year)));
const filters = z.object({
  zip_code: zip, radius: z.int().check(z.gte(1), z.lte(500)), under_radius: z.boolean(),
  condition: z.enum(["any", "new", "used", "cpo"]), max_mileage: z.nullable(count.check(z.lte(9999999))),
  choices: z.array(choice).check(z.maxLength(3)), body: z.nullable(bounded), reference: z.nullable(reference),
  reference_kind: z._default(z.enum(["auto", "stock", "vin"]), "auto"),
  price_basis: z.enum(["ad", "otd"]), price_limit: z.nullable(amount), under_price: z.boolean(),
  required: z.array(bounded).check(z.maxLength(10)),
  preferred: z.array(bounded).check(z.maxLength(10)),
  avoided: z.array(bounded).check(z.maxLength(10)),
  exterior: z.nullable(bounded), avoid_interior: z.nullable(bounded),
}).check(z.refine((f) => f.reference_kind === "auto" ||
  !!f.reference && (f.reference_kind === "stock" || vinPattern.test(f.reference))));
export const searchSchema = z.object({ source, filters, pages: z.int().check(z.gte(1), z.lte(3)) });
export type Source = z.infer<typeof source>;
export type Group = z.infer<typeof group>;
export type Search = z.infer<typeof searchSchema>;
export type Filters = Search["filters"];
export type Choice = Filters["choices"][number];

const sourceInfo = z.object({
  dealer: z.boolean(), dealer_save: z.boolean(), autodev: z.boolean(), practice_zip: zip,
  autodev_budget: z.optional(z.object({
    limit: count.check(z.gte(1), z.lte(1000)), remaining: count,
  }).check(z.refine((v) => v.remaining <= v.limit))),
});
export type Sources = z.infer<typeof sourceInfo>;

const ad = z.object({
  dealer_id: z.nullable(z.string().check(z.minLength(1), z.maxLength(160))),
  listing_id: z.string().check(z.minLength(1), z.maxLength(160)),
  dealer: z.nullable(z.string().check(z.minLength(1), z.maxLength(120))), city: z.nullable(bounded), state: z.nullable(bounded),
  dealer_zip: z.nullable(zip), vin: z.nullable(z.string().check(z.regex(/^[A-HJ-NPR-Z0-9]{17}$/))), stock: z.nullable(reference),
  year: z.nullable(year), make: z.nullable(bounded), model: z.nullable(bounded), trim: z.nullable(bounded),
  body: z.nullable(bounded), condition: z.nullable(z.enum(["used", "new"])), certified: z.nullable(z.boolean()),
  mileage: z.nullable(count), exterior: z.nullable(bounded), interior: z.nullable(bounded),
  features: z.array(bounded).check(z.maxLength(64)), absent_features: z.array(bounded).check(z.maxLength(64)),
  price: z.nullable(amount), price_terms: z.enum(["conditional", "unconditional", "unknown"]),
  price_note: z.nullable(z.string().check(z.maxLength(300))), msrp: z.nullable(amount),
  distance_miles: z.nullable(z.number().check(z.nonnegative(), z.lte(15000))),
  distance_basis: z.nullable(z.enum(["zip", "location", "sample"])),
  availability: z.enum(["listed", "sold", "removed", "in_transit", "unknown"]), updated_at: z.nullable(time),
  url: z.nullable(z.pipe(z.url({ protocol: /^https$/ }).check(z.maxLength(2048)), z.string().check(z.refine((text) => {
    const link = new URL(text);
    return !link.username && !link.password && !link.port;
  })))),
});
export type Ad = z.infer<typeof ad>;

const assessment = {
  group, confirmed: z.array(z.string()), missing: z.array(z.string()), conflicts: z.array(z.string()), reviewable: z.boolean(),
};
function consistent(row: { group: Group; conflicts: string[]; missing: string[]; reviewable: boolean }) {
  return row.group === (row.conflicts.length ? "outside" : row.missing.length ? "check" : "match") &&
    !(row.reviewable && row.group === "outside");
}
export const candidateSchema = z.object({
  ad, ...assessment,
  reference_fit: z._default(z.nullable(z.enum(["exact", "unreported", "different"])), null),
  preferences: z.array(z.string()), shared_vin: z.boolean(),
  equipment: z._default(z.record(bounded, z.enum(["listed", "absent", "unknown"])), {}),
  conflicting_ads: z.boolean(), example_total: z.nullable(amount),
}).check(z.refine(consistent));
export type Candidate = z.infer<typeof candidateSchema>;
// A seller can publish conflicting prices under the same listing ID. Match
// the entire validated ad across different page reads of one revision.
export const adKey = (row: Candidate) => JSON.stringify(row.ad);

const impact = { matches: count, checks: count, example: z.nullable(count), example_group: z.nullable(z.enum(["match", "check"])) };
const adjustment = z.discriminatedUnion("kind", [
  z.object({ ...impact, kind: z.literal("radius"), value: count.check(z.gte(1), z.lte(500)) }),
  z.object({ ...impact, kind: z.literal("year"), value: year }),
  z.object({ ...impact, kind: z.literal("prefer"), value: bounded }),
]);
export type Adjustment = z.infer<typeof adjustment>;

const tally = { matches: count, checks: count };
const variant = z.object({ ...tally, year, trim: bounded });
const family = z.object({
  ...tally, make: bounded, model: bounded, variants: count, options: z.array(variant).check(z.maxLength(12)),
}).check(z.refine((m) => m.options.length === Math.min(m.variants, 12) &&
  m.options.reduce((n, v) => n + v.matches, 0) <= m.matches &&
  m.options.reduce((n, v) => n + v.checks, 0) <= m.checks));
const catalog = z.object({
  models: count, unnamed: count, items: z.array(family).check(z.maxLength(100)),
}).check(z.refine((table) => table.items.length === Math.min(table.models, 100)));
export type Catalog = z.infer<typeof catalog>;

const countsSchema = z.object({ match: count, check: count, outside: count });
const coverage = z.array(z.object({
  name: z.enum(features), listed: count, absent: count, unknown: count,
})).check(z.maxLength(features.length), z.refine((items) => new Set(items.map((x) => x.name)).size === items.length));
export type Coverage = z.infer<typeof coverage>;
const summary = {
  counts: countsSchema,
  coverage: z._default(coverage, []),
  reference: z._default(z.nullable(z.object({
    kind: z.enum(["vin", "stock"]), counts: countsSchema, sellers: count, inactive: count, unreported: count,
  })), null),
  repeated: count, distinct_vins: count, extend_to: z.nullable(count), extend_count: count,
  alternatives: z._default(z.array(adjustment).check(z.maxLength(12)), []),
  catalog: z._default(z.nullable(catalog), null),
};
const alternateBudget = z.object({
  ...summary, basis: z.enum(["ad", "otd"]),
  rows: z.array(z.strictObject({ slot: count, ...assessment }).check(z.refine(consistent))).check(z.minLength(1), z.maxLength(pageSize)),
});
const revision = z.string().check(z.regex(/^[0-9a-f]{64}$/));
const results = z.object({
  source, status, observed_at: time, total: z.nullable(count), pages: count,
  skipped: count, interrupted: z.nullable(status), can_save: z.boolean(),
  results: z.object({ ...summary, rows: z.array(candidateSchema).check(z.maxLength(group.options.length * pageSize)) }),
  alternate: z.nullish(alternateBudget),
  revision: z.nullish(revision),
});
type Response = z.infer<typeof results>;
export type Report = Omit<Response, "alternate"> & { alternate: Response["results"] | null };

const reviewSchema = z.object({
  state: z.union([status, z.enum(["ready", "changed", "blocked", "display_only", "not_found", "removed", "replaced"])]),
  can_save: z.boolean(), candidate: z.nullable(candidateSchema),
  draft: z.nullable(z.string().check(z.maxLength(6000))), observed_at: time,
});
export type Review = z.infer<typeof reviewSchema>;

function invalid(): never {
  throw new Error("We couldn’t verify these listings. Try the search again.");
}

export function requestedField(f: Pick<Filters, "reference" | "reference_kind">) {
  return f.reference_kind === "vin" ||
    (f.reference_kind === "auto" && vinPattern.test(f.reference ?? "")) ? "vin" : "stock";
}

function checkReference({ rows, counts, reference: ref }: Report["results"], f?: Filters) {
  if (!f?.reference) {
    if (ref || rows.some((row) => row.reference_fit)) return invalid();
    return;
  }
  if (!ref || ref.kind !== requestedField(f)) return invalid();
  const all = counts.match + counts.check + counts.outside;
  const exact = ref.counts.match + ref.counts.check + ref.counts.outside;
  if (exact + ref.unreported > all || ref.sellers > exact || ref.inactive > ref.counts.outside ||
    ref.counts.match !== counts.match) return invalid();
  // Exact IDs come first in each group, even when other filters exclude the car.
  for (const name of group.options) {
    const shown = rows.filter((r) => r.group === name && r.reference_fit === "exact");
    if (ref.counts[name] > counts[name] || Math.min(ref.counts[name], pageSize) !== shown.length) return invalid();
  }
  const sellers = new Set<string>();
  let missing = 0, inactive = 0, hits = 0;
  for (const row of rows) {
    const id = row.ad[ref.kind];
    const fit = !id ? "unreported" : id.toUpperCase() === f.reference.toUpperCase() ? "exact" : "different";
    if (row.reference_fit !== fit || (fit !== "exact" && row.reviewable) ||
      (fit === "different" && row.group !== "outside")) return invalid();
    if (fit === "unreported") missing++;
    if (fit === "exact") {
      hits++;
      if (row.ad.dealer_id) sellers.add(row.ad.dealer_id);
      if (row.ad.availability === "sold" || row.ad.availability === "removed") inactive++;
    }
  }
  if (missing > ref.unreported || missing + all - rows.length < ref.unreported ||
    inactive > ref.inactive || inactive + exact - hits < ref.inactive ||
    sellers.size > ref.sellers || sellers.size + exact - hits < ref.sellers) return invalid();
}

function checkSummary(view: Report["results"], f?: Filters) {
  checkReference(view, f);
  const { rows, counts } = view;
  if (group.options.some((name) => Math.min(counts[name], pageSize) !== rows.filter((r) => r.group === name).length)) {
    return invalid();
  }
  const leads = counts.match + counts.check;
  if (view.coverage.some((x) => view.reference || !leads ||
    x.listed + x.absent + x.unknown !== leads)) return invalid();
  const models = view.catalog;
  if (models) {
    const total = models.items.reduce((n, m) => n + m.matches + m.checks, models.unnamed);
    if (total > counts.match + counts.check ||
      (models.models <= 100 && total !== counts.match + counts.check)) return invalid();
  }
  for (const edit of view.alternatives) {
    const next = edit.matches + edit.checks;
    if (edit.matches < counts.match || next < leads ||
      next > leads + counts.outside ||
      (edit.example === null) !== (edit.example_group === null) ||
      (edit.example !== null && (!rows[edit.example] || rows[edit.example].group === "match" ||
        rows[edit.example].group === edit.example_group))) return invalid();
  }
}

function otherBudget({ results: current, alternate }: Response, f?: Filters) {
  if (!alternate) return null;
  const { rows: decisions, basis, ...other } = alternate;
  const size = current.rows.length;
  const complete = (n: typeof current.counts) => n.match + n.check + n.outside === size;
  if (!f?.price_limit || basis === f.price_basis || !complete(current.counts) || !complete(other.counts) ||
    other.distinct_vins !== current.distinct_vins || other.repeated !== current.repeated ||
    decisions.length !== size || new Set(decisions.map((x) => x.slot)).size !== size) return invalid();
  // Preserve each original ad object through a reordering. Even a VIN, seller
  // and stock number together may describe two ads with different prices.
  const rows = decisions.map(({ slot, ...fields }) => {
    if (slot >= size) return invalid();
    return { ...current.rows[slot], ...fields };
  });
  const restored = { ...other, rows };
  checkSummary(restored, f);
  return restored;
}

export function readResults(value: unknown, expected: Source, f?: Filters): Report {
  const result = results.safeParse(value);
  if (!result.success) return invalid();
  const report = result.data;
  const { rows } = report.results;
  checkSummary(report.results, f);
  const truncated = group.options.some((g) => report.results.counts[g] > pageSize);
  if (!!report.revision !== (expected === "dealer" && truncated)) return invalid();
  if (report.source !== expected || (report.can_save && (expected !== "dealer" || report.status !== "ok")) ||
    (expected !== "sample" && rows.some((row) => row.example_total || row.ad.distance_basis === "sample")) ||
    (!["ok", "partial"].includes(report.status) && rows.length)) {
    return invalid();
  }
  return { ...report, alternate: otherBudget(report, f) };
}

export type DealerView = {
  revision: string; section: Group | "exact" | "all" | "leads"; page: number; order: Sort;
};
const dealerPage = z.object({
  state: z.literal("ok"), revision, page: count.check(z.gte(1), z.lte(Math.ceil(fileLimit / pageSize))),
  section: z.string(), order: z.string(), total: count.check(z.lte(fileLimit)),
  rows: z.array(candidateSchema).check(z.minLength(1), z.maxLength(pageSize)),
});
const changed = z.object({ state: z.literal("changed"), rows: z.array(z.never()).check(z.length(0)) });

export function readDealerPage(value: unknown, view: DealerView, f: Filters, total: number): Candidate[] | null {
  if (changed.safeParse(value).success) return null;
  const data = dealerPage.safeParse(value);
  if (!data.success) return invalid();
  const { rows, section, page, order } = data.data;
  if (data.data.revision !== view.revision || page !== view.page || order !== view.order || section !== view.section ||
    data.data.total !== total || rows.length !== Math.min(pageSize, total - (page - 1) * pageSize) ||
    new Set(rows.map(adKey)).size !== rows.length) return invalid();
  for (const row of rows) {
    if (row.example_total || row.ad.distance_basis === "sample") return invalid();
    if (section === "exact" ? row.reference_fit !== "exact" :
      section === "leads" ? row.group === "outside" : section !== "all" && row.group !== section) return invalid();
    const id = row.ad[requestedField(f)];
    const fit = !f.reference ? null : !id ? "unreported" :
      id.toUpperCase() === f.reference.toUpperCase() ? "exact" : "different";
    if (row.reference_fit !== fit || (fit === "different" && row.group !== "outside") ||
      (fit === "unreported" && (row.reviewable || row.group === "match"))) return invalid();
  }
  return rows;
}

export async function loadDealerPage(view: DealerView, filters: Filters, total: number, signal: AbortSignal) {
  const response = await request("/inventory/browse", { ...view, filters }, signal);
  return readDealerPage(response, view, filters, total);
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
  return readResults(report, fields.source, fields.filters);
}

export async function recheck(search: Search, previous: Ad) {
  if (search.source === "autodev") return invalid();
  const response = await request("/inventory/recheck", { search: searchSchema.parse(search), previous });
  const parsed = reviewSchema.safeParse(response);
  if (!parsed.success) return invalid();
  const result = parsed.data;
  if (result.can_save && (result.state !== "ready" || search.source !== "dealer")) return invalid();
  const f = search.filters;
  if (result.state === "ready" && f.reference && (result.candidate?.reference_fit !== "exact" ||
    previous[requestedField(f)]?.toUpperCase() !== f.reference.toUpperCase())) return invalid();
  if (result.state === "ready" && (!result.candidate?.reviewable || !result.draft ||
    JSON.stringify(result.candidate.ad) !== JSON.stringify(previous))) return invalid();
  return result;
}
