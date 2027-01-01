import { describe, expect, it } from "vitest";

import { independentLoans, retainLinkedHolds } from "./linkedChanges";
import { blankListing, blankPlan, blankQuote, type Listing } from "./model";
import { needsOnlyReview, readReport, type Check } from "./review";

const quote = {
  ...blankQuote(), reviewed: true, terms: "cash" as const, addons: "none" as const,
  selling_price: "20100", claimed_otd: "22200.5",
  charges: [
    { kind: "dealer" as const, name: "Doc", amount: "100" },
    { kind: "government" as const, name: "Tax", amount: "2000.5" },
  ],
};
const offers: Listing["offer"][] = [
  { ...blankListing().offer, id: "east", quote },
  { ...blankListing().offer, id: "west", quote: null },
];
const verified = {
  id: "east", status: "ready", effective_terms: "cash", valid_through: null,
  rank: 1, calculated_total: "22200.50", difference: "0.00", delta_from_listing: null,
  budget_remaining: null, finance_price: null, restrictions: [],
  subtotals: { dealer: "100", government: "2000.50", addon: null, optional: null, credit: null },
  issues: [], evidence: {},
};
const listing = {
  ...verified, id: "west", status: "listing", effective_terms: "unknown", rank: null,
  calculated_total: null, difference: null,
  subtotals: { ...verified.subtotals, dealer: null, government: null },
  issues: [{ code: "quote", detail: "Only a listing", request: "Please send the written quote." }],
};
const review = { as_of: "2026-09-08", best_ids: ["east"], savings: null, results: [verified, listing] };

