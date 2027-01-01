import { describe, expect, it } from "vitest";
import { citedTerms, supportingText } from "./reviewTerms";

describe("dealer's words at review", () => {
  it("keeps unfamiliar conditions even beside a price or with a stock number or date", () => {
    const intro = "🛞 For you, the bike rack comes off.";
    const end = "We’ll have to get the desk’s blessing on QT-17.";
    const condition = "Out the door $30,500.00 through 01/08/2027 only.";
    const deadline = "You must take delivery by Friday.";
    const source = [
      "Stock QT-17. Registration ZIP 85004.", "Selling price $28,320.00.", "Doc fee $225",
      "Sales tax $1,770", "Title and registration $185.", intro, condition + " " + deadline, end,
    ].join("\r\n");
    expect(supportingText(source)).toEqual([intro, condition, deadline, end]);
  });

  it("keeps same-line qualifiers and short sentences as written, without repeated boilerplate", () => {
    const line = "Out the door $30,500, but registration is extra.";
    const warning = "Terms changed.";
    const source = [warning + " " + line, "Out the door: $30,500", warning,
      "Dealer fee $225 pending approval.", "Drill package $342.11.", "ZIP 85004 only."].join("\n");
    expect(supportingText(source)).toEqual([warning, line,
      "Dealer fee $225 pending approval.", "Drill package $342.11.", "ZIP 85004 only."]);
    expect(supportingText("  \n  ")).toEqual([]);
    expect(supportingText("Stock sold. Stock pending.")).toEqual(["Stock sold.", "Stock pending."]);
  });

  it("shows every distinct cited clause first, even when wrapped, and only from this source", () => {
    const one = "The sales desk hasn’t approved\nthese numbers yet.";
    const two = "Someone bought QT-17 yesterday.";
    const source = "Stock QT-17. " + one + "\n" + two;
    const issues = [{ excerpts: [one, "  "] }, { excerpts: [two, one, "Sold."] }, {}];
    expect(citedTerms(source, issues)).toEqual([one, two]);
    expect(citedTerms(source)).toEqual([]);
    expect(citedTerms("different text", issues)).toEqual([]);
  });

  it("keeps trailing language after a long list of lines", () => {
    const source = Array.from({ length: 1000 }, (_, i) => "Note " + i + ".").join("\n");
    expect(supportingText(source).at(-1)).toBe("Note 999.");
    expect(supportingText(" ".repeat(19990) + "Sold.")).toEqual(["Sold."]);
  });
});
