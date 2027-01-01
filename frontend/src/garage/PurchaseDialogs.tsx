import { useRef, useState } from "react";
import { ChevronRight, Download, FolderOpen, Pencil, Plus, Upload } from "lucide-react";

import { type Commit, useAction } from "./actions";
import { markUrl, portable } from "./edition";
import { download, openBackup, readRecovery, type BackupPreview, type Recovery } from "./library";
import { exampleId, type Plan } from "./model";
import { Alert, dateText, Modal } from "./ui";
import { onDemand } from "./onDemand";
import type { Panel } from "./workspace";

// Keep local records and backup download available immediately. Load the
// redaction and restore editor only when a buyer is opening a copy.
const PurchaseForm = onDemand("purchase details", () => import("./PurchaseForm"));
const HelpDialog = onDemand("help and privacy", () => import("./HelpDialog"));
const RestoreCopy = onDemand("backup review", () => import("./RestoreCopy"));

type Props = {
  panel: Extract<Panel, { kind: "create" | "library" | "settings" | "delete" | "help" }>;
  plans: Plan[];
  selectedId: string;
  show: (panel: Panel | null) => void;
  choose: (id: string, inbox?: boolean) => void;
  commit: Commit;
  discard: (original: Plan) => Promise<void>;
  exportPlan: (plan: Plan) => void;
  needCopy: Plan[];
  unreadable: number;
};

function savedCount(plan: Plan) {
  const count = plan.listings.length;
  const archived = plan.archive?.length;
  return (count + (count === 1 ? " offer" : " offers")) + (archived ? ` and ${archived} archived` : "");
}

