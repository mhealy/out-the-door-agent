import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { ArrowLeft, ArrowRight, CalendarDays, ChevronDown, Download, Printer, RotateCcw } from "lucide-react";

import { estimate, type PaymentPlan } from "./api";
import { download } from "./library";
import { amountSchema, type Loan } from "./model";
import { LoanOptions } from "./LoanOptions";
import { Alert, money, MoneyField, Pending } from "./ui";
import { sortedEntries, useGarage } from "./workspace";
import { exportRows } from "./worksheet";

const initial = { price: "", down: "", apr: "6.5", months: 60, trade_value: "", trade_payoff: "", extra: "" };
const terms = [36, 48, 60, 72, 84];

function LoanResult({ result, input }: { result: PaymentPlan; input: Loan }) {
  const { schedule } = result;
  const monthly = schedule[0]?.payment ?? "0";
  const plot = [result.financed, ...schedule.map((row) => row.balance)];
  const trade = Number(result.trade_equity);
  const extra = Number(input.extra) > 0;
  return <div className="card loan-result">
    <section className="payment-display">
      <p className="kicker">{schedule.length ? extra ? "First payment with extra" : "Estimated monthly payment" : "No loan required"}</p>
      <h2>{money(monthly, true)}{schedule.length > 0 && <span> / mo</span>}</h2>
      <p>{schedule.length > 0 ?
        `${input.apr}% APR · ${schedule.length} payment${schedule.length === 1 ? "" : "s"}` : "Covered by cash and trade equity."}</p>
      {schedule.length > 0 && <div className="balance-plot" aria-hidden="true">
        <svg viewBox="0 0 400 72" preserveAspectRatio="none">
          <defs><linearGradient id="fade" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#d6ee90" stopOpacity=".36"/>
            <stop offset="1" stopColor="#d6ee90" stopOpacity="0"/>
          </linearGradient></defs>
          <polygon points={`0,72 ${plot.map((value, i) =>
            `${400 * i / schedule.length},${70 - Number(value) * 65 / Number(result.financed)}`).join(" ")} 400,72`}
            fill="url(#fade)"/>
          <polyline points={plot.map((value, i) =>
            `${400 * i / schedule.length},${70 - Number(value) * 65 / Number(result.financed)}`).join(" ")}
            fill="none" stroke="#d6ee90" strokeWidth="2.5" vectorEffect="non-scaling-stroke"/>
        </svg>
        <span>Balance today · {money(result.financed)}</span><span>Paid off · mo {schedule.length}</span>
      </div>}
    </section>
    <div className="loan-figures">
      <dl className="figure-list">
        <div><dt>Out-the-door price</dt><dd>{money(input.price)}</dd></div>
        <div><dt>Cash down</dt><dd>{money(input.down)}</dd></div>
        {(Number(input.trade_value) > 0 || Number(input.trade_payoff) > 0) && <div>
          <dt>{trade < 0 ? "Trade debt rolled in" : "Trade equity"}</dt><dd>{money(Math.abs(trade))}</dd>
        </div>}
        <div className="sum"><dt>Amount financed</dt><dd>{money(result.financed)}</dd></div>
        {extra && <div><dt>Minimum monthly payment</dt><dd>{money(result.minimum, true)}</dd></div>}
        <div><dt>Total interest</dt><dd>{money(result.interest, true)}</dd></div>
        <div className="total"><dt>Vehicle + interest</dt><dd>{money(result.total_cost, true)}</dd></div>
      </dl>
      {trade < 0 && <p className="hint">The loan includes {money(-trade)} of previous debt. Vehicle + interest excludes this old principal.</p>}
      {extra && schedule.length > 0 && <p className="callout positive">
        Paying extra saves {money(result.interest_saved, true)} in interest and {result.months_saved} {result.months_saved === 1 ? "month" : "months"} compared with minimum payments.
      </p>}
    </div>
  </div>;
}

