import { useState } from "react";
import { ArrowRight, ChevronDown, X } from "lucide-react";
import { Modal } from "../garage/ui";
import { choiceLabel } from "./filters";
import type { Choice, Catalog } from "./api";

type Family = Catalog["items"][number];
type Variant = Family["options"][number];

function token(value: string) {
  return value.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

function inventory(group: { matches: number; checks: number }) {
  return group.matches + (group.matches === 1 ? " match" : " matches") +
    " · " + group.checks + (group.checks === 1 ? " needs proof" : " need proof");
}

export default function ModelBrowser({ catalog, partial, years, close, review }: {
  years?: Choice;
  catalog: Catalog; partial: boolean; close: () => void; review: (choices: Choice[]) => void;
}) {
  const [term, setTerm] = useState("");
  const [picks, select] = useState<Choice[]>([]);
  const items = catalog.items.filter((m) => token(m.make + " " + m.model).includes(token(term)));
  const n = picks.length;
  function remove(index: number) {
    select(picks.filter((_, i) => i !== index));
  }
  function checkbox(family: Family, car?: Variant) {
    const { make, model } = family;
    const min_year = car?.year ?? years?.min_year ?? null;
    const max_year = car?.year ?? years?.max_year ?? null;
    const trim = car?.trim ?? null;
    const index = picks.findIndex((c) => c.make === make && c.model === model && c.trim === trim && c.min_year === min_year);
    const selected = index >= 0;
    const overlaps = picks.some((c) => c.make === make && c.model === model && (!car || !c.trim));
    return <label className="find-model-choice">
      <input type="checkbox" checked={selected} disabled={!selected && (n >= 3 || overlaps)}
        onChange={() => selected ? remove(index) : select([...picks, { make, model, trim, min_year, max_year }])}/>
      <span><span className="sr-only">{make} {model} </span>{car ? car.year + " " + car.trim :
        years ? choiceLabel(years) + " · Any trim" : "Any year and trim"}</span>
      {car && <span className="hint">{inventory(car)}</span>}
    </label>;
  }
  return <Modal title="Browse models" eyebrow="From these results" onClose={close}>
    <div className="modal-body stack">
      <p>Pick up to three alternatives. Choose a whole model or the specific years and trims that interest you.</p>
      <label className="field">Filter these models
        <input type="search" value={term} maxLength={120} onChange={(e) => setTerm(e.target.value)}
          placeholder="Make or model"/>
      </label>
      <p role="status" className="hint">Showing {items.length} of {catalog.models} models from the ads checked.
        {" "}Counts include only matches and leads that need proof.
        {partial && " Only part of the inventory was available."}
        {catalog.models > catalog.items.length && " Browse the first 100 or narrow your search to find more."}
        {catalog.unnamed > 0 && " Missing make or model on " + catalog.unnamed + (catalog.unnamed === 1 ? " ad." : " ads.")}
      </p>
      {items.map((m) => <section key={JSON.stringify([m.make, m.model])} className="find-model">
        <div className="split">
          <h3>{m.make} {m.model}</h3>
          <span className="hint">{inventory(m)}</span>
        </div>
        {checkbox(m)}
        {m.variants > 0 && <details className="disclosure">
          <summary>Years and trims · {m.variants}<ChevronDown size={16} aria-hidden/></summary>
          <p className="hint">Only ads that list both details.{m.variants > m.options.length && " Showing the first 12 combinations."}</p>
          {m.options.map((v) => <div key={v.year + v.trim}>{checkbox(m, v)}</div>)}
        </details>}
      </section>)}
      {!items.length && <button className="text-btn" onClick={() => setTerm("")}>Clear model filter</button>}
      <p className="hint">You’ll review the filters before searching again. Ads missing details may appear under Needs proof.</p>
    </div>
    <footer className="modal-actions find-model-actions">
      {!!n && <div className="find-selected">
        {picks.map((p, i) => <button key={i} type="button" onClick={() => remove(i)}>
          <span className="sr-only">Remove </span>{choiceLabel(p)}<X size={14} aria-hidden/>
        </button>)}
      </div>}
      <button className="btn ghost push-left" onClick={close}>Cancel</button>
      <button className="btn primary" disabled={!n} onClick={() => review(picks)}>
        {n ? "Review " + n + (n > 1 ? " choices" : " choice") : "Review filters"}<ArrowRight aria-hidden/>
      </button>
    </footer>
  </Modal>;
}
