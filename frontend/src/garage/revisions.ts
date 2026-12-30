import { cents, chargeLabels, termsLabels, type Charge, type Listing, type Quote } from "./model";
import { balancedWorksheet } from "./review";
import { dateText, money } from "./ui";
import { referenceKey } from "./vehicleReference";

export type Revision = Listing["history"][number];
type Difference = { label: string; from: string; to: string; cents: number | null };
type Amount = string | null | undefined;

export function versions(item: Listing): Revision[] {
  // A backfilled quote can predate any of the recorded revisions. Do not
  // invent its position in the history or claim it was the previous price.
  const earlier = item.history.filter((row) => !row.filedEarlier).reverse();
  if (item.offer.quote) earlier.push({
    at: item.quoteAt ?? item.updated, quote: item.offer.quote, dealer: item.dealer,
    vehicle: item.vehicle, reference: item.offer.reference,
  });
  return earlier;
}

export function sameVehicle(item: Listing | Revision, prior: Revision) {
  const reference = "offer" in item ? item.offer.reference : item.reference;
  return !!item.dealer && !!item.vehicle && item.dealer === prior.dealer && item.vehicle === prior.vehicle &&
    reference !== undefined && prior.reference !== undefined && referenceKey(reference) === referenceKey(prior.reference);
}

// Only describe an offset when the two saved totals are fully accounted for.
// This is historical arithmetic, never a claim about eligibility or savings.
export function revisionMovement(prior: Quote, next: Quote) {
  if (!prior.reviewed || !next.reviewed) return null;
  const before = balancedWorksheet(prior);
  const after = balancedWorksheet(next);
  if (!before || !after) return null;
  const total = after.sum - before.sum;
  const selling = after.amounts.selling - before.amounts.selling;
  return { total, selling, other: total - selling };
}

function formatted(value: Amount, credit = false) {
  if (value === undefined) return "Not listed";
  if (value === null) return "Unknown";
  return (credit && cents(value) ? "−" : "") + money(value, true);
}

function label(line: Charge) {
  const name = line.name.trim().replace(/\s+/g, " ");
  // Strip only a category prefix already confirmed by this line's kind.
  const core = line.kind === "addon" ? name.replace(/^(required|mandatory) /i, "") :
    line.kind === "optional" ? name.replace(/^optional /i, "") : name;
  return core === name ? name : core.charAt(0).toUpperCase() + core.slice(1);
}

function chargePairs(before: Charge[], after: Charge[]) {
  const pairs: { from?: Charge; to?: Charge }[] = [];
  const key = (line: Charge) => label(line).toLowerCase();
  const names = new Set([...before.map(key), ...after.map(key)]);
  for (const name of names) {
    const old = before.filter((item) => key(item) === name);
    const next = after.filter((item) => key(item) === name);
    // Reordering repeated lines or changing decimal formatting has no effect.
    const unmatched = old.filter((line) => {
      const index = next.findIndex((item) => line.kind === item.kind &&
        formatted(line.amount) === formatted(item.amount));
      if (index < 0) return true;
      next.splice(index, 1);
      return false;
    });
    for (const { kind } of [...unmatched]) {
      const a = unmatched.filter((line) => line.kind === kind);
      const b = next.filter((line) => line.kind === kind);
      if (a.length === 1 && b.length === 1) {
        pairs.push({ from: a[0], to: b[0] });
        unmatched.splice(unmatched.indexOf(a[0]), 1);
        next.splice(next.indexOf(b[0]), 1);
      }
    }
    if (unmatched.length === 1 && next.length === 1) {
      // An optional product may become a required one at the same amount.
      pairs.push({ from: unmatched[0], to: next[0] });
    } else {
      // Ambiguous repeated labels cannot support an individual price delta.
      pairs.push(...unmatched.map((from) => ({ from })), ...next.map((to) => ({ to })));
    }
  }
  return pairs;
}

const products = { unknown: "Not confirmed", listed: "Listed in quote", none: "None required" };

export function changes(prior: Quote, next: Quote) {
  const result: Difference[] = [];
  function compare(label: string, from: string, to: string, delta: number | null = null) {
    if (from !== to) result.push({ label, from, to, cents: delta });
  }
  function amount(label: string, from: Amount, to: Amount, credit = false) {
    const delta = from != null && to != null ? (credit ? -1 : 1) * (cents(to) - cents(from)) : null;
    compare(label, formatted(from, credit), formatted(to, credit), delta);
  }
  function description(line: Charge) {
    return `${chargeLabels[line.kind]} · ${formatted(line.amount, line.kind === "credit")}`;
  }

  amount("Written total", prior.claimed_otd, next.claimed_otd);
  compare("Purchase conditions", termsLabels[prior.terms], termsLabels[next.terms]);
  compare("Required add-ons", products[prior.addons], products[next.addons]);
  amount("Selling price", prior.selling_price, next.selling_price);
  for (const { from, to } of chargePairs(prior.charges, next.charges)) {
    if (from && to && from.kind !== to.kind) {
      compare(label(to), description(from), description(to));
    } else {
      const line = to ?? from!;
      amount(`${label(line)} · ${chargeLabels[line.kind]}`, from?.amount, to?.amount, line.kind === "credit");
    }
  }
  compare("Valid through", prior.expires_on ? dateText(prior.expires_on) : "Unknown",
    next.expires_on ? dateText(next.expires_on) : "Unknown");
  return result;
}
