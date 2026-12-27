import type { Quote } from "./model";
import { changes } from "./revisions";
import { RevisionWording } from "./RevisionWording";
import { money } from "./ui";
import "./revisions.css";

export function ChangedFields({ before, after }: { before: Quote; after: Quote }) {
  const rows = changes(before, after);
  const textChanged = before.source !== after.source;
  return rows.length ? <ul>{rows.map(({ label, from, to, cents }, i) => <li key={i}>
    <span><strong>{label}</strong>
      <span>{from} <span aria-hidden>→</span><span className="sr-only">to</span> {to}</span>
    </span>
    {cents != null && <strong>{money(Math.abs(cents) / 100, true)} {cents > 0 ? "higher" : "lower"}</strong>}
  </li>)}</ul> : <p>{textChanged ? "Only the dealer text changed. Check the wording below." :
      "No changes to the entered prices, terms or dealer text."}</p>;
}

export function RevisionPreview({ before, after, incoming }: { before: Quote; after: Quote; incoming?: boolean }) {
  return <section className="stack revision-diff" aria-label="Changes before saving">
    <h3>{incoming ? "Saved → incoming" : "What would change"}</h3>
    <ChangedFields before={before} after={after}/>
    {before.source !== after.source && <RevisionWording incoming={incoming} earlier={before.source} later={after.source}/>}
    {!incoming && <p className="hint">Your earlier quote stays in history. Only this new worksheet can enter comparisons after review.</p>}
  </section>;
}
