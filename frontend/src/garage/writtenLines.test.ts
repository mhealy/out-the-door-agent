import { expect, it } from "vitest";
import { blankQuote } from "./model";
import { matchesWrittenLines, writtenLines } from "./writtenLines";

const entries = [
  ["list", "28500", "$28,500", "MSRP $28,500"],
  ["discount", "1650", "$1,650", "Dealer discount ($1,650)"],
  ["discount", "350", "$350", "-$350 Customer cash"],
  ["price", "26500", "26500", "Selling price 26500"],
  ["charge", "375", "$375", "Doc fee $375"],
  ["credit", "225", "$225", "Additional discount -$225"],
  ["subtotal", "26650", "$26,650", "Subtotal $26,650"],
  ["charge", "1750", "$1,750", "Sales tax $1,750"],
  ["total", "28300.25", "$28,300.25", "Grand total $28,300.25"],
];

function checked(input = entries) {
  const lines = input.map(([kind, amount, token, text], i) => ({ number: i + 1, kind, text, amount, token }));
  const quote = { ...blankQuote(), source: lines.map((line) => line.text).join("\n") };
  const data = writtenLines.safeParse({ lines, printed: "28300.25", sum: "28400", difference: "99.75" });
  return data.success && matchesWrittenLines(quote, data.data);
}

it("checks the printed equations independently and counts only the final price, charges and extra credits", () => {
  expect(checked()).toBe(true);
  expect(checked(entries.slice(3))).toBe(true);
  expect(checked(entries.map((v) => v[1] === "350" ? ["discount", "350", "$350", "Customer cash $350"] : v))).toBe(true);
  expect(checked(entries.map((v) => v[1] === "225" ? ["credit", "225", "$225", "($225) Additional discount"] : v))).toBe(true);
});

it("verifies the exact line range when an amount wraps beneath its label", () => {
  const source = "Stock ZZ20\nVehicle price\n$25,000\nDoc fee:\n\n$390\nGrand total\n$25,390";
  const quote = { ...blankQuote(), source };
  const data = writtenLines.parse({ printed: "25390", sum: "25390", difference: "0", lines: [
    { kind: "price", text: "Vehicle price\n$25,000", number: 2, amount: "25000", token: "$25,000" },
    { kind: "charge", text: "Doc fee:\n\n$390", number: 4, amount: "390", token: "$390" },
    { kind: "total", text: "Grand total\n$25,390", number: 7, amount: "25390", token: "$25,390" },
  ] });
  expect(matchesWrittenLines(quote, data)).toBe(true);
  for (const other of [source.replace("Doc", "Title"), source.replace("\n\n", "\n$10\n"), source.replace("\n\n", "\n")]) {
    expect(matchesWrittenLines({ ...quote, source: other }, data)).toBe(false);
  }
  const duplicate = { kind: "charge" as const, text: "$390", number: 6, amount: "390", token: "$390" };
  expect(matchesWrittenLines(quote, { ...data, sum: "25780", difference: "390",
    lines: [...data.lines.slice(0, 2), duplicate, data.lines[2]] })).toBe(false);
});


it("refuses short tokens, missing, repeated, inconsistent or rearranged reference amounts and sign changes", () => {
  for (const [index, replacement] of [
    [0, ["list", "28501", "$28,501", "MSRP $28,501"]],
    [1, ["discount", "1650", "$1,650", "Dealer discount ($1,650"]],
    [2, ["discount", "350", "$350", "-$350.45 Customer cash"]],
    [2, ["discount", "350", "$350", "Customer cash $1,350"]],
    [3, ["price", "26500", "26500", "Selling price (26500)"]],
    [4, ["charge", "375", "$375", "Doc fee -$375"]],
    [5, ["credit", "225", "$225", "Additional discount $225"]],
    [6, ["subtotal", "26650.01", "$26,650.01", "Subtotal $26,650.01"]],
  ] as [number, string[]][]) {
    expect(checked(entries.map((v, i) => i === index ? replacement : v)), replacement[3]).toBe(false);
  }
  expect(checked(entries.slice(1))).toBe(false);
  expect(checked([entries[0], ...entries])).toBe(false);
  expect(checked([...entries.slice(0, 6), entries[6], ...entries.slice(6)])).toBe(false);
  expect(checked([...entries.slice(0, 2), ...entries.slice(3), entries[2]])).toBe(false);
});