function LoanSchedule({ result }: { result: PaymentPlan }) {
  const rows = result.schedule;
  if (!rows.length) return null;
  function exportSchedule() {
    const csv = exportRows([
      ["Month", "Payment", "Principal", "Interest", "Remaining balance"],
      ...rows.map((r) => [String(r.number), r.payment, r.principal, r.interest, r.balance]),
    ]);
    download(csv, "outthedoor-payments.csv", "text/csv;charset=utf-8");
  }
  return <details className="card disclosure schedule">
    <summary><span><CalendarDays size={20}/> Payment schedule</span><ChevronDown /></summary>
    <div className="stack">
      <div className="split">
        <p className="hint">Monthly estimates rounded to cents. The last payment can differ.</p>
        <button className="text-btn screen-only" onClick={exportSchedule}><Download />Download CSV</button>
      </div>
      <div className="table-scroll" role="region" aria-label="Amortization schedule" tabIndex={0}>
        <table className="payment-table">
          <thead><tr><th>Month</th><th>Payment</th><th>Principal</th><th>Interest</th><th>Balance</th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.number}>
            <th scope="row">{row.number}</th>
            {[row.payment, row.principal, row.interest, row.balance].map((item, i) => <td key={i}>{money(item, true)}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
    </div>
  </details>;
}

function Alternatives({ result, input, select }: { result: PaymentPlan; input: Loan; select: (m: number) => void }) {
  if (!result.schedule.length) return null;
  const max = Math.max(...result.alternatives.map((r) => Number(r.interest)));
  return <section className="card terms-comparison">
    <h2>Compare loan terms</h2>
    <p className="hint">Same amount financed at {input.apr}% APR. These illustrate minimum payments without extras. Select a term to try it.</p>
    <div className="options">
      {result.alternatives.map((term) => <button key={term.months} aria-pressed={term.months === input.months}
        onClick={() => select(term.months)}>
        <strong>{term.months} months</strong>
        <span className="term-payment">{money(term.minimum, true)}<span>/mo</span></span>
        <span className="meter" aria-hidden><span style={{ width: max ? `${100 * Number(term.interest) / max}%` : 0 }} /></span>
        <span>{money(term.interest, true)} interest</span>
      </button>)}
    </div>
  </section>;
}

export default function Financing() {
  const { plan, entries, link, sample } = useGarage();
  const [params] = useSearchParams();
  const ready = sortedEntries(entries).filter((entry) => entry.check.rank);
  const preferred = ready.find((e) => e.offer.id === params.get("offer")) ?? ready[0];
  const [selected, select] = useState(preferred?.offer.id ?? "");
  const [loan, setLoan] = useState<Loan>({ ...initial, price: plan.budget ?? "" });
  const [customTerm, setCustomTerm] = useState(false);
  const offer = ready.find((e) => e.offer.id === selected);
  const price = offer?.check.calculated_total ?? loan.price;
  const input: Loan = {
    ...loan, price, down: loan.down || "0", extra: loan.extra || "0",
    trade_value: loan.trade_value || "0", trade_payoff: loan.trade_payoff || "0",
  };
  const key = JSON.stringify(input);
  const validAmounts = [input.price, input.down, input.extra, input.trade_value, input.trade_payoff]
    .every((v) => amountSchema.safeParse(v).success) && Number(input.price) > 0;
  const message = !price ? "Enter an out-the-door price to start." :
    !validAmounts ? "Check the dollar amounts. Use up to two decimal places." :
    !/^\d{1,2}(\.\d{1,3})?$/.test(input.apr) ? "Enter an APR below 100% with up to three decimal places." :
    !(Number.isInteger(input.months) && input.months >= 1 && input.months <= 120) ? "Choose a term between 1 and 120 months." :
    "";
  const [settled, settle] = useState(key);
  useEffect(() => {
    const timer = setTimeout(() => settle(key), 200);
    return () => clearTimeout(timer);
  }, [key]);
  const calculation = useQuery({
    queryKey: ["estimate", key], queryFn: ({ signal }) => estimate(input, signal),
    enabled: !message && key === settled, retry: false, gcTime: 60_000, staleTime: 60_000,
  });
  const result = message ? undefined : calculation.data;
  const update = (patch: Partial<Loan>) => setLoan({ ...loan, ...patch });
  const changeTerm = (months: number) => {
    update({ months });
    setCustomTerm(false);
  };
  function reset() {
    setLoan({ ...initial, price: plan.budget ?? "" });
    select(preferred?.offer.id ?? "");
    setCustomTerm(false);
  }
  return <div className="finance-page">
    <div className="page-heading">
      <div>
        <Link className="crumb" to={link("/")}><ArrowLeft />{plan.name}{sample && " · Sample"}</Link>
        <h1>Financing</h1>
      </div>
      <div className="button-line screen-only">
        <button className="btn ghost" onClick={reset}><RotateCcw/>Reset</button>
        <button className="btn ghost" disabled={!result} onClick={() => window.print()}><Printer/>Print estimate</button>
      </div>
    </div>
    <div className="finance-grid">
      <section className="card loan-inputs stack">
        <h2>Loan details</h2>
        {ready.length > 0 && <label className="field">Start with a price
          <select value={offer?.offer.id ?? ""} onChange={(event) => {
            if (!event.target.value) update({ price });
            select(event.target.value);
          }}>
            {ready.map((e) => <option key={e.offer.id} value={e.offer.id}>
              {e.dealer} · {money(e.check.calculated_total)}
            </option>)}
            <option value="">Enter a different price</option>
          </select>
        </label>}
        {!offer && <MoneyField label="Out-the-door price" value={loan.price} positive required placeholder="Including taxes and fees" onChange={(price) => update({ price })}/>}
        <div className="fields two">
          <MoneyField label="Cash down" placeholder="0" value={loan.down} onChange={(down) => update({ down })}/>
          <label className="field">APR (%)
            <input inputMode="decimal" maxLength={6} value={loan.apr} placeholder="0" onChange={(e) => update({ apr: e.target.value.replace(/%$/, "") })}/>
          </label>
        </div>
        <div className="term-picker">
          <div className="split">
            <strong>Term in months</strong>
            <button className="text-btn" onClick={() => {
              setCustomTerm(!customTerm);
              if (customTerm && !terms.includes(loan.months)) update({ months: 60 });
            }}>{customTerm ? "Standard terms" : "Custom"}</button>
          </div>
          {customTerm ? <label className="field">
            <input aria-label="Term in months" type="number" min={1} max={120} step={1}
              value={loan.months || ""} onChange={(e) => update({ months: Number(e.target.value) })} />
          </label> : <div className="segment" role="group" aria-label="Term in months">
            {terms.map((m) => <button key={m} aria-pressed={m === loan.months} onClick={() => changeTerm(m)}>{m}</button>)}
          </div>}
        </div>
        <div className="fields two">
          <MoneyField label="Trade-in value" placeholder="0" value={loan.trade_value} onChange={(trade_value) => update({ trade_value })}/>
          <MoneyField label="Trade loan payoff" placeholder="0" value={loan.trade_payoff} onChange={(trade_payoff) => update({ trade_payoff })}/>
        </div>
        <MoneyField label="Extra principal per month" placeholder="0" value={loan.extra} onChange={(extra) => update({ extra })}/>
        <p className="hint">The starting APR is an example. Enter your lender’s rate. Use a full vehicle price before cash down or equity adjustments.</p>
      </section>
      <div aria-live="polite" className="loan-output">
        {message ? <div className="card pause">{message}</div> :
          calculation.error ? <div className="card pause">
            <Alert>{calculation.error.message}</Alert>
            <button className="btn ghost" onClick={() => void calculation.refetch()}>Recalculate</button>
          </div> : result ? <LoanResult result={result} input={input}/> : <div className="card pause"><Pending>Calculating…</Pending></div>}
      </div>
    </div>
    <LoanOptions input={input} valid={!!result} load={(saved) => {
      select("");
      setLoan(saved);
      setCustomTerm(!terms.includes(saved.months));
      document.querySelector(".finance-grid")?.scrollIntoView({ block: "start" });
    }}/>
    {result && <>
      <Alternatives input={input} result={result} select={(months) => {
        changeTerm(months);
        document.querySelector(".finance-grid")?.scrollIntoView({ block: "start" });
      }} />
      <LoanSchedule result={result}/>
    </>}
    <div className="comparison-foot">
      <p>Estimates assume a fixed rate, monthly payments and no prepayment penalty. Real lenders may calculate interest daily or charge fees. Ask whether a trade changes your sales tax. Check the final contract before signing.</p>
      <Link to={link("/compare")} className="text-btn screen-only">Compare offers <ArrowRight /></Link>
    </div>
  </div>;
}
