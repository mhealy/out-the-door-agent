import type { ReactNode } from "react";
import { ArrowUpRight, BadgeCheck, CircleAlert, MessageSquareText, ShieldCheck } from "lucide-react";

import { contractQuestions, showRateDifference, type ContractCheck, type ContractInput } from "./contract";
import { CashOffset, ContributionChange, EarlierLoan, LoanContrast, paymentHeadline } from "./EarlierLoan";
import { cents } from "./model";
import { beforeDelivery, fundingQuestion, type DeliveryConcern, type FundingStatus } from "./deliveryTerms";
import { dollars, type VisitFinding } from "./order";
import { linkedIncrease } from "./visitSession";
import { CopyButton, dateText, money } from "./ui";

type Figures = {
  input: ContractInput; check: ContractCheck; quoted: boolean; findings: VisitFinding[];
  otherVisit?: boolean; funding: FundingStatus; delivery?: DeliveryConcern;
};
type Props = Figures & {
  asOf: string; description: string; practice: boolean;
  orderChange?: number | null; overBudget?: number | null;
  detached?: ReactNode;
};
const exact = (value: string | number) => money(value, true);

export function OrderWarnings({ findings, quoted, overBudget, related }: Pick<Props, "findings" | "quoted" | "overBudget"> & {
  related?: string | null;
}) {
  const budget = overBudget ? <p className="screen-only order-budget">Private · Order is {dollars(overBudget)} over budget.</p> : null;
  if (!findings.length) return budget;
  return <section className="contract-order" aria-label="Order still needs review">
    <h2><CircleAlert size={20}/>Order still needs review</h2>
    <ul>{findings.map(({ detail }) => <li key={detail}>{detail}</li>)}</ul>
    {related && <p>{related}</p>}
    {budget}
    <p>{quoted ? "Loan math uses your reviewed quote. Resolve the order before signing." :
      "These checks come from the visit. Verify the price you entered against the final order."}</p>
  </section>;
}

function Summary({ check, input, quoted, findings, otherVisit, funding, delivery }: Figures) {
  const { borrowing, disclosure, schedule, terms } = check;
  const estimate = check.rate_estimate;
  const gap = estimate && showRateDifference(estimate) ? cents(estimate.difference) : 0;
  const gapLabel = gap ? `${exact(Math.abs(gap) / 100)} ${gap > 0 ? "higher" : "lower"} than estimated` : "";
  const first = [borrowing, disclosure, schedule].find((item) => cents(item.difference) !== 0);
  const change = first ? cents(first.difference) : 0;
  const direction = change > 0 ? "more" : "less";
  const type = first === borrowing ? "financed" : first === disclosure ? "in the stated total" : "in scheduled payments";
  const rate = Number(terms?.apr_change);
  const rateAlert = check.rate_issue === "zero_apr" ? "Check the 0% APR" :
    check.rate_issue === "zero_charge" ? "Check the zero finance charge" : null;
  const skipped = !rateAlert && !estimate && Number(input.terms?.actual_apr) > 0;
  const changedTerms = !!(rate || terms?.month_change);
  const cash = check.contributions ? cents(check.contributions.cash.difference) : 0;
  function headline() {
    if (first) return <><em>{money(Math.abs(change) / 100)}</em> {direction} {type}</>;
    if (cash) return money(Math.abs(cash) / 100) + (cash > 0 ? " more" : " less") + " cash down";
    if (gapLabel || rateAlert) return gapLabel || rateAlert;
    if (findings.length) return "Math matches, order unresolved";
    if (funding === "pending") return "Math matches, funding pending";
    if (otherVisit) return "Math matches, order unchecked";
    const comparison = paymentHeadline(check);
    if (comparison) return comparison;
    if (changedTerms) return "Loan terms changed";
    if (!input.terms) return "Math matches, APR unchecked";
    if (skipped) return "Math matches, rate unchecked";
    return "All three totals agree";
  }
  return <div className="contract-summary">
    <p className="kicker">{first || cash ? "Difference to explain" : gap ? "Check the rate and payments" : "Disclosure math"}</p>
    <h2>{headline()}</h2>
    <LoanContrast check={check}/>
    <CashOffset check={check}/>
    {first ? <p>{first === borrowing
      ? <>Based on {quoted ? "the quote" : "your figures"}, you’d finance <strong>{exact(borrowing.expected)}</strong>. The contract shows <strong>{exact(borrowing.actual)}</strong>.</>
      : first === disclosure
        ? <>Amount financed plus the finance charge comes to <strong>{exact(disclosure.expected)}</strong>. The disclosed total is <strong>{exact(disclosure.actual)}</strong>.</>
        : <>The schedule adds up to <strong>{exact(schedule.actual)}</strong> against a disclosed total of <strong>{exact(schedule.expected)}</strong>.</>}</p>
      : gap ? null : <p>Borrowing, finance charge and scheduled payments add up using {quoted ? "the quoted price" : "your figures"}.</p>}
    {!terms && <p className="rate-scope">{!input.terms && "Contract APR unchecked. "}No earlier APR or term to compare.</p>}
    {delivery ? <p className="rate-alert"><strong>Resolve the delivery condition.</strong>{" "}
      {funding === "final" ? "Ask the lender and dealer to reconcile the approval with the order in writing before taking delivery." : beforeDelivery}</p>
      : funding === "pending" ? <p className="rate-alert"><strong>Financing is still conditional.</strong> {beforeDelivery}</p>
      : <p className="funding-status">{funding === "final"
        ? "You marked financing final in writing. Keep a copy of the approval."
        : "Is financing final? " + beforeDelivery}</p>}
    {estimate && !!gap && input.terms && <>
      <p>{(first || !!cash) && <strong>{gapLabel}. </strong>}
        At <strong>{input.terms.actual_apr}% APR</strong>, a standard {check.months}-month loan on {exact(input.amount_financed)} would total about <strong>{exact(estimate.expected)}</strong>.
        {" "}The schedule totals <strong>{exact(estimate.actual)}</strong>.</p>
      <p className="rate-alert">Ask about payment dates, fees and the rate before signing.
        This estimate assumes equal monthly intervals and uses APR as a fixed rate.</p>
    </>}
    {rateAlert && <p className="rate-alert">
      {(first || !!cash) && <strong>{rateAlert}. </strong>}
      {check.rate_issue === "zero_apr"
        ? <>The disclosure shows <strong>{exact(input.finance_charge)}</strong> in finance charges at 0% APR.</>
        : <>The disclosure shows <strong>{input.terms?.actual_apr}% APR</strong> with no finance charge.</>}
      {" "}Ask the lender to explain both figures before signing.
    </p>}
    {skipped && <p className="rate-alert"><strong>Rate estimate skipped. </strong>
      {cents(disclosure.difference) || cents(schedule.difference)
        ? "Resolve the disclosure and payment totals first."
        : "This schedule doesn’t fit the standard monthly estimate."}
      {" "}Ask how the payments, dates and fees relate to the {input.terms?.actual_apr}% APR.</p>}
    {terms && <div className="contract-terms">
      {!rateAlert && (!!rate || (!gap && !skipped)) && <p>{rate ? `${Math.abs(rate)} percentage point${Math.abs(rate) === 1 ? "" : "s"} ${rate > 0 ? "higher" : "lower"} APR` : "APR unchanged"}</p>}
      <p>{terms.month_change ? `${Math.abs(terms.month_change)} month${Math.abs(terms.month_change) === 1 ? "" : "s"} ${terms.month_change > 0 ? "longer" : "shorter"}` : "Term unchanged"}</p>
    </div>}
  </div>;
}

