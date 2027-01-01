import { ArrowRight, CircleCheck, CircleMinus, Target } from "lucide-react";
import type { MonthlyLimit, PriceLimits } from "./financeApi";
import { cents, type Loan } from "./model";
import { DealerMark, money } from "./ui";
import { sortedEntries, useGarage } from "./workspace";

export function LimitResult({ limits, input, usePrice }: {
  limits: PriceLimits; input: MonthlyLimit; usePrice: (loan: Loan) => void;
}) {
  const { plan, sample, show } = useGarage();
  const { selected, trade_equity: equity } = limits;
  const { price, months, extra } = selected;
  const debt = Number(equity) < 0;
  if (!price) return <div className="card pause">
    <h2>No room for a vehicle</h2>
    <p>At {money(input.monthly, true)} per month for {months} months, your cash and borrowing limit
      {debt ? " can’t cover the previous debt and a new car." : " leave no money for a vehicle."}</p>
    {Number(selected.debt_shortfall) > 0 && <p>You’re {money(selected.debt_shortfall, true)} short of covering the old debt alone.</p>}
    <p>Try a different down payment, monthly limit or trade-in.</p>
  </div>;

  const { apr, down, trade_value, trade_payoff } = input;
  const percent = (amount: string) => 100 * Number(amount) / Number(price);
  return <div className="card loan-result limit-result">
    <section className="payment-display">
      <p className="kicker">Out-the-door price limit</p>
      <h2>{money(price, true)}</h2>
      <p>{money(input.monthly, true)} / mo limit · {apr}% APR · {months} months</p>
      <div className="price-components" aria-hidden>
        <span style={{ flexGrow: percent(down) }}/>
        <span style={{ flexGrow: Math.max(0, percent(equity)) }}/>
        <span style={{ flexGrow: percent(selected.financed) }}/>
      </div>
      <p className="price-sources">
        {Number(down) > 0 && <span className="cash">Cash down</span>}
        {Number(equity) > 0 && <span className="equity">Trade equity</span>}
        {Number(selected.financed) > 0 && <span>{debt ? "Loan incl. old debt" : "Loan"}</span>}
      </p>
    </section>
    <div className="loan-figures">
      <dl className="figure-list">
        <div><dt>Cash down</dt><dd>{money(down)}</dd></div>
        {(Number(trade_value) > 0 || Number(trade_payoff) > 0) && <div>
          <dt>{debt ? "Old debt to cover" : "Trade equity"}</dt><dd>{money(Number(equity))}</dd>
        </div>}
        <div><dt>Amount financed</dt><dd>{money(selected.financed, true)}</dd></div>
        <div><dt>Total interest</dt><dd>{money(selected.interest, true)}</dd></div>
        <div className="total"><dt>Vehicle + interest</dt>
          <dd>{money((cents(price) + cents(selected.interest!)) / 100, true)}</dd></div>
      </dl>
      {selected.at_price_limit && <p className="hint">This is the largest price supported by the garage.</p>}
      {Number(extra) > 0 && <p className="hint">Plan to pay {money(extra, true)} above the minimum to keep your last payment within the limit.</p>}
      <p className="hint">{Number(selected.financed) > 0 ?
        `First payment ${money(selected.first_payment, true)} · Final payment ${money(selected.last_payment, true)}` :
        "Cash and trade equity cover the full price."}</p>
      <div className="button-line screen-only">
        <button className="btn primary" onClick={() =>
          usePrice({ price, apr, months, down, extra, trade_value, trade_payoff })}>Use in payment estimate <ArrowRight/></button>
        {!sample && <button className="text-btn" onClick={() =>
          show({ kind: "settings", original: plan, suggestedBudget: price })}><Target/>Set purchase budget</button>}
      </div>
    </div>
  </div>;
}

export function LimitTerms({ limits, input, select }: {
  limits: PriceLimits; input: MonthlyLimit; select: (months: number) => void;
}) {
  const { entries, plan, show, replies } = useGarage();
  const { selected, alternatives } = limits;
  const highest = Math.max(...alternatives.map((row) => Number(row.interest)));
  const ready = sortedEntries(entries).filter((item) => item.check.rank && item.check.calculated_total && !replies.affected.includes(item.offer.id));
  const ceiling = selected.price ? cents(selected.price) : null;
  return <>
    <section className="card terms-comparison">
      <h2>How much could you spend?</h2>
      <p className="hint">Same {money(input.monthly, true)} monthly limit and {input.apr}% APR. Compare the out-the-door price with the interest each term adds.</p>
      <div className="options">
        {alternatives.map(({ months, price, interest }) => <button key={months} aria-pressed={selected.months === months}
          onClick={() => select(months)}>
          <strong>{months} months</strong>
          <span className="term-payment">{money(price, true)}</span>
          <span className="meter" aria-hidden><span style={{ width: highest ? 100 * Number(interest) / highest + "%" : 0 }}/></span>
          <span>{price ? `${money(interest, true)} interest` : "No room for a car"}</span>
        </button>)}
      </div>
    </section>
    {ceiling !== null && ready.length > 0 &&
      <section aria-labelledby="limit-vehicles" className="card limit-vehicles">
        <h2 id="limit-vehicles">Reviewed quotes against the limit</h2>
        <p className="hint">Only comparable cash quotes are shown. Confirm that the price also applies with your lender.</p>
        <ul>{ready.map((entry) => {
          const gap = cents(entry.check.calculated_total!) - ceiling;
          const Icon = gap <= 0 ? CircleCheck : CircleMinus;
          return <li key={entry.offer.id}>
            <button onClick={() => show({ kind: "details", entry, original: plan })}>
              <DealerMark listing={entry}/>
              <span><strong>{entry.dealer}</strong><span className="hint">{entry.vehicle}</span></span>
              <span><strong>{money(entry.check.calculated_total, true)}</strong>
                <span className={gap > 0 ? "over" : "fits"}><Icon size={14}/>
                  {gap === 0 ? "At limit" : `${money(Math.abs(gap) / 100, true)} ${gap > 0 ? "over" : "under"}`}</span>
              </span>
            </button>
          </li>;
        })}</ul>
      </section>}
  </>;
}
