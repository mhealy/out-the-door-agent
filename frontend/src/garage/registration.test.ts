import { expect, it } from "vitest";

import { blankQuote, type ReviewOffer } from "./model";
import { registeredArea, taxArea, taxPlaces } from "./registration";
import { itemizedAreaTax } from "./registrationZip";

function offer(source: string, option?: string): ReviewOffer {
  return { id: "car", reference: "QT-17", advertised_price: null,
    quote: { ...blankQuote(), source },
    dealer_option: option === undefined ? undefined : { ...blankQuote(), source: option } };
}

it("looks up only a single-state ZIP area without inferring a state from the first digits", () => {
  for (const [zip, expected] of [
    ["97205", "OR"], ["85004", "AZ"], ["00100", undefined], ["02861", undefined],
    ["03579", undefined], ["00000", undefined], ["02860", "RI"], ["06001", "CT"],
    ["00601", "PR"], ["99999", undefined], ["9720", undefined], ["97205-0001", undefined],
  ]) expect(registeredArea(zip!), zip).toBe(expected);
});

it("uses only a matching state named in tax evidence, including an alternate price", () => {
  const words = "No sales tax is due in Oregon.";
  expect(taxArea("97205", [offer(words)])).toBe("OR");
  expect(taxArea("97205", [offer("Sales tax applies in OR.")])).toBe("OR");
  expect(taxArea("97205", [offer("Sales tax is included.", words)])).toBe("OR");
  expect(taxArea("97205", [offer("Sales tax is included."), offer(words)])).toBe("OR");
  expect(taxArea("85004", [offer(words)])).toBeUndefined();
  expect(taxArea("02861", [offer("Rhode Island has no sales tax.")])).toBeUndefined();
  expect(taxArea("97205", [offer("No trade or financing required. Sales tax $0.")])).toBeUndefined();
  expect(taxArea("97205", [offer("NO TRADE OR FINANCING REQUIRED. SALES TAX $0.")])).toBeUndefined();
  expect(taxArea("97205", [offer("No sales tax in Oregonian County.")])).toBeUndefined();
  expect(taxArea("97205", [offer("This Oregon car is a good deal.")])).toBeUndefined();
  expect(taxArea("97205", [offer("Oregon car", "Sales tax included.")])).toBeUndefined();
  expect(taxArea("03301", [offer("There is no sales tax in NEW\nHampshire.")])).toBe("NH");
  expect(taxArea("85004", [offer("Registration ZIP 97205. No sales tax is due in Oregon.")])).toBeUndefined();
});

it.each([
  "TX vehicle tax", "TX motor vehicle tax", "TX highway use tax", "TX TAVT", "TX excise tax",
  "TX registration tax", "TX sales & use tax", "TX government tax", "TX auto sales tax",
  "TX - sales tax", "TX (state) sales tax",
])("keeps the exact tax label %s on device until a state matches", (label) => {
  const source = label + ": $1,770.";
  expect(itemizedAreaTax(source)).toBe(true);
  expect(taxArea("75201", [offer(source)])).toBe("TX");
  expect(taxArea("85004", [offer(source)])).toBeUndefined();
  expect(taxArea("75201", [offer("Sales tax $1,770.", source)])).toBe("TX");
});

it.each(["(TX)", "[TX]", "(TX rate)", "(based on TX rate)", "(TX 6.25%)", "for TX", "in TX", "at the TX rate",
  "TX rate", "based on TX rate", "TX 6.25%", "TX.", "TX"])(
  "sends a matching abbreviation in the tax line %s", (wording) => {
    const source = "Sales tax:\n$1,770.00 " + wording;
    expect(taxArea("75201", [offer(source)])).toBe("TX");
    expect(taxArea("85004", [offer(source)])).toBeUndefined();
  },
);

it.each(["West, TX", "Sales tax $1,770. West, TX", "Sales tax $1,770.\nTX Motors",
  "Sales tax $1,770. Registration (TX)", "Buyer TX. Tax $1,770.", "Stock TX - tax included."])(
  "does not provide a state for an unrelated code in %s", (source) => {
    expect(taxArea("75201", [offer(source)])).toBeUndefined();
  },
);

