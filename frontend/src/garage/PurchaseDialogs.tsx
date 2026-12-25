import { useRef, useState } from "react";
import { ArrowRight, ChevronRight, Download, FolderOpen, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { Link } from "react-router";

import { type Commit, useAction } from "./actions";
import { backup, download, readBackup } from "./library";
import { blankPlan, exampleId, type Plan } from "./model";
import { Alert, dateText, Modal, money, MoneyField } from "./ui";
import type { Panel } from "./workspace";

type Props = {
  panel: Extract<Panel, { kind: "create" | "library" | "settings" | "delete" | "help" }>;
  plans: Plan[];
  selectedId: string;
  show: (panel: Panel | null) => void;
  choose: (id: string) => void;
  commit: Commit;
  discard: (original: Plan) => Promise<void>;
};

function exportPlan(plan: Plan) {
  download(backup(plan), `outthedoor-${plan.updated.slice(0, 10)}.json`, "application/json");
}

export function PurchaseDialogs({ panel, show, plans, selectedId, choose, commit, discard }: Props) {
  const current = "original" in panel ? panel.original : null;
  const [name, setName] = useState(current?.name ?? "");
  const [location, setLocation] = useState(current?.location ?? "");
  const [budget, setBudget] = useState(current?.budget ?? "");
  const [restore, setRestore] = useState<Plan | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const { run, pending, error, setError } = useAction();
  const close = () => show(null);

  if (panel.kind === "help") {
    return <Modal title="How OutTheDoor works" onClose={close}>
      <div className="modal-body prose">
        <h3>Start with any car</h3>
        <p>Create a purchase, then save listings and written offers from dealers. You can add a quote later or replace one when the dealer replies.</p>
        <h3>Compare the full cost</h3>
        <p>The out-the-door price includes the vehicle, required products, dealer fees, taxes and registration. We rank only current, reviewed cash quotes whose itemized costs match the written total. Your review confirms the car and terms. It can’t guarantee a dealer will honor the price.</p>
        <h3>You control contact</h3>
        <p>Drafts are yours to copy and send. The <Link to="/agent" onClick={close}>agent demo</Link> uses sample dealers and simulated delivery.</p>
        <h3>Where your information goes</h3>
        <p>Personal purchases are saved in this browser. Export a backup from My garage before switching browsers or clearing site data. A backup contains the original quote text.</p>
        <p>The app server processes quote text and numbers for checks without saving them. PDFs are read in your browser. Only choosing “Read with OpenAI” sends the displayed text to OpenAI. Remove personal details first.</p>
      </div>
    </Modal>;
  }

  if (panel.kind === "library") {
    const importFile = async (selected: File) => {
      setError("");
      setRestore(null);
      try {
        if (selected.size > 50 * 1024 * 1024) throw new Error();
        setRestore(readBackup(await selected.text()));
      } catch {
        setError("This file isn’t a valid OutTheDoor backup. Choose a JSON purchase file up to 50 MB.");
      }
    };
    return <Modal eyebrow="Saved in this browser" title="My garage" onClose={close} busy={pending}>
      <div className="modal-body library">
        {plans.map((item) => <div className="library-row" key={item.id}>
          <button className="library-link" onClick={() => choose(item.id)} disabled={pending}>
            <FolderOpen aria-hidden/>
            <span><strong>{item.name}{item.id === selectedId && <small>Current</small>}</strong>
              <span>{item.listings.length} {item.listings.length === 1 ? "offer" : "offers"} · {dateText(item.updated)}</span>
            </span>
          </button>
          <button className="icon-btn" title="Download backup" aria-label={`Download backup for ${item.name}`} onClick={() => exportPlan(item)}><Download /></button>
          <button className="icon-btn" title="Purchase settings" aria-label={`Edit ${item.name}`} onClick={() => show({ kind: "settings", original: item })}><Pencil /></button>
        </div>)}
        <div className="library-row">
          <button className="library-link" onClick={() => choose(exampleId)}>
            <img src="/mark.svg" width={32} height={32} alt=""/>
            <span><strong>Hyundai Tucson Hybrid</strong><span>Sample purchase · 3 offers</span></span>
            <ChevronRight />
          </button>
        </div>
        <p className="hint">Download a backup for each purchase before switching devices or clearing site data. Backups include notes and quote text.</p>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={(event) => {
          const selected = event.target.files?.[0];
          event.target.value = "";
          if (selected) void importFile(selected);
        }} />
        {error && <Alert>{error}</Alert>}
        {restore && <div className="inset stack">
          <strong>Restore {restore.name}?</strong>
          <p>A new copy with {restore.listings.length} saved offers will be added to this browser.</p>
          <button className="btn primary" disabled={pending} onClick={() => void run(() => commit(restore, "Purchase restored."))}>Restore a copy</button>
        </div>}
      </div>
      <footer className="modal-actions split">
        <button type="button" className="btn ghost" onClick={() => file.current?.click()} disabled={pending}><Upload />Import backup</button>
        <button type="button" className="btn primary" onClick={() => show({ kind: "create" })} disabled={pending}><Plus />New purchase</button>
      </footer>
    </Modal>;
  }

  if (panel.kind === "delete") {
    return <Modal title={`Remove ${panel.original.name}?`} onClose={close} busy={pending}>
      <div className="modal-body prose">
        <p>This deletes every offer, quote revision and note in this purchase from this browser.</p>
        <button className="text-btn" onClick={() => exportPlan(panel.original)}><Download />Save a backup first</button>
        {error && <Alert>{error}</Alert>}
      </div>
      <footer className="modal-actions">
        <button className="btn ghost" onClick={close}>Keep purchase</button>
        <button className="btn danger" disabled={pending} onClick={() => void run(() => discard(panel.original))}>Delete purchase</button>
      </footer>
    </Modal>;
  }

  return <Modal title={current ? "Purchase settings" : "New purchase"} onClose={close} busy={pending}>
    <form onSubmit={(event) => {
      event.preventDefault();
      const next = { ...(current ?? blankPlan()), name: name.trim(), location: location.trim(), budget: budget || null };
      void run(() => commit(next, current ? "Purchase updated." : "", !current));
    }}>
      <div className="modal-body stack">
        <label className="field">Purchase name
          <input value={name} onChange={(event) => setName(event.target.value)} maxLength={120}
            placeholder="e.g. Honda CR-V Hybrid" required autoFocus/>
        </label>
        <label className="field">Location (optional)
          <input value={location} onChange={(event) => setLocation(event.target.value)} maxLength={100}
            placeholder="City, state or ZIP code" />
        </label>
        <MoneyField label="Out-the-door budget (optional)" value={budget} onChange={setBudget} positive placeholder="Including taxes and fees"/>
        <p className="hint">This purchase is saved in this browser. You can back it up from My garage.</p>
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