describe("the boundary between saved offers and their current checks", () => {
  it("rejects a source-free recommendation or finance price from a server ignoring the shopping policy", () => {
    expect(readReport(review, offers).best_ids).toEqual(["east"]);
    const strict = (data: unknown) => readReport(data, offers, null, [], true);
    expect(() => strict(review)).toThrow(/verify/);
    const blocked = { ...verified, status: "incomplete", rank: null,
      issues: [{ code: "missing_source", detail: "Add dealer text.", request: null }] };
    const report = { ...review, best_ids: [], results: [blocked, listing] };
    expect(strict(report).results[0].calculated_total).toBe("22200.50");
    expect(() => strict({ ...report, results: [{ ...blocked, finance_price: "22200.50" }, listing] })).toThrow();
    expect(() => strict({ ...report, results: [{ ...blocked, finance_review: true }, listing] })).toThrow();
    const hidden = { ...blocked, issues: [{ code: "review", detail: "Check again.", request: null }] };
    expect(() => strict({ ...report, results: [hidden, listing] })).toThrow();
  });

  it("only offers direct confirmation for the unreviewed matching worksheet", () => {
    const offer = { ...offers[0], quote: { ...quote, reviewed: false } };
    const issues = [{ code: "review", detail: "Check figures", request: "Please confirm." }];
    const check: Check = { ...verified, status: "incomplete", effective_terms: "cash", rank: null, issues };
    expect(needsOnlyReview(offer, check)).toBe(true);
    expect(needsOnlyReview(offers[0], check)).toBe(false);
    expect(needsOnlyReview(offers[1], check)).toBe(false);
    expect(needsOnlyReview(offer, { ...check, id: "west" })).toBe(false);
    expect(needsOnlyReview(offer, { ...check, effective_terms: "finance" })).toBe(false);
    expect(needsOnlyReview(offer, { ...check, issues: [...issues, { ...issues[0], code: "duplicate" }] })).toBe(false);
    expect(needsOnlyReview(offer, { ...check, difference: "0.01" })).toBe(false);
    expect(needsOnlyReview(offer, { ...check, calculated_total: "22200.51" })).toBe(false);
  });

  it("requires evidence and exact installment math even for a payment-only pitch", () => {
    const evidence = "$399.05 a month with $2,000 down for 72 months";
    const deposit = "Need a $500 deposit to hold the car.";
    const offer = { ...offers[1], quote: { ...blankQuote(), charges: [], source: evidence + ". " + deposit } };
    const payment_pitch = { monthly: "399.05", down: "2000", months: 72, scheduled: "28731.60", with_down: "30731.60", evidence };
    const row = { ...listing, status: "incomplete", deposit_request: deposit, payment_pitch };
    const input = { ...review, results: [row], best_ids: [] };
    const read = (override = {}) => readReport({ ...input, results: [{ ...row, ...override }] }, [offer]);
    expect(read().results[0]).toMatchObject(row);
    expect(() => read({ deposit_request: "Put down $100." })).toThrow();
    for (const invalid of [
      { monthly: "399", scheduled: "28728", with_down: "30728" },
      { scheduled: "28731.59" }, { with_down: null }, { evidence: "$399" },
      { evidence: "$398 a month with $2,000 down for 72 months" },
      { down: "0", with_down: "28731.60" }, { months: 60, scheduled: "23943.00", with_down: "25943.00" },
    ]) expect(() => read({ payment_pitch: { ...payment_pitch, ...invalid } })).toThrow();
  });

  it("recomputes the displayed written rows in cents and verifies exact lines before using a second sum", () => {
    const source = "\n🚙 Vehicle price $20,000.25\r\nDoc $500\nAdditional discount -$50\nTax 1,320.18\nGrand total 21,870.44\n";
    const offer = { ...offers[1], quote: { ...blankQuote(), charges: [], source } };
    const lines = [
      ["price", "20000.25", "$20,000.25"], ["charge", "500", "$500"], ["credit", "50", "$50"],
      ["charge", "1320.18", "1,320.18"], ["total", "21870.44", "21,870.44"],
    ].map(([kind, amount, token], index) => ({
      number: index + 1, text: source.trim().split("\n")[index].trim(), token, amount, kind,
    }));
    const table = { lines, printed: "21870.44", sum: "21770.43", difference: "-100.01" };
    const read = (patch = {}, saved = offer) => readReport({ ...review, best_ids: [], results: [{
      ...listing, status: "incomplete", written_lines: { ...table, ...patch },
    }] }, [saved]);
    expect(read().results[0]).toMatchObject({ written_lines: table });
    for (const patch of [
      { sum: "21770.42" }, { difference: "100.01" }, { printed: "21870.45" },
      { lines: lines.map((item) => item.kind !== "price" ? item : { ...item, token: "25", amount: "25" }),
        sum: "1795.18", difference: "-20075.26" },
      { lines: [lines[0], { ...lines[1], text: "Other $500" }, ...lines.slice(2)] },
      { lines: [lines[0], lines[1], ...lines.slice(1)], sum: "22270.43", difference: "399.99" },
      { lines: lines.map((line) => line.kind !== "credit" ? line : { ...line, kind: "charge" }),
        sum: "21870.43", difference: "-0.01" },
    ]) expect(() => read(patch)).toThrow();
    const revised = { ...offer, quote: { ...offer.quote, source: source.replace("$500", "$700") } };
    expect(() => read({}, revised)).toThrow();
    expect(() => read({}, { ...offer, quote: { ...offer.quote, claimed_otd: "22000.00" } })).toThrow();
    expect(() => readReport({ ...review, results: [{ ...verified, written_lines: table }, listing] }, offers)).toThrow();
  });


  it("joins by identifier and preserves the buyer’s order", () => {
    const incoming = { ...review, results: [listing, verified] };
    expect(readReport(incoming, offers)).toEqual(review);
    expect(incoming.results[0]).toBe(listing);
  });

  it.each([
    { as_of: "2026-09-31" }, { savings: "100" }, { best_ids: [] }, { best_ids: ["west"] },
    { best_ids: ["east", "east"] }, { results: [verified] },
    { results: [verified, verified] }, { results: [verified, listing, listing] },
    { results: [{ ...verified, id: "north" }, listing] },
    { results: [verified, { ...listing, rank: 1 }] },
    { results: [verified, { ...listing, issues: [] }] },
  ])("rejects contradictory or incomplete reports (%#)", (patch) => {
    expect(() => readReport({ ...review, ...patch }, offers)).toThrow(/verify/i);
  });

  it.each([
    { calculated_total: "22200.51" }, { calculated_total: 22200.50 }, { calculated_total: "2.2E4" },
    { calculated_total: null }, { difference: "-0.01" }, { difference: null }, { rank: null },
    { valid_through: "2026-09-07" }, { effective_terms: "unknown" }, { restrictions: ["trade"] },
    { issues: listing.issues }, { subtotals: null }, { finance_price: "22200.50" },
    { evidence: { price: "$500" }, evidence_locations: { price: { start: 22, labeled: true } } },
  ])("never attaches a contradictory recommendation to a saved offer (%#)", (patch) => {
    expect(() => readReport({ ...review, results: [{ ...verified, ...patch }, listing] }, offers)).toThrow(/verify/i);
  });

  it("rejects an older comparison that ignores a known conflict", () => {
    const quotes = [offers[0], { ...offers[0], id: "west" }];
    const both = { ...review, best_ids: ["east", "west"], savings: "0", results: [verified, { ...verified, id: "west" }] };
    expect(() => readReport(both, quotes, null, ["east", "west"])).toThrow(/verify/i);
    const held = both.results.map((row) => ({ ...row, status: "mismatch", rank: null, issues: [
      { code: "duplicate", request: null, detail: "Possible revisions" },
    ] }));
    const report = { ...review, best_ids: [], results: held };
    expect(readReport(report, quotes, null, ["east", "west"])).toEqual(report);
  });

  it("binds a recommendation to the actual buyer review and written amount", () => {
    for (const changed of [{ ...quote, reviewed: false }, { ...quote, expires_on: "2026-09-07" },
      { ...quote, claimed_otd: "22201" }, { ...quote, terms: "finance" as const }, null]) {
      expect(() => readReport(review, [{ ...offers[0], quote: changed }, offers[1]])).toThrow(/verify/i);
    }
  });

  it("rejects swapped cents in two fee groups even if the total is unchanged", () => {
    const shifted = { ...verified.subtotals, dealer: "99.99", government: "2000.51" };
    const response = { ...review, results: [{ ...verified, subtotals: shifted }, listing] };
    expect(() => readReport(response, offers)).toThrow(/verify/i);
    const differentPrice = { ...offers[0], quote: { ...quote, selling_price: "20100.01" } };
    expect(() => readReport(review, [differentPrice, offers[1]])).toThrow(/verify/i);
  });

  it("accepts itemized totals with split fees and optional products, including missing optional amounts", () => {
    const split = { ...quote, charges: [
      { kind: "dealer" as const, name: "Doc", amount: "40.01" },
      { kind: "dealer" as const, name: "Filing", amount: "59.99" },
      { kind: "optional" as const, name: "Warranty", amount: "750" },
      { kind: "optional" as const, name: "Glass", amount: null },
      quote.charges[1],
    ] };
    expect(readReport(review, [{ ...offers[0], quote: split }, offers[1]])).toEqual(review);
    const missing = { ...split, charges: [...split.charges, { kind: "credit" as const, name: "Credit", amount: null }] };
    expect(() => readReport(review, [{ ...offers[0], quote: missing }, offers[1]])).toThrow(/verify/i);
  });

  it("checks ties and cents across the summary and individual prices", () => {
    const another = { ...offers[0], id: "west" };
    const tie = { ...review, best_ids: ["east", "west"], savings: "0", results: [verified, { ...verified, id: "west" }] };
    expect(readReport(tie, [offers[0], another]).savings).toBe("0");
    const second = { ...another, quote: { ...quote, claimed_otd: "22200.51", selling_price: "20100.01" } };
    const pair = { ...review, savings: "0.01", results: [verified, { ...verified, id: "west", rank: 2, calculated_total: "22200.51" }] };
    expect(readReport(pair, [offers[0], second]).savings).toBe("0.01");
    expect(() => readReport({ ...pair, savings: "0.02" }, [offers[0], second])).toThrow(/verify/i);
    expect(() => readReport({ ...tie, savings: "0.01" }, [offers[0], another])).toThrow(/verify/i);
  });

  it("rejects a stale loan price and never retains headroom for a conditional offer", () => {
    const row = { ...verified, rank: null, status: "conditional", effective_terms: "finance",
      budget_remaining: "500", finance_price: "22200.50", restrictions: ["finance"],
      issues: [{ code: "conditional", detail: "Financing required", request: null }] };
    const response = { ...review, results: [row], best_ids: [] };
    expect(readReport(response, [offers[0]]).results[0].budget_remaining).toBeNull();
    for (const patch of [{ restrictions: ["finance", "trade"] }, { finance_price: "22201" },
      { issues: listing.issues }]) {
      expect(() => readReport({ ...response, results: [{ ...row, ...patch }] }, [offers[0]])).toThrow(/verify/i);
    }
  });

  it("checks the budget and advertised-price differences before showing them", () => {
    const current = [{ ...offers[0], advertised_price: "21000" }, offers[1]];
    const result = { ...verified, delta_from_listing: "1200.5", budget_remaining: "-200.50" };
    const report = { ...review, results: [result, listing] };
    expect(readReport(report, current, "22000").results[0]).toEqual(result);
    expect(() => readReport(report, current, "22500")).toThrow(/verify/i);
    expect(() => readReport(report, current, null)).toThrow(/verify/i);
    expect(() => readReport(report, offers, "22000")).toThrow(/verify/i);
    expect(() => readReport(review, current, "22000")).toThrow(/verify/i);
  });

  it("does not display excerpts from a stale reply, even on an excluded price", () => {
    const quoteText = "For stock #204. Requires financing.";
    const row = { ...verified, status: "conditional", rank: null, restrictions: ["finance"],
      effective_terms: "finance", issues: [{ code: "conditional", detail: "Financing required",
        request: null, excerpts: ["Requires financing."] }] };
    const data = { ...review, results: [row], best_ids: [] };
    const entry = { ...offers[0], quote: { ...quote, source: quoteText } };
    expect(readReport(data, [entry]).results[0].issues[0].excerpts).toEqual(["Requires financing."]);
    expect(() => readReport(data, [offers[0]])).toThrow(/verify/i);
  });

  it("rejects a real source excerpt linked to the wrong saved charge", () => {
    const current = [{ ...offers[0], quote: { ...quote, source: "Doc $100. Tax $2,000.50." } }, offers[1]];
    const linked = (first: string, second: string) => ({
      ...review, results: [{ ...verified, evidence: { [first]: "$100", [second]: "$2,000.50" },
        evidence_locations: { [first]: { start: 4, labeled: true }, [second]: { start: 14, labeled: true } },
      }, listing],
    });
    expect(readReport(linked("charges.0", "charges.1"), current).best_ids).toEqual(["east"]);
    expect(() => readReport(linked("charges.1", "charges.0"), current)).toThrow(/verify/i);
    expect(() => readReport(linked("charges.2", "charges.1"), current)).toThrow(/verify/i);
  });

  it("verifies all subtotals and discrepancies during a temporary check before any buyer review", () => {
    const current = [{ ...offers[0], quote: { ...quote, reviewed: false, claimed_otd: "22200.51" } }];
    const partial = { ...verified, status: "mismatch", rank: null, difference: "-0.01",
      issues: [{ code: "math", detail: "One cent short", request: null },
        { code: "review", detail: "Check the figures", request: null }] };
    const check = (patch: object) => readReport({ ...review, best_ids: [], results: [{ ...partial, ...patch }] }, current);
    expect(check({}).results[0].difference).toBe("-0.01");
    for (const patch of [
      { calculated_total: "22200.51", difference: "0" }, { difference: "0.01" }, { difference: null },
      { calculated_total: null }, { subtotals: { ...partial.subtotals, dealer: "0" } },
      { issues: partial.issues.slice(1) },
    ]) expect(() => check(patch)).toThrow(/verify/i);
  });

  it("allows a verified gap with an explicit warning about unknown extras, never a ranking", () => {
    const current = [{ ...offers[0], quote: { ...quote, addons: "unknown" as const, claimed_otd: "22500.50" } }];
    const partial = { ...verified, status: "mismatch", rank: null, difference: "-300",
      issues: [{ code: "math", detail: "Visible lines are short", request: null },
        { code: "addons", detail: "Check required extras", request: null }] };
    const check = (patch: object) => readReport({ ...review, best_ids: [], results: [{ ...partial, ...patch }] }, current);
    expect(check({}).results[0].difference).toBe("-300");
    expect(() => check({ issues: partial.issues.slice(0, 1) })).toThrow(/verify/i);
    expect(() => check({ difference: "300" })).toThrow(/verify/i);
    expect(() => check({ rank: 1 })).toThrow(/verify/i);
  });

  it("a missing price or unclassified cost must never turn into a displayed total", () => {
    const partial = { ...verified, status: "incomplete", rank: null, calculated_total: null, difference: null,
      issues: [{ code: "addons", detail: "Please clarify", request: null }] };
    const source = { ...quote, charges: [...quote.charges, { kind: "unknown" as const, name: "Port", amount: "0" }] };
    const current = [{ ...offers[0], quote: source }];
    const data = { ...review, best_ids: [], results: [partial] };
    expect(readReport(data, current).results[0].calculated_total).toBeNull();
    expect(() => readReport({ ...data, results: [{ ...partial, calculated_total: "22200.5", difference: "0" }] },
      current)).toThrow(/verify/i);
    expect(() => readReport({ ...data, results: [{ ...partial, difference: "0" }] }, current)).toThrow(/verify/i);
  });

  it("never passes response details through to the error message", () => {
    expect(() => readReport({ ...review, results: "Private note" }, offers)).toThrow(/^((?!Private).)*verify/i);
  });
});


