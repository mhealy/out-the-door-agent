import { useState } from "react";
import { ArrowRight, BadgeDollarSign, Minus, Plus } from "lucide-react";
import { amountSchema, cents } from "./model";
import { bidTest, type TradeInput, type TradeReport } from "./trade";
import { money, MoneyField } from "./ui";

type Figures = { input: TradeInput; result: TradeReport };
type Side = "sale" | "trade";
const usd = (value: number | string) => money(value, true);

function verdict(difference: number) {
  if (!difference) return "Both options cost the same";
  const option = difference > 0 ? "Trading in" : "Selling separately";
  return `${option} costs ${usd(Math.abs(difference) / 100)} less`;
}

function balance(value: string) {
  return cents(value) < 0 ? `${usd(-Number(value))} left over` : usd(value);
}

function Breakdown({ input, result }: Figures) {
  const { sale, trade } = result;
  const short = cents(sale.equity) < 0;
  return <section className="trade-breakdown card">
    <h2>What’s left to cover</h2>
    <table aria-label="Trade and sale figures">
      <thead><tr><td/><th scope="col">Trade in</th><th scope="col">Sell</th></tr></thead>
      <tbody>
        <tr><th scope="row">Offer</th><td>{usd(input.trade_value)}</td><td>{usd(input.sale_offer)}</td></tr>
        <tr><th scope="row">Selling costs</th><td>—</td><td>{usd(input.sale_costs)}</td></tr>
        <tr><th scope="row">Loan payoff</th><td>{usd(input.payoff)}</td><td>{usd(input.payoff)}</td></tr>
        <tr className="trade-equity"><th scope="row">Net equity</th><td>{usd(trade.equity)}</td><td>{usd(sale.equity)}</td></tr>
        <tr><th scope="row">Car price</th><td>{usd(input.trade_price)}</td><td>{usd(input.no_trade_price)}</td></tr>
        <tr className="trade-balance"><th scope="row">After equity</th><td>{balance(trade.balance)}</td><td>{balance(sale.balance)}</td></tr>
      </tbody>
    </table>
    <p className="hint">Subtract selling costs and payoff from each offer. Then subtract net equity from the new car’s price. A negative equity balance increases what you owe.</p>
    {short && <p className="example-note">If you sell separately, you’ll need to bring {usd(-Number(sale.equity))} to cover the payoff and selling costs.</p>}
    <div className="trade-ties">
      <h3>Offers that would tie</h3>
      <dl>
        <div><dt>Dealer allowance</dt><dd>{trade.break_even_offer == null ? "Ahead at $0" : usd(trade.break_even_offer)}</dd></div>
        <div><dt>Outside offer</dt><dd>{sale.break_even_offer == null ? "Ahead at $0" : usd(sale.break_even_offer)}</dd></div>
      </dl>
      <p className="hint">Each target changes one bid only. Confirm revised prices and taxes if the offer changes. These figures exclude financing and cash down.</p>
    </div>
  </section>;
}

function TryBid({ input, result }: Figures) {
  const [side, choose] = useState<Side>("sale");
  const [bid, edit] = useState(input.sale_offer);
  const tie = result[side].break_even_offer;
  const name = side === "sale" ? "Outside buyer" : "Dealer";
  const test = bidTest(input, result, side, bid);
  function change(next: Side) {
    choose(next);
    edit(next === "sale" ? input.sale_offer : input.trade_value);
  }
  function nudge(amount: number) {
    return ((cents(bid) + amount * 100) / 100).toFixed(2);
  }

  return <section className="trade-try card screen-only" aria-label="Try another bid">
    <div className="split">
      <h2><BadgeDollarSign size={21}/>Try another bid</h2>
      <div className="segment" role="group" aria-label="Change one offer">
        <button aria-pressed={side === "sale"} onClick={() => change("sale")}>Outside buyer</button>
        <button aria-pressed={side === "trade"} onClick={() => change("trade")}>Dealer</button>
      </div>
    </div>
    <div className="trade-test">
      <div className="bid-controls">
        <MoneyField label="Test bid" value={bid} onChange={edit}/>
        {[-100, 100].map((amount) => <button key={amount} className="btn ghost"
          aria-label={amount < 0 ? "Lower bid by $100" : "Raise bid by $100"}
          disabled={test == null || !amountSchema.safeParse(nudge(amount)).success}
          onClick={() => edit(nudge(amount))}>
          {amount < 0 ? <Minus size={16}/> : <Plus size={16}/>}100
        </button>)}
      </div>
      <ArrowRight aria-hidden/>
      <div className="bid-outcome" role="status">
        <span>{name} · Test only</span>
        <strong>{test == null ? "Enter a bid with up to two decimal places." : verdict(test)}</strong>
      </div>
    </div>
    <div className="button-line">
      {tie === null ? <span>{name} comes out ahead even at $0.</span> : <>
        <span>{name} ties at <strong>{usd(tie)}</strong>.</span>
        {amountSchema.safeParse(tie).success && <button className="text-btn" onClick={() => edit(tie)}>Try the tie</button>}
      </>}
    </div>
    <p className="hint">This changes one bid on this device. Your comparison and printout keep the original offers.</p>
  </section>;
}

export function TradeResults({ input, result, label }: Figures & { label: string }) {
  const price = cents(result.trade_price_savings);
  const premium = cents(result.sale_premium);
  const effect = (value: number, who: string) => value
    ? `${who} is ${usd(Math.abs(value) / 100)} ${value > 0 ? "higher" : "lower"}.` : "";
  return <>
    <section className="trade-verdict card">
      <p className="kicker">{label}</p>
      <h2 id="trade-verdict" tabIndex={-1}>{verdict(cents(result.sale_minus_trade))}</h2>
      <p>{effect(-price, "The car price with a trade")} {effect(premium, "The outside bid")}{" "}
        {cents(input.sale_costs) > 0 ? `Selling separately costs ${usd(input.sale_costs)} in fees.` :
          !premium && !price ? "The offers and vehicle prices match." : "There are no separate selling costs."}</p>
    </section>
    <Breakdown input={input} result={result}/>
    <TryBid input={input} result={result}/>
  </>;
}
