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
  "ZIP: 85281\n" + address.replace("85281", "85004"),
])("holds a different or uncertain location in %s", (source) => {
  expect(checkZip(source, "85004", "West Mazda").conflict).toBe(true);
});

it.each(["Your rate in 85004", "Sales tax rate for 85004", "Stock 85004", "Our rate in 85004.01",
  "Registration 85004", "Payment $85281", address.replace("85281", "85004"),
])("does not establish registration with %s", (source) => {
  expect(checkZip(source, "85004", "West Mazda")).toEqual({ match: false, conflict: false });
});