it.each([
  ["30303", "GA", "Georgia TAVT (7%)                       $2,304.96"],
  ["30303", "GA", "Georgia TAVT: $2,137.73"],
  ["21201", "MD", "Maryland excise tax: $1,661.40"],
  ["21201", "MD", "MD excise tax (6.00%) $1,661.40"],
])("requires the buyer’s registration for a specialized tax in %s · %s · %s", (zip, area, text) => {
  expect(taxArea(zip, [offer(text)])).toBe(area);
  expect(taxArea("85004", [offer(text)])).toBeUndefined();
  expect(itemizedAreaTax(text)).toBe(true);
});

it.each(["Sales tax (7%)", "TAVT (7%)", "Sales tax at 7%", "Sales tax, 7%"])(
  "keeps the state and the printed percentage separate for %s", (label) => {
    const source = label + " $1,770.00 (TX rate)";
    expect(taxArea("75201", [offer(source)])).toBe("TX");
    expect(taxArea("85004", [offer(source)])).toBeUndefined();
  },
);

it.each(["$1,770.00, ", "$1,770, ", "only $1,770.00 ", "1,770.00, ", "only 1,770.00, "])(
  "keeps registration matching for a wrapped answer with %s", (amount) => {
    const source = "Sales tax:\n" + amount + "[TX rate]";
    expect(taxArea("75201", [offer(source)])).toBe("TX");
    expect(taxArea("85004", [offer(source)])).toBeUndefined();
  },
);

const denver = "Sales tax for Denver comes to $1,770.00";

it.each([
  ["80202", denver, "Denver"],
  ["95814", "Sales tax:\n1,770.00 [Sacramento rate]", "Sacramento"],
  ["94301", "Sales tax for Santa  Clara County is $1,770", "Santa"],
  ["70538", "Sales tax for St. Mary Parish comes to $1,770.", "St."],
  ["88001", "Sales tax: $1,770.00 (DOÑA ANA County rate)", "DOÑA"],
  ["90210", "Sales tax for Los\r\nAngeles comes to $1,770.00", "Los"],
])("only reports the code-point position of a matching place in a tax claim for %s", async (zip, line, area) => {
  const text = "🌞 " + area + " Motors\r\n" + line;
  const start = Array.from(text.slice(0, text.lastIndexOf(area))).length;
  const other = { ...offer("ordinary", text), id: "other" };
  expect(await taxPlaces(zip, [offer(text), other])).toEqual([
    { id: "car", dealer: false, start }, { id: "other", dealer: true, start },
  ]);
});

it.each([
  ["80123", denver], ["02861", denver], ["85004", denver], ["00000", denver],
  ["80202-1001", denver], ["80202", "Denver Motors\nSales tax: $1,770"],
  ["80202", "Sales tax $1,770\nDenver Motors"], ["80202", "Sales tax for Denver residents only is $1,770"],
  ["80202", "Sales tax for Denver Parish is $1,770"], ["80202", "Sales tax for Denver or Pueblo is $1,770"],
  ["80202", "Sales tax for Denverton comes to $1,770"], ["80202", "Sales tax $1,770 [Denverton rate]"],
  ["80202", "Sales tax $1,770 [Denver or Pueblo rate]"], ["80202", "Dealer fees: $250 [Denver rate]"],
  ["70538", "Sales tax for St. Mary County is $1,770"], ["70538", "Sales tax for StX Mary Parish is $1,770"],
  ["21201", "Sales tax for Baltimore comes to $1,770"], ["85004", "Sales tax for Phoenix comes to $1,770"],
])("keeps unrelated, mismatched and ambiguous places private for %s · %s", async (zip, line) => {
  expect(await taxPlaces(zip, [offer(line, line)])).toEqual([]);
});

