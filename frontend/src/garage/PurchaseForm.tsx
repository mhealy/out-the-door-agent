import { useState } from "react";
import { ArrowRight, ChevronRight, ScanText, Trash2 } from "lucide-react";
import { type Commit, useAction } from "./actions";
import { portable } from "./edition";
import { blankPlan } from "./model";
import { Alert, Modal, money, MoneyField } from "./ui";
import type { Panel } from "./workspace";

type Props = {
  panel: Extract<Panel, { kind: "create" | "settings" }>;
  show: (panel: Panel | null) => void;
  commit: Commit;
};

export default function PurchaseForm({ panel, show, commit }: Props) {
  const current = "original" in panel ? panel.original : null;
  const seed = panel.kind === "create" ? panel.seed : current;
  const [name, setName] = useState(seed?.name ?? "");
  const [location, setLocation] = useState(seed?.location ?? "");
  const suggestion = panel.kind === "settings" ? panel.suggestedBudget : undefined;
  const [budget, setBudget] = useState(suggestion ?? seed?.budget ?? "");
  const dirty = name !== (current?.name ?? "") || location !== (current?.location ?? "") ||
    budget !== (suggestion ?? current?.budget ?? "");
  const { run, pending, error } = useAction();
  const close = () => {
    if (!dirty || window.confirm("Discard the unsaved purchase details?")) show(null);
  };

  return <Modal title={current ? "Purchase settings" : "New purchase"} onClose={close} busy={pending} dirty={dirty}>
    <form onSubmit={(event) => {
      event.preventDefault();
      const next = { ...(current ?? blankPlan()), name: name.trim(), location: location.trim(), budget: budget || null };
      void run(() => commit(next, current ? "Purchase updated." : "", { addFirst: !current }));
    }}>
      <div className="modal-body stack">
        {!current && <button className="quick-start" type="button" aria-label="Check a quote first" onClick={(event) => {
          if (!event.currentTarget.form?.querySelector<HTMLInputElement>(".money-field input")?.reportValidity()) return;
          show({ kind: "quick", original: { ...blankPlan(), name: name.trim(), location: location.trim(), budget: budget || null } });
        }}>
          <ScanText size={23}/><span><strong>Check a quote first</strong>
            <span>Paste a reply, scan a photo or open a PDF.</span></span><ChevronRight size={17}/>
        </button>}
        <label className="field">Purchase name
          <input value={name} onChange={(event) => setName(event.target.value)} maxLength={120}
            placeholder="e.g. Honda CR-V Hybrid" required autoFocus={!!current}/>
        </label>
        <label className="field">Location (optional)
          <input value={location} onChange={(event) => setLocation(event.target.value)} maxLength={100}
            placeholder="City, state or ZIP code" />
        </label>
        {suggestion && <p className="inset">Your estimated limit is {money(suggestion, true)} including taxes and fees.
          {current?.budget && ` Your current budget is ${money(current.budget, true)}.`} Review the budget before saving.</p>}
        <MoneyField label="Out-the-door budget (optional)" value={budget} onChange={setBudget} positive placeholder="Including taxes and fees"/>
        <p className="hint">{portable ? "This purchase lives only in this tab. Use Save copy before closing or reloading." :
          "This purchase is saved in this browser. You can back it up from My garage."}</p>
        {error && <Alert>{error}</Alert>}
      </div>
      <footer className="modal-actions">
        {current && <button type="button" className="icon-btn destructive push-left" aria-label="Delete purchase"
          onClick={() => show({ kind: "delete", original: current })}><Trash2 /></button>}
        <button className="btn ghost" type="button" disabled={pending} onClick={close}>Cancel</button>
        <button className="btn primary" type="submit" disabled={!name.trim() || pending}>
          {current ? "Save changes" : <>Create purchase<ArrowRight /></>}
        </button>
      </footer>
    </form>
  </Modal>;
}
