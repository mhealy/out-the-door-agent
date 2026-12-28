import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { ArrowLeft, ArrowRightLeft, Printer, ShieldCheck } from "lucide-react";

import { checkTrade } from "./financeApi";
import { quoteBasis } from "./continuity";
import { portable } from "./edition";
import { tradeProblem, type TradeInput, type TradeReport } from "./trade";
import { TradeResults } from "./TradeResults";
import { Alert, dateText, money, MoneyField, Pending } from "./ui";
import { eligibleTotal, sortedEntries, useGarage } from "./workspace";
import "./trade.css";

const practice: TradeInput = {
  no_trade_price: "40315", trade_price: "39715", trade_value: "14000",
  sale_offer: "14500", sale_costs: "150", payoff: "16000",
};
const blank: TradeInput = {
  no_trade_price: "", trade_price: "", trade_value: "", sale_offer: "", sale_costs: "", payoff: "",
};
type Source = { id: string; label: string; fields: TradeInput; basis?: string };

function useSources() {
  const { entries, sample } = useGarage();
  const choices: Source[] = [];
  if (sample) choices.push({ id: "practice", label: "Practice figures", fields: practice });
  choices.push({ id: "", label: "Enter my figures", fields: blank });
  for (const entry of sortedEntries(entries)) {
    const price = eligibleTotal(entry.check);
    if (!price) continue;
    const { id, reference } = entry.offer;
    choices.push({
      id: id === "practice" ? "quote:" + id : id, basis: quoteBasis(entry),
      label: [entry.dealer, reference || entry.vehicle, money(price)].join(" · "),
      fields: { ...blank, no_trade_price: price },
    });
  }
  return choices;
}

export default function TradeComparison() {
  const { link, sample, report } = useGarage();
  const sources = useSources();
  const [source, select] = useState(sources[0]);
  const [input, enter] = useState(source.fields);
  const [submitted, show] = useState<TradeReport | null>(null);
  const [example, setExample] = useState(source.fields === practice);
  const [pending, wait] = useState(false);
  const [error, warn] = useState("");
  const active = useRef<AbortController | null>(null);
  const current = sources.find((s) => s.id === source.id);
  const changed = !current || current.basis !== source.basis ||
    (!!source.basis && current.fields.no_trade_price !== input.no_trade_price);
  useEffect(() => () => active.current?.abort(), [changed]);
  // Only the static example may load by itself. Personal figures require an
  // explicit submission and are never put in the router or query cache.
  const tutorial = useQuery({
    queryKey: ["trade-example"], queryFn: () => checkTrade(practice),
    enabled: example, staleTime: Infinity, retry: false,
  });
  const problem = tradeProblem(input);
  const busy = pending || (example && tutorial.isPending);
  const result = changed || problem || busy ? null : example ? tutorial.data : submitted;
  const failure = example ? tutorial.error?.message : error;
  function choose(next: Source) {
    if (active.current) return;
    if (!changed && Object.entries(input).some(([key, value]) => source.fields[key as keyof TradeInput] !== value) &&
        !window.confirm("Switch starting points and clear the amounts you entered?")) return;
    select(next);
    enter(next.fields);
    setExample(next.fields === practice);
    show(null);
    warn("");
  }
  function edit(field: keyof TradeInput, value: string) {
    show(null);
    warn("");
    setExample(false);
    enter({ ...input, [field]: value });
  }
  async function run() {
    if (changed || problem || busy || active.current) return;
    const request = new AbortController();
    active.current = request;
    setExample(false);
    wait(true);
    warn("");
    try {
      const data = await checkTrade(input, request.signal);
      if (!request.signal.aborted) {
        show(data);
        requestAnimationFrame(() => {
          const title = document.getElementById("trade-verdict");
          title?.focus({ preventScroll: true });
          title?.closest("section")?.scrollIntoView({ block: "nearest" });
        });
      }
    } catch (cause) {
      if (!request.signal.aborted) warn(cause instanceof Error ? cause.message : "Check the amounts and try again.");
    } finally {
      active.current = null;
      wait(false);
    }
  }
  function field(key: keyof TradeInput, label: string, positive = false) {
    return <MoneyField label={label} value={input[key]} onChange={(value) => edit(key, value)}
      positive={positive} required disabled={key === "no_trade_price" && !!source.basis}
      placeholder={positive ? "Including tax" : "Enter amount"}/>;
  }
  return <div className="trade-page">
    <div className="page-heading">
      <div>
        <Link className="crumb screen-only" to={link("/financing")}><ArrowLeft/>Financing{sample && " · Sample"}</Link>
        <h1>Trade in or sell?</h1>
      </div>
      <button className="btn ghost screen-only" disabled={!result} onClick={() => window.print()}>
        <Printer/>Print comparison
      </button>
    </div>
    {changed ? <section className="card pause">
      <Alert>The starting quote changed or is no longer eligible. Get both prices for the same vehicle again.</Alert>
      {current && <button className="btn primary" onClick={() => choose(current)}>Use updated quote</button>}
      <button className="btn ghost" onClick={() => choose(sources.find((s) => !s.id)!)}>Start blank</button>
    </section> : <div className="trade-grid">
      <form className="trade-form card screen-only" autoComplete="off"
        onSubmit={(event) => { event.preventDefault(); void run(); }}>
        <fieldset className="stack" disabled={pending}>
          <label className="field">Starting point
            <select value={source.id} onChange={(event) => choose(sources.find((s) => s.id === event.target.value)!)}>
              {sources.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <div>
            <h2>Replacement vehicle</h2>
            <p className="hint">Get both out-the-door prices including taxes and fees for the same car. Use prices before subtracting the trade allowance or cash down.</p>
          </div>
          <div className="fields two">
            {field("no_trade_price", "Without trade", true)}
            {field("trade_price", "With trade", true)}
          </div>
          <div>
            <h2>Your current vehicle</h2>
            <p className="hint">Use offers before payoff. Count selling costs once, on the separate sale only. Use the same payoff date and enter 0 for any confirmed zero.</p>
          </div>
          <div className="fields two">
            {field("trade_value", "Trade allowance")}
            {field("sale_offer", "Outside offer")}
            {field("sale_costs", "Selling costs")}
            {field("payoff", "Loan payoff")}
          </div>
          {problem && <p className="hint" role="status">{problem}</p>}
          {failure && <Alert>{failure}</Alert>}
          <button className="btn primary" disabled={busy || !!problem} type="submit">
            <ArrowRightLeft/>{busy ? "Comparing…" : "Compare offers"}
          </button>
          <p className="trade-privacy hint"><ShieldCheck size={18}/>{portable
            ? "All calculations stay on this device."
            : "Compare sends only these six amounts to the app server. These entries aren’t saved."}</p>
        </fieldset>
      </form>
      {result ? <TradeResults input={input} result={result} label={
        [sample && source.id && "Sample", source.id === "practice" && !example ? "Edited practice figures" : source.label,
          dateText(report.as_of)].filter(Boolean).join(" · ")}/> :
        <div className="trade-empty screen-only">
          {busy ? <Pending>Checking the numbers…</Pending> :
            <><ArrowRightLeft size={25}/><h2>What would make selling worth it?</h2>
              <p>Compare the cost of replacing your car and see what each buyer would need to offer to match the other deal.</p></>}
        </div>}
    </div>}
  </div>;
}
