import { amountSchema, cents, chargeLabels } from "./model";
import { dateText, money } from "./ui";
import { referenceKey } from "./vehicleReference";
import type { Entry } from "./workspace";

export function orderReference(quoted: string, supplied: string) {
  if (!quoted.trim()) return "unavailable";
  if (!supplied.trim()) return "missing";
  return referenceKey(quoted) === referenceKey(supplied) ? "same" : "different";
}

// A transient, display-only check. Never change the price, ranking or review.
export function orderDifference(quoted: string, supplied: string): number | null {
  if (![quoted, supplied].every((v) => amountSchema.safeParse(v).success && cents(v) > 0)) return null;
  return cents(supplied) - cents(quoted);
}

export const visitPath = (plan: string, offer: string) => `/visit?plan=${plan}&offer=${offer}`;

export function prepareSheet(entry: Entry, asOf: string, sample: boolean) {
  const { check, dealer, vehicle, color, offer } = entry;
  const { quote, reference } = offer;
  if (check.status !== "ready" || !check.rank || !quote?.reviewed ||
      !quote.selling_price || !quote.claimed_otd) return null;

  const lines = [{
    name: "Selling price", detail: "", cost: money(quote.selling_price, true),
    amount: quote.selling_price, credit: false,
  }];
  const excluded: string[] = [];
  for (const charge of quote.charges) {
    if (charge.kind === "optional") {
      excluded.push(`${charge.name} (${money(charge.amount, true)})`);
    } else {
      if (charge.kind === "unknown" || charge.amount === null) return null;
      lines.push({
        name: charge.name,
        detail: chargeLabels[charge.kind],
        amount: charge.amount, credit: charge.kind === "credit",
        cost: (charge.kind === "credit" ? "−" : "") + money(charge.amount, true),
      });
    }
  }
  // Only the fields on this sheet may be printed or copied. In particular,
  // leave out the budget, other offers, quote text, and the buyer's notes.
  return {
    dealer, vehicle, color, reference, sample, asOf, lines, excluded, total: quote.claimed_otd,
    validity: check.valid_through ? `Valid through ${dateText(check.valid_through)}` : "Confirm when this price expires.",
  };
}

export type Sheet = NonNullable<ReturnType<typeof prepareSheet>>;

export function sheetText(sheet: Sheet) {
  return [
    `${sheet.sample ? "Sample · " : ""}Written cash quote · Checked ${dateText(sheet.asOf)}`,
    sheet.dealer,
    [sheet.vehicle, sheet.color, sheet.reference].filter(Boolean).join(" · "),
    "",
    ...sheet.lines.map(({ name, cost }) => `${name}    ${cost}`),
    `Out-the-door total    ${money(sheet.total, true)}`,
    ...(sheet.excluded.length ? ["Optional products excluded", ...sheet.excluded] : []),
    "",
    "Before trade-in, down payment or loan interest.",
    sheet.validity,
  ].join("\n");
}
