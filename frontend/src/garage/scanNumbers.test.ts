import { describe, expect, it } from "vitest";
import { editNumber, moveNumbers, scanNumbers, type RecognizedWord } from "./scanNumbers";

const word = (text: string, left: number, confidence = 0.96): RecognizedWord => ({
  text, confidence, rect: { left, top: 60, right: left + 80, bottom: 90 },
});

function scan(line: string) {
  return scanNumbers(line, line.split(/\s+/).map((text, i) => word(text, i * 100)), 1000, 300);
}

const line = "📋 Quote 2026\nDoc $225. Fee $225.\nOTD $27,125.00.";
const file = new Blob();
const numbers = scan(line);

describe("editable links to scanned figures", () => {
  it("uses original locations, including Unicode, repeated values and sentence punctuation", () => {
    expect(numbers.map((n) => n.value)).toEqual(["2026", "$225", "$225", "$27,125.00"]);
    expect(numbers.map((n) => n.start)).toEqual([
      line.indexOf("2026"), line.indexOf("$225"), line.lastIndexOf("$225"), line.indexOf("$27"),
    ]);
    expect(numbers[0].box).toEqual({ left: 0.2, top: 0.2, width: 0.08, height: 0.1 });
    expect(numbers.every((n) => !n.uncertain)).toBe(true);
  });

  it("flags dubious readings for inspection without guessing replacement digits", () => {
    const words = [word("$O.OO", 50), word("S25O", 150), word("$22.10", 250, 0.62), word("45%", 350)];
    const hits = scanNumbers("$O.OO   S25O\n$22.10   45%", words, 500, 500);
    expect(hits.map((n) => [n.value, n.uncertain])).toEqual([
      ["$O.OO", true], ["S25O", true], ["$22.10", true], ["45%", false],
    ]);
  });

  it("selects both halves of a broken price without changing the digits", () => {
    for (const raw of ["$29, 945.50", "$29 ,945.50", "$29, 945", "$29 945.50", "$29,945. 50", "$29,945 .50", "$29,945.5 0"]) {
      const source = "OTD " + raw + ". Title $40.";
      const points = scan(source);
      expect(points.map((v) => v.value), raw).toEqual([raw, "$40"]);
      expect(points[0].uncertain).toBe(true);
      expect(points[0].box).toMatchObject({ left: 0.1, width: 0.18 });
      const edit = editNumber(source, [{ file, numbers: points }], points[0], "$29,945.51");
      expect(edit.text).toEqual("OTD $29,945.51. Title $40.");
      expect(edit.photos[0].numbers[1].start).toEqual(edit.text.indexOf("$40"));
    }
  });

  it("does not join normal tokens or unrelated lines and columns", () => {
    expect(scan("Title $40. $249 dealer").map((n) => n.value)).toEqual(["$40", "$249"]);
    expect(scan("Stock 42 512").map((n) => n.value)).toEqual(["42", "512"]);
    expect(scan("Title $40,\n301 doc").map((n) => n.value)).toEqual(["$40", "301"]);
    expect(scan("OTD $29,945. 60 months").map((n) => n.value)).toEqual(["$29,945", "60"]);
    const words = [word("$40,", 10), word("301", 825)];
    expect(scanNumbers("$40, 301", words, 1000, 300).map((n) => n.value)).toEqual(["$40", "301"]);
  });

  it("never maps onto an unconfirmed or missing word", () => {
    expect(scan("Quote: $ 900 or $$").map((hit) => hit.value)).toEqual(["900"]);
    expect(scanNumbers("Doc $225. Fee $225.", [word("Doc", 10), word("$225.", 100)], 500, 200)).toEqual([]);
    expect(scanNumbers("$25", [word("$20", 0)], 300, 150)).toEqual([]);
    expect(scanNumbers("$25", [word("$25", 0)], 0, 150)).toEqual([]);
    expect(scanNumbers("$25", [word("$25", 305)], 300, 150)).toEqual([]);
    expect(scanNumbers("$25", [word("$25", Number.NaN)], 300, 150)).toEqual([]);
  });

  it("updates one occurrence and moves the remaining references across PDF pages", () => {
    const prefix = "Printed header $225.\n";
    const first = moveNumbers(numbers, prefix.length);
    const second = moveNumbers(numbers, prefix.length + line.length + 1);
    const text = prefix + line + "\n" + line;
    const photos = [{ page: 1, file, numbers: first }, { page: 2, file, numbers: second }];
    const one = editNumber(text, photos, first[2], "$1,005.25");
    expect(one.text).toBe(prefix + line.replace("Fee $225.", "Fee $1,005.25.") + "\n" + line);
    const two = editNumber(one.text, one.photos, one.photos[1].numbers[1], "$0");
    expect(two.text).toBe(prefix + line.replace("Fee $225.", "Fee $1,005.25.") + "\n" + line.replace("Doc $225.", "Doc $0."));
    for (const photo of two.photos) {
      for (const hit of photo.numbers) {
        expect(two.text.slice(hit.start, hit.start + hit.value.length)).toBe(hit.value);
      }
    }
    expect(first[2].value).toBe("$225");
    expect(two.photos[0].file).toBe(file);
    expect(two.photos[1].numbers[0].box).toEqual(first[0].box);
  });

  it("allows retyping and rejects stale links, out-of-bounds updates or edits that break the text limit", () => {
    const photos = [{ file, numbers }];
    const removed = editNumber(line, photos, numbers[1], "");
    expect(editNumber(removed.text, removed.photos, removed.photos[0].numbers[1], "$225").text).toBe(line);
    expect(() => editNumber(line, photos, { ...numbers[0] }, "$12")).toThrow(/changed/);
    expect(() => editNumber("redacted", photos, numbers[0], "$12")).toThrow(/changed/);
    expect(() => editNumber(line, photos, numbers[0], "new\nline")).toThrow();
    expect(() => editNumber(line.padEnd(20000), photos, numbers[1], "$1,500")).toThrow(/20,000/);
  });
});
