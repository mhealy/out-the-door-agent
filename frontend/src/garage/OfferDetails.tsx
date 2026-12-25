import { useState } from "react";
import { Link } from "react-router";
import { Calculator, ChevronDown, ChevronLeft, ClipboardCheck, ExternalLink, FileText, History, MessageSquareText, Pencil, Trash2 } from "lucide-react";
import { useAction, type Commit } from "./actions";
import { exampleId } from "./model";
import { QuoteFigures, ReviewIssues, WrittenSource } from "./QuoteReview";
import { changes, sameVehicle } from "./revisions";
import { Alert, CopyButton, dateText, Modal, money, Status } from "./ui";
import { dealerMessage, type Entry, type Panel } from "./workspace";
import { visitPath } from "./visit";

type Props = {
  panel: Extract<Panel, { entry: Entry }>;
  show: (panel: Panel | null) => void;
  commit: Commit;
  stale: boolean;
};

function RecentChanges({ entry }: { entry: Entry }) {
  const previous = entry.history[0];
  if (!previous || !entry.offer.quote || !sameVehicle(entry, previous)) return null;
  const rows = changes(previous.quote, entry.offer.quote);
  if (!rows.length) return null;
  return <section className="stack revision-diff">
    <h3>Since the previous quote</h3>
    <ul>{rows.map(({ label, from, to, cents }, i) => <li key={i}>
      <span><strong>{label}</strong>
        <span>{from} <span aria-hidden>→</span><span className="sr-only">to</span> {to}</span>
      </span>
      {cents != null && <strong>{money(Math.abs(cents) / 100, true)} {cents > 0 ? "higher" : "lower"}</strong>}
    </li>)}</ul>
  </section>;
}

function Draft({ panel, show, stale }: Omit<Props, "commit">) {
  const { entry, original } = panel;
  const sample = original.id === exampleId;
  const goal = entry.check.issues.length ? "clarify" : Number(entry.check.subtotals.addon) ? "negotiate" : "confirm";
  const [purpose, setPurpose] = useState<Parameters<typeof dealerMessage>[1]>(goal);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draft = drafts[purpose] ?? dealerMessage(entry, purpose);
  const initial = !entry.offer.quote;
  function exit(back: boolean) {
    if (Object.keys(drafts).length && !window.confirm("Close this draft? Edits won’t be saved.")) return;
    show(back ? { ...panel, kind: "details" } : null);
  }
  return <Modal title={initial ? "Request a quote" : "Draft a message"} eyebrow={entry.dealer} onClose={() => exit(false)} wide>
    <div className="modal-body stack">
      {sample && <p className="example-note">Sample dealer · Practice draft</p>}
      {stale && <Alert>The purchase changed in another tab. This draft still uses the earlier offer. Reopen the offer to check the latest figures.</Alert>}
      {!initial && <label className="field">Message goal
        <select value={purpose} onChange={(e) => setPurpose(e.target.value as typeof purpose)}>
          {entry.check.issues.length > 0 && <option value="clarify">Clarify missing details</option>}
          <option value="negotiate">Negotiate the price</option>
          <option value="confirm">Confirm final terms</option>
        </select>
      </label>}
      <label className="field">Your draft
        <textarea rows={13} value={draft} onChange={(event) => setDrafts({ ...drafts, [purpose]: event.target.value })} />
      </label>
      <p className="hint">Prepared from the offer details. Edit and copy it to your own email or messages. Nothing is sent, and draft edits aren’t saved.</p>
    </div>
    <footer className="modal-actions split">
      <button className="btn ghost" onClick={() => exit(true)}><ChevronLeft />Offer</button>
      {!stale && <CopyButton value={draft} label="Copy message"/>}
    </footer>
  </Modal>;
}

