import { describe, expect, it } from "vitest";

import { blankListing, blankQuote } from "./model";
import { pocketText, questionCard, quoteCard, splitLines } from "./pocket";
import { orderDifference, orderReference, prepareSheet, sheetText } from "./visit";
import { dealerMessage } from "./dealerMessage";
import type { Entry } from "./workspace";

const current: Entry = {
  ...blankListing(),
  dealer: "Corner Motors", vehicle: "2025 Touring", color: "Teal",
  notes: "My budget is $44,000", url: "https://private.example.org",
  offer: {
    id: "a", advertised_price: "39950", reference: "STK-301",
    quote: {
      ...blankQuote(), reviewed: true, terms: "cash", addons: "none",
      source: "Internal email body", selling_price: "37000", claimed_otd: "38400.05",
      charges: [
        { kind: "dealer", name: "Doc fee", amount: "200" },
        { kind: "government", name: "Tax", amount: "1300.05" },
        { kind: "credit", name: "Price adjustment", amount: "100" },
        { kind: "optional", name: "Warranty", amount: "750" },
      ],
    },
  },
  check: {
    id: "a", status: "ready", issues: [], evidence: {}, rank: 2, effective_terms: "cash", valid_through: null,
    calculated_total: "38400.05", difference: "0", budget_remaining: "5599.95", delta_from_listing: "-1549.95",
    subtotals: { dealer: "200", government: "1300.05", addon: null, credit: "100", optional: "750" },
  },
};

describe("taking a quote to the dealer", () => {
  it("takes only relevant details of a dated quote including excluded products onto a phone", () => {
    const sheet = prepareSheet(current, "2026-09-20", true)!;
    const card = quoteCard({ ...sheet, validity: "Valid through Sep 26, 2026" });
    const text = pocketText(card);
    for (const mention of ["Sample", "Sep 20, 2026", "STK-301", "Corner Motors", "2025 Touring",
      "Teal", "$38,400.05", "−$100.00", "Warranty ($750.00)", "Sep 26, 2026", "excluded",
      "even when the total matches", "won’t update"]) expect(text).toContain(mention);
    expect(JSON.stringify(card)).not.toMatch(/budget|44,000|5599|private|39950|Internal email|notes|https|source/i);
    expect(card.lines).toHaveLength(4);
    expect(card.lines.map((line) => line.name)).not.toContain("Warranty");
  });

  it("turns unresolved terms into questions without copying any dealer text, figures or identifiers", () => {
    const card = questionCard(false, "2026-09-20", {
      ...current.check,
      issues: ["conditional", "math", "identity", "deadline"].map((code) => ({
        code, detail: "Private stock number. $38,400.05", request: "Call Alex",
      })),
      deposit_request: "PRIVATE ask for a $500 hold",
    });
    const text = pocketText(card);
    expect(text).toMatch(/Questions only/i);
    expect(text).toMatch(/deposit.*refund/i);
    expect(text).toMatch(/discounts/i);
    expect(text).toMatch(/reconcile/i);
    expect(text).toMatch(/VIN/);
    expect(JSON.stringify(card)).not.toMatch(/\$|38,400|38400|500|Alex|stock number|Corner Motors|Teal|PRIVATE|STK-301/i);
    expect(card.lines).toEqual([]);
  });

  it("wraps unusually long identifiers and words without losing their characters or splitting emoji", () => {
    const measure = (text: string) => Array.from(text).length;
    const vin = "1HGCM82633A004352";
    expect(splitLines(vin, 5, measure)).toEqual(["1HGCM", "82633", "A0043", "52"]);
    expect(splitLines("Short  names\nfit here", 11, measure)).toEqual(["Short names", "fit here"]);
    const family = "👨‍👩‍👧‍👧";
    expect(splitLines("hi" + family + "car", 7, measure)).toEqual(["hi", family, "car"]);
  });

  it("requires a lower explicit target on an eligible offer and leaves out other personal figures", () => {
    const request = dealerMessage(current, "counter", "38000.04");
    expect(request).toContain("$38,000.04");
    expect(request).not.toMatch(/44,000|5599|budget|private|Internal email|Warranty/i);
    for (const target of ["0", "1.999", "38400.05", "50000", null]) {
      expect(dealerMessage(current, "counter", target)).toBe("");
    }
    expect(dealerMessage({ ...current, check: { ...current.check, rank: null } }, "counter", "1")).toBe("");
  });

  it("compares the exact stock number, including the full suffix and punctuation", () => {
    expect(orderReference("STK-301", "")).toBe("missing");
    expect(orderReference("", "STK-301")).toBe("unavailable");
    expect(orderReference("STK-301", " stk-301  ")).toBe("same");
    expect(orderReference("STK-301", "STK-3012")).toBe("different");
    expect(orderReference("STK-301", "STK301")).toBe("different");
  });

  it("finds one-cent changes and refuses empty or malformed order amounts", () => {
    expect(orderDifference("32444.99", "32445")).toBe(1);
    expect(orderDifference("29999.91", "29999.90")).toBe(-1);
    expect(orderDifference("21300", "21300.00")).toBe(0);
    expect(orderDifference("0.01", "99999999.99")).toBe(9999999998);
    for (const invalid of ["", "0", "25000.012", "0x100", "-24000", "unknown"]) {
      expect(orderDifference("19000", invalid)).toBeNull();
    }
  });

  it("only makes a sheet for a ranked written quote", () => {
    expect(prepareSheet({ ...current, check: { ...current.check, rank: null, status: "expired" } }, "2026-10-01", false)).toBeNull();
    expect(prepareSheet({ ...current, offer: { ...current.offer, quote: null } }, "2026-10-01", false)).toBeNull();
  });

  it("keeps discounts and optional products distinct and excludes private information", () => {
    const sheet = prepareSheet(current, "2026-10-01", false)!;
    const text = sheetText(sheet);
    expect(text).toContain("Corner Motors");
    expect(text).toContain("STK-301");
    expect(text).toContain("$38,400.05");
    expect(text).toContain("−$100.00");
    expect(text).toContain("Warranty");
    expect(text).toMatch(/excluded/i);
    expect(text + JSON.stringify(sheet)).not.toMatch(/44,000|5599|budget|private|Internal email|39950/i);
    expect(sheetText(prepareSheet(current, "2026-10-01", true)!)).toMatch(/Sample/);
  });
});

