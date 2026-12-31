import { expect, it } from "vitest";
import { IncompletePage, pdfNotes } from "./pdfNotes";

const note = { subtype: "FreeText", contentsObj: { str: "Registration will be extra." } };
const widget = { subtype: "Widget", fieldType: "Tx", fieldValue: "New total is $31,400." };

it("uses only readable text, keeps the page, and ignores destinations and popup mirrors", () => {
  const result = pdfNotes([
    { ...note, ...{ author: "Agent", modified: "December" } },
    { ...note, subtype: "Popup" },
    { ...note, subtype: "Link" },
    { ...widget, ...{ fieldName: "Private data", url: "https://example.invalid" } },
  ], 3);
  expect(result.text.split("Registration")).toHaveLength(2);
  expect(result.text).toContain("page 3\nNew total is $31,400.");
  expect(result.text).not.toMatch(/Private|https|Agent|December/);
  expect(result.notice).toContain("a note and a form field");
});

it.each([
  { ...widget, fieldValue: "900 USD" }, { ...widget, fieldValue: "", hasAppearance: true },
  { ...widget, fieldValue: "   ", hasAppearance: true },
  { ...widget, password: true }, { ...widget, fileSelect: true }, { ...widget, hidden: true },
  { ...widget, annotationFlags: 32 }, { ...widget, fieldType: "Btn", fieldValue: "Yes" },
  { ...widget, fieldValue: ["one", "two"] }, { ...widget, fieldValue: "9".repeat(20_001) },
  { ...note, annotationFlags: 2 }, { ...note, contentsObj: { str: "$900" } },
  { ...note, subtype: "Stamp" }, { ...note, subtype: "Redact" }, { ...note, subtype: "Ink" },
  { subtype: "FileAttachment" }, { subtype: "Text" },
])("an unreadable mark, sensitive field or unlabeled price stops the page — row %#", (entry) => {
  const result = () => pdfNotes([note, entry], 2);
  expect(result).toThrow(IncompletePage);
  expect(result).toThrow(/Page 2.*Nothing was imported/);
  expect(result).not.toThrow(/New total|31,400/);
});
