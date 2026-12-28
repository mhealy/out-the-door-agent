import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight, Bookmark, BookMarked, CarFront, ChevronDown, ChevronRight, CircleHelp, ClipboardList, ListFilter, MapPin,
  RefreshCw, Search as Magnifier, ShieldCheck, SlidersHorizontal, TextCursorInput,
} from "lucide-react";

import { Alert, Pending } from "../garage/ui";
import { sourceOptions, runSearch, type Adjustment, type Candidate, type Filters, type Report, type Search, type Sources } from "./api";
import { applyAdjustment, undoLabel } from "./tradeoffs";
import { budgetLabel, choicesLabel, initialSearch, referenceLabel, sourceName } from "./filters";
import FilterDialog, { PriceBasis, type Edit } from "./FilterDialog";
import { Results, statusText } from "./Results";
import ReviewCar from "./ReviewCar";
import type { GarageAccess } from "./PurchaseFields";
import PersonalAd from "./PersonalAd";
import { SearchLibrary, SourcePicker } from "./SearchOptions";
import "./search.css";

type Props = GarageAccess & { manual: () => void };
type Undo = { search: Search; label: string };
type Panel = { type: "edit"; initial: Edit } | { type: "review"; row: Candidate } | { type: "save" | "saved" | "sources" };

function Manual({ manual }: Pick<Props, "manual">) {
  return <button className="btn ghost" onClick={manual}><ClipboardList aria-hidden/>Check an ad</button>;
}

function Criteria({ search, edit, save, changeBasis, pending, hasResults }: {
  search: Search; edit: (describe?: boolean) => void; save: () => void;
  changeBasis: (basis: Filters["price_basis"]) => void; pending: boolean; hasResults: boolean;
}) {
  const f = search.filters;
  const extras = [
    f.body && f.choices.length && f.body, referenceLabel(f),
    f.max_mileage !== null && f.max_mileage.toLocaleString("en-US") + " mi max on odometer",
    ...f.required.map((x) => x + " required"), ...f.preferred.map((x) => x + " preferred"),
    ...f.avoided.map((x) => "No " + x), f.exterior && f.exterior + " exterior", f.avoid_interior && "No " + f.avoid_interior + " interior",
  ].filter((value): value is string => !!value);
  return <aside className="find-criteria card" aria-label="Your search">
    <div className="split find-criteria-head">
      <h2>Your search</h2>
      {f.zip_code && <button disabled={pending} className="text-btn" title="Save search" onClick={save}><Bookmark aria-hidden/><span>Save search</span></button>}
    </div>
    <div className="find-parameters">
      <div className="find-summary">
        <div className="find-name"><CarFront size={20} aria-hidden/><strong>{choicesLabel(f)}</strong></div>
        <div className="find-location"><MapPin size={17} aria-hidden/>
          {f.zip_code ? (f.under_radius ? "Under " : "Within ") + f.radius + " mi of " + f.zip_code : "Choose a US ZIP code"}
        </div>
      </div>
      {extras.length > 0 && <div className="find-extras">{extras.map((x) => <span key={x}>{x}</span>)}</div>}
      <div className="find-budget">
        <strong>{budgetLabel(f)}</strong>
        {f.price_limit && <PriceBasis value={f.price_basis} choose={changeBasis} disabled={pending}/>}
        {f.price_limit && <p className="hint">{f.price_basis === "ad" ?
          "Ad prices can leave out taxes and fees." : "Only a written total can confirm this limit."}</p>}
      </div>
    </div>
    <div className="find-criteria-actions">
      <button className={"btn " + (hasResults ? "ghost" : "primary")} disabled={pending} onClick={() => edit()}>
        <SlidersHorizontal aria-hidden/>Edit filters
      </button>
      <button className="text-btn" disabled={pending} onClick={() => edit(true)}>
        <TextCursorInput aria-hidden/>Describe a car
      </button>
    </div>
  </aside>;
}

