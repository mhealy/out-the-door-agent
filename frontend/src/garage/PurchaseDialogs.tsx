import { useRef, useState } from "react";
import { ArrowRight, ChevronRight, Download, FolderOpen, Pencil, Plus, ScanText, Trash2, Upload } from "lucide-react";
import { Link } from "react-router";

import { type Commit, useAction } from "./actions";
import { markUrl, portable } from "./edition";
import { download, readBackup, readRecovery, type Recovery } from "./library";
import { blankPlan, exampleId, type Plan } from "./model";
import { Alert, dateText, Modal, money, MoneyField } from "./ui";
import { onDemand } from "./onDemand";
import type { Panel } from "./workspace";

// Keep local records and backup download available immediately. Load the
// redaction and restore editor only when a buyer is opening a copy.
const RestoreCopy = onDemand("backup review", () => import("./RestoreCopy"));

type Props = {
  panel: Extract<Panel, { kind: "create" | "library" | "settings" | "delete" | "help" }>;
  plans: Plan[];
  selectedId: string;
  show: (panel: Panel | null) => void;
  choose: (id: string) => void;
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
  const current = "original" in panel ? panel.original : null;
  const seed = panel.kind === "create" ? panel.seed : current;
  const [name, setName] = useState(seed?.name ?? "");
  const [location, setLocation] = useState(seed?.location ?? "");
  const suggestion = panel.kind === "settings" ? panel.suggestedBudget : undefined;
  const [budget, setBudget] = useState(suggestion ?? seed?.budget ?? "");
  const dirty = (panel.kind === "create" || panel.kind === "settings") &&
    (name !== (current?.name ?? "") || location !== (current?.location ?? "") ||
      budget !== (suggestion ?? current?.budget ?? ""));
  const [restore, setRestore] = useState<Plan | null>(null);
  const [recovery, setRecovery] = useState<Recovery[] | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const { run, pending, error, setError } = useAction();
  const close = () => {
    if (!dirty || window.confirm("Discard the unsaved purchase details?")) show(null);
  };

  if (panel.kind === "help") {
    return <Modal title="How OutTheDoor works" onClose={close}>
      <div className="modal-body prose">
        <h3>Start with any car</h3>
        <p>Create a purchase, then save listings and written offers from dealers. You can add a quote later or replace one when the dealer replies.</p>
        <h3>Compare the full cost</h3>
        <p>The out-the-door price includes the vehicle, required products, dealer fees, taxes and registration. We rank only current, reviewed cash quotes whose itemized costs match the written total. Your review confirms the car and terms. It can’t guarantee a dealer will honor the price.</p>
        <h3>You control contact</h3>
        <p>Drafts are yours to copy and send. {portable ? "This file cannot contact a dealer or call OpenAI." :
          <>The <Link to="/agent" onClick={close}>agent demo</Link> uses sample dealers and simulated delivery.</>}</p>
        {!portable && <p>The <Link to="/inbox" onClick={close}>shopping inbox</Link> saves messages for one purchase.
          Import saved emails or connect a separate mailbox on a private installation. Checking a connected inbox
          reads all mail in its Inbox in batches. Sending requires a separate setting and your approval each time.
          The tray icon opens temporary imports for saved emails and assistant updates.</p>}
        <h3>Where your information goes</h3>
        {!portable && <p>The app server checks new dealer reply text, including subjects, against pricing rules.
          Sharing a message with OpenAI requires a separate choice. Locking a connection leaves the messages
          already saved in this browser available to anyone with access to it.</p>}
        {!portable && <p>Find cars sends your filters to OutTheDoor. Only a search you run with Auto.dev shares a ZIP, radius, condition and supported make and model with that service. Saved searches stay in this browser, separate from purchase backups. Opening a listing visits an outside site.</p>}
        <p>Photos and PDFs are read in your browser. A scan can miss digits or fine print. Check the original and remove personal details from the text before using it.</p>
        <p>This device flags some email addresses, U.S. phone numbers and labeled Social Security numbers. Check for other details yourself. Editing a saved quote keeps a previous copy unless you choose to clear earlier text. Old downloads stay unchanged.</p>
        {portable ? <p>Price checks, text recognition and loan calculations run here, even without a connection. The date on this device determines whether an offer is current. A saved listing link opens the dealer’s website if you choose it.</p>
          : <p>Use a trusted, private server. It checks the quote text, vehicle ID and amounts without saving them. For your own quotes, only confirming “Send text to OpenAI” shares the displayed text with OpenAI and uses the server’s paid account.</p>}
        <h3>Keep a private copy</h3>
        <p>{portable ? "This tab starts empty each time you open or reload the file. Use Save copy before leaving, then My garage → Import backup next time." :
          "Purchases stay in this browser at this site address. Before moving devices or clearing site data, download a backup from My garage."} The file includes saved listing details, quote history, messages and private notes in plain text.</p>
        <p>The loan contract check is temporary. Its private printout includes financial details. Contract fields and visit notes clear when you leave and stay out of backups.</p>
        <p>Sharing with a dealer? Use the dealer visit sheet to leave out your budget, notes and other offers.</p>
      </div>
    </Modal>;
  }

  if (panel.kind === "library") {
    function cancel() {
      setRestore(null);
      setError("");
    }
    if (restore) return <Modal key={restore.id} title={`Restore ${restore.name}?`} eyebrow="Review backup"
      onClose={close} onBack={cancel} busy={pending}>
      <div className="modal-body stack">
        <RestoreCopy exit={{ label: "Cancel restore", back: cancel }}
          source={restore} pending={pending} cancel={cancel} onRestore={(copy) =>
          void run(() => commit(copy, "Purchase restored."))}/>
        {error && <Alert>{error}</Alert>}
      </div>
    </Modal>;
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

  return <Modal title={current ? "Purchase settings" : "New purchase"} onClose={close} busy={pending} dirty={dirty}>
    <form onSubmit={(event) => {
      event.preventDefault();
      const next = { ...(current ?? blankPlan()), name: name.trim(), location: location.trim(), budget: budget || null };
      void run(() => commit(next, current ? "Purchase updated." : "", !current));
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
