import { useRef, useState } from "react";
import { Link } from "react-router";
import { ArrowRight, Check, ScanText } from "lucide-react";
import { ConflictError } from "../garage/library";
import type { Plan } from "../garage/model";
import { Alert, Modal, money, MoneyField } from "../garage/ui";
import { vinWarning } from "../garage/vehicleReference";
import { duplicates } from "./listings";
import { emptyFields, filePersonal, personalReview, type ManualFields, type PersonalReview } from "./manual";
import { PurchaseFields, RequestFields, SavedListing, useDestination, type GarageAccess } from "./PurchaseFields";

export default function PersonalAd({ close, paste, ...garage }: GarageAccess & { close: () => void; paste: () => void }) {
  const [fields, enter] = useState(emptyFields);
  const [review, show] = useState<PersonalReview>();
  const [keep, include] = useState(true);
  const [body, write] = useState("");
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const [done, saved] = useState<Plan>();
  const panel = useRef<HTMLDivElement>(null);
  const destination = useDestination(garage, fields.vehicle.trim());
  const existing = review ? duplicates(destination.plan, review.identity) : [];
  const conflict = existing.some((record) => record.kind !== "shared");
  const valid = destination.valid && !conflict && (!keep || !!body.trim());
  const warning = vinWarning(fields.reference, fields.vehicle);
  const dirty = !done && fields !== emptyFields;
  const canLeave = () => !dirty || window.confirm("Discard this unsaved listing and any draft?");
  function leave() { if (canLeave()) close(); }
  function move(next?: PersonalReview) {
    warn("");
    show(next);
    write(next?.draft ?? "");
    requestAnimationFrame(() => {
      const dialog = panel.current?.closest("dialog");
      dialog?.scrollTo(0, 0);
      dialog?.focus({ preventScroll: true });
    });
  }
  function back() {
    if (!review || done) return leave();
    if (review.draft !== body && !window.confirm("Discard your draft edits and return to the listing?")) return;
    move();
  }
  function update(patch: Partial<ManualFields>) {
    warn("");
    enter({ ...fields, ...patch });
  }
  function problem(text: string) {
    warn(text);
    requestAnimationFrame(() => panel.current?.scrollIntoView({ block: "nearest" }));
  }
  function prepare() {
    try { move(personalReview(fields)); }
    catch (reason) { problem(reason instanceof Error ? reason.message : "Check the listing details."); }
  }
  async function commit() {
    if (!review || !valid || busy || done) return;
    wait(true);
    warn("");
    try {
      const next = filePersonal(destination.plan, review, keep ? body.trim() : null);
      saved(await garage.save(next));
      requestAnimationFrame(() => panel.current?.closest("dialog")?.scrollTo(0, 0));
    } catch (reason) {
      problem(reason instanceof ConflictError ? reason.message : "Couldn’t save to this browser. Your listing and draft are still here.");
    } finally { wait(false); }
  }

  return <Modal title={done ? "Listing saved" : review ? "Review listing" : "Check an ad"}
    eyebrow="Your listing" dirty={dirty} busy={busy} onBack={back} onClose={leave}>
    <form onSubmit={(e) => { e.preventDefault(); if (!review) prepare(); }}>
      <div className="modal-body stack">
        {!review ? <>
          <button className="btn tinted" type="button" onClick={() => { if (canLeave()) { close(); paste(); } }}>
            <ScanText aria-hidden/>Paste text or add a photo
          </button>
          <div><h3>Or enter a listing</h3>
            <p className="hint">Enter the details yourself. We won’t open the link, run AI or contact a dealer.</p>
          </div>
          <label className="field">Listing link (optional)
            <input type="url" maxLength={2048} autoComplete="off" spellCheck={false} placeholder="https://…"
              value={fields.url} onChange={(e) => update({ url: e.target.value.trim() })}/>
          </label>
          {/[?#]/.test(fields.url) && <div className="find-caution">
            <p>This link has extra details. Remove private or tracking information and check that it still identifies the car.</p>
            <button type="button" className="text-btn" onClick={() => update({ url: fields.url.split(/[?#]/)[0] })}>Remove extra link details</button>
          </div>}
          <label className="field">Dealer name
            <input value={fields.dealer} required maxLength={120} placeholder="Dealership" onChange={(e) => update({ dealer: e.target.value })}/>
          </label>
          <label className="field">Vehicle
            <input value={fields.vehicle} required maxLength={120} placeholder="Year, make, model and trim" onChange={(e) => update({ vehicle: e.target.value })}/>
          </label>
          <label className="field">VIN or stock number (optional)
            <input value={fields.reference} maxLength={60} autoComplete="off" spellCheck={false}
              onChange={(e) => update({ reference: e.target.value })}/>
          </label>
          {warning && <p className="find-warning" role="status">{warning}</p>}
          <MoneyField label="Advertised price (optional)" positive value={fields.price} onChange={(price) => update({ price: price ?? "" })}/>
          <label className="field">Price terms
            <select value={fields.terms} onChange={(e) => update({ terms: e.target.value as ManualFields["terms"] })}>
              <option value="unknown">I’m not sure</option>
              <option value="conditional">Conditions apply</option>
              <option value="unconditional">Confirmed without conditions</option>
            </select>
          </label>
          {(fields.terms === "conditional" || fields.note) && <label className="field">Price conditions
            <input value={fields.note} maxLength={300} placeholder="Trade, loyalty or financing required" onChange={(e) => update({ note: e.target.value })}/>
          </label>}
        </> : <>
          <div>
            <h3>{review.listing.vehicle}</h3>
            <p>{review.listing.dealer}{review.listing.offer.reference && " · " + review.listing.offer.reference}</p>
            {review.listing.url && <p className="hint">{review.listing.url}</p>}
          </div>
          {done ? <SavedListing done={done} keep={keep}/> : <>
            {review.listing.notes ? <div className="find-caution">
              <strong>{review.listing.notes}</strong>
              <p>This stays in private notes. Only a confirmed, unconditional ad amount goes in the price field.</p>
            </div> : <div className="find-note"><strong>{fields.price ? money(fields.price) + " advertised" : "No price entered"}</strong>
              <p>You’ll need a written total to compare final prices.</p></div>}
            <PurchaseFields destination={destination} existing={existing} price={review.identity.price} canLeave={canLeave} clear={() => warn("")}/>
            {!conflict && <>
              <p className="hint">Opening a purchase checks figures and vehicle IDs on the OutTheDoor server. Links, notes and drafts stay in this browser and your backups.</p>
              <RequestFields keep={keep} include={include} body={body} write={write} busy={busy}/>
            </>}
          </>}
        </>}
        <div ref={panel}>{error && <Alert>{error}</Alert>}</div>
      </div>
      <footer className="modal-actions">
        <button type="button" className="btn ghost push-left" disabled={busy} onClick={back}>{done ? "Keep looking" : review ? "Edit listing" : "Cancel"}</button>
        {done ? <Link className="btn primary" to={"/?plan=" + done.id}>Open purchase<ArrowRight/></Link> :
          !review ? <button className="btn primary" type="submit">Review listing<ArrowRight/></button> :
            !conflict && <button className="btn primary" type="button" onClick={commit} disabled={busy || !valid}>
              <Check aria-hidden/>Save to garage</button>}
      </footer>
    </form>
  </Modal>;
}
