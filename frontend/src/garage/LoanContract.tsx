import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, FilePenLine, Printer, RotateCcw } from "lucide-react";

import { checkContract } from "./api";
import { contractInput, emptyContract, exampleContract, readContract, type ContractFields, type ContractInput } from "./contract";
import { ContractReport } from "./ContractReport";
import { DisclosureForm } from "./DisclosureForm";
import { Alert, dateText, money } from "./ui";
import { eligibleTotal, sortedEntries, useGarage } from "./workspace";
import "./contract.css";

type Source = {
  id: string; label: string; kind: "custom" | "practice" | "cash" | "finance" | "option";
  description: string; fields: ContractFields;
};

function useSources(visitId?: string) {
  const { entries, plan, sample } = useGarage();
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
      id: "quote:" + entry.offer.id, label, kind: cash ? "cash" : "finance",
      description: [entry.dealer, entry.vehicle, entry.offer.reference, cash ? "Cash quote" : "Dealer financing required"]
        .filter(Boolean).join(" · "),
      fields: { ...emptyContract, price },
    });
  }
  if (!visitId) for (const { id, name, saved, loan } of plan.scenarios) {
    sources.push({
      id: "option:" + id,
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

export default function LoanContract({ visitId, onBack }: { visitId?: string; onBack?: () => void }) {
  const { sample, link, report } = useGarage();
  const sources = useSources(visitId);
  const [selected, select] = useState(visitId ? "quote:" + visitId : sample ? "practice" : "custom");
  const source = sources.find((s) => s.id === selected);
  const [fields, setFields] = useState(() => source?.fields ?? emptyContract);
  const [submitted, submit] = useState<ContractInput | null>(null);
  const [modified, markModified] = useState(false);
  const [problem, warn] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const fixed = !!source && ["option", "cash", "finance"].includes(source.kind);
  const changed = !source || (fixed && source.fields.price !== fields.price);
  const check = useQuery({
    queryKey: ["contract", submitted], enabled: !!submitted && !changed,
    queryFn: async ({ signal }) => readContract(await checkContract(submitted!, signal), submitted!),
    gcTime: 0, staleTime: Infinity, retry: false,
  });
  const data = submitted && !changed && !check.error ? check.data : undefined;

  function edit(next: ContractFields) {
    submit(null);
    warn("");
    setFields(next);
  }
  function switchTo(id: string) {
    const next = sources.find((s) => s.id === id);
    if (!next) return;
    if (source && modified && !window.confirm("Clear these figures and start again?")) return;
    edit(next.fields);
    markModified(false);
    select(id);
  }
  function run() {
    try {
      if (changed || check.isFetching) return;
      if (check.error) void check.refetch();
      else submit(contractInput(fields));
    } catch (err) {
      warn(err instanceof Error ? err.message : "Check your figures and try again.");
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
          : <Link className="crumb screen-only" to={link("/financing")}><ArrowLeft/>Financing{sample && " · Sample"}</Link>}
        <h1 ref={heading} tabIndex={-1}>Loan contract check</h1>
      </div>
      <div className="button-line screen-only">
        {data ? <>
          <button className="btn ghost" onClick={() => edit(fields)}><FilePenLine/>Edit figures</button>
          <button className="btn primary" onClick={() => window.print()}><Printer/>Print private copy</button>
        </> : <button className="btn ghost" onClick={() => switchTo("custom")}><RotateCcw/>Start blank</button>}
      </div>
    </div>
    {changed || !source ? <section className="card pause">
      <Alert>The original price is no longer available. Choose a current, reviewed offer or start with your own figures.</Alert>
      <button className="btn primary" onClick={() => switchTo("custom")}>Enter figures</button>
    </section> : submitted && data ?
      <ContractReport input={submitted} check={data} asOf={report.as_of} description={source.description}
        practice={source.kind === "practice" || (sample && source.kind !== "custom")} /> :
      <DisclosureForm fields={fields} update={(patch) => { markModified(true); edit({ ...fields, ...patch }); }}
        option={source.kind === "option"} fixed={fixed}
        pending={check.isFetching} error={problem || check.error?.message} run={run}>
        <label className="field">Starting point
          <select value={selected} onChange={(event) => switchTo(event.target.value)}>
            {sources.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        {source.kind === "practice" && <p className="example-note">Practice figures · Try the filled example or start blank.</p>}
        {source.kind === "option" && <p className="example-note">{source.description}. This uses the saved price and original term. Extra payments are voluntary and excluded.</p>}
        {(source.kind === "cash" || source.kind === "finance") && <div className="example-note">
          <strong>{source.description}</strong>
          <p>{source.kind === "cash" ? "Confirm the cash price also applies with financing." : "Confirm the exact financing conditions."}
            {" "}This starts from the reviewed quote{visitId && ", before any changes you noted on the visit sheet"}.</p>
        </div>}
      </DisclosureForm>}
  </div>;
}
