import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { BookmarkPlus, Landmark, Trash2 } from "lucide-react";

import { useAction } from "./actions";
import { compareLoans, type LoanSummary } from "./financeApi";
import { maxScenarios, type Loan, type PriceFrom, type Scenario } from "./model";
import { Alert, dateText, money, Pending } from "./ui";
import { currentEstimate } from "./estimateSource";
import { pairLink } from "./pairedLoans";
import { useGarage } from "./workspace";

function Figures({ row, loan, compare }: { row: LoanSummary; loan: Loan; compare: boolean }) {
  return <>
    <div className="scenario-price">
      {money(row.first_payment, true)}
      <span>{row.payoff_months ? `First payment · ${row.payoff_months} mo to payoff` : "No loan"}</span>
    </div>
    <dl className="figure-list">
      <div><dt>Vehicle price</dt><dd>{money(loan.price)}</dd></div>
      <div><dt>Cash down</dt><dd>{money(loan.down)}</dd></div>
      {row.trade_basis_differs && <>
        <div><dt>Trade allowance</dt><dd>{money(loan.trade_value, true)}</dd></div>
        <div><dt>Loan payoff</dt><dd>{money(loan.trade_payoff, true)}</dd></div>
      </>}
      <div><dt>Trade equity</dt><dd>{money(row.trade_equity)}</dd></div>
      <div><dt>Extra / mo</dt><dd>{money(loan.extra)}</dd></div>
      <div><dt>Interest</dt><dd>{money(row.interest, true)}</dd></div>
      <div><dt>Total cash</dt><dd>{money(row.total_cash, true)}</dd></div>
      <div className="total"><dt>Price + interest</dt><dd>{money(row.total_cost, true)}</dd></div>
    </dl>
    {compare && (row.trade_basis_differs ? <div className="premium premiums">
      <span>{Number(row.cash_premium) ? `${money(row.cash_premium, true)} more cash` : "Lowest total cash"}</span>
      <span>{Number(row.premium) ? `${money(row.premium, true)} more in price + interest` : "Lowest price + interest"}</span>
    </div> : <p className={Number(row.premium) ? "premium" : "premium low"}>
      {Number(row.premium) ? `${money(row.premium, true)} more in price + interest` : "Lowest cost by price + interest"}
    </p>)}
  </>;
}

