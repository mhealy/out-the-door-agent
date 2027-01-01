import { describe, expect, it } from "vitest";
import { anchors, contextFor } from "./source";

const source = " 🔎 price $10.\n$250 Doc fee\nDeposit $250.\nTax\n$250\nOTD\n$760. ";
const evidence = { tax: "$250", doc: "$250", total: "$760" };
const at = (needle: string) => Array.from(source.trimStart().split(needle)[0]).length;
const locations = {
  doc: { start: at("$250 Doc"), labeled: true },
  tax: { start: at("$250\n"), labeled: true },
  total: { start: at("$760"), labeled: false },
};

describe("written quote links", () => {
  it("converts code point positions once, keeps the original whitespace, and links only the selected occurrences", () => {
    const result = anchors(source, evidence, locations)!;
    expect(result.map((v) => v.field)).toEqual(["doc", "tax", "total"]);
    expect(result.map((v) => source.slice(v.start, v.end))).toEqual(["$250", "$250", "$760"]);
    expect(result[1].start).toBe(source.lastIndexOf("$250"));
    expect(result[2].labeled).toBe(false);
    expect(anchors(source, evidence)).toEqual([]);
  });

  it("withholds invalid or overlapping positions even when numbers repeat", () => {
    expect(anchors(source, evidence, { ...locations, doc: locations.tax })).toBeNull();
    expect(anchors(source, evidence, { ...locations, doc: { start: 300, labeled: true } })).toBeNull();
    expect(anchors(source, { ...evidence, total: "$1" }, locations)).toBeNull();
    expect(anchors(source, { ...evidence, doc: "$25" }, locations)).toBeNull();
    expect(anchors(source, evidence, { tax: locations.tax })).toBeNull();
    expect(anchors("$1,000", { fee: "000" }, { fee: { start: 3, labeled: false } })).toBeNull();
  });

  it("uses the same leading whitespace rules as the API even with a BOM or a next-line control", () => {
    for (const [raw, start] of [["\ufeffTotal $50", 7], ["\x85Total $50", 6], ["\u2001Total $50", 6]] as const) {
      const links = anchors(raw, { total: "$50" }, { total: { start, labeled: true } });
      expect(links?.[0].start).toBe(raw.indexOf("$"));
    }
  });

  it("shows just this line when possible, preserving a wrapped label otherwise", () => {
    const [doc, tax] = anchors(source, evidence, locations)!;
    expect(contextFor(source, doc)).toEqual({ before: "", value: "$250", after: " Doc fee" });
    expect(contextFor(source, tax).before).toBe("Tax\n");
    const long = "💚".repeat(250) + " tax $250 paid in " + "🔎".repeat(300);
    const [match] = anchors(long, { fee: "$250" }, { fee: {
      start: 255, labeled: true,
    } })!;
    const context = contextFor(long, match);
    expect(context.before).toMatch(/^…💚.*tax $/u);
    expect(context.after).toMatch(/^ paid in .*🔎…$/u);
    expect(context.before.length + context.after.length).toBeLessThan(450);
    expect(context.before).not.toMatch(/[\ud800-\udfff]/u);
    expect(context.after).not.toMatch(/[\ud800-\udfff]/u);
  });
});