function PaymentTimeline({ check, input }: Figures) {
  return <section className="contract-timeline">
    <div className="split">
      <h2>Payment schedule</h2>
      <span>{check.months} {check.months === 1 ? "month" : "months"}</span>
    </div>
    {check.periods.map(({ start, end, amount, subtotal, change }) => {
      const increase = change && cents(change) > 0;
      const label = start === end ? `Payment ${start}` : `Payments ${start}–${end}`;
      return <div className={"contract-block" + (increase ? " increase" : "")} key={start}>
        <div className="split">
          <span>{label}</span>
          <strong>{exact(amount)}{start !== end && " each"}</strong>
        </div>
        <div className="contract-bar" aria-hidden><span style={{ width: 100 * cents(amount) / cents(check.highest_payment) + "%" }}/></div>
        <div className="split">
          {increase ? <span className="contract-rise"><ArrowUpRight size={16}/>{money(change)} increase</span>
            : <span>{end - start + 1} × {exact(amount)}</span>}
          <span>{exact(subtotal)} total</span>
        </div>
      </div>;
    })}
    <EarlierLoan check={check} input={input}/>
  </section>;
}

function Reconciliation({ label, check, children }: {
  label: string; check: ContractCheck["borrowing"]; children: ReactNode;
}) {
  const diff = cents(check.difference);
  return <li>
    <div className="split">
      <h3>{label}</h3>
      {diff ? <strong className="contract-difference"><CircleAlert/>{exact(Math.abs(diff) / 100)} {diff > 0 ? "higher" : "lower"}</strong>
        : <strong><BadgeCheck/>Matches</strong>}
    </div>
    {children}
  </li>;
}

