import { z } from "zod/mini";
import { retainPriceChecks } from "../shopping/priceHolds";
import { shoppingSchema } from "../shopping/schema";

export const amountSchema = z.string().check(z.regex(/^\d{1,8}(?:\.\d{1,2})?$/));
const price = amountSchema.check(z.refine((v) => Number(v) > 0, "Enter a positive price."));
const id = z.string().check(z.regex(/^[\w-]{1,64}$/));
const shortName = z.string().check(z.trim(), z.minLength(1), z.maxLength(120));
const link = z.union([
  z.literal(""),
  z.pipe(z.url({ protocol: /^https?$/ }).check(z.maxLength(2048)), z.string().check(z.refine((text) => {
    const url = new URL(text);
    return !url.username && !url.password;
  }))),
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
  cash: "Cash purchase",
  finance: "Dealer financing required",
  trade: "Trade-in required",
  other: "Other eligibility required",
};

export function termsText(terms: Quote["terms"], restrictions?: Quote["terms"][]) {
  return restrictions?.length ? restrictions.map((t) => termsLabels[t]).join(" · ") : termsLabels[terms];
}

export const quoteSchema = z.object({
  selling_price: z.nullable(price),
  claimed_otd: z.nullable(price),
  charges: z.array(z.object({
    kind: z.enum(Object.keys(chargeLabels) as (keyof typeof chargeLabels)[]),
    name: shortName,
    amount: z.nullable(amountSchema),
  })).check(z.maxLength(32)),
  addons: z.enum(["none", "listed", "unknown"]),
  terms: z.enum(Object.keys(termsLabels) as (keyof typeof termsLabels)[]),
  expires_on: z.nullable(z.iso.date()),
  source: z.string().check(z.maxLength(20_000)),
  reviewed: z.boolean(),
});
const offerSchema = z.object({
  id,
  reference: z.string().check(z.trim(), z.maxLength(60)),
  advertised_price: z.nullable(price),
  quote: z.nullable(quoteSchema),
});

const listingFields = z.object({
  dealer: shortName,
  vehicle: shortName,
  color: z.string().check(z.maxLength(60)),
  miles_away: z.nullable(z.number().check(z.gte(0), z.lte(100_000))),
  offer: offerSchema,
});

const messageFields = z.object({
  at: z.iso.datetime(), basis: z.iso.datetime(), dealer: shortName, vehicle: shortName,
  reference: offerSchema.shape.reference,
  basePrice: z.nullable(price), target: z.nullable(price),
  goal: z.enum(["clarify", "confirm", "negotiate", "counter", "followup"]),
  body: z.string().check(z.maxLength(6000), z.refine((text) => text.trim().length > 0)),
});
function validTarget(value: z.infer<typeof messageFields>) {
  return value.goal === "counter"
    ? !!value.basePrice && !!value.target && cents(value.target) < cents(value.basePrice)
    : value.target === null;
}
// Only a private, unsent draft needs to know what quote it was matching.
// No dealer name, message or copy of the other car's terms travels with it.
export const draftSchema = z.extend(messageFields, {
  match: z.optional(z.object({ id, basis: z.iso.datetime() })),
}).check(z.refine(validTarget)).check(z.refine((draft) => !draft.match || draft.goal === "counter"));
export const sentSchema = z.extend(messageFields, {
  id: z.uuid(), sentAt: z.iso.datetime(), due: z.iso.date(),
  outcome: z.nullable(z.object({
    kind: z.enum(["reply", "closed", "replaced", "confirmed", "withdrawn", "sold"]),
    at: z.iso.datetime(), note: z.string().check(z.maxLength(500)),
  })),
}).check(z.refine(validTarget));
export const messageLimit = 20;
export type Draft = z.infer<typeof draftSchema>;
export type Sent = z.infer<typeof sentSchema>;

export const replyLimit = 20;
export const noteLimit = 2_000;
export const dealerReplySchema = z.object({
  id: z.uuid(), at: z.iso.datetime(),
  dealer: shortName, vehicle: shortName, reference: offerSchema.shape.reference,
  kind: z.enum(["note", "confirmed", "withdrawn", "sold"]),
  note: z.string().check(z.trim(), z.maxLength(noteLimit)),
}).check(z.refine((reply) => reply.kind !== "note" || !!reply.note));
export type RecordedReply = z.infer<typeof dealerReplySchema>;

// Stored beside the primary quote. An edit can disconnect these two
// prices without losing the dealer's original financing terms.
const dealerOption = z.object({
  id: z.uuid(), at: z.iso.datetime(), basis: z.iso.datetime(),
  dealer: shortName, vehicle: shortName, reference: offerSchema.shape.reference, color: listingFields.shape.color,
  quote: z.extend(quoteSchema, { claimed_otd: price }),
  detached: z.optional(z.literal(true)),
  needsNewQuote: z.optional(z.literal(true)),
});
export type DealerOption = z.infer<typeof dealerOption>;
export type ReviewOffer = z.infer<typeof offerSchema> & { dealer_option?: Quote };

// Only retained fields from a permissioned dealer file. The original ad
// belongs to the listing, separate from personal notes and written quotes.
const savedAd = z.object({
  source: z.literal("dealer"),
  listingId: z.string().check(z.minLength(1), z.maxLength(160)),
  dealerId: z.string().check(z.minLength(1), z.maxLength(160)),
  observed: z.iso.datetime(), updated: z.iso.datetime(),
  vin: z.nullable(z.string().check(z.regex(/^[A-HJ-NPR-Z0-9]{17}$/))),
  stock: z.nullable(z.string().check(z.regex(/^[A-Za-z0-9][A-Za-z0-9./_-]{0,39}$/))),
  price: z.nullable(price), terms: z.enum(["conditional", "unconditional", "unknown"]),
  note: z.nullable(z.string().check(z.maxLength(300))),
}).check(z.refine((record) => !!(record.vin || record.stock) && !(record.note && record.terms === "unconditional")));

export const listingSchema = z.extend(listingFields, {
  inventory: z.optional(savedAd),
  url: link,
  notes: z.string().check(z.maxLength(3000)),
  quoteAt: z.optional(z.iso.datetime()),
  dealerOption: z.optional(dealerOption),
  checkLatest: z.optional(z.literal(true)),
  noOutreach: z.optional(z.literal(true)),
  needsNewQuote: z.optional(z.literal(true)),
  draft: z.optional(draftSchema),
  replies: z.optional(z.array(dealerReplySchema).check(z.maxLength(replyLimit), z.refine((items) =>
    new Set(items.map(({ id }) => id)).size === items.length))),
  messages: z.optional(z.array(sentSchema).check(z.maxLength(messageLimit), z.refine((items) =>
    items.slice(1).every((item) => !!item.outcome) &&
    new Set(items.map((item) => item.id)).size === items.length))),
  updated: z.iso.datetime(),
  history: z.array(z.object({
    at: z.iso.datetime(), quote: quoteSchema,
    filedEarlier: z.optional(z.literal(true)), dealerFinance: z.optional(z.literal(true)),
    dealer: z.optional(shortName), vehicle: z.optional(shortName), reference: z.optional(z.string().check(z.maxLength(60))),
  })).check(z.maxLength(20)),
});

// Validated amounts have at most 8 whole and 2 fractional digits, well within
// Number's safe integer range. Do not subtract decimal strings as floats.
export function cents(amount: string) {
  const [whole, fraction = ""] = amount.split(".");
  return Number(whole + fraction.padEnd(2, "0"));
}

const loanSchema = z.object({
  price, down: amountSchema, extra: amountSchema, trade_value: amountSchema, trade_payoff: amountSchema,
  apr: z.string().check(z.regex(/^\d{1,2}(\.\d{1,3})?$/)),
  months: z.int().check(z.gte(1), z.lte(120)),
}).check(z.refine((value) => cents(value.down) + cents(value.trade_value) <= cents(value.price) + cents(value.trade_payoff)));

const scenario = z.object({
  pairId: z.optional(z.uuid()),
  // Old files have no record of how the price field was populated.
  priceFrom: z.optional(z.union([z.enum(["entered", "limit"]), z.object({
    listingId: id, quoteAt: z.iso.datetime(), method: z.enum(["cash", "finance"]),
  })])),
  id: z.uuid(), name: z.string().check(z.trim(), z.minLength(1), z.maxLength(48)), saved: z.iso.datetime(), loan: loanSchema,
});

export const maxScenarios = 4;
export type Scenario = z.infer<typeof scenario>;
export type Loan = z.infer<typeof loanSchema>;
export type PriceFrom = Scenario["priceFrom"];

export const offerLimit = 25;
export const archiveReasons = {
  paused: "On hold",
  sold: "Vehicle sold",
  price: "Too expensive",
  terms: "Unacceptable terms",
  vehicle: "Wrong vehicle",
  other: "Other",
};
export type ArchiveReason = keyof typeof archiveReasons;
export const archivedSchema = z.object({
  listing: listingSchema,
  at: z.iso.datetime(),
  reason: z.enum(Object.keys(archiveReasons) as ArchiveReason[]),
});
export type Archived = z.infer<typeof archivedSchema>;

// Private, purchase-local restrictions survive when mail is left behind.
const markers = z.array(z.string().check(z.regex(/^[a-f0-9]{64}$/))).check(z.maxLength(500));
const storedPlan = z.object({
  contactLimits: z.optional(z.object({ salt: z.uuid(), stopped: markers, limited: markers })),
  outreach: z.optional(z.enum(["paused", "stopped"])),
  shopping: z.optional(shoppingSchema),
  id: z.uuid(),
  revision: z.int().check(z.nonnegative()),
  updated: z.iso.datetime(),
  name: shortName,
  location: z.string().check(z.trim(), z.maxLength(100)),
  budget: z.nullable(price),
  listings: z.array(listingSchema).check(z.maxLength(offerLimit)),
  archive: z.optional(z.array(archivedSchema).check(z.maxLength(offerLimit))),
  scenarios: z._default(z.array(scenario).check(z.maxLength(maxScenarios), z.refine((items) =>
    new Set(items.map((v) => v.id)).size === items.length &&
    new Set(items.map((v) => v.name.toLowerCase())).size === items.length)), []),
}).check(z.refine((plan) => !plan.shopping || !plan.outreach)).check(z.refine(({ listings, archive = [] }) => {
  const all = [...listings, ...archive.map((row) => row.listing)];
  const options = all.flatMap((item) => item.dealerOption ? [item.dealerOption.id] : []);
  return new Set(all.map((v) => v.offer.id)).size === all.length && new Set(options).size === options.length;
}, "Duplicate offer IDs"));

export type Plan = z.infer<typeof storedPlan>;
export const planSchema = storedPlan.check(z.overwrite(retainPriceChecks)).check(z.overwrite((plan) => {
  // Recover counts for older files and contacts added to a saved car.
  if (plan.shopping) {
    const cars = [...plan.listings, ...plan.archive?.map((a) => a.listing) ?? []];
    for (const thread of plan.shopping.threads) {
      const recorded = cars.find((item) => item.offer.id === thread.listingId)?.messages?.length ?? 0;
      if (recorded > (thread.garageCount ?? 0)) thread.garageCount = Math.min(3, recorded);
    }
  }
  return plan;
}));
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

export function hasQuotePrice(quote: Quote | null) {
  return !!(quote?.claimed_otd || quote?.selling_price);
}

export function adOnly(listing: Listing) {
  return !!listing.offer.advertised_price && !!listing.offer.quote && !hasQuotePrice(listing.offer.quote);
}

export function firstPrice(offer: Listing["offer"]) {
  const sale = offer.quote?.selling_price;
  if (sale && !offer.advertised_price) return { label: "Selling price", amount: sale };
  return { label: "Advertised price", amount: offer.advertised_price };
}

export function writtenPrice(offer: Listing["offer"]) {
  const total = offer.quote?.claimed_otd;
  if (total) return { label: "Written total", amount: total };
  if (offer.quote?.selling_price) return { label: "Selling price", amount: offer.quote.selling_price };
  return offer.advertised_price ? firstPrice(offer) : { label: "Written total", amount: null };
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

// Reviewing an existing quote or editing private notes is not a dealer revision.
// Keep the date of the written terms separate from the last UI edit.
const writtenTerms = z.nullable(z.omit(quoteSchema, { reviewed: true }));
export function updateListing(previous: Listing, next: Listing): Listing {
  const prior = previous.offer.quote;
  const identityChanged = previous.vehicle !== next.vehicle || previous.dealer !== next.dealer ||
    previous.offer.reference !== next.offer.reference;
  const different = identityChanged ||
    JSON.stringify(writtenTerms.parse(prior)) !== JSON.stringify(writtenTerms.parse(next.offer.quote));
  const quoteAt = previous.quoteAt ?? previous.updated;
  const history = different && prior
    ? [{
      at: quoteAt, quote: prior, dealer: previous.dealer,
      vehicle: previous.vehicle, reference: previous.offer.reference,
    }, ...previous.history].slice(0, 20)
    : previous.history;
  const now = new Date();
  if (now.toISOString() === quoteAt) now.setMilliseconds(now.getMilliseconds() + 1);
  const updated = { ...next, updated: now.toISOString(), quoteAt: different ? undefined : quoteAt, history };
  if (previous.needsNewQuote) {
    updated.needsNewQuote = true;
    if (updated.offer.quote) updated.offer = { ...updated.offer, quote: { ...updated.offer.quote, reviewed: false } };
  }
  if (previous.noOutreach) updated.noOutreach = true;
  if (identityChanged) delete updated.inventory;
  if (updated.dealerOption && (different || previous.color !== next.color)) {
    updated.dealerOption = { ...updated.dealerOption, detached: true };
  }
  return updated;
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