it("limits the financing review shortcut to an unreviewed, balanced conditional offer", () => {
  const unreviewed = { ...offers[0], quote: { ...quote, reviewed: false, terms: "finance" as const } };
  const row = {
    ...verified, status: "conditional", effective_terms: "finance", restrictions: ["finance"],
    rank: null, finance_review: true,
    issues: ["conditional", "review"].map((code) => ({ code, detail: code, request: null })),
  };
  const response = { ...review, results: [row], best_ids: [] };
  const first = readReport(response, [unreviewed]).results[0];
  expect(first.finance_review).toBe(true);
  expect(first.finance_price).toBeNull();
  expect(needsOnlyReview(unreviewed, first)).toBe(false);
  expect(() => readReport(response, [offers[0]])).toThrow(/verify/i);
  for (const patch of [
    { finance_price: "22200.50" }, { restrictions: ["finance", "other"] },
    { issues: [row.issues[0]] }, { issues: [...row.issues, { ...row.issues[1], code: "partial_total" }] },
    { calculated_total: "22200.49" }, { valid_through: "2026-09-07" },
    { effective_terms: "cash" },
  ]) expect(() => readReport({ ...response, results: [{ ...row, ...patch }] }, [unreviewed])).toThrow(/verify/i);
  expect(() => readReport({ ...review, results: [{ ...verified, finance_review: true }, listing] }, offers)).toThrow(/verify/i);
});

