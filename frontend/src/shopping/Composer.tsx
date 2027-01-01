import { useEffect, useState } from "react";
import { optionalReply, unsafeReply, type ReplyPurpose } from "./buyerReply";
import { MailText } from "./MailText";
import { useCalendarDay } from "../garage/useCalendarDay";
import { Download, Edit3, FileCheck2, MailCheck, Send, ShieldCheck } from "lucide-react";
import { download } from "../garage/library";
import type { Plan } from "../garage/model";
import { Alert, CopyButton, Modal } from "../garage/ui";
import { failedCheck, type Preview, type PrivateMailbox, type Save } from "./connector";
import { replyBody } from "./review";
import { simulate } from "./practice";
import type { Draft, Thread } from "./schema";
import { useMailTask } from "./tasks";
import { alreadyAsked, draftFor, garageQuote, logOutgoing, mailbox, now, recordDraft, setDecision, submitted, suggestedDraft } from "./workflow";

type Props = {
  plan: Plan; thread: Thread; question?: string; purpose?: ReplyPurpose; save: Save;
  api?: PrivateMailbox; canSend: boolean; close: () => void; notice: (text: string) => void;
  series?: { label: string; day: string; revision: number; complete: (saved: Plan, submitted: boolean) => void };
};

export function EarlierDraft({ thread, remove, busy }: { thread: Thread; remove?: () => void; busy?: boolean }) {
  const text = thread.previousDraft;
  if (!text || thread.closed) return null;
  return <details className="mail-proof">
    <summary>Earlier draft · reference only</summary>
    <div className="stack">
      <p className="hint">The conversation changed. This text stays out of your new message.
        Saving, recording or submitting another draft clears this copy.</p>
      <b>{text.subject}</b>
      <MailText label="Earlier draft text">{text.body}</MailText>
      {remove && <div><button disabled={busy} className="text-btn" onClick={remove}>Delete earlier draft</button></div>}
    </div>
  </details>;
}

function Envelope({ plan, thread, draft }: { plan: Plan; thread: Thread; draft: Draft }) {
  return <div className="mail-meta">
    <div><span>From</span><b>{mailbox(plan).address}</b></div>
    <div><span>To</span><b>{thread.recipient}</b></div>
    <div><span>Car</span><b>{thread.vehicle} · {thread.reference}</b></div>
    <div><span>Subject</span><b>{draft.subject}</b></div>
  </div>;
}

