import { describe, expect, it } from "vitest";
import { pageText, requiresScan, type PdfRun } from "./pdfLayout";

function cell(str: string, x: number, y: number, patch: Partial<PdfRun> = {}): PdfRun {
  return { str, dir: "ltr", width: str.length * 6, height: 12, transform: [12, 0, 0, 12, x, y], hasEOL: true, ...patch };
}

describe("physical rows of a PDF worksheet", () => {
  it("repairs separate text columns using positions, including right alignment and reordered prices", () => {
    const result = pageText([
      cell("Order #8489", 32, 770),
      cell("Selling price", 32, 700), cell("Doc fee", 32, 680), cell("Tax and title", 32, 660),
      cell("Cash OTD", 32, 640),
      cell("$27,125.01", 458, 641), cell("$2,400", 482, 660), cell("$24,500", 476, 699), cell("$225.01", 476, 680),
      cell("Dealer financing required.", 32, 590),
    ]);
    expect(result).toEqual({
      text: "Order #8489\nSelling price $24,500\nDoc fee $225.01\nTax and title $2,400\nCash OTD $27,125.01\nDealer financing required.",
      rows: 4,
    });
  });

  it("retains the printed side, cents, annotation marks and labels split into font runs", () => {
    const result = pageText([
      cell("  $", 50, 700, { hasEOL: false }), cell("1,250.01†", 68, 700), cell("$225", 50, 675),
      cell("Required ", 290, 700, { hasEOL: false }), cell("package", 344, 700),
      cell("Doc fee", 290, 675),
      cell("† Confirm before signing", 50, 600),
    ]);
    expect(result.text).toBe("$1,250.01† Required package\n$225 Doc fee\n† Confirm before signing");
    expect(result.rows).toBe(2);
  });

  it("leaves already paired and wrapped rows intact", () => {
    const result = pageText([
      cell("Doc fee", 10, 660, { hasEOL: false }), cell(" ", 66, 660, { hasEOL: false }),
      cell("$320", 245, 660), cell("Out the door", 10, 620), cell("$29,300", 10, 595),
      cell("Includes tax.", 10, 565),
    ]);
    expect(result).toEqual({ text: "Doc fee $320\nOut the door\n$29,300\nIncludes tax.", rows: 0 });
  });

  it("never assigns a field by sequence when the page geometry is ambiguous", () => {
    const left = [cell("Fees", 10, 700), cell("OTD", 10, 680)];
    for (const prices of [
      [cell("$500", 210, 683), cell("$30000", 210, 650)],
      [cell("$500", 210, 700), cell("$30000", 210, 680), cell("$27000", 320, 680)],
      [cell("$500", 25, 700), cell("$30000", 25, 680)],
      [cell("$500", 210, 700), cell("$30000", 210, 680, { dir: "rtl" })],
      [cell("$500", 210, 700), cell("$30000", 210, 680, { transform: [0, 1, -1, 0, 210, 680] })],
      [cell("$500", 210, 700), cell("some words", 210, 680)],
      [cell("$500", 210, 700), cell("$30000", 480, 680)],
    ]) {
      const all = [...left, ...prices];
      expect(pageText(all)).toEqual({ text: all.map((item) => item.str).join("\n"), rows: 0 });
    }
  });
});

const ops = {
  save: 1, restore: 2, transform: 3, paintFormXObjectBegin: 4, paintFormXObjectEnd: 5,
  paintImageXObject: 6, paintInlineImageXObject: 7, paintImageMaskXObject: 8,
  paintImageXObjectRepeat: 9, paintImageMaskXObjectRepeat: 10,
};
const lengthy = "A page full of selectable text. ".repeat(10);
const view = [0, 0, 612, 792];
const full = [520, 0, 0, -60, 46, 420];
const small = [40, 0, 0, 40, 56, 726];
const image = ["terms", 1400, 320];

describe("image terms can matter on a page of otherwise selectable text", () => {
  it("detects large image layers including slim footnotes, masks and embedded forms", () => {
    expect(requiresScan(lengthy, view, ops, [3, 6], [full, image])).toBe(true);
    expect(requiresScan(lengthy, view, ops, [3, 7], [[480, 0, 0, 12, 20, 12], [{ width: 700, height: 20 }]])).toBe(true);
    expect(requiresScan(lengthy, view, ops, [3, 8], [full, [{ width: 1100, height: 120 }]])).toBe(true);
    expect(requiresScan(lengthy, view, ops, [4, 3, 6, 5], [[[0.5, 0, 0, 1, 0, 0]], full, image, null])).toBe(true);
    expect(requiresScan(lengthy, view, ops, [9], [["im1", 480, -15, [30, 40]]])).toBe(true);
  });

  it("respects saved transforms, rotations and physical size rather than logo resolution alone", () => {
    expect(requiresScan(lengthy, view, ops, [1, 3, 2, 3, 6], [null, full, null, small, image])).toBe(false);
    expect(requiresScan(lengthy, view, ops, [4, 5, 3, 6], [[full], null, small, image])).toBe(false);
    expect(requiresScan(lengthy, view, ops, [3, 6], [[0, 445, -65, 0, 0, 0], image])).toBe(true);
    expect(requiresScan(lengthy, view, ops, [3, 6], [full, ["stamp", 9, 9]])).toBe(false);
    expect(requiresScan(lengthy, view, ops, [], [])).toBe(false);
  });

  it("still flags a sparse page with an image or no selectable text", () => {
    expect(requiresScan("", view, ops, [], [])).toBe(true);
    expect(requiresScan("Page 2", view, ops, [6], [image])).toBe(true);
    expect(requiresScan("Page 2", view, ops, [3, 6], [small, ["icon", 22, 22]])).toBe(false);
  });
});
