import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ArrowLeft, FilePenLine, Printer, RotateCcw } from "lucide-react";

import { currentEstimate } from "./estimateSource";
import { quoteBasis } from "./continuity";
import { checkContract } from "./financeApi";
import { contractInput, emptyContract, exampleContract, readContract, type ContractFields, type ContractInput } from "./contract";
import { ContractReport, OrderWarnings } from "./ContractReport";
import { prepareSheet, visitPath } from "./visit";
import { useVisits } from "./VisitMemory";
import { assessVisit, sessionFor } from "./visitSession";
import { DisclosureForm } from "./DisclosureForm";
import { DetachedOrders } from "./DetachedOrders";
import { beforeDelivery, type FundingStatus } from "./deliveryTerms";
import { Alert, dateText, money } from "./ui";
import { eligibleTotal, sortedEntries, useGarage } from "./workspace";
import "./contract.css";

type Source = {
  id: string; label: string; kind: "custom" | "practice" | "cash" | "finance" | "option";
  description: string; fields: ContractFields; basis?: string;
};

function useSources(visitId?: string) {
  const { entries, plan, sample, replies } = useGarage();
  const sources: Source[] = [{
    id: "custom", label: "Enter my figures", kind: "custom", description: "Entered by hand", fields: emptyContract,
  }];
  if (!visitId && sample) sources.push({
    id: "practice", label: "Practice contract", description: "Practice figures", kind: "practice", fields: exampleContract,
  });
  for (const entry of sortedEntries(entries)) {
    if (visitId && entry.offer.id !== visitId) continue;
    const price = eligibleTotal(entry.check) ?? entry.check.finance_price;
    if (!price) continue;
    const cash = !!eligibleTotal(entry.check);
    const label = [entry.dealer, entry.offer.reference || entry.vehicle, money(price)].join(" · ");
    sources.push({
      id: "quote:" + entry.offer.id, basis: quoteBasis(entry), label, kind: cash ? "cash" : "finance",
      description: [entry.dealer, entry.vehicle, entry.offer.reference, cash ? "Cash quote" : "Dealer financing required"]
        .filter(Boolean).join(" · "),
      fields: { ...emptyContract, price },
    });
  }
  // Paired options are what-if snapshots. Start a contract check from a
  // reviewed quote or explicit figures instead of a provisional lender price.
  if (!visitId) for (const estimate of plan.scenarios) {
    const { id, name, saved, loan, pairId } = estimate;
    if (pairId || !currentEstimate(estimate, entries, replies.affected)) continue;
    sources.push({
      id: "option:" + id, basis: JSON.stringify([name, saved, loan]),
      label: `${name} · ${loan.months} months at ${loan.apr}%`, kind: "option",
      description: `${name} · Saved ${dateText(saved)}`,
      fields: {
        ...emptyContract, price: loan.price, down: loan.down,
        trade: !!(Number(loan.trade_value) || Number(loan.trade_payoff)),
        trade_value: loan.trade_value, trade_payoff: loan.trade_payoff,
        compare: true, expected_apr: loan.apr, expected_months: String(loan.months),
      },
    });
  }
  return sources;
}

