import { useState } from "react";
import { ArrowRight, ChevronDown } from "lucide-react";
import { Modal } from "../garage/ui";
import type { Coverage, Filters } from "./api";
import { featurePriority, setPriority, type Priority } from "./filters";

type Item = Coverage[number];
const priorities = { none: "Any", required: "Required", preferred: "Preferred", avoided: "Avoid" };
const comparable = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

function relevant(name: string, text: string) {
  const aliases: Record<string, string> = { AWD: "all wheel drive", "4WD": "4x4 four wheel drive", "Third row": "3rd row" };
  return comparable(name).includes(text) || comparable(aliases[name] ?? "").includes(text);
}

export default function EquipmentBrowser({ items, total, filters, partial, close, review }: {
  items: Coverage; total: number; filters: Filters; partial: boolean; close: () => void; review: (value: Filters) => void;
}) {
  const [draft, set] = useState(filters);
  const [term, type] = useState("");
  const active = (x: Item) => featurePriority(filters, x.name) !== "none";
  const changed = items.filter((x) => featurePriority(draft, x.name) !== featurePriority(filters, x.name));
  const query = comparable(term);
  const hits = items.filter((x) => relevant(x.name, query));
  // Keep the original order stable as the buyer edits priorities.
  const shown = hits.filter((x) => query || active(x) || x.unknown < total)
    .sort((a, b) => Number(active(b)) - Number(active(a)) || b.listed - a.listed || a.name.localeCompare(b.name));
  const unknown = hits.filter((x) => !query && !active(x) && x.unknown === total);
  function option(item: Item) {
    const { name, listed, absent, unknown } = item;
    const selected = featurePriority(draft, name);
    return <article className="equipment-item" key={name} aria-label={name}>
      <div>
        <h3>{name}</h3>
        <select aria-label={name + " priority"} value={selected}
          onChange={(e) => set(setPriority(draft, name, e.target.value as Priority))}>
          {(Object.keys(priorities) as Priority[]).map((priority) =>
            <option key={priority} value={priority}
              disabled={priority !== "none" && priority !== selected && draft[priority].length >= 10}>
              {priorities[priority]}
            </option>)}
        </select>
      </div>
      <div className="equipment-meter" aria-hidden>
        <span style={{ flex: listed }}/><span style={{ flex: unknown }}/><span style={{ flex: absent }}/>
      </div>
      <p>{listed} listed · {unknown} unknown · {absent} absent</p>
    </article>;
  }
  return <Modal title="Check equipment" eyebrow={total + (total === 1 ? " current lead" : " current leads")} onClose={close}>
    <div className="modal-body stack">
      {partial && <div className="find-caution"><strong>Partial results</strong>Only the ads we could check are counted.</div>}
      <p>Counts include matches and leads that need proof. If the ad says nothing about a feature, it stays unknown.</p>
      <label className="field">Filter equipment
        <input type="search" placeholder="Try AWD or heated seats" maxLength={60} value={term} onChange={(e) => type(e.target.value)}/>
      </label>
      <p className="hint">Set a priority to review it in your filters. Counts stay tied to your current results until you search again.</p>
      <div className="equipment-options">{shown.map(option)}</div>
      {unknown.length > 0 && <details className="disclosure equipment-more">
        <summary>No details reported · {unknown.length}<ChevronDown aria-hidden size={16}/></summary>
        <div className="equipment-options">{unknown.map(option)}</div>
      </details>}
      {!hits.length && <div className="find-note"><p>No equipment filter by that name. Ask the seller about the exact option.</p>
        <button className="text-btn" onClick={() => type("")}>See available filters</button></div>}
      <p className="hint">Required features need proof. Preferences help order the list. Choose Avoid to rule out cars that list the feature. Each group holds up to ten.</p>
    </div>
    <footer className="modal-actions">
      <button className="btn ghost push-left" onClick={close}>{changed.length ? "Cancel" : "Back to results"}</button>
      {changed.length > 0 && <button className="btn primary" onClick={() => review(draft)}>
        Review {changed.length} {changed.length === 1 ? "change" : "changes"}<ArrowRight aria-hidden/>
      </button>}
    </footer>
  </Modal>;
}
