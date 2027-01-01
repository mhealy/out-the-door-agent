import { describe, expect, it } from "vitest";
import { citedTerms, reviewHighlights, supportingText } from "./reviewTerms";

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

describe("phone review highlights", () => {
  it("keeps labels and the answer they qualify together as exact source spans", () => {
    const answers = [
      "Dealer financing required? No.", "Trade-in required?\r\nNo.",
      "Special eligibility required?   No.",
      "Required add-ons?\nNone.", "**Price valid through**\r\n January 8, 2027",
      "*FINANCING / TRADE IN*\nNeither one is required for this price.",
    ];
    const body = answers.join("\r\n");
    expect(supportingText(body)).toEqual(answers);
    for (const line of supportingText(body)) expect(body).toContain(line);
  });

  it("keeps both sides of a repeated question when the answer changes", () => {
    const body = "Dealer financing required? No. Dealer financing required? Yes.";
    expect(supportingText(body)).toEqual(["Dealer financing required? No.", "Dealer financing required? Yes."]);
  });

  it("keeps important terms and an unfamiliar last sentence ahead of decorative rows", () => {
    const conditions = ["Hold good until Friday.", "No required add-ons.", "No financing or trade-in required."];
    const extra = "The ski rack stays with the owner.";
    const ordinary = ["Hi Morgan,", "Thank you for choosing West Mazda!", "*VEHICLE*",
      "*CASH OUT THE DOOR PRICE (85004)*", "$30,500.00", "*PRICE DETAILS*"];
    const source = [...ordinary, ...conditions, extra].join("\n");
    const { visible, more } = reviewHighlights(source);
    expect(visible).toEqual([...conditions, extra]);
    for (const text of ordinary) expect(more.join("\n")).toContain(text);
    for (const line of [...visible, ...more]) expect(source).toContain(line);
  });

  it("never hides late conditions just because five others appeared first", () => {
    const conditions = ["No dealer financing required.", "No trade-in required.", "No required add-ons.",
      "Only for local residents.", "We must get approval.", "The total excludes county tax.", "Pickup by Friday."];
    const others = ["Hi,", "Some background.", "Our shop is on Locust.", "Let us know.", "Thank you!"];
    const source = [...others, ...conditions].join("\n");
    const { visible, more } = reviewHighlights(source);
    for (const condition of conditions) expect(visible).toContain(condition);
    expect([...visible, ...more].sort()).toEqual([...conditions, ...others].sort());
    expect(new Set([...visible, ...more]).size).toEqual(conditions.length + others.length);
  });

  it("keeps the original wording when isolating questions, rates, short replies and dates", () => {
    const lines = ["How are you?", "We're open today.", "Does this include tax? Not yet.",
      "Registration for ZIP 85004 only.", "Valid until: Thursday at 6 p.m.", "Please bring proof of residence."];
    const source = lines.join("\n");
    const { visible, more } = reviewHighlights(source);
    expect([...visible, ...more].sort()).toEqual([...lines].sort());
    for (const text of lines.slice(2)) expect(visible).toContain(text);
  });
});

it("keeps a different condition on the next line separate from an unanswered question or date", () => {
  for (const lines of [
    ["Dealer financing required?", "No trade-in required."],
    ["*Valid through*", "No required add-ons."],
    ["Is the car available?", "No rebate is applied."],
  ]) {
    expect(supportingText(lines.join("\n"))).toEqual(lines);
  }
  expect(supportingText("Valid through:\nTomorrow at 5 pm")).toEqual(["Valid through:\nTomorrow at 5 pm"]);
  expect(supportingText("Dealer financing required?\n\nNo.")).toEqual(["Dealer financing required?", "No."]);
});

it("keeps a negative answer with its own exception", () => {
  const text = "Financing required? No, unless you want the rebate.";
  expect(supportingText(text)).toEqual([text]);
  expect(supportingText("Financing required? No. The discount requires a loan."))
    .toEqual(["Financing required? No.", "The discount requires a loan."]);
});

it("does not demote a cash surcharge, a revised date, a pending sale or a deadline behind a long intro", () => {
  const important = ["Paying cash costs more.", "Revised dates now apply.", "The sale is pending.", "Pickup by 5 pm."];
  const intro = ["Good morning.", "Nice to hear from you.", "Welcome back.", "Looks like a great week.",
    "As we discussed,", "Here are the numbers."];
  const { visible, more } = reviewHighlights([...intro, ...important, "Cheers."].join("\n"));
  for (const line of important) expect(visible).toContain(line);
  expect([...visible, ...more]).toHaveLength(11);
});

it("keeps an unexplained price and a condition even when they look like a greeting or a standalone figure", () => {
  const source = "Hi Morgan\nHi Morgan financing required\n$950.00\nThanks!";
  const { visible } = reviewHighlights(source);
  expect(visible).toContain("Hi Morgan financing required");
  expect(visible).toContain("$950.00");
  expect(visible).not.toContain("Hi Morgan");
});

it("a month prefix in another word is not a date", () => {
  expect(supportingText("Price good through:\nMoney due at delivery."))
    .toEqual(["Price good through:", "Money due at delivery."]);
});

it("requires actual adjacency before treating a standalone amount as the heading’s answer", () => {
  const label = "*Cash OTD*";
  const amount = "$30,500.00";
  const complete = label + "\n" + amount;
  expect(reviewHighlights(complete).more).toEqual([complete]);
  for (const outside of [label + "\nStock QT-17\n" + amount, label + "\n\n" + amount, amount + "\n" + label]) {
    expect(reviewHighlights(outside).visible).toContain(amount);
  }
});
