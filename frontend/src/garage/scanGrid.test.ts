import { describe, expect, it } from "vitest";
import { clearRules, findRules, joinGrid, projectWords, type Grid } from "./scanGrid";
import type { RecognizedWord } from "./scanNumbers";
import { scanNumbers } from "./scanNumbers";

function sample(angle: number, positions: number[], length = 620) {
  const width = 800, height = 1000, data = new Uint8ClampedArray(width * height * 4).fill(255);
  const slope = Math.tan(angle * Math.PI / 180);
  for (const center of positions) {
    for (let x = 50; x < length + 50; x++) {
      const y = Math.round(center + (x - width / 2) * slope);
      data.fill(0, (y * width + x) * 4, (y * width + x + 1) * 4);
    }
  }
  return { width, height, data };
}

const table = [212, 270, 328, 386, 444, 502, 560];
const grid: Grid = { rows: [100, 155, 210, 265, 320], columns: [55, 500, 740] };
const word = (text: string, x: number, y: number): RecognizedWord => ({
  text, confidence: 0.99, rect: { left: x, right: x + text.length * 10, top: y, bottom: y + 22 },
});
const text = "Stock JK72\n\nSelling price\nDoc fee\nState tax\nCash total\n\nNo trade required\n\n25,500.00\n250.00\n1,785.00\n27,535.00";
const words = [
  word("Stock", 85, 50), word("JK72", 146, 50),
  word("Selling", 85, 118), word("price", 168, 118),
  word("Doc", 85, 171), word("fee", 128, 171),
  word("State", 85, 226), word("tax", 148, 226),
  word("Cash", 85, 281), word("total", 138, 281),
  word("No", 80, 357), word("trade", 120, 357), word("required", 190, 357),
  word("25,500.00", 610, 118), word("250.00", 640, 171),
  word("1,785.00", 620, 226), word("27,535.00", 610, 281),
];

describe("ruled price scans", () => {
  it.each([0, 2, -2, 1.35, -3.5, -5.25, 6.1, 7, -8, 8])("detects repeated long rules at %s degrees", (angle) => {
    const found = findRules(sample(angle, table));
    expect(found).toBeDefined();
    expect(found!.radians * 180 / Math.PI).toBeCloseTo(angle, 1);
    expect(found!.rows).toHaveLength(table.length);
    found!.rows.forEach((v, i) => expect(Math.abs(v - table[i])).toBeLessThan(2));
  });

  it("ignores small marks, normal underlining, dense regions and unsupported rotations", () => {
    expect(findRules(sample(0, table, 240))).toBeNull();
    expect(findRules(sample(0, [285, 370, 415]))).toBeNull();
    expect(findRules(sample(0, [145, 151, 155, 160, 162, 168]))).toBeNull();
    expect(findRules(sample(9, table))).toBeNull();
    const black = sample(0, []);
    black.data.fill(0);
    expect(findRules(black)).toBeNull();
  });

  it("clears only a complete ruled rectangle with clear gutters on the temporary image", () => {
    function image(columns: number[], near = false) {
      const src = sample(0, table);
      for (const x of columns) for (let y = table[0]; y < table.at(-1)!; y++) {
        src.data[(y * src.width + x) * 4 + 1] = 10;
      }
      src.data[((near ? 217 : 230) * src.width + 610) * 4 + 1] = 20;
      src.data[(table[0] * src.width + 760) * 4 + 1] = 30;
      return src;
    }

    const columns = [50, 468, 669];
    const src = image(columns);
    expect(clearRules(src, table)).toEqual(columns);
    expect(src.data[(table[0] * src.width + 269) * 4 + 1]).toBe(255);
    expect(src.data[(230 * src.width + 468) * 4 + 1]).toBe(255);
    expect(src.data[(230 * src.width + 610) * 4 + 1]).toBe(20);
    expect(src.data[(table[0] * src.width + 760) * 4 + 1]).toBe(30);
    expect(clearRules(image([50, 669]), table)).toBeNull();
    expect(clearRules(image([...columns, 327]), table)).toBeNull();
    expect(clearRules(image(columns, true), table)).toBeNull();
    expect(clearRules(image([50, 660, 669]), table)).toBeNull();
  });

  it("moves only words physically within a ruled row and leaves the surrounding conditions intact", () => {
    const result = joinGrid(text, [word(" ", 0, 20), ...words], grid);
    expect(result?.text).toBe("Stock JK72\n\nSelling price 25,500.00\nDoc fee 250.00\nState tax 1,785.00\nCash total 27,535.00\n\nNo trade required");
    expect(result?.rows).toBe(4);
    const hits = scanNumbers(result!.text, result!.words, 800, 1000);
    expect(hits.map((v) => v.value)).toEqual(["JK72", "25,500.00", "250.00", "1,785.00", "27,535.00"]);
    expect(hits[2].start).toBe(result!.text.indexOf("250.00"));
    expect(hits[2].box.left).toBe(0.8);
  });

  it("refuses a missing amount, duplicate cell, different original, crossed border and a label on another baseline", () => {
    const without = words.slice(0, -1);
    expect(joinGrid(text.replace("\n27,535.00", ""), without, grid)).toBeNull();
    expect(joinGrid(text + " 8.00", [...words, word("8.00", 530, 281)], grid)).toBeNull();
    expect(joinGrid(text.replace("State", "City"), words, grid)).toBeNull();
    expect(joinGrid(text, [...without, word("27,535.00", 452, 281)], grid)).toBeNull();
    expect(joinGrid(text, [...without, word("27,535.00", 610, 297)], grid)).toBeNull();
    expect(joinGrid(text, [...without, word("27,535.00", 610, 253)], grid)).toBeNull();
    expect(joinGrid(text, words, { ...grid, columns: [55, 320, 500, 740] })).toBeNull();
  });

  it("projects a detected word back to the source instead of the rotated working copy", () => {
    const projected = projectWords([word("200", 690, 251)], {
      width: 800, height: 1000, alignedWidth: 836, alignedHeight: 1028, radians: Math.PI / 90,
    });
    const box = projected[0].rect;
    expect(box.left).toBeGreaterThanOrEqual(679);
    expect(box.left).toBeLessThanOrEqual(681);
    expect(box.top).toBeGreaterThanOrEqual(245);
    expect(box.top).toBeLessThanOrEqual(247);
    expect(box.right - box.left).toBeGreaterThanOrEqual(30);
    expect(box.bottom - box.top).toBeGreaterThanOrEqual(22);
    expect(projected[0].text).toBe("200");
  });
});
