import { useState } from "react";
import { Download, Edit3, FileCheck2, MailCheck, Send, ShieldCheck } from "lucide-react";
import { download } from "../garage/library";
import type { Plan } from "../garage/model";
import { Alert, CopyButton, Modal } from "../garage/ui";
import type { Preview, PrivateMailbox, Save } from "./connector";
import { simulate } from "./practice";
import type { Draft, Thread } from "./schema";
import { useMailTask } from "./tasks";
import { draftFor, logOutgoing, mailbox, now, recordDraft, setDecision } from "./workflow";

type Props = {
  plan: Plan; thread: Thread; question?: string; save: Save;
  api?: PrivateMailbox; canSend: boolean; close: () => void; notice: (text: string) => void;
};

function Envelope({ plan, thread, draft }: { plan: Plan; thread: Thread; draft: Draft }) {
  return <div className="mail-meta">
    <div><span>From</span><b>{mailbox(plan).address}</b></div>
    <div><span>To</span><b>{thread.recipient}</b></div>
    <div><span>Car</span><b>{thread.vehicle} · {thread.reference}</b></div>
    <div><span>Subject</span><b>{draft.subject}</b></div>
  </div>;
}

export function Composer({ plan, thread, question, save, api, canSend, close, notice }: Props) {
  const box = mailbox(plan);
  const id = thread.listingId;
  const [initial] = useState(() => ({ revision: plan.revision, draft: draftFor(plan, id, question) }));
  const [draft, edit] = useState(initial.draft);
  const [preview, setPreview] = useState<Preview>();
  const [record, setRecord] = useState(false);
  const [confirmed, confirm] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const { busy, run, error } = useMailTask();
  const changed = plan.revision !== initial.revision;
  const disabled = busy || changed;
  const practice = box.mode === "practice";
  const dirty = draft.body !== initial.draft.body || draft.subject !== initial.draft.subject;
  const edited = dirty && !downloaded;
  const leave = () => { if (!edited || window.confirm("Discard your unsaved edits?")) close(); };

  function written() {
    if (changed) throw new Error("Close this preview and review the latest conversation.");
    return recordDraft(plan, id, draft);
  }
  const stale = changed && !busy && <Alert>Your purchase changed. Close this preview and check the latest conversation.</Alert>;

  if (preview || record) return <Modal key="confirm" title={record ? "Record a sent message" : "Approve this email?"}
    eyebrow={thread.dealer} onClose={leave} busy={busy} dirty={edited} onBack={() => {
      setRecord(false); setPreview(undefined); confirm(false);
    }}>
    <div className="modal-body stack">
      <Envelope plan={plan} thread={thread} draft={draft}/>
      <div className="mail-letter">{draft.body}</div>
      {record ? <p>Only record a message you have already sent from your mail app. This step doesn’t send email.</p> :
        <p>One recipient, no attachments or copied addresses. An accepted submission doesn’t prove delivery. There is no automatic retry.</p>}
      <label className="check-field">
        <input type="checkbox" disabled={disabled} checked={confirmed} onChange={(e) => confirm(e.target.checked)}/>
        <span>{record ? "I sent this exact message to this address myself." :
          "I checked the recipient, car and text. Send this email once."}</span>
      </label>
      {stale}
      {error && <Alert>{error}</Alert>}
    </div>
    <footer className="modal-actions">
      <button className="btn ghost" disabled={busy} onClick={() => {
        confirm(false); setRecord(false); setPreview(undefined);
      }}><Edit3/>Edit</button>
      <button className="btn primary" disabled={disabled || !confirmed} onClick={() => void run(async () => {
        if (record) {
          await save(logOutgoing(plan, id, { ...draft, status: "recorded", id: crypto.randomUUID(), at: now() }));
          notice("Recorded as sent by you. The app didn’t send an email.");
        } else if (preview && api && canSend) {
          await api.submit(plan, preview, save);
        }
        close();
      })}>{record ? <><MailCheck/>Record sent</> : <><Send/>Approve and send</>}</button>
    </footer>
  </Modal>;

  return <Modal key="edit" title={draft.source ? "Review your follow-up" : "Review your request"}
    eyebrow={(practice ? "Practice · " : "") + thread.dealer} busy={busy} onClose={leave} dirty={edited}>
    <div className="modal-body stack">
      <div className="mail-meta">
        <div><span>From</span><b>{box.address}</b></div>
        <div><span>To</span><b>{thread.recipient}</b></div>
        <div><span>Car</span><b>{thread.vehicle} · {thread.reference}</b></div>
      </div>
      <label className="field">Subject<input required maxLength={200} value={draft.subject}
        onChange={(e) => { edit({ ...draft, subject: e.target.value }); setDownloaded(false); }}/></label>
      <label className="field">Message<textarea required rows={9} maxLength={6000} value={draft.body}
        onChange={(e) => { edit({ ...draft, body: e.target.value }); setDownloaded(false); }}/></label>
      <div className="mail-privacy"><ShieldCheck size={18}/>{practice
        ? "Practice only. A simulated send reveals the next fictional reply. No email leaves this exercise."
        : "Only the text shown here goes into your message. Check any personal details you added."}</div>
      {!practice && !canSend && <>
        <div className="button-line">
          <button className="btn tinted" disabled={disabled} onClick={() => void run(async () => {
            written();
            const { emailDraft } = await import("./email");
            download(emailDraft(box.address, thread.recipient, draft), "outthedoor-draft.eml", "message/rfc822");
            setDownloaded(true);
          })}><Download/>Download draft</button>
          <CopyButton value={draft.body} label="Copy message" className="btn ghost"/>
        </div>
        <p className="hint" role="status">{downloaded ? "Unsent draft created. " : "The .eml file is an unsent draft. "}
          Open it in a compatible mail app or copy the message. Check the sending account and recipient there.</p>
      </>}
      {stale}
      {error && <Alert>{error}</Alert>}
    </div>
    <footer className="modal-actions split">
      <button className="text-btn" disabled={disabled} onClick={() => void run(async () => {
        await save(setDecision(written(), id, true)); close(); notice("Draft set aside. No message sent.");
      })}>Set aside</button>
      <div className="button-line">
        <button className="btn ghost" disabled={disabled} onClick={() => void run(async () => {
          await save(written()); close(); notice("Draft saved in this browser.");
        })}>Save draft</button>
        {practice ? <button className="btn primary" disabled={disabled} onClick={() => void run(async () => {
          await save(simulate(plan, id, draft)); close(); notice("Simulated send · A new practice reply arrived.");
        })}><Send/>Simulate send</button> : api && canSend ?
          <button className="btn primary" disabled={disabled} onClick={() => void run(async () => {
            written();
            setPreview(await api.prepare(plan, id, draft));
          })}><FileCheck2/>Check before sending</button> :
          <button className="btn primary" disabled={disabled} onClick={() => void run(async () => {
            written(); setRecord(true);
          })}>I sent it myself</button>}
      </div>
    </footer>
  </Modal>;
}
