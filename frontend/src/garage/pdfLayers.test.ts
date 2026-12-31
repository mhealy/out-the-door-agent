import { expect, it } from "vitest";
import { differentRows, pageLayers, repeatedPage } from "./pdfLayers";

const lines = ["Cash price $28,320", "Doc fee $225", "Processing fee $225", "Out the door $28,770"];
const worksheet = lines.join("\n");
const scanned = lines.join("\n\n");

it("counts a complete hidden search copy only once and retains links to both real charges", () => {
  const decision = pageLayers(worksheet, scanned, true);
  expect(decision).toBe("same");
  expect(pageLayers(worksheet, "  " + scanned.replace("Doc fee", "Doc   fee"), true)).toBe("same");
});

it.each([
  scanned.replace("$225", "$235"),
  scanned.replace("Doc fee $225", ""),
  scanned.replace("Doc fee $225", "Doc fee $225\nDoc fee $225"),
  scanned.replace("Doc fee", "Free item"),
  scanned.replace("Processing fee $225", "$225 Processing fee"),
  scanned.replace(",770", ".770"),
  scanned.replace("Out the door $28", "Out the door\n$28"),
  scanned + "\nRequires a trade",
  "Dealer financing required",
])("never combines different versions of a searchable page %s", (scan) => {
  expect(pageLayers(worksheet, scan, true)).toBe("uncertain");
});

it.each([
  ["Doc fee $225", "Doc fee $225", true],
  [worksheet, worksheet, false],
  [worksheet, "Theft package 900", false],
  [worksheet, "S225.00", false],
  [worksheet, "$ 225", false],
  [worksheet, "225", false],
  [worksheet, "Revised 27000 OTD", false],
  ["Fees $225.00", worksheet, false],
  ["New total: 28300", worksheet, false],
] as const)("does not guess how overlapping price regions fit together — example %#", (native, scan, hidden) => {
  expect(pageLayers(native, scan, hidden)).toBe("uncertain");
});

it.each([
  ["", worksheet],
  ["Page 2 of 3", worksheet],
  ["Vehicle 2027 Mazda CX-5. Stock QT-17. ZIP 85004", worksheet],
  [worksheet, "Requires dealer financing."],
  [worksheet, "Ready on January 8, 2027"],
  [worksheet, "3.5% APR for 60 months."],
])("keeps other page content — example %#", (native, scan) => {
  expect(pageLayers(native, scan, false)).toBe("separate");
});

it("keeps distinct printed and scanned fees only when every number occupies a different row", () => {
  const text = "First worksheet $225.";
  const scan = "Dealer processing fee $225.";
  expect(pageLayers(text, scan, false, true)).toBe("separate");
  expect(pageLayers(text, scan, false, false)).toBe("uncertain");
  expect(pageLayers(text, scan, true, true)).toBe("uncertain");
  expect(pageLayers(worksheet, worksheet, false, true)).toBe("uncertain");
  expect(pageLayers(worksheet, "Doc fee $225", false, true)).toBe("uncertain");
});

it("checks that all scanned numbers are accounted for and physically separate from printed numbers", () => {
  const run = { str: "$225", height: 12, transform: [12, 0, 0, 12, 20, 750] };
  const hit = { value: "$225", box: { top: 0.25, height: 0.04 } };
  const view = [0, 0, 612, 800];
  const scan = "Doc fee $225.";
  expect(differentRows([run], scan, [hit], view)).toBe(true);
  expect(differentRows([run], scan, [], view)).toBe(false);
  expect(differentRows([run], scan + " More $16", [hit], view)).toBe(false);
  const overlap = { ...hit, box: { top: 0.05, height: 0.04 } };
  expect(differentRows([run], scan, [overlap], view)).toBe(false);
  expect(differentRows([{ ...run, transform: [0, 12, -12, 0, 20, 750] }], scan, [hit], view)).toBe(false);
});

it("identifies repeated groups on a later page without deduplicating individual fees", () => {
  expect(repeatedPage(["Cover letter", worksheet], "Buyer's copy\n" + scanned)).toBe(2);
  expect(repeatedPage([worksheet], "New price $31,000")).toBe(0);
  expect(repeatedPage([worksheet], "Doc fee $225\nDoc fee $225")).toBe(0);
  expect(repeatedPage([worksheet], "Glass fee $225\nShipping $225")).toBe(0);
  expect(repeatedPage(["ZIP 85004\nStock 12345"], "ZIP 85004\nStock 12345")).toBe(0);
});
