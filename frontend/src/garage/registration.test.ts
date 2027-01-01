import { expect, it } from "vitest";

import { blankQuote, type ReviewOffer } from "./model";
import { registeredArea, taxArea } from "./registration";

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