export default function LoanContract({ visitId, onBack }: {
  visitId?: string; onBack?: () => void;
}) {
  const { plan, entries, sample, link, report, replies } = useGarage();
  const [visits] = useVisits();
  const [params] = useSearchParams();
  const preferred = visitId ?? (plan.id === params.get("plan") ? params.get("offer") : null);
  const sources = useSources(visitId);
  const [original, select] = useState(() => {
    const initial = preferred ? "quote:" + preferred : sample ? "practice" : "custom";
    return sources.find((s) => s.id === initial);
  });
  const source = sources.find((s) => s.id === original?.id);
  const [fields, setFields] = useState(() => source?.fields ?? emptyContract);
  const [submitted, submit] = useState<{ input: ContractInput; result: ReturnType<typeof readContract> } | null>(null);
  const [pending, setPending] = useState(false);
  const active = useRef<AbortController | null>(null);
  const [modified, markModified] = useState(false);
  const [problem, warn] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const fixed = !!source && ["option", "cash", "finance"].includes(source.kind);
  const changed = !source || !original || source.basis !== original.basis || source.kind !== original.kind ||
    (fixed && source.fields.price !== fields.price);
  const data = changed ? undefined : submitted?.result;
  const quoted = source?.kind === "cash" || source?.kind === "finance";
  const entry = quoted ? entries.find((e) => "quote:" + e.offer.id === source.id) : null;
  const sheet = entry && prepareSheet(entry, report.as_of, sample, source?.kind === "finance" ? "finance" : "cash");
  const session = sessionFor(visits, plan.id, entry?.offer.id);
  // Never reuse a statement of approval for a different loan or revised order.
  const [approval, record] = useState<{ status: FundingStatus; visit: typeof session }>();
  const funding = approval && approval.visit === session ? approval.status : "unknown";
  const order = sheet && source?.basis && !changed ? assessVisit(sheet, source.basis, session, plan.budget) : null;
  const separate = !quoted && source?.kind !== "practice";
  const openVisits = separate ? visits.filter((v) => v.plan === plan.id && (!visitId || v.offer === visitId)) : [];
  const detached = separate && <DetachedOrders visits={openVisits} modified={modified} onBack={onBack}/>;
  const findings = [...order?.findings ?? []];
  if (replies.affected.some((id) => source?.id === "quote:" + id)) {
    findings.unshift({
      detail: "A reply may change this price. Check the latest written offer.",
      question: "Can you confirm the latest itemized total and all price conditions?",
    });
  }
  const backPath = link("/financing") + (entry && source?.kind === "cash" ? "&offer=" + encodeURIComponent(entry.offer.id) : "");
  // Disclosure checks are explicit submissions. A resuming tab, reconnect
  // or purchase recheck must never submit these figures a second time.
  useEffect(() => () => active.current?.abort(), [changed]);

  function edit(next: ContractFields) {
    active.current?.abort();
    submit(null);
    warn("");
    setFields(next);
  }
  function switchTo(id: string) {
    const next = sources.find((s) => s.id === id);
    if (!next) return;
    if (modified && !window.confirm("Clear these figures and start again?")) return;
    edit(next.fields);
    record(undefined);
    markModified(false);
    select(next);
  }
  function detach() {
    // The disclosure can be long. Keep the buyer's work but require a new
    // price and drop any terms that came from a saved loan.
    const reset = original?.kind === "option" ? {
      down: "", trade: false, trade_value: "", trade_payoff: "",
      compare: false, expected_apr: "", expected_months: "", expected_payment: "", expected_final_payment: "",
    } : {};
    edit({ ...fields, ...reset, price: "" });
    record(undefined);
    select(sources.find((s) => s.kind === "custom"));
  }
  async function run() {
    if (changed || active.current) return;
    const current = new AbortController();
    active.current = current;
    warn("");
    try {
      const input = contractInput(fields);
      setPending(true);
      const raw = await checkContract(input, current.signal);
      if (!current.signal.aborted) submit({ input, result: readContract(raw, input) });
    } catch (err) {
      if (!current.signal.aborted) warn(err instanceof Error ? err.message : "Check your figures and try again.");
    } finally {
      active.current = null;
      setPending(false);
    }
  }
  const results = !!data;
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [results]);

  return <div className="contract-page">
    <div className="page-heading">
      <div>
        {onBack ? <button className="crumb screen-only" onClick={onBack}><ArrowLeft/>Back to visit</button>
          : <Link className="crumb screen-only" to={backPath}><ArrowLeft/>Financing{sample && " · Sample"}</Link>}
        <h1 ref={heading} tabIndex={-1}>Loan contract check</h1>
      </div>
      <div className="button-line screen-only">
        {data ? <>
          <button className="btn ghost" onClick={() => edit(fields)}><FilePenLine/>Edit figures</button>
          <button className="btn primary" onClick={() => window.print()}><Printer/>Print private copy</button>
        </> : <button className="btn ghost" onClick={() => switchTo("custom")}><RotateCcw/>Start blank</button>}
      </div>
    </div>
    {!data && !changed && (detached || <OrderWarnings findings={findings} quoted={quoted} overBudget={order?.overBudget}/>)}
    {changed || !source ? <section className="card pause">
      <Alert>The starting point changed or is no longer available. Recheck the price and terms before comparing this contract.</Alert>
      {modified && <button className="btn primary" onClick={detach}>
        {original?.kind === "option" ? "Keep disclosure without loan terms" : "Keep figures without the quote"}
      </button>}
      {source && <button className="btn ghost" onClick={() => switchTo(source.id)}>Start from the current offer</button>}
    </section> : submitted && data ?
      <ContractReport input={submitted.input} check={data} asOf={report.as_of} description={source.description}
        findings={findings} orderChange={order?.change} overBudget={order?.overBudget} quoted={quoted}
        detached={detached} otherVisit={openVisits.length > 0}
        funding={funding} delivery={session?.basis === source.basis ? session?.inputs.delivery : undefined}
        practice={source.kind === "practice" || (sample && source.kind !== "custom")} /> :
      <DisclosureForm fields={fields} update={(patch) => { markModified(true); edit({ ...fields, ...patch }); }}
        option={source.kind === "option"} fixed={fixed}
        pending={pending} error={problem} run={() => void run()}>
        <label className="field">Starting point
          <select value={source.id} onChange={(event) => switchTo(event.target.value)}>
            {sources.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label className="field">Is financing final in writing?
          <select value={funding} onChange={(event) => {
            const value = event.target.value;
            if (value !== "unknown" && value !== "pending" && value !== "final") return;
            markModified(true);
            record({ status: value, visit: session });
          }}>
            <option value="unknown">I haven’t confirmed</option>
            <option value="pending">Pending or conditional</option>
            <option value="final">Final approval in writing</option>
          </select>
        </label>
        {funding === "pending" && <p className="example-note">{beforeDelivery}</p>}
        {source.kind === "practice" && <p className="example-note">Practice figures · Try the filled example or start blank.</p>}
        {source.kind === "option" && <p className="example-note">{source.description}. This uses the saved price and original term. Extra payments are voluntary and excluded.</p>}
        {(source.kind === "cash" || source.kind === "finance") && <div className="example-note">
          <strong>{source.description}</strong>
          <p>{source.kind === "cash" ? "Confirm the cash price also applies with financing." : "Confirm the exact financing conditions."}
            {" "}This starts from the reviewed quote.</p>
          {entry && !onBack && !modified && <Link className="text-btn" to={visitPath(plan.id, entry.offer.id)}>
            {session ? "Return to order check" : source.kind === "finance" ? "Check financing-only order" : "Check buyer’s order"}
          </Link>}
        </div>}
      </DisclosureForm>}
  </div>;
}
