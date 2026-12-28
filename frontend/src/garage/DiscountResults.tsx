import { useState } from "react";
import { CalendarDays, CircleHelp } from "lucide-react";

import type { DiscountInput, DiscountResult } from "./financeApi";
import { money } from "./ui";

function comparison(difference: string) {
  const value = Number(difference);
  return value === 0 ? "Same as cash" : `${money(Math.abs(value), true)} ${value < 0 ? "less" : "more"} than cash`;
}

function InterestPlot({ result, after }: { result: DiscountResult; after: number | null }) {
  const { schedule, offset_month: crossed } = result;
  const discount = Number(result.discount);
  const values = [0, ...schedule.map((row) => Number(row.interest_paid))];
  const maximum = Math.max(1, discount, ...values);
  const x = (m: number) => 540 * m / schedule.length;
  const y = (amount: number) => 124 - 115 * amount / maximum;
  const points = values.map((amount, m) => `${x(m)},${y(amount)}`).join(" ");
  return <figure className="discount-plot">
    <figcaption>
      <strong>{discount > 0 ? crossed ? `Interest uses up the discount in month ${crossed}`
        : "Interest stays below the discount" : discount === 0 ?
          "Both start at the same price" : "The financed price starts higher"}</strong>
      <span className="hint">Cumulative interest before any early payoff fee</span>
    </figcaption>
    <svg viewBox="-7 -2 554 142" aria-hidden>
      <defs>
        <linearGradient id="interest-fill" x2="0" y2="1">
          <stop stopColor="#168471" stopOpacity=".24"/>
          <stop offset="1" stopColor="#168471" stopOpacity=".025"/>
        </linearGradient>
      </defs>
      {[0, 0.5, 1].map((fraction) => <line key={fraction} x2="540" y1={y(maximum * fraction)}
        y2={y(maximum * fraction)} stroke="#e4ede8" strokeDasharray={fraction ? "4 6" : undefined}/>)}
      <polygon points={`${points} 540,124`} fill="url(#interest-fill)"/>
      {discount > 0 && <line x2="540" y1={y(discount)} y2={y(discount)}
        stroke="#ac6217" strokeDasharray="6 5" strokeWidth="2"/>}
      <polyline points={points} fill="none" stroke="#097464" strokeWidth="3" strokeLinejoin="round"/>
      {crossed && <circle cx={x(crossed)} cy={y(values[crossed])} r="5" fill="#ac6217" stroke="#fff" strokeWidth="1.5"/>}
      {after !== null && <g>
        <line x1={x(after)} x2={x(after)} y1={y(values[after])} y2="124" stroke="#075c50" strokeDasharray="3 3"/>
        <circle cx={x(after)} cy={y(values[after])} r="6" fill="#075c50" stroke="#fff" strokeWidth="2"/>
      </g>}
    </svg>
    <div className="split hint"><span>Today</span><span>Month {schedule.length}</span></div>
    <div className="plot-key">
      <span>Interest {money(result.interest, true)}</span>
      {discount > 0 && <span>Discount {money(discount, true)}</span>}
    </div>
  </figure>;
}

function Payoff({ result, input, after, choose }: {
  result: DiscountResult; input: DiscountInput; after: number; choose: (n: number) => void;
}) {
  const selected = result.schedule[after - 1];
  const start = input.early!.after;
  const last = result.schedule.length;
  if (!selected?.payoff || start >= last) return <p className="inset">This minimum term leaves no early payoff before the last payment.</p>;
  const { payoff } = selected;

  return <section aria-labelledby="payoff-title" className="card payoff-panel">
    <h2 id="payoff-title"><CalendarDays size={20}/>Early payoff</h2>
    <div className="split payoff-select">
      <label htmlFor="payoff-month">Pay off after payment</label>
      <strong>{after} of {last}</strong>
    </div>
    <input type="range" id="payoff-month" min={start} max={last} step={1} value={after}
      aria-valuetext={`After ${after} payments`} onChange={(e) => choose(e.target.valueAsNumber)} className="screen-only"/>
    <p className="hint">Assumes you keep the discount from payment {start} onward. The {money(input.early!.fee, true)} fee applies only to early payoff.</p>
    <dl className="figure-list">
      <div><dt>Down payment</dt><dd>{money(input.down, true)}</dd></div>
      <div><dt>Payments made<span>Includes {money(selected.interest_paid, true)} interest</span></dt>
        <dd>{money(selected.payments, true)}</dd></div>
      <div><dt>Balance to settle</dt><dd>{money(selected.balance, true)}</dd></div>
      <div><dt>Payoff fee</dt><dd>{money(payoff.fee, true)}</dd></div>
      <div className="total"><dt>Total paid</dt><dd>{money(payoff.total_cost, true)}</dd></div>
    </dl>
    <div aria-live="polite" aria-atomic="true">
      <strong>{comparison(payoff.difference)}</strong>
      <p className="hint">{result.last_lower_month !== null
        ? `The last early payoff that beats cash is month ${result.last_lower_month}.`
        : "No eligible early payoff costs less than cash."}</p>
    </div>
  </section>;
}

export function DiscountResults({ result, input }: { result: DiscountResult; input: DiscountInput }) {
  const [after, choose] = useState(input.early?.after ?? null);
  const gap = Number(result.difference);
  const discount = Number(result.discount);
  return <div className="stack discount-results">
    <div className="card loan-result">
      <div className="payment-display">
        <p className="kicker">At the end of the loan</p>
        <h2>{gap === 0 ? "Both cost the same" :
          <>{gap > 0 ? "Cash" : "Financing"} costs <em>{money(Math.abs(gap), true)}</em> less</>}</h2>
        <p>{result.schedule.length} payments at {input.apr}% APR · {money(input.down, true)} down</p>
      </div>
      <div className="loan-figures">
        <dl className="figure-list">
          <div><dt>Cash price</dt><dd>{money(input.cash_price, true)}</dd></div>
          <div><dt>Price with dealer financing<span>{money(Math.abs(discount), true)} {discount >= 0 ? "discount" : "premium"} before interest</span></dt>
            <dd>{money(input.finance_price, true)}</dd></div>
          <div><dt>Amount financed</dt><dd>{money(result.financed, true)}</dd></div>
          <div><dt>First payment<span>Last payment {money(result.last_payment, true)}</span></dt>
            <dd>{money(result.first_payment, true)}</dd></div>
          <div><dt>Full-term interest</dt><dd>{money(result.interest, true)}</dd></div>
          <div className="total"><dt>Financed price + interest</dt><dd>{money(result.total_cost, true)}</dd></div>
        </dl>
        <InterestPlot result={result} after={after !== null && after <= result.schedule.length ? after : null}/>
      </div>
    </div>
    {after !== null && input.early ?
      <Payoff after={after} choose={choose} input={input} result={result}/> :
      <p className="hint payoff-note"><CircleHelp size={17}/>For an early payoff estimate, confirm when you can repay without losing the discount and enter any payoff fee.</p>}
  </div>;
}
