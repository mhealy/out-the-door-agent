import { z } from "zod";

export const amountSchema = z.string().regex(/^\d{1,8}(?:\.\d{1,2})?$/);
const price = amountSchema.refine((v) => Number(v) > 0, "Enter a positive price.");
const id = z.string().regex(/^[\w-]{1,64}$/);
const shortName = z.string().trim().min(1).max(120);
const link = z.union([
  z.literal(""),
  z.url({ protocol: /^https?$/ }).max(2048).refine((text) => {
    const url = new URL(text);
    return !url.username && !url.password;
  }),
]);

export const chargeLabels = {
  dealer: "Dealer fee",
  government: "Tax / registration",
  addon: "Required add-on",
  optional: "Optional product",
  credit: "Additional discount",
  unknown: "Unclear charge",
};
export const termsLabels = {
  unknown: "Not confirmed",
  cash: "No special conditions",
  finance: "Dealer financing required",
  trade: "Trade-in required",
  other: "Other eligibility required",
};

export const quoteSchema = z.object({
  selling_price: price.nullable(),
  claimed_otd: price.nullable(),
  charges: z.array(z.object({
    kind: z.enum(Object.keys(chargeLabels) as (keyof typeof chargeLabels)[]),
    name: shortName,
    amount: amountSchema.nullable(),
  })).max(32),
  addons: z.enum(["none", "listed", "unknown"]),
  terms: z.enum(Object.keys(termsLabels) as (keyof typeof termsLabels)[]),
  expires_on: z.iso.date().nullable(),
  source: z.string().max(20_000),
  reviewed: z.boolean(),
});
const offerSchema = z.object({
  id,
  reference: z.string().trim().max(60),
  advertised_price: price.nullable(),
  quote: quoteSchema.nullable(),
});

const listingFields = z.object({
  dealer: shortName,
  vehicle: shortName,
  color: z.string().max(60),
  miles_away: z.number().min(0).max(100_000).nullable(),
  offer: offerSchema,
});

export const listingSchema = listingFields.extend({
  url: link,
  notes: z.string().max(3000),
  updated: z.iso.datetime(),
  history: z.array(z.object({
    at: z.iso.datetime(), quote: quoteSchema,
    dealer: shortName.optional(), vehicle: shortName.optional(), reference: z.string().max(60).optional(),
  })).max(20),
});

// Validated amounts have at most 8 whole and 2 fractional digits, well within
// Number's safe integer range. Do not subtract decimal strings as floats.
export function cents(amount: string) {
  const [whole, fraction = ""] = amount.split(".");
  return Number(whole + fraction.padEnd(2, "0"));
}

const loanSchema = z.object({
  price, down: amountSchema, extra: amountSchema, trade_value: amountSchema, trade_payoff: amountSchema,
  apr: z.string().regex(/^\d{1,2}(\.\d{1,3})?$/),
  months: z.number().int().min(1).max(120),
}).refine((value) => cents(value.down) + cents(value.trade_value) <= cents(value.price) + cents(value.trade_payoff));

const scenario = z.object({
  id: z.uuid(), name: z.string().trim().min(1).max(48), saved: z.iso.datetime(), loan: loanSchema,
});

export const maxScenarios = 4;
export type Scenario = z.infer<typeof scenario>;
export type Loan = z.infer<typeof loanSchema>;

export const planSchema = z.object({
  id: z.uuid(),
  revision: z.number().int().nonnegative(),
  updated: z.iso.datetime(),
  name: shortName,
  location: z.string().trim().max(100),
  budget: price.nullable(),
  listings: z.array(listingSchema).max(25),
  scenarios: z.array(scenario).max(maxScenarios).refine((items) =>
    new Set(items.map((v) => v.id)).size === items.length &&
    new Set(items.map((v) => v.name.toLowerCase())).size === items.length).default([]),
}).refine((value) => new Set(value.listings.map((v) => v.offer.id)).size === value.listings.length,
  "Duplicate offer IDs");

export type Plan = z.infer<typeof planSchema>;
export type Listing = z.infer<typeof listingSchema>;
export type Quote = z.infer<typeof quoteSchema>;
export type Charge = Quote["charges"][number];

export function blankPlan(): Plan {
  return {
    id: crypto.randomUUID(), revision: 0, updated: new Date().toISOString(),
    name: "", location: "", budget: null, listings: [], scenarios: [],
  };
}

export function blankListing(): Listing {
  return {
    dealer: "", vehicle: "", color: "", miles_away: null, url: "", notes: "",
    updated: new Date().toISOString(), history: [],
    offer: { id: crypto.randomUUID(), reference: "", advertised_price: null, quote: null },
  };
}

export function blankQuote(): Quote {
  return {
    source: "", reviewed: false, terms: "unknown", addons: "unknown", expires_on: null,
    claimed_otd: null, selling_price: null,
    charges: [
      { kind: "dealer", name: "Dealer fees", amount: null },
      { kind: "government", name: "Tax, title & registration", amount: null },
    ],
  };
}

export function updateListing(previous: Listing, next: Listing): Listing {
  const prior = previous.offer.quote;
  const different = prior && (previous.vehicle !== next.vehicle || previous.dealer !== next.dealer ||
    previous.offer.reference !== next.offer.reference ||
    JSON.stringify(quoteSchema.parse(prior)) !== JSON.stringify(quoteSchema.nullable().parse(next.offer.quote)));
  const history = different
    ? [{
      at: previous.updated, quote: prior, dealer: previous.dealer,
      vehicle: previous.vehicle, reference: previous.offer.reference,
    }, ...previous.history].slice(0, 20)
    : previous.history;
  return { ...next, updated: new Date().toISOString(), history };
}

export const exampleId = "sample";
export function parseExample(data: unknown): Plan {
  const example = z.object({
    name: shortName, location: z.string(), budget: price, listings: z.array(listingFields),
  }).parse(data);
  return {
    ...example, id: exampleId, updated: "", revision: 0, scenarios: [],
    listings: example.listings.map((listing) => ({
      ...listing, updated: "", notes: "", url: "", history: [],
    })),
  };
}
