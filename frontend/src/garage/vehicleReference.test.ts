import { describe, expect, it } from "vitest";
import { referenceKey, differingPositions, mentionedReferences, vinWarning } from "./vehicleReference";
import { orderReference } from "./visit";

const vin = "1HGCM82633A004352";

describe("vehicle identifiers on buyer paperwork", () => {
  it("understands printed labels, common PDF spacing and pasted VINs", () => {
    for (const input of [vin, "VIN # 1HG CM8263 3A004352", "vin: 1hgc-m8263-3a004352", "VIN No. " + vin]) {
      expect(referenceKey(input)).toBe(vin);
      expect(orderReference(vin, input)).toBe("same");
    }
    for (const input of ["stk. no. Q‑937", "Stock #Q-937", "#q-937", "Stock: #Q-937", "Stock #: Q-937", "STK No. # : Q-937"]) {
      expect(orderReference("Q-937", input)).toBe("same");
    }
    expect(orderReference("STK-301", "Stock STK-301")).toBe("same");
    expect(orderReference("STK-301", "301")).toBe("different");
    expect(orderReference("Q-937", "Stock Q937")).toBe("different");
    expect(orderReference("Stock No. 0012/9", "12/9")).toBe("different");
    expect(orderReference(vin, "004352")).toBe("different");
    expect(orderReference(vin, "VIN: 1HG CM8263 3A0O4352")).toBe("different");
  });

  it("marks precisely which characters differ, including repeated digits", () => {
    expect(differingPositions(vin, "Vin: 1HG CM8263 3A004253")).toEqual([15, 17]);
    expect(differingPositions("STK-301", "stk-302")).toEqual([7]);
    expect(differingPositions("Stock #123-22", "#123-22")).toEqual([]);
    // A missing character can shift every subsequent position.
    expect(differingPositions("123-22", "12322")).toEqual([]);
  });

  it("checks the U.S. VIN check digit, including X, without correcting anything", () => {
    expect(vinWarning(vin, "2003 Honda Accord")).toBeNull();
    expect(vinWarning("VIN #1M8GDM9AXKP042788", "1989 Bus")).toBeNull();
    expect(vinWarning("VIN: 1hg cm8263 3a004353", "2003 Honda")).toContain("check digit");
    expect(vinWarning("1M8GDM9A0KP042788", "")).toContain("check digit");
    expect(vinWarning("1HGCM82633AOO4352", "")).toMatch(/I, O or Q/);
    expect(vinWarning("VIN: 1HGCM82633A00435", "")).toContain("17");
    expect(vinWarning("", "")).toBeNull();
    expect(vinWarning("Stock #1HGCM82633A004353", "")).toBeNull();
    expect(vinWarning("STK-301", "2026 Honda")).toBeNull();
  });

  it("flags an inconsistent year code without assuming a unique decade", () => {
    expect(vinWarning(vin, "2026 Accord")).toMatch(/model year.*2026/);
    expect(vinWarning("1M8GDM9AXKP042788", "2019 Bus")).toBeNull();
    expect(vinWarning("1M8GDM9AXKP042788", "Bus, $2018 deposit")).toBeNull();
    expect(vinWarning(vin, "Accord")).toBeNull();
  });
});

it("keeps incomplete VINs and visibly split numbers out of one-click order ID choices", async () => {
  const { orderIdentifiers } = await import("./vehicleReference");
  expect(orderIdentifiers("Buyer order VIN #1HGCM82633A004352\nOTD $40000")).toEqual({ ids: [vin], incomplete: false });
  expect(orderIdentifiers("Buyer order VIN: 1HGCM8263 3A004352\nTotal $123")).toMatchObject({ incomplete: true });
  expect(orderIdentifiers("VIN: 004352. Selling price $20,000.")).toMatchObject({ incomplete: true });
  expect(orderIdentifiers("Manufacturer VIN: #JT123\nRegistration fee $125")).toMatchObject({ incomplete: true });
  expect(orderIdentifiers("Stock #PS415\nRegistration $3")).toEqual({ ids: ["PS415"], incomplete: false });
  expect(orderIdentifiers("Stock #PS415 and other stock PS416.")).toEqual({ ids: ["PS415", "PS416"], incomplete: false });
});

it("treats mixed unit codes as stock without taking a model year as a unit", () => {
  expect(referenceKey("Unit H64")).toBe("H64");
  expect(mentionedReferences("2026 Civic sedan, unit H64. No extras to buy.")).toEqual(["H64"]);
  expect(mentionedReferences("Unit 2026. Unit cost $150.")).toEqual([]);
  expect(referenceKey("Unit 2026")).not.toBe("2026");
});
