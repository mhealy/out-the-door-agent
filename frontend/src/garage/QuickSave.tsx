import { useState } from "react";
import { ArrowLeft, Download, FolderPlus } from "lucide-react";

import { useAction, type Commit } from "./actions";
import { portable } from "./edition";
import { backup, download } from "./library";
import { blankPlan, offerLimit, type Listing, type Plan } from "./model";
import { keepQuote, otherDealer } from "./quick";
import { ReviewField } from "./QuoteFields";
import { Alert, money } from "./ui";
import { vinWarning } from "./vehicleReference";

type Props = {
  item: Listing;
  original: Plan;
  plans: Plan[];
  back: () => void;
  commit: Commit;
  setBusy: (busy: boolean) => void;
};

export function QuickSave({ item, original, plans, back, commit, setBusy }: Props) {
  // Keep an immutable snapshot for optimistic concurrency. A different tab
  // changing this purchase must never change which version the buyer saw.
  const [choices] = useState(() => {
    const fresh = original.revision ? blankPlan() : original;
    return [fresh, ...plans.map((plan) => plan.id === original.id ? original : plan)];
  });
  const [plan, setPlan] = useState(original);
  const [dealer, setDealer] = useState("");
  const [vehicle, setVehicle] = useState(original.name);
  const [reviewed, setReviewed] = useState(false);
  const [copy, setCopy] = useState<Plan>();
  const { error, setError, run, pending } = useAction();
  const full = plan.listings.length >= offerLimit;
  const { reference, quote } = item.offer;
  const duplicate = otherDealer(plan, reference);
  const warning = vinWarning(reference, vehicle);

  function changed() {
    setError("");
    setReviewed(false);
    setCopy(undefined);
  }
  return <form onSubmit={(event) => {
    event.preventDefault();
    if (pending || full) return;
    void run(async () => {
      const saved = keepQuote(plan, { ...item, dealer, vehicle }, reviewed);
      setBusy(true);
      try {
        await commit(saved, "Offer saved.");
      } catch (reason) {
        setCopy(saved);
        throw reason;
      } finally { setBusy(false); }
    });
  }}>
    <div className="modal-body stack">
      <p className="example-note">Written total <strong>{money(quote?.claimed_otd)}</strong>{reference && ` · ${reference}`}</p>
      <fieldset className="stack" disabled={pending}>
        {choices.length > 1 && <label className="field">Purchase
          <select value={plan.id} onChange={(event) => {
            const chosen = choices.find((option) => option.id === event.target.value)!;
            if (!vehicle || vehicle === plan.name) setVehicle(chosen.name);
            changed();
            setPlan(chosen);
          }}>
            {choices.map((option) => <option key={option.id} value={option.id}>
              {option.revision ? option.name + " · " + option.listings.length + " active" : "New purchase"}
            </option>)}
          </select>
        </label>}
        {full && <Alert>This purchase has {offerLimit} active offers. Choose another purchase or start a new one.</Alert>}
        <div className="fields two">
          <label className="field">Dealer name
            <input required maxLength={120} pattern=".*\S.*" placeholder="Dealership" value={dealer}
              onChange={(event) => { changed(); setDealer(event.target.value); }}/>
          </label>
          <label className="field">Vehicle
            <input required maxLength={120} pattern=".*\S.*" placeholder="Year, make, model and trim" value={vehicle}
              onChange={(event) => { changed(); setVehicle(event.target.value); }}/>
          </label>
        </div>
        {warning && <p className="example-note">{warning}</p>}
        {duplicate && <p role="status" className="example-note">
          {duplicate} already has this vehicle ID in this purchase. Saving adds a separate offer and keeps the original.
        </p>}
        {!plan.revision && <p className="hint">{plan.name ? `New purchase · ${plan.name}` :
          "We’ll name the new purchase after this vehicle. You can change it later."}</p>}
        <ReviewField reviewed={reviewed} onChange={(value) => { changed(); setReviewed(value); }}/>
      </fieldset>
      <p className="hint">You can save before reviewing. Only checked and reviewed cash prices can rank.
        {" "}{portable ? "Use Save copy before closing this tab." : "The figures and dealer text will be saved in this browser."}</p>
      {error && <Alert>{error}</Alert>}
      {copy && <div className="inset stack">
        <p>You can keep the purchase and this offer together in a private backup. Restore it as a copy from My garage.</p>
        <button className="btn ghost" type="button" onClick={() =>
          download(backup(copy), "outthedoor-unsaved.json", "application/json")}><Download/>Download unsaved copy</button>
      </div>}
    </div>
    <footer className="modal-actions">
      <button className="btn ghost push-left" type="button" disabled={pending} onClick={back}><ArrowLeft/>Back</button>
      <button className="btn primary" disabled={!dealer.trim() || !vehicle.trim() || pending || full}>
        <FolderPlus/>{duplicate ? "Save separate offer" : "Save offer"}
      </button>
    </footer>
  </form>;
}
