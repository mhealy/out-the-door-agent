import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { useNavigate } from "react-router";
import { ChevronDown, Columns3, ListFilter, Search } from "lucide-react";

import { offerFilters, type Filter, findOffers } from "./offerSearch";
import { type Entry, useGarage } from "./workspace";

type Props = { filtering: boolean; focus: RefObject<boolean>; results: (entries: Entry[]) => ReactNode };

export default function OfferFilters({ filtering, focus, results }: Props) {
  const { entries, plan, report, view, changeView, link } = useGarage();
  const { visible, counts, refinements } = findOffers(entries, report.as_of, view, plan);
  const { filter, text } = view;
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (focus.current) input.current?.focus();
    focus.current = false;
  }, [focus]);

  function compareBoth() {
    const pair = visible.map((entry) => entry.offer.id);
    changeView({ pair, hide: entries.map((entry) => entry.offer.id).filter((id) => !pair.includes(id)) });
    void navigate(link("/compare"));
  }

  function clear() {
    changeView({ text: "", filter: "all", expanded: true });
    input.current?.focus();
  }

  return <><div className="offer-search screen-only">
    <div className="lookup-line">
      <label>
        <Search size={17}/>
        <input type="search" value={text} maxLength={160} ref={input} autoComplete="off" spellCheck={false}
          aria-label="Find an offer" placeholder="Dealer, car, VIN or stock #" onChange={(e) => changeView({ text: e.target.value })}/>
      </label>
      <label>
        <ListFilter size={16}/>
        <select aria-label="Filter offers" value={filter} onChange={(event) => changeView({ filter: event.target.value as Filter })}>
          {(Object.keys(offerFilters) as Filter[]).map((key) =>
            (key !== "budget" || plan.budget || filter === key) &&
            <option key={key} value={key}>{offerFilters[key]} ({counts[key]})</option>)}
        </select>
        <ChevronDown size={15}/>
      </label>
    </div>
    {refinements.length > 0 && <div className="lookup-refine">
      <span>Narrow results</span>
      {refinements.map(scope => <button className="text-btn" key={scope} type="button" onClick={() => {
        changeView({ text: scope + " " + text.trim() });
        input.current?.focus();
      }}>{scope === "stock" ? "Stock only" : "VIN only"}</button>)}
    </div>}
    <div className="lookup-summary">
      <p role="status">{filtering && <>{visible.length} shown · Rankings use all {entries.length} {entries.length === 1 ? "offer" : "offers"}.</>}</p>
      {filtering && visible.length === 2 && <button className="text-btn" onClick={compareBoth}><Columns3/>Compare these two</button>}
      {filtering && <button className="text-btn" onClick={clear}>Clear filters</button>}
    </div>
  </div>{filtering && results(visible)}</>;
}
