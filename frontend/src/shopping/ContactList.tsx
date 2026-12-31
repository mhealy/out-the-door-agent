import { useId, useRef, useLayoutEffect, useState } from "react";
import { offerLimit, type Plan } from "../garage/model";
import { Alert, Modal } from "../garage/ui";
import type { Save } from "./connector";
import { prepareContacts } from "./shortlist";
import { useMailTask } from "./tasks";
import { mailbox } from "./workflow";

type Props = { plan: Plan; close: () => void; save: Save; visit: (id: string) => void };

export function Shortlist({ plan, close, save, visit }: Props) {
  const columns = useId();
  const problem = useRef<HTMLDivElement>(null);
  const [original] = useState(plan);
  const [selected, choose] = useState(new Map<string, string>());
  const [input, edit] = useState("");
  const [vehicle, setVehicle] = useState("");
  const [preview, show] = useState<ReturnType<typeof prepareContacts>>();
  const [verified, verify] = useState(false);
  const { run, error, busy, setError } = useMailTask();
  const box = mailbox(original);
  const available = original.listings.filter((car) => !box.threads.some((t) => t.listingId === car.offer.id));
  const saved = available.filter((car) => car.offer.reference);
  const room = Math.min(offerLimit - original.listings.length, offerLimit - box.threads.length);
  const stale = original.id !== plan.id || original.revision !== plan.revision;
  const dirty = !!(input || vehicle || [...selected.values()].some(Boolean));
  useLayoutEffect(() => {
    if (error || stale) problem.current?.scrollIntoView({ block: "nearest" });
  }, [error, stale]);
  function leave() {
    if (!dirty || window.confirm("Discard these unsaved contacts?")) close();
  }
  function revise() {
    show(undefined);
    verify(false);
    setError("");
  }
  const warning = (stale || error) && <div ref={problem}>
    <Alert>{stale ? "This purchase changed. Close this dialog and check the latest details." : error}</Alert>
  </div>;
  if (preview) return <Modal key="review" title="Check each contact" eyebrow={box.address}
    busy={busy} dirty={dirty} onClose={leave} onBack={revise}>
    <div className="modal-body stack">
      <p>Saving adds these cars and contacts to this purchase. You’ll review each email separately before anything goes out.</p>
      <ol className="contact-list">
        {preview.created.map(({ listingId, reference, vehicle, dealer, recipient, closed, readOnly }) =>
          <li key={listingId}><strong>{dealer}</strong><p>{vehicle} · {reference}</p><b>{recipient}</b>
            {(closed || readOnly) && <p>{closed ? "Contact stopped" : "Review only"} · No new requests</p>}</li>)}
      </ol>
      <label className="check-field">
        <input type="checkbox" disabled={stale || busy} checked={verified} onChange={(e) => verify(e.target.checked)}/>
        <span>I checked each address against the dealer’s site and matched it to the right car.</span>
      </label>
      {warning}
    </div>
    <footer className="modal-actions">
      <button className="btn ghost" disabled={busy} onClick={revise}>Edit list</button>
      <button className="btn primary" disabled={!verified || busy || stale} onClick={() => void run(async () => {
        await save(preview.plan);
        close();
        visit(preview.created[0].listingId);
      })}>Save {preview.created.length} {preview.created.length === 1 ? "contact" : "contacts"}</button>
    </footer>
  </Modal>;

  return <Modal key="list" title="Add several dealers" eyebrow={original.name} dirty={dirty} busy={busy} onClose={leave}>
    <form onSubmit={(event) => {
      event.preventDefault();
      if (!busy && !stale) void run(async () => { show(prepareContacts(original, selected, input, vehicle)); });
    }}>
      <div className="modal-body stack">
        <p>Use one email per dealer. Check addresses on each dealer’s own site. Nothing is sent here.</p>
        {!!saved.length && <>
          <div><h3>Saved cars</h3><p className="hint">Leave an address blank to skip that car.</p></div>
          {saved.map(({ dealer, vehicle, offer }) => <label className="field" key={offer.id}>
            {dealer} · {vehicle} · {offer.reference}
            <input type="text" inputMode="email" autoComplete="off" autoCapitalize="none" spellCheck={false}
              value={selected.get(offer.id) || ""} placeholder="Dealer email" disabled={stale}
              onChange={(e) => { setError(""); choose(new Map(selected).set(offer.id, e.target.value)); }}/>
          </label>)}
        </>}
        {saved.length < available.length && <p className="hint">For cars missing a stock number or VIN, use Add dealer to complete the details first.</p>}
        {room > 0 && <>
          <div>
            <h3>Paste new listings</h3>
            <p className="hint">Paste up to {room} {room === 1 ? "row" : "rows"} without headings. Separate columns with tabs or |.</p>
          </div>
          <label className="field">Dealer list
            <span id={columns} className="hint">Dealer | Stock or VIN | Email | Vehicle</span>
            <textarea rows={5} className="contact-input" aria-label="Dealer list" aria-describedby={columns}
              autoCapitalize="none" autoComplete="off" spellCheck={false}
              placeholder="West Auto | W832 | sales@west.example | 2027 Cove" value={input} disabled={stale}
              onChange={(e) => { setError(""); edit(e.target.value); }}/>
          </label>
          <p className="hint">Skip the last column for cars that share the vehicle below.</p>
          <label className="field">Shared vehicle
            <input value={vehicle} placeholder="Optional year, make, model and trim" disabled={stale}
              onChange={(e) => { setError(""); setVehicle(e.target.value); }}/>
          </label>
        </>}
        {warning}
      </div>
      <footer className="modal-actions">
        <button type="button" className="btn ghost" disabled={busy} onClick={leave}>Cancel</button>
        <button type="submit" className="btn primary" disabled={busy || stale || !dirty}>Check contacts</button>
      </footer>
    </form>
  </Modal>;
}
