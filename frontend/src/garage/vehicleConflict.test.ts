import { expect, it } from "vitest";
import { blankListing } from "./model";
import { vehicleConflict } from "./vehicleConflict";

function check(saved: string, source: string) {
  const row = blankListing();
  row.vehicle = saved;
  row.offer.reference = "QT-17";
  return vehicleConflict(row, source);
}

it.each([
  ["2027 Honda CR-V EX", "Vehicle: 2027 Honda CRV LX"],
  ["2027 Mazda CX-30 AWD", "Model: CX30"],
  ["2027 Tesla Model Y", "2027 Tesla Model Y Long Range"],
  ["2027 Ford F-150 Lariat", "New 2027 Ford F150"],
  ["2027 Mazda CX-5", "Vehicle: CX-5 Select"],
  ["2027 Mazda CX-5", "Model: Mazda CX-5"],
  ["Civic Sport", "Vehicle: 2027 Honda Civic"],
  ["CR-V EX", "2027 Honda CR-V"],
  ["2027 Honda Accord EX", "Model year: 2027"],
  ["2027 Honda Accord", "2026 sales tax rules apply."],
  ["2027 Honda Accord", "2026 taxes and dealer fees"],
  ["2027 Honda Accord", "2027 offer expires January 4."],
  ["2027 Honda Accord", "Vehicle: New"],
  ["2027 Honda Accord", "Trade-in: 2026 Honda Civic"],
  ["2027 Honda Accord", "2027 Honda Dealer of the Year"],
  ["2027 Honda Accord", "2027 Honda Accord\nQuote #AJ-55"],
  ["2027 Honda Accord", "Vehicle: 2027 Honda Accord LX"],
  ["2027 Mazda CX-5", "Vehicle: 2027 Mazda CX 5 AWD"],
  ["2027 Mazda3", "Vehicle: 2027 Mazda 3 Preferred"],
])("does not infer a conflict from an abbreviated model, trim, or unrelated year in %s / %s", (vehicle, text) => {
  expect(check(vehicle, text)).toBeUndefined();
});

it.each([
  ["2027 Honda CR-V EX", "Vehicle: 2027 Honda HR-V EX"],
  ["2027 Honda CR-V", "Quote for a 2027 Honda Civic"],
  ["2027 Tesla Model Y", "Vehicle: 2027 Tesla Model 3"],
  ["2027 Ford F-150 Lariat", "New 2027 Ford F250"],
  ["2027 Mazda CX-5", "Vehicle: CX-30 Preferred"],
  ["2027 Mazda3", "Vehicle: 2027 Mazda CX-3"],
  ["2027 Mazda CX-30", "2027 Mazda3"],
  ["2027 Mazda CX-5", "Vehicle: 2027 Mazda CX 50 AWD"],
  ["2027 Mazda CX-5", "Vehicle: 2027 Mazda CX-5\nModel: CX-30"],
  ["2027 Mazda CX-5", "2027 Mazda CX-50\nVehicle: 2027 Mazda CX-5"],
  ["2027 Mazda CX-5", "Stock QT-17\nInventory # QT-170"],
])("holds explicit model and inventory conflicts even among other lines — %s / %s", (vehicle, text) => {
  const result = check(vehicle, text);
  expect(result).toBeTruthy();
  expect(text).toContain(result);
});
