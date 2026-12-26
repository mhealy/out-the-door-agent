import { describe, expect, it } from "vitest";

import { blankListing, blankQuote } from "./model";
import { orderDifference, orderReference, prepareSheet, sheetText } from "./visit";
import { dealerMessage, type Entry } from "./workspace";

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