export function LoanOptions({ input, priceFrom, valid, load }: {
  input: Loan; priceFrom: PriceFrom; valid: boolean; load: (loan: Loan, source: PriceFrom) => void;
}) {
  const { sample, plan, entries, replies, commit, link } = useGarage();
  const [params] = useSearchParams();
  const section = useRef<HTMLElement>(null);
  const showing = params.get("show") === "options";
  useEffect(() => {
    if (!showing) return;
    const frame = requestAnimationFrame(() => {
      section.current?.focus({ preventScroll: true });
      section.current?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [showing]);
  const [temporary, setTemporary] = useState<Scenario[]>([]);
  const [name, setName] = useState("");
  const [removing, remove] = useState("");
  const options = sample ? temporary : plan.scenarios;
  const { run, pending, error, setError } = useAction();
  // Earlier prices remain readable but no longer set the lowest cost or
  // change another option's premium, including on the printed comparison.
  const comparable = options.filter((s) => (s.pairId || s.priceFrom) && currentEstimate(s, entries, replies.affected));
  const loans = comparable.map((s) => s.loan);
  const rows = new Map(comparable.map(({ id }, i) => [id, i]));
  const figures = useQuery({
    queryKey: ["loan-comparison", plan.id, loans],
    queryFn: ({ signal }) => compareLoans(loans, signal),
    enabled: loans.length > 0, gcTime: 0, staleTime: Infinity, retry: false,
  });

  async function change(scenarios: Scenario[], message: string) {
    if (sample) setTemporary(scenarios);
    else await commit({ ...plan, scenarios }, message);
    remove("");
  }

  function add() {
    const label = name.trim();
    if (!valid || !label || options.length >= maxScenarios) return;
    if (options.some((option) => option.name.toLowerCase() === label.toLowerCase())) {
      setError("Choose a different name for each option.");
      return;
    }
    void run(async () => {
      const next = { id: crypto.randomUUID(), saved: new Date().toISOString(), name: label, loan: input, priceFrom };
      await change([...options, next], "Financing option saved.");
      setName("");
    });
  }

  return <section ref={section} tabIndex={-1} aria-label="Saved financing options" className={`card scenarios${comparable.length ? "" : " screen-only"}`}>
    <div className="scenario-header">
      <div>
        <h2>Compare financing options</h2>
        <Link className="text-btn screen-only" to={link("/financing/discount") + "&against=lender"}>
          <Landmark/>Compare a dealer loan with my lender
        </Link>
        <p className="hint screen-only">{sample
          ? "Sample options clear when you leave this page."
          : "Save up to four estimates. Estimates from revised quotes stay in your history."}</p>
      </div>
      {options.length < maxScenarios ? <form className="screen-only" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <label className="field">Option name
          <input maxLength={48} value={name} placeholder="e.g. Credit union"
            onChange={(e) => { setError(""); setName(e.target.value); }}/>
        </label>
        <button className="btn primary" disabled={pending || !valid || !name.trim()}>
          <BookmarkPlus/>{sample ? "Add option" : "Save option"}
        </button>
      </form> : <p className="hint screen-only">Remove an option to add a new one.</p>}
    </div>
    {error && <Alert>{error}</Alert>}
    {options.length > 0 && <>
      {loans.length > 0 && figures.isPending && <Pending>Comparing options…</Pending>}
      {figures.error && <div className="split">
        <Alert>{figures.error.message}</Alert>
        <button className="btn ghost" onClick={() => void figures.refetch()}>Retry comparison</button>
      </div>}
      {!figures.error && !figures.isFetching && figures.data?.[0]?.trade_basis_differs &&
        <div className="trade-difference">
          <strong>Trade figures differ</strong>
          <p>Compare total cash only if you’re giving up the same vehicle and using the same payoff date. Check each allowance, payoff and tax amount first.</p>
          <Link className="text-btn screen-only" to={link("/financing/trade")}>Compare a trade with selling separately</Link>
        </div>}
      <div className="scenario-cards">
        {options.map(({ id, name, loan, saved, pairId, priceFrom: source }) => {
          const index = rows.get(id);
          const row = index === undefined ? undefined : figures.data?.[index];
          const legacy = !pairId && !source;
          return <article key={id} aria-label={name} className={index === undefined ? "screen-only" : undefined}>
            <h3>{name}</h3>
            {legacy ? <p className="hint">Earlier estimate · Price source unknown. Check the original before using it.</p> :
              index === undefined ? <p className="hint">Earlier estimate · The linked price needs a fresh check.</p> :
                pairId ? <p className="hint">Estimate only · Check both prices and terms.</p> :
                  source === "limit" && <p className="hint">Estimate from your monthly limit</p>}
            <p className="hint">{loan.apr}% APR · {loan.months} mo · {dateText(saved)}</p>
            {index === undefined ? <dl className="figure-list">
              <div><dt>Earlier price</dt><dd>{money(loan.price, true)}</dd></div>
              <div><dt>Cash down</dt><dd>{money(loan.down, true)}</dd></div>
            </dl> : !figures.error && !figures.isFetching && row && <Figures row={row} loan={loan} compare={loans.length > 1}/>}
            <div className="split screen-only">
              {removing === id ? <>
                <button className="text-btn" disabled={pending} onClick={() => remove("")}>Keep option</button>
                <button className="text-btn delete" disabled={pending}
                  onClick={() => void run(() => change(options.filter((s) => s.id !== id), "Financing option removed."))}>
                  Remove option
                </button>
              </> : <>
                {pairId ? index !== undefined && <Link className="text-btn" to={pairLink(plan.id, pairId)}>Check prices</Link> :
                  (index !== undefined || legacy && !replies.affected.length) &&
                  <button className="text-btn" aria-label={`Use ${name}`} onClick={() => load(loan, source)}>Use</button>}
                <button className="icon-btn" aria-label={`Remove ${name}`} disabled={pending} onClick={() => remove(id)}><Trash2/></button>
              </>}
            </div>
          </article>;
        })}
      </div>
      {loans.length > 0 && <p className="hint">Total cash includes your down payment and loan payments. Trade equity reduces the cash you pay. Price + interest excludes your trade and old loan balance. Each difference is measured from the lowest figure in that category.</p>}
    </>}
  </section>;
}