function Numbers({ check, input, quoted, findings, otherVisit, funding }: Figures) {
  const { borrowing, disclosure, schedule } = check;
  const balanced = [borrowing, disclosure, schedule].every(({ difference }) => !cents(difference));
  const equity = cents(check.trade_equity);
  const gap = check.rate_estimate && cents(check.rate_estimate.difference);
  const adjustments = [
    ["Cash down", input.down, "−"], ["Trade allowance", input.trade_value, "−"],
    ["Previous loan payoff", input.trade_payoff, "+"], ["Additional costs", input.additions, "+"],
    ["Additional credits", input.credits, "−"],
  ];
  return <section className="card contract-math">
    <h2>Check each total</h2>
    <ul>
      <Reconciliation label="Amount financed" check={borrowing}>
        <dl className="contract-ledger">
          <div className="split"><dt>{quoted ? "Reviewed quote" : "Starting price"}</dt><dd>{exact(input.price)}</dd></div>
          {adjustments.filter(([label, amount]) => label === "Cash down" || cents(amount)).map(([label, amount, sign]) =>
            <div key={label} className="split"><dt>{label}</dt><dd>{cents(amount) ? sign : ""}{exact(amount)}</dd></div>)}
          <div className="split"><dt>Expected</dt><dd>{exact(borrowing.expected)}</dd></div>
          <div className="split"><dt>On the contract</dt><dd>{exact(borrowing.actual)}</dd></div>
        </dl>
      </Reconciliation>
      <Reconciliation label="Total of payments" check={disclosure}>
        <p>{exact(input.amount_financed)} financed + {exact(input.finance_charge)} finance charge = {exact(disclosure.expected)}.
          {!!cents(disclosure.difference) && <> The disclosure shows {exact(disclosure.actual)}.</>}</p>
      </Reconciliation>
      <Reconciliation label="Monthly schedule" check={schedule}>
        <p>The {check.months === 1 ? "single payment is" : check.months + " payments total"} {exact(schedule.actual)}.
          {!!cents(schedule.difference) && <> The disclosure shows {exact(schedule.expected)}.</>}</p>
      </Reconciliation>
    </ul>
    {balanced && !findings.length && !otherVisit && !check.rate_issue && !check.contributions &&
      funding !== "pending" && (!input.terms || check.terms) &&
      <p>All three totals agree arithmetically. Verify the lender’s terms separately.</p>}
    {equity < 0 && <p><strong>{exact(-equity / 100)} negative equity.</strong>{" "}
      Your payoff exceeds the trade allowance. This adds to the amount you need to finance.</p>}
    <ContributionChange check={check}/>
    {input.terms && !check.baseline && <p className="contract-rate-detail">
      {input.terms.expected_apr != null && <>Expected <strong>{input.terms.expected_apr}%</strong> over {input.terms.expected_months} months. </>}
      Contract <strong>{input.terms.actual_apr}% APR</strong> over {check.months} months.
    </p>}
    {check.rate_estimate ? <p>
      At {input.terms?.actual_apr}% APR, a standard loan would cost about {exact(check.rate_estimate.regular_payment)} per month,
      {" "}{exact(check.rate_estimate.expected)} in total after rounding. {gap
        ? <>The schedule is {exact(Math.abs(gap) / 100)} {gap > 0 ? "higher" : "lower"}.
          {!showRateDifference(check.rate_estimate) && " This may reflect rounding."}</>
        : "The schedule matches this estimate."}
    </p> : input.terms && !check.rate_issue && Number(input.terms.actual_apr) > 0 &&
      <p>The estimate requires balanced totals and at least two equal monthly payments. The last can vary by $1 or 1% of the regular payment, whichever is greater.</p>}
    {!check.baseline && <div className="contract-cash">
      <div className="split"><span>Payments + cash down</span><strong>{exact(check.cash_outlay)}</strong></div>
      <p>Excludes the value of your trade and separate upfront costs.</p>
    </div>}
  </section>;
}

export function ContractReport({ input, check, description, asOf, practice, quoted, findings, overBudget, orderChange,
  detached, otherVisit, funding, delivery }: Props) {
  const figures = { input, check, quoted, findings, otherVisit, funding, delivery };
  const questions = [...findings.map((finding) => finding.question),
    ...(!delivery && funding !== "final" ? [fundingQuestion] : []), ...contractQuestions(check, input)];
  return <section role="region" aria-label="Contract findings" className="contract-report">
    <p className="contract-context">
      <ShieldCheck size={16}/><strong>Private copy</strong> · {practice && !description.startsWith("Practice") && "Sample · "}{description} · {dateText(asOf)}
    </p>
    <OrderWarnings quoted={quoted} findings={findings} overBudget={overBudget}
      related={linkedIncrease(orderChange ?? null, check.contributions?.before_interest.difference ?? check.borrowing.difference, !!check.contributions)}/>
    {detached}
    <div className="card contract-result">
      <Summary {...figures}/>
      <PaymentTimeline {...figures}/>
    </div>
    <div className="contract-grid">
      <Numbers {...figures}/>
      <section className="card contract-questions">
        <h2><MessageSquareText/>What to ask before signing</h2>
        <ol>{questions.map((text, i) => <li key={i}>{text}</li>)}</ol>
        {findings.length === 0 && questions.length <= 5 && check.periods.length <= 5 && <div className="print-only contract-response">
          <strong>Notes from the finance office</strong>
          <span/><span/><span/><span/>
        </div>}
        <div className="screen-only">
          <CopyButton value={questions.join("\n\n")} label="Copy questions" className="btn tinted"/>
          <p className="hint">Copies the questions only. Nothing is sent.</p>
        </div>
      </section>
    </div>
    <p className="contract-foot hint">This checks arithmetic from the figures you entered. It cannot verify the lender’s APR calculation, taxes, product eligibility or legal compliance. Ask for an itemization of any difference.</p>
  </section>;
}
