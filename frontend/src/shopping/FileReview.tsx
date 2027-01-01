import { useId, useState } from "react";
import { MailText } from "./MailText";
import { DocumentEntry } from "../garage/DocumentEntry";
import type { Plan } from "../garage/model";
import { Alert, Modal } from "../garage/ui";
import type { PrivateMailbox, Save } from "./connector";
import { FileChecklist, FileLabel, startChecklist } from "./FileChecklist";
import { readable, type FileBatch, type StagedFiles } from "./documents";
import type { IncomingMail, Thread } from "./schema";
import { useMailTask } from "./tasks";
import { coverText } from "./versions";
import { pending, reviewFiles } from "./workflow";

type Props = {
  plan: Plan; thread: Thread; files: FileBatch; original: IncomingMail;
  api?: PrivateMailbox; saveIncoming: Save; close: () => void;
};

export default function FileReview({ plan, thread, api, files, original, saveIncoming, close }: Props) {
  const [retrieved, stage] = useState<StagedFiles>();
  const [showNames, revealNames] = useState(false);
  const [revision] = useState(plan.revision);
  const [reading, setReading] = useState(false);
  const [checked, confirm] = useState(false);
  const [list, update] = useState(() => startChecklist(original));
  const [emailOnly, setSkip] = useState(false);
  const complete = list && list.index < 0;
  const skip = list ? complete && !list.parts.some(Boolean) : emailOnly;
  const [text, edit] = useState(original.fileReview?.text ?? "");
  const { busy, error, run, setError } = useMailTask();
  const current = pending(thread);
  const cover = coverText(original);
  const stale = plan.revision !== revision || current?.id !== original.id;
  const dirty = list ? list.dirty : text !== (original.fileReview?.text ?? "");
  const id = useId();
  const attachments = files.get(original.fileKey ?? original.id) ?? (api && !stale ? retrieved : undefined);
  // A mailbox fetch can reveal a personal file name before the buyer
  // has chosen a document. Number and type are enough to start with.
  const privateNames = !!original.position && !!attachments?.length;
  const staged = privateNames && !showNames
    ? attachments.map((item) => ({ ...item, label: "File " + item.index })) : attachments;
  const canRetrieve = plan.shopping?.mode === "connected" && original.position && original.fileKey && !stale;
  const leave = () => { if (!dirty || window.confirm("Discard this unsaved transcription?")) close(); };
  const reset = () => { confirm(false); setError(""); };
  const working = busy || reading;
  const missing = list ? !complete || skip && !cover.trim() : !skip && !text.trim();
  const disabled = working || !checked || stale || missing;
  const confirmation = (blocked: boolean) => <label className="check-field">
    <input type="checkbox" disabled={blocked || busy || stale} checked={checked} onChange={(e) => confirm(e.target.checked)}/>
    <span>{original.byHand ? "I checked the original reply and any files." : "I checked every attachment against the original email."}
      {skip ? " No attachment changes the offer, conditions or vehicle." :
        " This text includes the prices and terms on every page, including notes and form fields."}</span>
  </label>;

  return <Modal title="Review attachments" eyebrow={thread.dealer + " · " + thread.reference}
    busy={working} dirty={dirty} onClose={leave} wide>
    <form className="modal-body stack" id={id} onSubmit={(event) => {
      event.preventDefault();
      if (disabled) return;
      void run(async () => {
        const revised = reviewFiles(plan, thread.listingId, original.id, list?.parts ?? (skip ? "" : text));
        await saveIncoming(revised);
        close();
      });
    }}>
      <div className="mail-meta">
        <div><span>From</span><b>{original.sender}</b></div>
        <div><span>Car</span><b>{thread.vehicle} · {thread.reference}</b></div>
        {original.subject && <div><span>Subject</span><b>{original.subject}</b></div>}
      </div>
      {cover && <MailText label="Cover email">{cover}</MailText>}
      {original.fileReview && !original.fileReview.checkedPages && <div className="mail-warning stack">
        <p>An earlier reader may have missed a note or counted a scanned page twice.
          Check every page, added fee and condition against the original before relying on this price.</p>
        {list && !original.fileReview.lengths && original.fileReview.text &&
          <MailText label="Earlier combined transcript">{original.fileReview.text}</MailText>}
      </div>}
      {!original.attachments ? <p><strong>No file arrived with this email.</strong> Check the complete original
        in your mailbox. Add the missing file or enter all its terms. If you don’t have it, ask the dealer for a new copy.</p> :
        original.byHand ? <p><strong>No file came with the pasted text.</strong> Choose a saved copy,
        scan a photo or enter the complete terms. If you need to find a file first, go back and check it later.</p> :
        <p><strong>{original.attachments === 1 ? "One attachment" : original.attachments + " attachments"}.</strong> Check the sender and files before reading them.
        {staged?.length ? " Names are supplied by the sender. Match each file to the original." :
          " Choose a saved copy or paste the complete text."}</p>}
      {privateNames && <button type="button" className="text-btn" aria-pressed={showNames}
        onClick={() => revealNames(!showNames)}>{showNames ? "Hide" : "Show"} file names</button>}
      {!list && staged?.map((item) => <FileLabel key={item.index} item={item}/>)}
      {!staged && canRetrieve && (api ? <>
        <p>Retrieve this email again from your dedicated inbox. The app checks it matches your saved message before you open a file.</p>
        <button className="btn tinted" type="button" disabled={working} onClick={() => {
          reset();
          setSkip(false);
          void run(async () => stage(await api.reopen(plan, thread.listingId, original.id)));
        }}>Retrieve from mailbox</button>
      </> : <p>Unlock the inbox before opening this view to retrieve the original email.</p>)}
      {staged?.length === 0 && <p role="status">No supported files found. Check this email in your mail app.</p>}
      <p className="hint">Reading a file happens on this device. Saving checks the text together with the original email on the app server.
        File names and originals stay out of your purchase. No message is sent.</p>
      {!!original.attachments && !list && !!cover.trim() && !text.trim() && <label className="check-field">
        <input type="checkbox" disabled={working} checked={skip} onChange={(e) => { reset(); setSkip(e.target.checked); }}/>
        <span>{original.byHand ? "No file adds prices or terms to this reply" : "No prices or terms in these attachments"}</span>
      </label>}
      {list ? <>
        <FileChecklist state={list} change={(next) => { reset(); update(next); }} staged={staged}
          busy={working} setBusy={setReading} reset={reset}/>
        {complete && (missing ? <Alert>This email has no text. Check for an offer or terms in at least one file.</Alert>
          : confirmation(false))}
      </> : skip ? confirmation(false) : <DocumentEntry purpose="mail" source={text}
        attachments={readable(staged)} onText={(next) => { reset(); edit(next); }} onReset={reset}
        busy={working} setBusy={setReading}>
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
