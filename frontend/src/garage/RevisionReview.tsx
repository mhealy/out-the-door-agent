import { useState } from "react";
import { ArrowRight, History } from "lucide-react";

import type { Listing } from "./model";
import { changes, revisionMovement, sameVehicle, versions, type Revision } from "./revisions";
import { RevisionWording } from "./RevisionWording";
import { dateText, money } from "./ui";
import "./revisions.css";

function describe(item: Revision) {
  return [item.dealer, item.vehicle, item.reference].filter(Boolean).join(" · ") || "Vehicle details unavailable";
}

function signed(value: number) {
  return (value ? value > 0 ? "+" : "−" : "") + money(Math.abs(value) / 100, true);
}

function VersionChanges({ earlier, later }: { earlier: Revision; later: Revision }) {
  if (!sameVehicle(earlier, later)) return <div className="inset">
    <strong>Different vehicle or missing details</strong>
    <p className="hint">Compare the originals below. Check that the dealer, vehicle and ID match.</p>
    <p className="hint">Earlier · {describe(earlier)}</p>
    <p className="hint">Later · {describe(later)}</p>
  </div>;

  const a = earlier.quote;
  const b = later.quote;
  const rows = changes(a, b);
  const movement = revisionMovement(a, b);
  const textChanged = a.source !== b.source;
  return <>
    {movement && Math.sign(movement.selling) * Math.sign(movement.other) < 0 && <div className="revision-net">
      <strong>{movement.total === 0 ? "Written total unchanged" : "What changed the total"}</strong>
      <dl>{[["Selling price", movement.selling], ["Other costs", movement.other], ["Net change", movement.total]]
        .map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{signed(Number(value))}</dd></div>)}</dl>
    </div>}
    {rows.length ? <ul>{rows.map(({ label, from, to, cents }, i) => <li key={i}>
      <span><strong>{label}</strong>
        <span>{from} <span aria-hidden>→</span><span className="sr-only">to</span> {to}</span>
      </span>
      {cents != null && <strong>{money(Math.abs(cents) / 100, true)} {cents > 0 ? "higher" : "lower"}</strong>}
    </li>)}</ul> : <p>{textChanged ? "Only the dealer text changed. Check the wording below." :
      "No changes to the entered prices, terms or dealer text."}</p>}
    {textChanged && <RevisionWording earlier={a.source} later={b.source}/>}
    <p className="hint">
      {!a.reviewed || !b.reviewed ? "At least one worksheet was unreviewed. " : ""}
      {!earlier.reference && "No vehicle ID recorded. Confirm it’s the same car. "}
      Comparing saved worksheets. Only the current offer is checked for eligibility.
    </p>
  </>;
}

export function RevisionReview({ entry }: { entry: Listing }) {
  const all = versions(entry);
  const last = all.length - 1;
  const [[before, after], choose] = useState([last - 1, last]);
  if (last < 1) return null;
  const latest = before === last - 1 && after === last && !!entry.offer.quote;
  function caption(index: number) {
    const item = all[index];
    const name = index === last && entry.offer.quote ? "Current" : "#" + (index + 1);
    return `${name} · ${dateText(item.at)} · ${money(item.quote.claimed_otd)}`;
  }
  return <section className="stack revision-diff" aria-label="Quote changes">
    <div className="split">
      <h3><History size={18}/>{latest ? "Since the previous quote" : "Compare revisions"}</h3>
      {!latest && entry.offer.quote && <button className="text-btn" type="button"
        onClick={() => choose([last - 1, last])}>Back to latest</button>}
    </div>
    {last > 1 && <div className="version-pickers">
      <label className="field">Earlier quote
        <select value={before} onChange={(event) => {
          const index = Number(event.target.value);
          choose([index, Math.max(index + 1, after)]);
        }}>
          {all.slice(0, -1).map((_, i) => <option key={i} value={i}>{caption(i)}</option>)}
        </select>
      </label>
      <ArrowRight size={16} aria-hidden/>
      <label className="field">Later quote
        <select value={after} onChange={(event) => {
          const index = Number(event.target.value);
          choose([Math.min(index - 1, before), index]);
        }}>
          {all.slice(1).map((_, i) => <option key={i + 1} value={i + 1}>{caption(i + 1)}</option>)}
        </select>
      </label>
    </div>}
    <VersionChanges key={before + "/" + after} earlier={all[before]} later={all[after]} />
  </section>;
}
