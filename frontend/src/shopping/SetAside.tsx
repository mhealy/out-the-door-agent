import { useState } from "react";
import type { Listing, Plan } from "../garage/model";
import { ReviewTerms } from "../garage/QuoteReview";
import { Alert, Modal, money } from "../garage/ui";
import { SavedTerms } from "./PriceNotices";
import { Original } from "./ReplyEvidence";
import { priceChange } from "./attention";
import type { Save } from "./connector";
import { ReferenceMismatch } from "../garage/ReferenceMismatch";
import type { Decision, Reading } from "./review";
import type { IncomingMail, Thread } from "./schema";
import { useMailTask } from "./tasks";
import { markAside, otherPrices } from "./workflow";

type Props = {
  plan: Plan; thread: Thread; car: Listing; mail: IncomingMail; reading?: Reading;
  vinChange?: Decision["vinChange"]; save: Save; close: () => void;
};

export function SetAside({ plan, thread, car, mail, reading, vinChange, save, close }: Props) {
  const [{ revision, id }] = useState({ revision: plan.revision, id: mail.id });
  const [verified, verify] = useState(false);
  const { run, busy, error } = useMailTask();
  const stale = revision !== plan.revision || id !== mail.id;
  const included = otherPrices(plan, thread, mail).map((item) => item.listingId);
  const others = plan.listings.filter((item) => included.includes(item.offer.id));
  const change = reading && priceChange(plan, thread, reading);
  const ownPrice = !!car.offer.quote?.claimed_otd;
  const confirm = ownPrice || others.some((item) => !!item.offer.quote?.claimed_otd);
  const disabled = (all: boolean) => busy || stale || (!verified && (all ? confirm : ownPrice));
  function keep(all: boolean) {
    if (disabled(all)) return;
    const prices = ownPrice ? [thread.listingId] : [];
    if (all) prices.push(...included);
    void run(async () => {
      await save(markAside(plan, thread.listingId, id, prices.length ? { revision, prices } : undefined));
      close();
    });
  }
  return <Modal title="Set this reply aside?" eyebrow={confirm ? "Check the saved price" : "Review the reply"} busy={busy} onClose={close}>
    <div className="modal-body stack">
      <div className="mail-warning stack">
        <SavedTerms car={car}/>
        {vinChange && <ReferenceMismatch inbox {...vinChange}/>}
        {reading && change ? <div>
          <p>New written total <strong>{money(reading.quote.claimed_otd)}</strong></p>
          <strong>{change.cents === 0 ? "Same total. Check the terms." :
            money(Math.abs(change.cents) / 100) + (change.cents > 0 ? " higher" : " lower")}</strong>
        </div> : ownPrice ? <p>Check the full reply for changes to the price, availability or conditions.</p>
          : <p>No price will be added to Compare for {thread.reference}. The reply stays in this conversation.</p>}
        {others.map((item) => <SavedTerms key={item.offer.id} car={item}/>)}
      </div>
      <div className="mail-prior">
        <p>{mail.byHand ? "Pasted for" : "From"} <b>{mail.sender}</b></p>
        {mail.subject && <b>{mail.subject}</b>}
      </div>
      <Original mail={mail}/>
      {confirm && <ReviewTerms source={reading?.quote.source ?? mail.body} check={reading?.check}/>}
      {confirm && <p>Setting this reply aside can put the saved price back in Compare. Leave this reply open if the offer changed or you’re unsure.</p>}
      {!!others.length && <p>Choose <b>{thread.reference} only</b> to leave the other {others.length === 1 ? "car" : "cars"} on hold.</p>}
      {thread.draft && !thread.closed && <p>Your unsent message moves to <b>Earlier draft</b> for reference.</p>}
      {!confirm && mail.id === thread.messages[0]?.id && <p>You can reopen this decision while this is the latest reply.</p>}
      {confirm && <label className="check-field">
        <input type="checkbox" checked={verified} disabled={busy || stale} onChange={(e) => verify(e.target.checked)}/>
        <span>I verified that the saved price, availability and conditions still apply to {others.length
          ? "each offer I’m keeping" : thread.reference}.</span>
      </label>}
      {stale && <Alert>The conversation changed. Go back and check the latest reply.</Alert>}
      {error && <Alert>{error}</Alert>}
    </div>
    <footer className="modal-actions">
      <button disabled={busy} className="btn ghost" onClick={close}>Back</button>
      {!!others.length && <button disabled={disabled(false)} className="btn ghost" onClick={() => keep(false)}>
        {ownPrice ? "No change to " : "Set aside for "}{thread.reference} only
      </button>}
      <button disabled={disabled(true)} className="btn primary" onClick={() => keep(true)}>
        {!confirm ? others.length ? "Set aside for all" : "Set reply aside"
          : others.length ? "No changes to these offers" : "No change to the offer"}
      </button>
    </footer>
  </Modal>;
}
