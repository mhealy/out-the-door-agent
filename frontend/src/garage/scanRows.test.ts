import { describe, expect, it } from "vitest";
import type { RecognizedWord } from "./scanNumbers";
import { rowReading, separatedColumns } from "./scanRows";

const lead = "Stock M6688 cash only";
const labels = ["List price", "Adjustment", "Selling price", "Doc fee", "Title", "Taxes", "Out the door"];
const prices = ["26,500.00", "-1,500.00", "25,000.00", "95.00", "95.00", "1,555.00", "$26,745.00"];
const broken = [lead, ...labels, ...prices.slice(0, -1), "$26, 745."].join("\n");
const joined = [lead, ...labels.map((row, i) => row + " " + prices[i])].join("\n");
function geometry(text: string) {
  const words: RecognizedWord[] = [];
  text.split("\n").forEach((line, row) => {
    const vals = line.split(" ");
    let x = 40;
    for (const [i, value] of vals.entries()) {
      const width = value.length * 11;
      const amount = row > 0 && i === vals.length - 1;
      const left = amount ? (row < 3 ? 450 : 710) - width - row : x;
      const top = 60 + row * 66 + (amount ? 4 : 0);
      words.push({ text: value, confidence: 0.96, rect: { left, right: left + width, top, bottom: top + 22 } });
      x += width + 6;
    }
  });
  return words;
}

describe("line-reading fallback", () => {
  it("runs only when page segmentation has left multiple complete prices by themselves", () => {
    expect(separatedColumns(broken)).toBe(true);
    expect(separatedColumns("Description\n$3,275.00\n-$188.99")).toBe(true);
    expect(separatedColumns("A note with 0.99% APR\n27,106.75")).toBe(false);
    expect(separatedColumns("1.6\n299,444\n2027\n+1-555-555-1234")).toBe(false);
    expect(separatedColumns(joined)).toBe(false);
  });
  it("accepts a whole new reading with repeated aligned amounts, including previously truncated digits", () => {
    expect(rowReading(broken, joined, geometry(joined))).toBe(7);
  });
  it.each([
    ["missing condition", joined.replace("cash only", "cash")],
    ["changing the meaning of a line", joined.replace("cash only", "only cash")],
    ["moved label", joined.replace("Doc fee", "fee Doc")],
    ["changed sign", joined.replace("-1,500", "1,500")],
    ["dropped duplicate", joined.replace("Title 95.00", "Title")],
    ["changed cent", joined.replace("95.00", "95.01")],
    ["multiple prices on one row", joined.replace("Title 95.00", "Title 21.50 95.00")],
    ["leftover detached amounts", joined + "\n$23.00"],
  ])("rejects %s", (_, after) => {
    expect(rowReading(broken, after, geometry(after))).toBe(0);
  });
  it("rejects unreliable word mapping, a crossed row and scattered prices", () => {
    const actual = geometry(joined);
    expect(rowReading(broken, joined, actual.slice(1))).toBe(0);
    actual.at(-1)!.rect.top -= 42;
    actual.at(-1)!.rect.bottom -= 42;
    expect(rowReading(broken, joined, actual)).toBe(0);
    const scattered = geometry(joined);
    for (const [i, word] of scattered.filter((v) => v.text.includes(".")).entries()) {
      word.rect.left += i * 46;
      word.rect.right += i * 46;
    }
    expect(rowReading(broken, joined, scattered)).toBe(0);
  });
});
