import { expect, it } from "vitest";
import { checkZip } from "./registrationZip";

const area = "Registration ZIP 85004.";
const address = "West Mazda | 1200 W Example Ave | Tempe AZ | ZIP: 85281";

it.each([
  area + "\n" + address,
  address + "\r\n" + area,
  "Registration in 85004. Tax $1,500 (your rate in 85004).",
  "For registration in 85004-1437. Stock 85281.",
])("uses the registration separately from a printed dealer address in %s", (source) => {
  expect(checkZip(source, "85004", "West Mazda")).toEqual({ match: true, conflict: false });
});

it.each([
  address,
  area + "\nRegistration ZIP 85281.",
  area + "\nTax for Tempe AZ | ZIP: 85281",
  area + "\n" + address + " for registration",
  area + "\n" + address + "\nZIP: 85281",
  area + "\n" + address + "\nSales tax based on ZIP 85281",
  area + "\nPlease deliver to " + address,
  area + "\nYour address | 1200 W Example Ave | Tempe AZ | ZIP: 85281",
  area + "\nSales tax:\n$1,250 (your rate in 85281)",
  area + "\nSales tax rate for 85281",
  "Charges confirmed (your   rate\tin 85281)",
  "Registration ZIP:85281",
  "OTD for postal 85281 is $30,500",
  "Cash OTD for postal code 85281 comes to 30500",
  "ZIP: 85281\n" + address.replace("85281", "85004"),
])("holds a different or uncertain location in %s", (source) => {
  expect(checkZip(source, "85004", "West Mazda")).toMatchObject({ conflict: true, other: "85281" });
});

it.each(["Your rate in 85004", "Sales tax rate for 85004", "Stock 85004", "Our rate in 85004.01",
  "Registration 85004", "Payment $85281", address.replace("85281", "85004"),
])("does not establish registration with %s", (source) => {
  expect(checkZip(source, "85004", "West Mazda")).toEqual({ match: false, conflict: false });
});

it.each([
  "Out-the-door price for 85281-0032: $30,500",
  "Cash OTD for 85281 is $30,500.00", "Cash OTD for\n85281 would be $30,500",
  "30,500 out the door for 85281.", "30500 cash OTD for 85281",
  "$30,500 O.T.D. for 85281.", "OTD  for  85281  will be  30500",
  "*Cash OTD (postal 85281)*\n$30,500", "**OUT THE DOOR (Postal:85281-2040)**\n$30,500",
  "Drive-away amount (registration postal # 85281)\r\n$30,500",
])("checks the area attached to a price without proving the buyer’s registration in %s", (source) => {
  expect(checkZip(source, "85281")).toEqual({ match: false, conflict: false });
  expect(checkZip(source, "85004")).toEqual({ match: false, conflict: true, other: "85281" });
  expect(checkZip(area + "\n" + source, "85004")).toEqual({ match: true, conflict: true, other: "85281" });
});

it.each([
  "Cash OTD for 30500", "OTD for $30500", "OTD for 30500.00",
  "OTD for 30500.50: is this possible?", "OTD for 85281 miles",
  "Stock 85281", "*Cash OTD (85281)*\n$30,500", "OTD for 2027 Mazda", "OTD for 123456 is $30,500",
  "OTD for QT-17 is 85281", "Stock QT-17. OTD $30,500. Call 555-555-8528",
])("does not mistake a price, reference or mileage for a conflicting ZIP in %s", (source) => {
  expect(checkZip(source, "85004")).toEqual({ match: false, conflict: false });
});