export function Composer({ plan, thread, question, purpose, save, api, canSend, close, notice, series }: Props) {
  const box = mailbox(plan);
  const id = thread.listingId;
  const day = useCalendarDay("utc");
  const [initial] = useState(() => {
    const draft = draftFor(plan, id, question);
    const prior = alreadyAsked(thread, draft.body);
    return {
      day: series?.day ?? day, revision: series?.revision ?? plan.revision, prior,
      draft: (purpose || prior) && thread.draft?.source !== draft.source ? { ...draft, body: "" } : draft,
    };
  });
  const [draft, edit] = useState(initial.draft);
  const previous = !!garageQuote(plan, thread);
  const insert = purpose && optionalReply(purpose, thread, box.zip);
  const suggestion = !purpose && thread.draft && (question || previous) && thread.draft.source === draft.source
    ? suggestedDraft(thread, box.zip, question, previous).body : undefined;
  const usingSaved = draft.body === initial.draft.body;
  const reply = thread.messages.find((mail) => mail.id === draft.source);
  const [preview, setPreview] = useState<Preview>();
  const [record, setRecord] = useState(false);
  const [confirmed, confirm] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const { busy, run, error } = useMailTask();
  const [expired, expire] = useState<string>();
  useEffect(() => {
    if (!preview) return;
    const timer = window.setTimeout(() => expire(preview.id), Math.max(0, preview.expires_at * 1000 - Date.now()));
    return () => window.clearTimeout(timer);
  }, [preview]);
  const timedOut = preview && expired === preview.id;
  const changed = timedOut || day !== initial.day || plan.revision !== initial.revision;
  const disabled = busy || changed;
  const practice = box.mode === "practice";
  const repeated = alreadyAsked(thread, draft.body);
  const empty = !draft.body.trim();
  const unsafe = reply && (reply.decision === "pending" || reply.decision === "ignored") && unsafeReply(draft);
  const unavailable = disabled || !!repeated || !!unsafe || empty;
  const dirty = draft.body !== initial.draft.body || draft.subject !== initial.draft.subject;
  const edited = dirty && !downloaded;
  const leave = () => { if (!edited || window.confirm("Discard your unsaved edits?")) close(); };
  const eyebrow = (series ? series.label + " · " : "") + (practice ? "Practice · " : "") + thread.dealer;

  function finish(saved: Plan, message: string, submitted = false) {
    if (series) series.complete(saved, submitted);
    else {
      close();
      if (message) notice(message);
    }
  }

  function written() {
    if (unsafe) throw new Error(unsafe);
    if (changed || now().slice(0, 10) !== initial.day) throw new Error("Close this preview and review the latest conversation.");
    return recordDraft(plan, id, draft);
  }
  const stale = changed && !busy && <Alert>{day !== initial.day ?
    "The comparison day changed (UTC). Close this preview and review the latest terms." :
    timedOut ? "This approval expired. Choose Edit to prepare a new preview." :
      "Your purchase changed. Close this preview and check the latest conversation."}</Alert>;

  if (preview || record) return <Modal key="confirm" title={record ? "Record a sent message" : "Approve this email?"}
    eyebrow={eyebrow} onClose={leave} busy={busy} dirty={edited} onBack={() => {
      setRecord(false); setPreview(undefined); confirm(false);
    }}>
    <div className="modal-body stack">
      <Envelope plan={plan} thread={thread} draft={draft}/>
      <MailText label="Email to review">{draft.body}</MailText>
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
        written();
        if (record) {
          const saved = await save(logOutgoing(plan, id, { ...draft, status: "recorded", id: crypto.randomUUID(), at: now() }));
          finish(saved, "Recorded as sent by you. The app didn’t send an email.", true);
        } else if (preview && api && canSend) {
          finish(await api.submit(plan, preview, save), "", true);
        }
      })}>{record ? <><MailCheck/>Record sent</> : <><Send/>Approve and send</>}</button>
    </footer>
  </Modal>;

  return <Modal key="edit" title={purpose ? "Write to dealer" : draft.source ? "Review your follow-up" : "Review your request"}
    eyebrow={eyebrow} busy={busy} onClose={leave} dirty={edited}>
    <div className="modal-body stack">
      {series && <p className="hint">One draft at a time. Each decision applies only to this dealer. Close to leave the rest untouched.</p>}
      {reply && <details className="mail-proof">
        <summary>Read the reply behind this draft</summary>
        {reply.subject && <b>{reply.subject}</b>}
        {reply.fileReview?.text && <p className="hint">Includes attachment text checked by you.</p>}
        <MailText label="Reply behind this draft">{replyBody(reply)}</MailText>
      </details>}
      <EarlierDraft thread={thread}/>
      <div className="mail-meta">
        <div><span>From</span><b>{box.address}</b></div>
        <div><span>To</span><b>{thread.recipient}</b></div>
        <div><span>Car</span><b>{thread.vehicle} · {thread.reference}</b></div>
      </div>
      {api && canSend && !thread.outgoing.length && !thread.messages.length &&
        <p className="hint">Verify the recipient first. <b>Check before sending</b> locks this dealer address.
          Nothing goes out until you approve.</p>}
      <label className="field">Subject<input required maxLength={200} value={draft.subject}
        onChange={(e) => { edit({ ...draft, subject: e.target.value }); setDownloaded(false); }}/></label>
      {initial.prior && <details className="mail-proof">
        <summary>{submitted(thread)[0]?.id === initial.prior.id ? "Your last question" : "Your earlier question"}</summary>
        <MailText label="Question already on record">{initial.prior.body}</MailText>
      </details>}
      {suggestion && !alreadyAsked(thread, suggestion) && suggestion !== initial.draft.body && (usingSaved || draft.body === suggestion) &&
        <section className="inset stack">
          <span>{usingSaved ? "This saved draft differs from the current suggestion." :
            "Using the current question. Your saved draft is unchanged until you save or send."}</span>
          {usingSaved && <p>{question || suggestion}</p>}
          <div><button type="button" className="text-btn" disabled={disabled} onClick={() => {
            edit({ ...draft, body: usingSaved ? suggestion : initial.draft.body });
            setDownloaded(false);
          }}>{usingSaved ? "Use current question" : "Restore saved draft"}</button></div>
        </section>}
      {purpose && <div className="stack">
        <p className="hint">You can decline or ask a question without accepting this offer. Keep personal details and payment information out.</p>
        {empty && insert && !alreadyAsked(thread, insert.body) && <div>
          <button type="button" className="btn tinted" disabled={disabled} onClick={() => {
            edit({ ...draft, body: insert.body });
            setDownloaded(false);
          }}>{insert.label}</button>
        </div>}
      </div>}
      <label className="field">Message<textarea required rows={purpose ? 6 : 9} maxLength={6000} value={draft.body}
        placeholder={purpose || initial.prior ? "What else do you need to know?" : undefined}
        onChange={(e) => { edit({ ...draft, body: e.target.value }); setDownloaded(false); }}/></label>
      {unsafe && <Alert>{unsafe}</Alert>}
      {repeated && <Alert>This message is already on record for this dealer. Write a different question.</Alert>}
      <div className="mail-privacy"><ShieldCheck size={18}/>{practice
        ? "Practice only. A simulated send reveals the next fictional reply. No email leaves this exercise."
        : purpose ? "Your reply includes only the subject and message shown here. The original email stays out."
        : "Only the text shown here goes into your message. Check any personal details you added."}</div>
      {!practice && !canSend && <>
        <div className="button-line">
          <button className="btn tinted" disabled={unavailable} onClick={() => void run(async () => {
            written();
            const { emailDraft } = await import("./email");
            download(emailDraft(box.address, thread.recipient, draft), "outthedoor-draft.eml", "message/rfc822");
            setDownloaded(true);
          })}><Download/>Download draft</button>
          {!unavailable && <CopyButton value={draft.body} label="Copy message" className="btn ghost"/>}
        </div>
        <p className="hint" role="status">{downloaded ? "Unsent draft created. " : "The .eml file is an unsent draft. "}
          Open it in a compatible mail app or copy the message. Check the sending account and recipient there.</p>
      </>}
      {stale}
      {error && <Alert>{error}</Alert>}
    </div>
    <footer className="modal-actions split">
      <button className="text-btn" disabled={disabled || !!unsafe} onClick={() => void run(async () => {
        finish(await save(setDecision(empty && (initial.prior || purpose) ? plan : written(), id, true)), "Draft set aside. No message sent.");
      })}>Set aside</button>
      <div className="button-line">
        <button className="btn ghost" disabled={unavailable} onClick={() => void run(async () => {
          finish(await save(written()), "Draft saved in this browser.");
        })}>Save draft</button>
        {practice ? <button className="btn primary" disabled={unavailable} onClick={() => void run(async () => {
          finish(await save(simulate(plan, id, draft)), "Simulated send · A new practice reply arrived.", true);
        })}><Send/>Simulate send</button> : api && canSend ?
          <button className="btn primary" disabled={unavailable} onClick={() => void run(async () => {
            const edited = written();
            try {
              setPreview(await api.prepare(plan, id, draft));
            } catch (error) {
              // Another session may have invalidated this check. Keep the
              // buyer's edits but never leave a stale proposal open.
              const held = failedCheck(edited, error);
              if (held === edited) throw error;
              finish(await save(held), "Draft saved. Check mail before preparing a new approval.");
            }
          })}><FileCheck2/>Check before sending</button> :
          <button className="btn primary" disabled={disabled || empty || !!unsafe} onClick={() => void run(async () => {
            written(); setRecord(true);
          })}>I sent it myself</button>}
      </div>
    </footer>
  </Modal>;
}