describe("a lender comparison belongs to one specific written price pair", () => {
  const credit = {
    ...blankQuote(), claimed_otd: "21800", source: "OTD $21,800. Finance with us at 7.9% for 60 months.",
    expires_on: "2026-10-01", terms: "finance" as const,
  };
  const car = { ...offers[0], dealer_option: credit };
  function saved(option = credit) {
    const row = { ...blankListing(), dealer: "East", vehicle: "Civic", offer: offers[0] };
    const loan = { id: crypto.randomUUID(), dealer: row.dealer, vehicle: row.vehicle,
      color: row.color, reference: row.offer.reference, at: row.updated, basis: row.updated, quote: option };
    return { ...blankPlan(), listings: [{ ...row, dealerOption: loan }] };
  }
  const rate = { percent: "7.9", months: 60, evidence: "7.9% for 60 months" };
  const response = {
    reason: null, dealer_price: "21800.00", outside_price: "22200.50", rate,
    dealer_valid_through: "2026-10-01",
    dealer_issues: [{ code: "conditional", detail: "Dealer financing", request: null, excerpts: ["Finance with us"] }],
  };
  const check = (lender_comparison: unknown, supplied: typeof car | typeof offers[number] = car) => readReport(
    { ...review, results: [{ ...verified, lender_comparison }, listing] }, [supplied, offers[1]],
  );
  it("clears only the option checked on this car, never a later loan or a missing check", () => {
    const plan = saved();
    const filed = { ...plan, listings: [{ ...plan.listings[0], dealerOption: undefined }] };
    const allowed = independentLoans(plan, check(response));
    expect(allowed).toEqual([plan.listings[0].dealerOption.id]);
    expect(retainLinkedHolds(plan, filed, allowed).listings[0].needsNewQuote).toBeUndefined();
    expect(retainLinkedHolds(saved(), filed, allowed).listings[0].needsNewQuote).toBe(true);
    expect(independentLoans(plan, readReport(review, offers))).toEqual([]);
    expect(retainLinkedHolds(plan, filed).listings[0].needsNewQuote).toBe(true);
  });
  it("verifies both prices and the cited rate and term independently of ranking", () => {
    expect(check(response).results[0].lender_comparison).toEqual(response);
    expect(() => check(response, offers[0])).toThrow();
    expect(() => check(undefined)).toThrow();
    for (const bad of [
      { dealer_price: "21800.01" }, { outside_price: "21800.00" }, { reason: "duplicate" }, { dealer_price: null },
      { rate: { ...rate, percent: "4.9" } }, { rate: { ...rate, months: 48 } },
      { rate: { ...rate, evidence: "7.9%" } }, { rate: { ...rate, evidence: "7.9% for 72 months", months: 72 } },
      { dealer_valid_through: "2026-09-07" }, { dealer_valid_through: "2026-10-02" }, { dealer_valid_through: null },
      { dealer_issues: [{ code: "addons", request: null, detail: "Check", excerpts: ["Protection"] }] },
      { dealer_issues: [{ code: "identity", request: null, detail: "Wrong vehicle" }] },
      { dealer_issues: [{ code: "tax_registration", request: null, detail: "Check the registration address" }] },
    ]) expect(() => check({ ...response, ...bad })).toThrow(/verify/);
  });
  it("keeps a conditional fee out of both loan calculations even if the price adds up", () => {
    const fee = "Doc fee waived if you qualify.";
    const alert = { code: "partial_total", topic: "waiver", detail: "Check the waiver.", request: null, excerpts: [fee] };
    const held = { ...response, reason: "costs", outside_price: null, dealer_price: null, rate: null, dealer_issues: [alert] };
    const supplied = { ...car, dealer_option: { ...credit, source: credit.source + "\n" + fee } };
    expect(check(held, supplied).best_ids).toEqual(["east"]);
    expect(() => check({ ...response, dealer_issues: [alert] }, supplied)).toThrow(/verify/);
    const outside = { ...car, advertised_price: "24000", quote: { ...quote, source: fee } };
    const row = { ...verified, status: "incomplete", rank: null, calculated_total: null, difference: null,
      issues: [alert], lender_comparison: { ...held, dealer_issues: response.dealer_issues } };
    const read = (changes = {}) => readReport({ ...review, best_ids: [], results: [{ ...row, ...changes }, listing] },
      [outside, offers[1]]);
    expect(read().results[0].delta_from_listing).toBeNull();
    expect(() => read({ delta_from_listing: "-1799.50" })).toThrow(/verify/);
    expect(() => read({ budget_remaining: "100" })).toThrow(/verify/);
    expect(() => read({ lender_comparison: response })).toThrow(/verify/);
    expect(() => read({ calculated_total: "22200.50", difference: "0" })).toThrow(/verify/);
  });
  it("requires the same hold and the exact source when the financing reply changes the cash offer", () => {
    const line = "The car has already sold.";
    const alert = { code: "unconfirmed", topic: "linked_price", detail: "Check availability.", request: null };
    const supplied = { ...car, advertised_price: "23000", dealer_option: { ...credit, source: credit.source + " " + line } };
    const pair = { ...response, reason: "scope", dealer_price: null, outside_price: null, rate: null,
      dealer_issues: [{ ...alert, excerpts: [line] }] };
    const held = { ...verified, status: "incomplete", rank: null, calculated_total: null, difference: null,
      issues: [alert], lender_comparison: pair };
    const read = (changes = {}) => readReport({ ...review, best_ids: [], results: [{ ...held, ...changes }, listing] },
      [supplied, offers[1]]);
    expect(read().results[0].lender_comparison?.dealer_issues[0].excerpts).toEqual([line]);
    expect(independentLoans(saved(supplied.dealer_option), read())).toEqual([]);
    expect(() => read({ delta_from_listing: "-799.50" })).toThrow(/verify/);
    expect(() => read({ budget_remaining: "200" })).toThrow(/verify/);
    expect(() => read({ calculated_total: "22200.50", difference: "0" })).toThrow(/verify/);
    expect(() => read({ issues: [{ ...alert, excerpts: [line] }] })).toThrow(/verify/);
    for (const dealer_issues of [[], [alert], [{ ...alert, excerpts: ["A different car"] }]]) {
      expect(() => read({ lender_comparison: { ...pair, dealer_issues } })).toThrow(/verify/);
    }
    expect(() => read({ lender_comparison: { ...response, dealer_issues: pair.dealer_issues } })).toThrow(/verify/);
    expect(() => check(pair, { ...car, dealer_option: supplied.dealer_option })).toThrow(/verify/);
  });
  it("rejects a linked payment comparison with no text on one side when required", () => {
    const pair = { ...response, rate: null, dealer_issues: [] };
    const data = { ...review, results: [{ ...verified, lender_comparison: pair }, listing] };
    const submitted = [{ ...car, quote: { ...quote, source: "OTD $22,200.50." },
      dealer_option: { ...credit, source: "" } }, offers[1]];
    expect(readReport(data, submitted).results[0].lender_comparison).toEqual(pair);
    expect(() => readReport(data, submitted, null, [], true)).toThrow(/verify/);
  });
  it("keeps the primary usable if just the alternate is blocked, without any price or rate transfer", () => {
    const blocked = { ...response, reason: "expiry", dealer_price: null, outside_price: null,
      dealer_valid_through: "2026-09-07", rate: null };
    expect(check(blocked).best_ids).toEqual(["east"]);
    expect(independentLoans(saved(), check(blocked))).toHaveLength(1);
    expect(check(blocked).results[0].lender_comparison).toEqual(blocked);
    expect(() => check({ ...blocked, rate })).toThrow();
    expect(() => check({ ...blocked, reason: "arbitrary" })).toThrow();
  });
});