it("does not send an oversized list of approvals or an incomplete subset", async () => {
  const text = (denver + "\n").repeat(101);
  expect(await taxPlaces("80202", [offer(text)])).toEqual([]);
});

it.each([
  "Sales tax for Denver County: $1,770", "Tax for Denver County is $1,770",
  "Sales tax (7% Denver County): $1,770", "Tax (7.0%, Denver Cty) 1,770.00",
  "1,770.00 - Sales tax (7.0%, Denver County)", "$1,770 – Tax (7% Denver Cty)",
  "Denver County sales tax $1,770", "Denver County tax $1,770", "Denver County sales tax (7%) $1,770",
])("preserves the registration requirement on a copy of %s", async (source) => {
  expect(itemizedAreaTax(source)).toBe(true);
  expect(await taxPlaces("80202", [offer(source)])).toEqual([{ id: "car", dealer: false, start: source.indexOf("Denver") }]);
  expect(await taxPlaces("80903", [offer(source)])).toEqual([]);
});

it.each([
  "Sales tax $1,770 (Denver County)", "Sales tax $1,770 [Denver]",
  "Sales tax $1,770.00 Denver rate", "Sales tax $1,770 for Denver",
  "Sales tax (7%) $1,770 [Denver rate]", "Sales tax, 7%: $1,770 [Denver rate]",
  "Sales tax for Denver: $1,770", "Sales tax for Denver $1,770",
  "Sales tax:\nOnly $1,770 [Denver rate]",
])("requires a match for named tax even when typed by the buyer · %s", async (source) => {
  expect(await taxPlaces("80202", [offer(source)])).toEqual([{ id: "car", dealer: false, start: source.indexOf("Denver") }]);
  expect(await taxPlaces("80903", [offer(source)])).toEqual([]);
});

it.each([
  "Sales tax included. For Denver County, ask us.", "Denver County Clerk. Sales tax $1,770",
  "Sales tax: $1,770\nDenver County Motors", "Dealer address Denver County\nSales tax $1,770",
  "Stock: DENVER\nSales tax $1,770", "Sales tax: $1,770 [Denver rate + additional tax]",
  "Sales tax (7% West Denver County) $1,770", "Denver County Motors sales tax $1,770",
])("does not disclose extra matching names from the wrong phrase · %s", async (source) => {
  expect(await taxPlaces("80202", [offer(source)])).toEqual([]);
});

it.each(["37130", "28018", "37129"])("does not rely on one Rutherford County among several (%s)", async (zip) => {
  const local = "Sales tax for Rutherford County is $1,770.";
  expect(await taxPlaces(zip, [offer(local)])).toEqual([]);
  expect(itemizedAreaTax(local)).toBe(true);
});

it.each([
  "1,770.00 - tax (5.5% Dane Cty)\n185.00 title",
  "Doc fee is $225, tax for Dane County is 1,770.00 and title/tag is 185.00",
])("retains one county amount between other rows · %s", async (line) => {
  expect(await taxPlaces("53703", [offer(line)])).toEqual([{ id: "car", dealer: false, start: line.indexOf("Dane") }]);
  expect(itemizedAreaTax(line)).toBe(true);
});

it.each(["for Los Angeles", "in Los Angeles County", "for Los Angeles County"])(
  "checks every word in a location after an amount · %s", async (note) => {
    const text = "Sales tax $1,770 " + note + ".";
    expect(await taxPlaces("90210", [offer(text)])).toEqual([{ id: "car", dealer: false, start: text.indexOf("Los") }]);
  },
);

it.each(["County sales tax", "Your county sales tax", "State and county tax", "Required county tax"])(
  "does not treat a generic county charge as a lost area on restore · %s", (label) => {
    expect(itemizedAreaTax(label + " $1,770")).toBe(false);
  },
);

it("recognizes the end of an area at the end of a row without a period", async () => {
  const source = "Sales tax $1,770 for Los Angeles\nTitle $185";
  expect(await taxPlaces("90210", [offer(source)])).toEqual([{ id: "car", dealer: false, start: source.indexOf("Los") }]);
});