export default function OfferDetails({ panel, show, commit, stale }: Props) {
  const { entry, original } = panel;
  const { offer, check } = entry;
  const { quote } = offer;
  const sample = original.id === exampleId;
  const { pending, error, run } = useAction();
  const close = () => show(null);
  if (panel.kind === "draft") return <Draft panel={panel} show={show} stale={stale}/>;
  if (panel.kind === "remove") return <Modal title={`Remove ${entry.dealer}?`} onClose={close} busy={pending}>
    <div className="modal-body stack">
      <p>This removes the {entry.vehicle} offer and its quote history from this purchase.</p>
      {error && <Alert>{error}</Alert>}
    </div>
    <footer className="modal-actions">
      <button className="btn ghost" disabled={pending} onClick={() => show({ ...panel, kind: "details" })}>Keep offer</button>
      <button className="btn danger" disabled={pending || sample} onClick={() => void run(() => commit({
        ...original, listings: original.listings.filter((item) => item.offer.id !== offer.id),
      }, "Offer removed."))}>Remove offer</button>
    </footer>
  </Modal>;

  const meta = [entry.color, offer.reference, entry.miles_away !== null ? `${entry.miles_away} mi away` : ""].filter(Boolean);
  return <Modal title={entry.dealer} eyebrow={sample ? "Sample offer" : `Updated ${dateText(entry.updated)}`} onClose={close} wide>
    <div className="modal-body stack offer-detail">
      <div className="split">
        <div><h3>{entry.vehicle}</h3>{meta.length > 0 && <p className="hint">{meta.join(" · ")}</p>}</div>
        <Status check={check} />
      </div>
      {(entry.url || (!sample && !quote)) && <div className="button-line">
        {!sample && !quote && <button className="text-btn"
          onClick={() => show({ kind: "offer", original, listing: entry })}><Pencil/>Edit listing</button>}
        {entry.url && <a href={entry.url} target="_blank" rel="noreferrer noopener" className="text-btn">Open listing <ExternalLink /></a>}
      </div>}
      <div className="detail-metrics">
        <span>Listed<strong>{money(offer.advertised_price)}</strong></span>
        <span>Written total<strong>{money(quote?.claimed_otd)}</strong></span>
        <span>{check.budget_remaining != null && Number(check.budget_remaining) < 0 ? "Over budget" : "Budget left"}
          <strong>{check.budget_remaining == null ? "—" : money(Math.abs(Number(check.budget_remaining)))}</strong>
        </span>
      </div>
      <ReviewIssues check={check}/>
      <RecentChanges entry={entry}/>
      {quote && <>
        <section className="stack"><h3>Price breakdown</h3>
          <QuoteFigures quote={quote} check={check} />
        </section>
        <section className="stack"><div className="split"><h3>Written source</h3>
          {!sample && <button className="text-btn" onClick={() => show({
            kind: "offer", original, listing: entry, revision: true,
          })}><FileText/>Enter revised quote</button>}
        </div>
          <WrittenSource text={quote.source} evidence={check.evidence}/>
        </section>
      </>}
      {entry.notes && <section><h3>Private notes</h3><p className="notes">{entry.notes}</p></section>}
      {entry.history.length > 0 && <section className="stack">
        <h3><History size={18}/> Previous quotes</h3>
        {entry.history.map(({ at, quote: old, dealer, vehicle, reference }, index) => <details className="disclosure" key={index}>
          <summary>{dateText(at)} · {money(old.claimed_otd)} written total <ChevronDown size={16}/></summary>
          <div className="stack">
            {dealer && <p className="hint">{[dealer, vehicle, reference].filter(Boolean).join(" · ")}</p>}
            <QuoteFigures quote={old}/>
            <WrittenSource text={old.source}/>
          </div>
        </details>)}
      </section>}
      {check.rank && <Link className="text-btn" to={`/financing?plan=${original.id}&offer=${offer.id}`} onClick={close}>
        <Calculator/>Estimate payments for this quote
      </Link>}
      {check.rank && <Link className="text-btn" to={visitPath(original.id, offer.id)} onClick={close}>
        <ClipboardCheck/>Dealer visit sheet
      </Link>}
    </div>
    <footer className="modal-actions">
      {!sample && <button className="icon-btn destructive push-left" aria-label="Remove offer" title="Remove offer"
        onClick={() => show({ ...panel, kind: "remove" })}><Trash2/></button>}
      <button className={`btn ${sample ? "primary" : "ghost"}`} onClick={() => show({ ...panel, kind: "draft" })}>
        <MessageSquareText/>{quote ? "Draft message" : "Request quote"}
      </button>
      {!sample && <button className="btn primary" onClick={() => show({ kind: "offer", original, listing: entry, quote: !quote })}>
        {quote ? <><Pencil />Edit offer</> : <><FileText />Add quote</>}
      </button>}
    </footer>
  </Modal>;
}