describe("negotiating a reviewed offer", () => {
  it("can ask about specific required extras without sharing a ceiling or seller text", () => {
    const offer = {
      ...current,
      offer: {
        ...current.offer, quote: {
          ...current.offer.quote!, addons: "listed" as const, claimed_otd: "38900.05",
          charges: [...current.offer.quote!.charges, { name: "Glass protection", amount: "500", kind: "addon" as const }],
        },
      },
      check: { ...current.check, calculated_total: "38900.05", subtotals: { ...current.check.subtotals, addon: "500" } },
    };
    const draft = dealerMessage(offer, "negotiate");
    expect(draft).toContain("Glass protection");
    expect(draft).toContain("$500.00");
    expect(draft).toContain("$38,900.05");
    expect(draft).not.toMatch(/44,000|5599|budget|private|Internal email|Warranty/i);
    expect(dealerMessage(offer, "confirm")).toContain("$38,900.05");
    const unresolved = { ...offer, check: { ...offer.check, status: "mismatch" as const, rank: null } };
    expect(dealerMessage(unresolved, "negotiate")).not.toContain("$38,900.05");
  });
});

it("distinguishes prices recorded the same day without putting an amount, ID or dealer in the filename", async () => {
  const { pocketFile } = await import("./pocket");
  const morning = "2026-09-18T14:31:55.022Z";
  const afternoon = "2026-09-18T16:31:55.022Z";
  const copy = (quoteAt: string, updated: string) => {
    const sheet = prepareSheet({ ...current, quoteAt, updated }, "2026-09-20", false)!;
    return { text: sheetText(sheet), card: quoteCard(sheet) };
  };
  const before = copy(morning, afternoon), after = copy(afternoon, afternoon);
  expect(pocketText(before.card)).toContain("Recorded Sep 18, 2026 · 14:31:55 UTC");
  expect(before.text).toContain("Recorded Sep 18, 2026 · 14:31:55 UTC");
  expect(pocketText(after.card)).toContain("Recorded Sep 18, 2026 · 16:31:55 UTC");
  expect(pocketFile(before.card)).toBe("outthedoor-quote-2026-09-20-20260918-143155022");
  expect(pocketFile(after.card)).not.toEqual(pocketFile(before.card));
  expect(pocketFile(copy(morning, "2026-09-20T00:00:00.001Z").card)).toEqual(pocketFile(before.card));
});


it("compares a financing-only order explicitly without issuing a cash card or changing the price", async () => {
  const { auditOrder, orderQuestions } = await import("./order");
  const entry: Entry = {
    ...current,
    offer: { ...current.offer, quote: { ...current.offer.quote!, terms: "finance" } },
    check: { ...current.check, rank: null, status: "conditional", effective_terms: "finance",
      budget_remaining: null, finance_price: "38400.05", restrictions: ["finance"],
      issues: [{ code: "conditional", detail: "Dealer financing required", request: null }] },
  };
  const day = "2026-12-28";
  expect(prepareSheet(entry, day, false)).toBeNull();
  const conditional = prepareSheet(entry, day, false, "finance")!;
  expect(conditional?.financingRequired).toBe(true);
  expect(conditional.total).toBe("38400.05");
  expect(conditional.lines).toEqual(prepareSheet(current, day, false)!.lines);
  const card = quoteCard(conditional);
  expect(card.kind).toBe("questions");
  expect(pocketText(card)).not.toMatch(/38,400|301|quote total/);
  const text = sheetText(conditional);
  expect(text).toMatch(/dealer financing required/i);
  expect(text).not.toMatch(/cash|44,000|5599|budget|private|internal email|39950/i);
  const audit = auditOrder(conditional, conditional.lines.map(() => "same"), [], "38401");
  const questions = orderQuestions(conditional, audit, false);
  expect(questions).toMatch(/dealer financing/i);
  expect(questions).toContain("$38,400.05");
  expect(questions).not.toMatch(/cash|internal email|budget/i);
  expect(entry.check.rank).toBeNull();
  for (const patch of [
    { finance_price: null }, { finance_price: "38400.04" }, { restrictions: ["finance", "trade"] as const },
    { valid_through: "2026-12-27" }, { issues: [...entry.check.issues, { code: "deadline", detail: "?", request: null }] },
  ]) {
    const check = { ...entry.check, ...patch, restrictions: [...(patch.restrictions ?? ["finance"] as const)] };
    expect(prepareSheet({ ...entry, check }, day, false, "finance")).toBeNull();
  }
  expect(prepareSheet(current, day, false, "finance")).toBeNull();
});