export function PurchaseDialogs({ panel, show, plans, selectedId, choose, commit, discard, exportPlan, needCopy, unreadable }: Props) {
  const [restore, setRestore] = useState<BackupPreview | null>(null);
  const [recovery, setRecovery] = useState<Recovery[] | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const { run, pending, error, setError } = useAction();
  const close = () => show(null);

  if (panel.kind === "help") {
    return <HelpDialog close={close} exit={{ label: "Back", back: close, dialog: true }}/>;
  }

  if (panel.kind === "library") {
    function cancel() {
      setRestore(null);
      setError("");
    }
    if (restore) return <Modal key={restore.copy.id} title={`Restore ${restore.copy.name}?`} eyebrow="Review backup"
      onClose={close} onBack={cancel} busy={pending}>
      <div className="modal-body stack">
        <RestoreCopy exit={{ label: "Cancel restore", back: cancel }}
          source={restore.copy} preview={restore}
          openSaved={() => choose(restore.origin.id, !!restore.origin.current?.shopping && !portable)}
          pending={pending} cancel={cancel} onRestore={(copy) =>
            void run(() => commit(copy, "Purchase restored.", { restore: restore.origin }))}/>
        {error && <Alert>{error}</Alert>}
      </div>
    </Modal>;
    const importFile = (selected: File) => run(async () => {
      setRestore(null);
      try {
        if (selected.size > 50 * 1024 * 1024) throw new Error();
        setRestore(await openBackup(await selected.text()));
      } catch (problem) {
        if (problem instanceof DOMException) throw problem;
        setError("This file isn’t a valid OutTheDoor backup. Choose a JSON purchase file up to 50 MB.");
      }
    });
    return <Modal eyebrow={portable ? "Only in this tab" : "Saved in this browser"} title="My garage" onClose={close} busy={pending}>
      <div className="modal-body library">
        {unreadable > 0 && <section aria-label="Purchase recovery" className="inset stack recovery">
          <h3>{unreadable === 1 ? "One purchase couldn’t be read" : `${unreadable} purchases couldn’t be read`}</h3>
          {!recovery ? <button type="button" className="btn ghost" disabled={pending}
            onClick={() => void run(async () => setRecovery(await readRecovery()))}>Review recovery options</button> :
            <>
              <p className="hint">A recovery file contains private, unverified data for manual repair. You can’t import it as a backup. The original stays in this browser.</p>
              {recovery.length === 0 && <p role="status">All purchases can be read now. Reload to refresh your garage.</p>}
              {recovery.map(({ candidate, file }, index) => {
                const count = (candidate?.listings.length ?? 0) + (candidate?.archive?.length ?? 0);
                return <div key={index} className="stack">
                  <strong>Record {index + 1} · {count} intact {count === 1 ? "offer" : "offers"}</strong>
                  {candidate && <>
                    <p>{[...candidate.listings.map((v) => v.dealer), ...(candidate.archive ?? []).map((row) =>
                      row.listing.dealer + " (archived)")].join(", ")}</p>
                    <p className="hint">Recover just these offers in a new purchase. Review the figures again before comparing. Budget and loan options are left out.</p>
                  </>}
                  {file ? <button className="btn ghost" disabled={pending} onClick={() =>
                    download(file, `outthedoor-recovery-${index + 1}.json`, "application/json")}>
                    <Download/>Save recovery file
                  </button> : <p className="hint">This record can’t be saved to a JSON file.</p>}
                  {candidate && <RestoreCopy exit={{ label: "Back to My garage", back: () => setRecovery(null) }}
                    source={candidate} pending={pending} onRestore={(copy) =>
                    void run(() => commit(copy, "Recovered a copy. Review each offer before comparing."))}/>}
                </div>;
              })}
            </>}
        </section>}
        {plans.map((item) => <div className="library-row" key={item.id}>
          <button className="library-link" onClick={() => choose(item.id)} disabled={pending}>
            <FolderOpen aria-hidden/>
            <span><strong>{item.name}{item.id === selectedId && <small>Current</small>}</strong>
              <span>{savedCount(item)} · {dateText(item.updated)}</span>
              {needCopy.includes(item) && <span className="backup-needed">Save a copy before leaving</span>}
            </span>
          </button>
          <button className="icon-btn" title="Download backup" aria-label={`Download backup for ${item.name}`} onClick={() => exportPlan(item)}><Download /></button>
          <button className="icon-btn" title="Purchase settings" aria-label={`Edit ${item.name}`} onClick={() => show({ kind: "settings", original: item })}><Pencil /></button>
        </div>)}
        <div className="library-row">
          <button className="library-link" onClick={() => choose(exampleId)}>
            <img src={markUrl} width={32} height={32} alt=""/>
            <span><strong>Hyundai Tucson Hybrid</strong><span>Sample purchase · 3 offers</span></span>
            <ChevronRight />
          </button>
        </div>
        <p className="hint">{portable ? "Use the download icon beside each purchase before reloading or closing this tab. The HTML file itself never changes." :
          "Download a backup for each purchase before switching devices or clearing site data."} Backups include archived offers, notes, messages and quote text.</p>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={(event) => {
          const selected = event.target.files?.[0];
          event.target.value = "";
          if (selected) void importFile(selected);
        }} />
        {error && <Alert>{error}</Alert>}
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
        <p>This deletes every offer, quote revision, message and note in this purchase from this {portable ? "tab" : "browser"}.</p>
        {(panel.original.shopping || panel.original.contactLimits || panel.original.outreach) && <p>
          This also erases local contact restrictions. Other purchases, older backups and mailbox records stay separate.</p>}
        {panel.original.shopping?.mode === "connected" && <p>This purchase is paired with a mailbox.
          Deleting the local copy leaves the server pairing and submission records in place. You won’t be able
          to reconnect from a backup. Check for uncertain submissions and end outreach in the inbox first.
          This cannot recall a submitted email or erase it from your provider.</p>}
        <button className="text-btn" onClick={() => exportPlan(panel.original)}><Download />Save a backup first</button>
        {error && <Alert>{error}</Alert>}
      </div>
      <footer className="modal-actions">
        <button className="btn ghost" onClick={close}>Keep purchase</button>
        <button className="btn danger" disabled={pending} onClick={() => void run(() => discard(panel.original))}>Delete purchase</button>
      </footer>
    </Modal>;
  }

  if (panel.kind === "create" || panel.kind === "settings") {
    return <PurchaseForm panel={panel} show={show} commit={commit}
      exit={{ label: "Back to garage", back: close, dialog: true }}/>;
  }
  return null;
}
