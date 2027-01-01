import { expect, it } from "vitest";

import { blankQuote, type ReviewOffer } from "./model";
import { registeredArea, taxArea } from "./registration";
import { itemizedStateTax } from "./registrationZip";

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
  expect(itemizedStateTax(source)).toBe(true);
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
  expect(itemizedStateTax(text)).toBe(true);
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
