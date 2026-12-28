// A response can balance internally and still describe a different loan.
// Verify the rate, payment and declining balance using integer cents. These
// functions never supply fallback prices or payments to the UI.
export function requireMatch(ok: unknown): asserts ok {
  if (!ok) throw new Error("Couldn’t verify these loan figures. Recalculate before relying on them.");
}

// APR is a percentage with at most three decimal places. The monthly rate
// is therefore a fraction with denominator 1,200,000.
const divisor = 1_200_000;
export function rateFor(apr: string) {
  requireMatch(/^\d{1,2}(\.\d{1,3})?$/.test(apr));
  const [whole, fraction = ""] = apr.split(".");
  return Number(whole + fraction.padEnd(3, "0"));
}

function charge(balance: number, rate: number) {
  // A contract baseline can contain price, old payoff and agreed additions.
  // The product, including the half-cent rounding term, stays below 2^53.
  requireMatch(balance >= 0 && balance < 30_000_000_000);
  return Math.floor((balance * rate + divisor / 2) / divisor);
}

export function installment(start: number, rate: number, term: number) {
  if (!start) return 0;
  const floor = charge(start, rate) + 1;
  requireMatch(Number.isInteger(term) && term >= 1 && term <= 120);
  if (!rate) return Math.max(floor, Math.floor((2 * start + term) / (2 * term)));
  // Clear the denominators of the annuity to check even exact half cents.
  const base = BigInt(divisor);
  const growth = (base + BigInt(rate)) ** BigInt(term);
  const numerator = BigInt(start) * BigInt(rate) * growth;
  const denominator = base * (growth - base ** BigInt(term));
  return Math.max(floor, Number((2n * numerator + denominator) / (2n * denominator)));
}

export function ledger(start: number, rate: number, term: number, regular: number) {
  let balance = start;
  let accrued = 0;
  let paid = 0;
  const rows = [];
  for (let month = 1; month <= term && balance; month++) {
    const interest = charge(balance, rate);
    const principal = month === term ? balance : Math.min(balance, regular - interest);
    requireMatch(principal > 0);
    const payment = interest + principal;
    paid += payment;
    balance -= principal;
    accrued += interest;
    rows.push({ month, payment, interest, balance, principal, paid, accrued });
  }
  return { rows, accrued, first: rows[0]?.payment ?? 0, last: rows.at(-1)?.payment ?? 0 };
}