it.each(["history", "currency"])("keeps a %s hold local when the car has an advertised price", (code) => {
  const source = code === "history" ? "Last week's selling price $20,100" : "All prices are in CAD";
  const offer = { ...offers[0], quote: { ...quote, source }, advertised_price: "21000" };
  const issue = { code, detail: "Check one quote.", request: null, excerpts: [source],
    topic: code === "history" ? "quote_source" : null };
  const stopped = { ...verified, status: "incomplete", rank: null, calculated_total: null,
    difference: null, issues: [issue] };
  const read = (changes = {}) => readReport(
    { ...review, best_ids: [], results: [{ ...stopped, ...changes }, listing] }, [offer, offers[1]]);
  expect(read().results[0].issues[0].excerpts).toEqual([source]);
  expect(() => read({ delta_from_listing: "1200.50" })).toThrow(/verify/);
  expect(() => read({ calculated_total: "22200.50", difference: "0" })).toThrow(/verify/);
  expect(() => read({ evidence: { selling_price: "$20,100" } })).toThrow(/verify/);
  expect(() => read({ budget_remaining: "300.00" })).toThrow(/verify/);
  expect(() => read({ rank: 1, status: "ready" })).toThrow(/verify/);
  expect(() => read({ issues: [{ ...issue, excerpts: ["Other dealer"] }] })).toThrow(/verify/);
});
