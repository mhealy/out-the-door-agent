import { useState } from "react";
import { Link } from "react-router";
import { ArrowRight, BookmarkPlus, Check } from "lucide-react";

import { useAction } from "./actions";
import type { PaymentPlan } from "./financeApi";
import { lenderSavings, savedPair, savePair, type Pair } from "./lenders";
import { cents, maxScenarios } from "./model";
import { Alert, money } from "./ui";
import { useGarage } from "./workspace";
import "./lenders.css";

type Results = [PaymentPlan, PaymentPlan];
type Props = { loans: Pair; plans: Results; pairId?: string; financeId?: string };

function amount(value: number) {
  return money(Math.abs(value) / 100, true);
}

function Savings({ loans, plans, pairId }: Props) {
  const [dealer, lender] = plans;
  const gap = lenderSavings(loans, [dealer.interest, lender.interest]);
  const difference = cents(dealer.schedule[0].payment) - cents(lender.schedule[0].payment);
  const timing = dealer.schedule.length - lender.schedule.length;
  return <>
    <div className="payment-display">
      <p className="kicker">{pairId && "Estimate · "}Full cost with interest</p>
      <h2>{gap.total === 0 ? "Both loans cost the same" :
        <>{gap.total > 0 ? "Your lender" : "Dealer financing"} {pairId ? "would cost" : "costs"} <em>{amount(gap.total)}</em> less</>}</h2>
      <p>{difference === 0 ? "The first payments match." :
        `The dealer’s first payment is ${amount(difference)} ${difference > 0 ? "higher" : "lower"}.`}
        {" "}{!timing ? "Both loans end in the same month." :
          `The dealer loan has ${Math.abs(timing)} ${timing > 0 ? "more" : "fewer"} ${Math.abs(timing) === 1 ? "payment" : "payments"}.`}</p>
    </div>
    <p className="rate-explanation">
      {gap.price ? `The dealer price is ${amount(gap.price)} ${gap.price < 0 ? "lower" : "higher"}.` : "Both loans start at the same price."}
      {" "}{!gap.interest ? "Total interest is the same." : gap.interest > 0 ?
        `Dealer financing adds ${amount(gap.interest)} in interest compared with your lender.` :
        `Dealer financing saves ${amount(gap.interest)} in interest compared with your lender.`}
    </p>
    <table className="lender-table" aria-label="Loan costs">
      <thead><tr><th scope="col">Same car</th><th scope="col">Dealer</th><th scope="col">My lender</th></tr></thead>
      <tbody>
        {[
          ["Out-the-door price", ...loans.map((v) => money(v.price, true))],
          ["Cash down", ...loans.map((v) => money(v.down, true))],
          ["Financed", ...plans.map((v) => money(v.financed, true))],
          ["APR", ...loans.map((v) => v.apr + "%")],
          ["Term", ...loans.map((v) => v.months + " mo")],
          ["First payment", ...plans.map((v) => money(v.schedule[0].payment, true))],
          ["Last payment", ...plans.map((v) => money(v.schedule.at(-1)!.payment, true))],
          ["Interest", ...plans.map((v) => money(v.interest, true))],
          ["Total cost", ...plans.map((v) => money(v.total_cost, true))],
        ].map(([label, first, second]) => <tr key={label}>
          <th scope="row">{label}</th><td>{first}</td><td>{second}</td>
        </tr>)}
      </tbody>
    </table>
  </>;
}

function Balances({ plans }: { plans: Results }) {
  const end = Math.max(...plans.map((p) => p.schedule.length));
  const [month, select] = useState(Math.min(end, 36));
  const opening = Math.max(...plans.map((p) => cents(p.financed)));
  const time = Array.from({ length: end + 1 }, (_, index) => index);
  const x = (i: number) => 536 * i / end;
  const y = (v: number) => 126 - 120 * v / opening;
  const paths = plans.map((plan) => [cents(plan.financed), ...plan.schedule.map((row) => cents(row.balance))]);
  return <section className="loan-balances" aria-labelledby="balance-title">
    <div className="split">
      <h3 id="balance-title">Remaining balances</h3>
      <strong>{month ? `Month ${month}` : "At signing"}</strong>
    </div>
    <div aria-live="polite" className="plot-key">
      {paths.map((path, index) => <span key={index}>{index ? "My lender" : "Dealer"} ·{" "}
        <strong>{path[month] ? money(path[month] / 100, true) : "Paid off"}</strong></span>)}
    </div>
    <svg viewBox="-8 -2 552 138" aria-hidden>
      {[0, 0.5, 1].map((part) => <line key={part} x2="536" y1={y(opening * part)} y2={y(opening * part)} stroke="#dee7e1"/>)}
      <line x1={x(month)} x2={x(month)} y2="130" stroke="#859790" strokeWidth="1.5"/>
      {paths.map((path, index) => <g key={index} stroke={index ? "#a85911" : "#077466"}>
        <polyline fill="none" points={time.map((i) => `${x(i)},${y(path[i] ?? 0)}`).join(" ")}
          strokeWidth="3.5" strokeDasharray={index ? "8 6" : undefined}/>
        <circle r={index ? 4 : 7} cx={x(month)} cy={y(path[month] ?? 0)} fill="#fff" strokeWidth="3"/>
      </g>)}
    </svg>
    <input className="screen-only" type="range" min={0} max={end} aria-label="Month of the loan"
      aria-valuetext={month ? `Month ${month} of ${end}` : "At signing"}
      value={month} onChange={(event) => select(Number(event.target.value))}/>
    <div className="split hint"><span>At signing</span><span>Month {end}</span></div>
    <p className="hint">Principal left after scheduled payments. Ask the lender for an actual payoff amount.</p>
  </section>;
}

function SaveOptions({ loans, pairId, financeId }: Pick<Props, "loans" | "pairId" | "financeId">) {
  const { plan, commit, link } = useGarage();
  const { pending, error, run } = useAction();
  const saved = savedPair(plan, loans, pairId, financeId);
  const full = plan.scenarios.length + 2 > maxScenarios;
  return <div className="lender-save screen-only">
    {saved ? <strong><Check size={16}/> Both options saved</strong> :
      full ? <p className="hint">Free two spaces in your saved options to keep this comparison.</p> : <>
        <button className="btn tinted" disabled={pending} onClick={() => void run(() =>
          commit(savePair(plan, loans, pairId, financeId), "Saved both loan estimates."))}><BookmarkPlus/>Save both options</button>
        <p className="hint">{pairId ? "Keeps both estimates with the car’s name and ID. A later price change will flag them for review." :
          financeId ? "The dealer estimate follows this quote. A changed price will need a new estimate." :
          "Keeps the prices and terms you entered with this purchase."}</p>
      </>}
    {(saved || full) && <Link className="text-btn" to={link("/financing") + "&show=options"}>
      View saved options <ArrowRight/>
    </Link>}
    {error && <Alert>{error}</Alert>}
  </div>;
}

export function LenderResults({ loans, plans, pairId, financeId }: Props) {
  const { sample } = useGarage();
  return <div className="card lender-results">
    <Savings loans={loans} plans={plans} pairId={pairId}/>
    <Balances plans={plans}/>
    {!sample && <SaveOptions loans={loans} pairId={pairId} financeId={financeId}/>}
  </div>;
}
