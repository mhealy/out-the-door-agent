import { useState } from "react";
import type { Listing, Plan } from "../garage/model";
import { Alert, dateTimeText, Modal, money } from "../garage/ui";
import { referenceKey } from "../garage/vehicleReference";
import { Original } from "./ReplyEvidence";
import type { Save } from "./connector";
import { noticesFor } from "./priceHolds";
import { useMailTask } from "./tasks";
import { checkPriceNotice } from "./workflow";

export function SavedTerms({ car }: { car: Listing }) {
  const total = car.offer.quote?.claimed_otd;
  return <div className="mail-prior">
    <b>{car.dealer} · {referenceKey(car.offer.reference)}</b>
    <p>{car.vehicle}</p>
    <p>{total ? <>Saved total <strong>{money(total)}</strong></> : "No written total saved"}</p>
  </div>;
}

// This panel also lives on the board for a car with no email address.
// Retired or archived source conversations need never be reopened.
export function PriceNotices({ plan, car, save, disabled }: {
  plan: Plan; car: Listing; save: Save; disabled: boolean;
}) {
  const [open, show] = useState(false);
  const [checked, verify] = useState(false);
  const { busy, run, error, setError } = useMailTask();
  const id = car.offer.id;
  const label = referenceKey(car.offer.reference) || car.vehicle;
  const notices = noticesFor(plan, id);
  const pending = notices.filter((item) => !item.reviewed);
  const done = notices.filter((item) => item.reviewed);
  const next = pending[0];
  const close = () => { show(false); verify(false); setError(""); };
  const decide = (source: string, reviewed: boolean) => void run(async () => {
    await save(checkPriceNotice(plan, id, source, reviewed));
    close();
  });
  if (!notices.length) return null;
  return <>
    {next && <div className="mail-warning mail-hold">
      <span><b>{car.dealer} · {label}</b> · Price on hold</span>
      <button className="btn ghost" disabled={busy || disabled} onClick={() => show(true)}>
        Review update for {label}
      </button>
    </div>}
    {done.map(({ mail }) => <div className="mail-prior" key={mail.id}>
      <p className="hint">Checked for {car.dealer} · {mail.sender} · {dateTimeText(mail.receivedAt)}</p>
      <button className="text-btn" disabled={busy || disabled} onClick={() => decide(mail.id, false)}>
        Reopen update for {label}
      </button>
    </div>)}
    {!open && error && <Alert>{error}</Alert>}
    {open && next && <Modal title={"Does this change " + label + "?"} eyebrow={pending.length > 1
      ? pending.length + " updates to check" : "Price on hold"} busy={busy} onClose={close}>
      <div className="modal-body stack">
        <SavedTerms car={car}/>
        <div className="mail-warning stack">
          <b>From {next.mail.sender}</b>
          <p>Filed with {next.source.dealer} · {next.source.reference}</p>
          {next.mail.subject && <strong>{next.mail.subject}</strong>}
          <Original mail={next.mail}/>
        </div>
        <p>If the car sold or the terms changed, keep this price on hold. Archive the car or update the written offer in My garage.</p>
        <label className="check-field">
          <input type="checkbox" checked={checked} onChange={(e) => verify(e.target.checked)}/>
          <span>I verified the car is available and this message leaves its saved terms current.</span>
        </label>
        <p className="hint">This checks only this update for {label}. The saved price may return to Compare. Other cars and contacts stay unchanged.</p>
        {error && <Alert>{error}</Alert>}
      </div>
      <footer className="modal-actions">
        <button disabled={busy} className="btn ghost" onClick={close}>Decide later</button>
        <button disabled={!checked || disabled || busy} className="btn primary" onClick={() => decide(next.mail.id, true)}>
          Confirm for {label}
        </button>
      </footer>
    </Modal>}
  </>;
}
