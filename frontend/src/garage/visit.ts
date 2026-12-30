import { amountSchema, cents, chargeLabels } from "./model";
import { reconciledCosts, reviewedFinancePrice } from "./review";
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

export function prepareSheet(entry: Entry, asOf: string, sample: boolean, terms: "cash" | "finance" = "cash") {
  const { check, dealer, vehicle, color, offer } = entry;
  const { quote, reference } = offer;
  if (check.id !== offer.id || !quote?.reviewed || !quote.selling_price || !quote.claimed_otd ||
      (check.valid_through && check.valid_through < asOf) || (quote.expires_on && quote.expires_on < asOf) ||
      !reconciledCosts(quote, check)) return null;
  if (terms === "finance" ? !reviewedFinancePrice(quote, check) :
      check.status !== "ready" || !check.rank || check.effective_terms !== "cash" || quote.terms !== "cash") return null;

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
    ...(terms === "finance" ? { financingRequired: true as const } : {}),
    ...(!sample && (entry.quoteAt || entry.updated) ? { recorded: entry.quoteAt || entry.updated } : {}),
    validity: check.valid_through ? `Valid through ${dateText(check.valid_through)}` : "Confirm when this price expires.",
  };
}

export type Sheet = NonNullable<ReturnType<typeof prepareSheet>>;

// This identifies the buyer's saved version. It says nothing about when
// the dealer issued, revised or last confirmed the terms.
export function versionLabel(recorded?: string) {
  if (!recorded) return "";
  const iso = new Date(recorded).toISOString();
  return "Recorded " + dateText(iso.slice(0, 10)) + " · " + iso.slice(11, 19) + " UTC";
}

export function sheetText(sheet: Sheet) {
  const heading = sheet.financingRequired ? "Dealer financing required" : "Written cash quote";
  return [
    `${sheet.sample ? "Sample · " : ""}${heading} · Checked ${dateText(sheet.asOf)}`,
    ...(sheet.recorded ? [versionLabel(sheet.recorded)] : []),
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