function Market({ sources, ...props }: Props & { sources: Sources }) {
  const [query, setQuery] = useState(() => initialSearch(sources.dealer ? "dealer" : sources.autodev ? "autodev" : "sample"));
  const [response, setResponse] = useState<Report>();
  const [before, setBefore] = useState<Undo>();
  const [panel, show] = useState<Panel | null>(null);
  const [pending, wait] = useState(query.source === "sample");
  const [failure, warn] = useState("");
  const [notice, notify] = useState("");
  const active = useRef<AbortController | null>(null);
  const sample = query.source === "sample";
  const external = query.source === "autodev";
  const close = () => show(null);
  const edit = (describe = false, search = query) => show({ type: "edit", initial: { search, describe } });
  async function run(search: Search, previous?: Undo, approved = false) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    close();
    warn("");
    notify("");
    wait(true);
    setResponse(undefined);
    setQuery(search);
    setBefore(previous);
    try {
      const data = await runSearch(search, controller.signal, approved);
      if (controller.signal.aborted) return;
      if (data.status === "ok" || data.status === "partial") setResponse(data);
      else warn(statusText[data.status]);
    } catch (reason) {
      if (!controller.signal.aborted) {
        warn(reason instanceof Error && reason.name !== "ZodError" ? reason.message : "Review your search fields and try again.");
      }
    } finally {
      if (!controller.signal.aborted) wait(false);
    }
  }
  useEffect(() => {
    // Only the fictional exercise may open with results. A new source or
    // saved search always stops at the editable form, even on reconnect.
    if (query.source === "sample") void run(query);
    return () => active.current?.abort();
  }, []);
  function adjust(patch: Partial<Filters>, label?: string) {
    const next = { ...query, filters: { ...query.filters, ...patch } };
    if (external) edit(false, next);
    else void run(next, label ? { search: query, label } : undefined);
  }
  function changeBasis(basis: Filters["price_basis"]) {
    if (basis === query.filters.price_basis) return;
    if (!response?.alternate) {
      adjust({ price_basis: basis });
      return;
    }
    const change = (s: Search) => ({ ...s, filters: { ...s.filters, price_basis: basis } });
    setQuery(change(query));
    setResponse({ ...response, alternate: response.results, results: response.alternate });
    if (before) setBefore({ ...before, search: change(before.search) });
    notify("Same ads · no new lookup. " + (basis === "otd" ?
      "Only a written total can confirm this limit." : "The limit now applies to advertised prices before taxes and fees."));
  }
  function change(option: Adjustment) {
    const filters = applyAdjustment(query.filters, option);
    if (filters) adjust(filters, undoLabel[option.kind]);
  }
  function refresh() {
    if (external) edit();
    else void run(query);
  }
  function manual() {
    close();
    props.manual();
  }
  return <>
    <div className="find-top split">
      <h1>Find cars</h1>
      <div className="button-line">
        <button className="btn ghost find-saved" title="Saved searches" onClick={() => show({ type: "saved" })}><BookMarked aria-hidden/><span>Saved searches</span></button>
        <Manual manual={manual}/>
      </div>
    </div>
    <div className="find-market">
      <button className="find-source" disabled={pending} onClick={() => show({ type: "sources" })} aria-label={sourceName[query.source] + ", choose inventory"}>
        <span aria-hidden/>{sourceName[query.source]} <ChevronDown size={16} aria-hidden/>
      </button>
      <p>{sample ? <>Fictional listings<span> and example replies near Houston.</span></> :
        external ? "US retail listings · viewing only" : sources.dealer_save ? "Partner listings · confirm availability before traveling" : "Partner listings · viewing only"}</p>
      {!sample && response && <button className="text-btn" onClick={refresh}><RefreshCw/>Refresh results</button>}
    </div>
    {notice && <p className="find-notice" role="status">{notice}</p>}
    <div className="find-layout">
      <div className="find-rail">
        <Criteria search={query} edit={edit} save={() => show({ type: "save" })} pending={pending}
          hasResults={!!response} changeBasis={changeBasis}/>
        <div className="find-about">
          <ShieldCheck aria-hidden size={19}/><div>
            <strong>Your limits stay private</strong>
            <p>OutTheDoor checks the filters. No budget goes to a dealer or an inventory provider. You decide what to send.</p>
          </div>
        </div>
        {sample && <button className="find-guide" onClick={() => show({ type: "sources" })}>
          <CircleHelp size={18} aria-hidden/>How to use real listings<ChevronRight size={16} aria-hidden/>
        </button>}
      </div>
      {pending ? <Pending>Checking listings…</Pending> : failure ?
        <div className="find-intro card">
          <Alert>{failure}</Alert>
          <p className="hint">Keep your filters and retry, or check a listing you already have.</p>
          <div className="button-line">
            <button className="btn primary" onClick={refresh}><RefreshCw aria-hidden/>{external ? "Review before retry" : "Retry search"}</button>
            <button className="btn ghost" onClick={() => show({ type: "sources" })}>Change source</button>
          </div>
        </div> : response ? <Results report={response} filters={query.filters} plan={props.selected}
          refresh={refresh}
          edit={(filters = query.filters) => edit(false, { ...query, filters })}
          change={change} undo={before ? { label: before.label, apply: () => void run(before.search) } : undefined}
          review={(row) => show({ type: "review", row })}/> :
          <section className="find-intro card">
            <Magnifier size={32} aria-hidden/>
            <h2>What would make a car worth a visit?</h2>
            <p>Start with a budget or a must-have. Leave the model open to browse the options in your results.</p>
            <div className="button-line">
              <button className="btn primary" onClick={() => edit()}><ListFilter aria-hidden/>Choose filters</button>
              <button className="text-btn" onClick={() => show({ type: "sources" })}>Change source<ArrowRight/></button>
            </div>
          </section>}
    </div>
    {panel?.type === "edit" && <FilterDialog initial={panel.initial} close={close}
      run={(s, approved) => void run(s, undefined, approved)}/>}
    {panel?.type === "sources" && <SourcePicker sources={sources} close={close} manual={manual} choose={(source) =>
      edit(false, query.source === source ? query : initialSearch(source))}/>}
    {(panel?.type === "saved" || panel?.type === "save") &&
      <SearchLibrary current={panel.type === "save" ? query : undefined} close={close} open={(search) => edit(false, search)}
        onSave={(name) => { close(); notify("Saved “" + name + "” in this browser."); }}/>}
    {panel?.type === "review" && <ReviewCar {...props} search={query} row={panel.row} close={close} refresh={refresh}/>}
  </>;
}

export default function FindCars(props: Props) {
  const options = useQuery(sourceOptions);
  const [personal, open] = useState(false);
  const manual = () => open(true);
  return <>
    {options.data ? <Market {...props} manual={manual} sources={options.data}/> : <div className="find-intro card">
      <h1>Find cars</h1>
      {options.error ? <Alert>Couldn’t load inventory sources. Your garage is unchanged.</Alert> :
        <Pending>Checking available sources…</Pending>}
      <div className="button-line">
        {options.error && <button className="btn primary" onClick={() => void options.refetch()}>Retry</button>}
        <Manual manual={manual}/>
      </div>
    </div>}
    {personal && <PersonalAd {...props} paste={props.manual} close={() => open(false)}/>}
  </>;
}
