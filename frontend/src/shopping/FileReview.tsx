import { useId, useState } from "react";
import { DocumentEntry } from "../garage/DocumentEntry";
import type { Plan } from "../garage/model";
import { Alert, Modal } from "../garage/ui";
import type { Save } from "./connector";
import type { FileBatch } from "./documents";
import type { IncomingMail, Thread } from "./schema";
import { useMailTask } from "./tasks";
import { coverText } from "./versions";
import { pending, reviewFiles } from "./workflow";

type Props = {
  plan: Plan; thread: Thread; files: FileBatch; original: IncomingMail;
  saveIncoming: Save; close: () => void;
};

export default function FileReview({ plan, thread, files, original, saveIncoming, close }: Props) {
  const [revision] = useState(plan.revision);
  const [reading, setReading] = useState(false);
  const [checked, confirm] = useState(false);
  const [skip, setSkip] = useState(false);
  const [text, edit] = useState(original.fileReview?.text ?? "");
  const { busy, error, run, setError } = useMailTask();
  const current = pending(thread);
  const cover = coverText(original);
  const stale = plan.revision !== revision || current?.id !== original.id;
  const dirty = text !== (original.fileReview?.text ?? "");
  const id = useId();
  const staged = files.get(original.fileKey ?? original.id);
  const leave = () => { if (!dirty || window.confirm("Discard this unsaved transcription?")) close(); };
  const reset = () => { confirm(false); setError(""); };
  const working = busy || reading;
  const disabled = working || !checked || stale || (!skip && !text.trim());
  const confirmation = (blocked: boolean) => <label className="check-field">
    <input type="checkbox" disabled={blocked || busy || stale} checked={checked} onChange={(e) => confirm(e.target.checked)}/>
    <span>I checked every attachment against the original email.
      {skip ? " No attachment changes the offer, conditions or vehicle." :
        " This text includes all the prices and terms for this car."}</span>
  </label>;

  return <Modal title="Review attachments" eyebrow={thread.dealer + " · " + thread.reference}
    busy={working} dirty={dirty} onClose={leave} wide>
    <form className="modal-body stack" id={id} onSubmit={(event) => {
      event.preventDefault();
      if (disabled) return;
      void run(async () => {
        const revised = reviewFiles(plan, thread.listingId, original.id, skip ? "" : text);
        await saveIncoming(revised);
        close();
      });
    }}>
      <div className="mail-meta">
        <div><span>From</span><b>{original.sender}</b></div>
        <div><span>Car</span><b>{thread.vehicle} · {thread.reference}</b></div>
        {original.subject && <div><span>Subject</span><b>{original.subject}</b></div>}
      </div>
      {cover && <div className="mail-letter">{cover}</div>}
      <p><strong>{original.attachments === 1 ? "One attachment" : original.attachments + " attachments"}.</strong> Check the sender and files before reading them.
        {staged?.length ? " Read a file here or choose a saved copy." : " Choose a saved copy or paste the complete text."}
        {" "}Check any other files in your mail app.</p>
      <p className="hint">Reading a file happens on this device. Saving checks the text together with the original email on the app server.
        No file is saved in your purchase. No message is sent.</p>
      {!!cover.trim() && !text.trim() && <label className="check-field">
        <input type="checkbox" disabled={working} checked={skip} onChange={(e) => { reset(); setSkip(e.target.checked); }}/>
        <span>No prices or terms in these attachments</span>
      </label>}
      {skip ? confirmation(false) : <DocumentEntry purpose="mail" source={text}
        attachments={staged} onText={(next) => { reset(); edit(next); }} onReset={reset}
        busy={reading} setBusy={setReading}>
        {({ disabled }) => confirmation(disabled)}
      </DocumentEntry>}
      {stale && <Alert>New information arrived. Close this view and check the latest email.</Alert>}
      {error && <Alert>{error}</Alert>}
    </form>
    <footer className="modal-actions">
      <button className="btn ghost" disabled={working} onClick={leave}>Back</button>
      <button className="btn primary" form={id} disabled={disabled}>{skip ? "Use email text only" : "Save checked text"}</button>
    </footer>
  </Modal>;
}
