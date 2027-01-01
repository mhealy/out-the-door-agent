import { useState } from "react";
import { removalNotice } from "../shopping/contactLimits";
import { ArchiveRestore, ChevronDown, Trash2 } from "lucide-react";

import { useAction, type Commit } from "./actions";
import { removeArchivedOffer, restoreOffer } from "./archive";
import { archiveReasons, offerLimit, type Listing, type Plan } from "./model";
import { SavedDetails } from "./SavedOffers";
import { Alert, dateText, DealerMark, Modal, money } from "./ui";

type Props = { plan: Plan; commit: Commit; close: () => void };

export default function ArchiveDialog({ plan, commit, close }: Props) {
  const [remove, setRemove] = useState<Listing>();
  const { pending, error, run, setError } = useAction();
  const full = plan.listings.length >= offerLimit;
  if (remove) return <Modal key="delete" title={`Delete ${remove.dealer}?`} onClose={close} busy={pending}>
    <div className="modal-body stack">
      <p>This permanently deletes the {remove.vehicle} offer, quotes, notes and messages from this purchase. Existing backups stay unchanged.</p>
      <p className="hint">{removalNotice(plan, remove.offer.id)}</p>
      {error && <Alert>{error}</Alert>}
    </div>
    <footer className="modal-actions">
      <button className="btn ghost" disabled={pending}
        onClick={() => { setRemove(undefined); setError(""); }}>Keep in archive</button>
      <button className="btn danger" disabled={pending} onClick={() => void run(() =>
        commit(removeArchivedOffer(plan, remove.offer.id), "Archived offer deleted."))}>Delete offer</button>
    </footer>
  </Modal>;

  return <Modal key="browse" title="Archived offers" eyebrow={plan.name} onClose={close} busy={pending}>
    <div className="modal-body stack">
      <p>Archived prices stay out of comparisons. Restoring an offer checks the current quote and resumes its follow-ups.</p>
      {full && <Alert>All {offerLimit} active spots are taken. Archive or remove an active offer before restoring one.</Alert>}
      {plan.archive?.map(({ listing, reason, at }) => <details
        key={listing.offer.id} className="disclosure archived-row" name="archived">
        <summary>
          <DealerMark listing={listing}/>
          <span>
            <strong>{listing.dealer}</strong>
            <span>{[listing.vehicle, listing.color, listing.offer.reference].filter(Boolean).join(" · ")}</span>
            <span>{archiveReasons[reason]} · {dateText(at)}</span>
          </span>
          <ChevronDown size={18}/>
        </summary>
        <div className="stack">
          <div className="archive-controls">
            <span>{listing.offer.quote?.claimed_otd ? "Written total" : "Listed price"}
              <strong>{money(listing.offer.quote?.claimed_otd ?? listing.offer.advertised_price)}</strong>
            </span>
            <button className="btn primary" disabled={pending || full} onClick={() => void run(() =>
              commit(restoreOffer(plan, listing.offer.id), "Offer restored."))}>
              <ArchiveRestore/>Restore offer
            </button>
          </div>
          <SavedDetails item={listing} paused compact/>
          <button className="text-btn destructive" disabled={pending}
            onClick={() => { setRemove(listing); setError(""); }}><Trash2/>Delete permanently</button>
        </div>
      </details>)}
      {error && <Alert>{error}</Alert>}
    </div>
  </Modal>;
}
