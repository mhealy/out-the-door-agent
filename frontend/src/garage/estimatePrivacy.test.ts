import { expect, it } from "vitest";

import { archiveOffer } from "./archive";
import { currentEstimate } from "./estimateSource";
import { backup, readBackup } from "./library";
import { blankListing, blankPlan, blankQuote, type Listing, type Plan, type Scenario } from "./model";
import { keepBothPrices } from "./paymentEdits";
import { savedPair, savePair } from "./lenders";
import { restoreSelection } from "./privacy";
import type { Entry } from "./workspace";

const updated = "2026-12-31T06:00:00Z";
const plan: Plan = { ...blankPlan(), name: "Commuter", budget: "33017",
  listings: ["West", "East"].map((dealer): Listing => ({
    ...blankListing(), dealer, vehicle: "Alder", updated,
    offer: { id: dealer, reference: dealer + "17", advertised_price: null,
      quote: { ...blankQuote(), claimed_otd: dealer === "West" ? "30500" : "31000", terms: "cash", reviewed: true,
        source: dealer + " current written terms" } },
  })) };
const loan = { price: "33017", down: "0", apr: "0", months: 60, trade_value: "0", trade_payoff: "0", extra: "0" };
function estimate(name: string, price: string, priceFrom?: Scenario["priceFrom"]): Scenario {
  return { id: crypto.randomUUID(), name, saved: updated, loan: { ...loan, price }, ...(priceFrom && { priceFrom }) };
}
const west = estimate("West private", "30500", { listingId: "West", quoteAt: updated, method: "cash" });
const east = estimate("Other lender", "31000", { listingId: "East", quoteAt: updated, method: "cash" });
const own = estimate("Separate estimate", "33017", "entered");
const limit = estimate("From my ceiling", "33120.50", "limit");
const legacy = estimate("Legacy bank", "33017");
const copy = (purchase: Plan) => readBackup(backup(purchase));
const exclude = { text: new Map<string, string>(), excluded: ["West"], omitBudget: true };

it("removes excluded records by origin, preserving a separate amount and explicit zeros", () => {
  const original = { ...plan, scenarios: [west, own, east, limit] };
  const input = backup(original);
  expect(JSON.parse(input).version).toBe(12);
  const selected = restoreSelection(readBackup(input), exclude);
  expect(selected.scenarios).toEqual([own, east]);
  expect(copy(copy(selected)).scenarios).toEqual([own, east]);
  expect(backup(selected)).not.toMatch(/West|30500|33120|ceiling/);
  expect(backup(original)).toBe(input);
  expect(restoreSelection(original, { ...exclude, omitBudget: false }).scenarios).toEqual([own, east, limit]);
  expect(restoreSelection(original, { ...exclude, excluded: [] }).scenarios).toEqual([west, own, east]);
});

it("keeps ambiguous old estimates on a full restore and offers an explicit choice on a selective restore", () => {
  const source = copy({ ...plan, scenarios: [legacy, own, east] });
  expect(restoreSelection(source, { ...exclude, excluded: [], omitBudget: false }).scenarios).toEqual(source.scenarios);
  for (const edits of [exclude, { ...exclude, excluded: [] }, { ...exclude, omitBudget: false }]) {
    const without = restoreSelection(source, edits);
    expect(without.scenarios).toEqual([own, east]);
    expect(backup(without)).not.toContain("Legacy bank");
    expect(restoreSelection(source, { ...edits, keepOlder: [legacy.id] }).scenarios).toEqual(source.scenarios);
  }
  expect(restoreSelection(source, { ...exclude, excluded: [], omitBudget: false, skipEstimates: [own.id] })
    .scenarios).toEqual([legacy, east]);
});

it("excludes the loan pair with the omitted dealer, including a detached or legacy pair", () => {
  const row = plan.listings[0];
  const financing = { ...row, offer: { ...row.offer, quote: {
    ...row.offer.quote!, claimed_otd: "29200", source: "Dealer finance offer", terms: "finance" as const,
  } } };
  const paired = keepBothPrices(plan, "West", financing, "dealer", true);
  const pair = paired.listings[0].dealerOption!.id;
  const linked = savePair(paired, [{ ...loan, price: "29200" }, { ...loan, price: "30500" }], pair);
  const original = { ...linked, scenarios: [...linked.scenarios, own, east] };
  const historic = { ...original, scenarios: original.scenarios.map(({ priceFrom, ...item }) =>
    item.pairId ? item : { ...item, priceFrom }) };
  const detached = { ...original, listings: plan.listings };
  const archived = archiveOffer(original, "West", "paused");
  expect(restoreSelection(archived, { ...exclude, excluded: ["East"] }).scenarios).toEqual([...linked.scenarios, own]);
  for (const source of [original, historic, detached]) {
    const saved = restoreSelection(copy(source), { ...exclude, keepOlder: source.scenarios.map((item) => item.id) });
    expect(saved.scenarios).toEqual([own, east]);
    expect(backup(copy(saved))).not.toMatch(/West|29200|30500|Dealer loan/);
    expect(backup(saved)).not.toContain(pair);
  }
});

it("ties an estimate to its quote version and its car even when prices match", () => {
  const row = { ...plan.listings[0], check: { rank: 1, calculated_total: "30500.00" } } as Entry;
  expect(currentEstimate(west, [row], [])).toBe(true);
  expect(currentEstimate(west, [{ ...row, quoteAt: updated, updated: "2027-01-02T00:00:00Z" }], [])).toBe(true);
  expect(currentEstimate(west, [{ ...row, updated: "2027-01-02T00:00:00Z" }], [])).toBe(false);
  expect(currentEstimate(west, [{ ...row, check: { ...row.check, rank: null } }], [])).toBe(false);
  expect(currentEstimate(west, [{ ...row, check: { ...row.check, calculated_total: "30500.01" } }], [])).toBe(false);
  expect(currentEstimate(west, [row], ["West"])).toBe(false);
  expect(currentEstimate(west, [row], ["East"])).toBe(true);
  expect(currentEstimate(west, [], [])).toBe(false);
  expect(currentEstimate(own, [], ["West"])).toBe(true);
  expect(currentEstimate(legacy, [row], ["West"])).toBe(false);
});

it("keeps a handwritten outside price independent of the dealer’s finance-only price", () => {
  const original = structuredClone(plan);
  const row = original.listings[0];
  row.offer.quote!.terms = "finance";
  const dealer = { ...loan, price: "30500", apr: "2" };
  const outside = { ...loan, price: "31200", apr: "3" };
  const saved = savePair(original, [dealer, outside], undefined, "West");
  expect(savedPair(saved, [dealer, outside], undefined, "West")).toBe(true);
  expect(savedPair(saved, [dealer, outside])).toBe(false);
  const entry = { ...row, check: { rank: null, finance_price: "30500" } } as Entry;
  expect(currentEstimate(saved.scenarios[0], [entry], [])).toBe(true);
  expect(currentEstimate(saved.scenarios[0], [entry], ["West"])).toBe(false);
  expect(restoreSelection(copy(saved), exclude).scenarios.map((item) => item.loan)).toEqual([outside]);
  expect(() => savePair(original, [dealer, outside], undefined, "East")).toThrow();
  original.listings[0].needsNewQuote = true;
  expect(() => savePair(original, [dealer, outside], undefined, "West")).toThrow();
});
