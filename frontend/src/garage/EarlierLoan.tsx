import { cents } from "./model";
import { money } from "./ui";
import type { ContractCheck, ContractInput } from "./contract";

type Change = ContractCheck["borrowing"];
const exact = (value: string | number) => money(value, true);

function paymentDelta(difference: number, positive: string, negative: string) {
  return exact(Math.abs(difference) / 100) + " " + (difference > 0 ? positive : negative);
}

export function paymentHeadline(check: ContractCheck) {
  const prior = check.baseline;
  if (!prior || check.periods.length !== 1) return null;
  const first = cents(prior.first_payment.difference);
  const total = cents(prior.outlay.difference);
  // Do not turn rounding noise on an estimated schedule into a headline.
  if (prior.source === "estimate" && Math.abs(total) < 100) return null;
  if (first < 0 && total > 0) return "Lower payment, higher total";
  if (first > 0 && total < 0) return "Higher payment, lower total";
  return null;
}

export function CashOffset({ check }: { check: ContractCheck }) {
  if (!check.contributions || !cents(check.borrowing.difference)) return null;
  const cash = cents(check.contributions.cash.difference);
  if (!cash) return null;
  const difference = cents(check.contributions.before_interest.difference);
  return <p className="cash-offset">With {paymentDelta(cash, "more", "less")} cash down, the combined
    cash and loan amount is {difference ? paymentDelta(difference, "higher", "lower") : "unchanged"} before interest.</p>;
}

export function LoanContrast({ check }: { check: ContractCheck }) {
  const prior = check.baseline;
  if (!prior) return null;
  const first = cents(prior.first_payment.difference);
  const total = cents(prior.outlay.difference);
  const changedTerms = !!(check.terms?.month_change || Number(check.terms?.apr_change));
  if (!changedTerms && !first && Math.abs(total) < 100 && !check.contributions) return null;
  const changes = first ? paymentDelta(first, "higher", "lower") : "unchanged";
  return <div className="loan-contrast">
    <p>First payment <strong>{changes}</strong></p>
    <p>Payments + cash down <strong className={total > 0 ? "loan-higher" : total < 0 ? "loan-lower" : ""}>{total ? paymentDelta(total, "more", "less") : "unchanged"}</strong></p>
    {prior.source === "estimate" && <span>Compared with an estimate using the earlier APR and term.</span>}
    {check.periods.length > 1 && <span>The payment changes during this loan. Check the entire schedule.</span>}
  </div>;
}

export function EarlierLoan({ check, input }: { check: ContractCheck; input: ContractInput }) {
  const prior = check.baseline;
  if (!prior) return null;
  const cash = check.contributions?.cash;
  const rows: [string, Change][] = [
    ["First payment", prior.first_payment], ["All payments", prior.payments],
    ["Cash down", cash ?? { expected: input.down, actual: input.down, difference: "0" }],
    ["Total outlay", prior.outlay],
  ];
  return <section className="earlier-loan" aria-label="Earlier loan comparison">
    <h3>{prior.source === "written" ? "Earlier written payments" : "Estimate from earlier APR"}</h3>
    <table>
      <thead><tr><th scope="col">Loan</th><th scope="col">Earlier</th><th scope="col">Contract</th></tr></thead>
      <tbody>
        {input.terms && <tr>
          <th scope="row">APR and term</th>
          <td>{input.terms.expected_apr}% · {input.terms.expected_months} mo</td>
          <td>{input.terms.actual_apr}% · {check.months} mo</td>
        </tr>}
        {rows.map(([name, row]) => <tr key={name}>
          <th scope="row">{name}</th><td>{exact(row.expected)}</td><td>{exact(row.actual)}</td>
        </tr>)}
      </tbody>
    </table>
    {input.terms?.expected_final_payment && <p>The earlier last payment is {exact(input.terms.expected_final_payment)}.</p>}
    <p>Includes every payment and cash down. Excludes trade value and separate upfront costs.</p>
  </section>;
}

export function ContributionChange({ check }: { check: ContractCheck }) {
  const extra = check.contributions;
  if (!extra) return null;
  const cash = cents(extra.cash.difference);
  const gap = cents(extra.before_interest.difference);
  const debt = cents(check.borrowing.difference);
  return <div className="contract-contributions">
    <h3>Cash and borrowing</h3>
    <p>Cash down {cash ? "went from " + exact(extra.cash.expected) + " to " + exact(extra.cash.actual) :
      "is unchanged at " + exact(extra.cash.actual)}. {debt ? "Borrowing is " + paymentDelta(debt, "higher", "lower") : "Borrowing is unchanged"}.</p>
    <p>Cash plus borrowing, before interest, is <strong>{exact(extra.before_interest.actual)}</strong>.
      {" "}{gap ? "That’s " + paymentDelta(gap, "more", "less") + " than expected." : "The combined amount is unchanged."}</p>
  </div>;
}
