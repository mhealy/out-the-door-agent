import { describe, expect, it } from "vitest";
import { chargeLabels } from "./model";
import { exampleOrders, readExampleOrder } from "./orderExample";
import type { Sheet } from "./visit";

const quote: Sheet = {
  dealer: "Baytown Hyundai", reference: "KM8JCDD10SU000001", vehicle: "Tucson", color: "", sample: true,
  asOf: "2026-12-28", excluded: [], validity: "", total: "40315",
  lines: [
    { name: "Selling price", detail: "", amount: "37950", cost: "$37,950.00", credit: false },
    { name: "Documentation fee", detail: chargeLabels.dealer, amount: "225", cost: "$225.00", credit: false },
    { name: "Tax, title, and license", detail: chargeLabels.government, amount: "2140", cost: "$2,140.00", credit: false },
  ],
};

describe("the same-total example", () => {
  it("reads both opposing changes from the original order, even when the prices differ by a cent", () => {
    for (const [text, delta] of [
      [exampleOrders.first, 89500],
      [exampleOrders.first.replace("$1,245", "$1,244.99").replace("$895", "$895.01"), 89501],
    ] as const) {
      const result = readExampleOrder(quote, text)!;
      expect(result.audit.changes.map((line) => line.delta)).toEqual([-delta, delta]);
      expect(result.audit.changes[1]).toMatchObject({ name: "Protection package", separate: true });
      expect(result.audit.totalChange).toBe(0);
      expect(result.audit.remainder).toBe(0);
      expect(result.audit.checked).toBe(3);
      expect(result.parts).toEqual([]);
    }
  });

  it("finds the actual fee subtotal instead of inventing new costs", () => {
    const split = readExampleOrder(quote, exampleOrders.second)!;
    expect(split.audit.changes).toEqual([]);
    expect(split.audit.incomplete).toBe(0);
    expect(split.parts.map((line) => line.amount)).toEqual(["1910", "85", "145"]);
    expect(split.audit.itemTotal).toBe(4031500);
  });

  it("cannot be used on a personal quote or with a mismatched, ambiguous or incomplete example", () => {
    expect(readExampleOrder({ ...quote, sample: false }, exampleOrders.first)).toBeNull();
    expect(readExampleOrder({ ...quote, reference: "DIFFERENT" }, exampleOrders.first)).toBeNull();
    expect(readExampleOrder({ ...quote, total: "39800" }, exampleOrders.first)).toBeNull();
    for (const source of [
      exampleOrders.first.replace("$895", "$896"),
      exampleOrders.first.replace("$37,950", "$37,055").replace("$1,245", "$2,140"),
      exampleOrders.first.replace("Protection package", "Title fee"),
      exampleOrders.second.replace("Registration", "Dealer service"),
      exampleOrders.second.replace("$1,910", "$1,915").replace("$225", "$220"),
      exampleOrders.second + "\nOther fee $135",
      "VIN KM8JCDD10SU000001",
    ]) expect(readExampleOrder(quote, source)).toBeNull();
  });
});
