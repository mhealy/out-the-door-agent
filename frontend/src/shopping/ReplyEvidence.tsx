import { useState } from "react";
import type { Plan } from "../garage/model";
import { Alert, dateTimeText } from "../garage/ui";
import type { Save } from "./connector";
import type { IncomingMail, Thread } from "./schema";
import { useMailTask } from "./tasks";
import { checkEarlier, pendingReplies } from "./workflow";

export function Original({ mail }: { mail: IncomingMail }) {
  return <>
    {mail.body && <div className="mail-letter">{mail.body}</div>}
    {mail.alternative && <>
      <strong>Other version of this email</strong>
      <div className="mail-letter">{mail.alternative}</div>
    </>}
    {mail.fileReview ? <>
      <strong>{mail.fileReview.text ? "Attachment text checked by you" : "You confirmed no terms in the attachments"}</strong>
      {mail.fileReview.text && <div className="mail-letter">{mail.fileReview.text}</div>}
      <p className="hint">{mail.attachments} checked · {dateTimeText(mail.fileReview.at)}</p>
    </> : !!mail.attachments && <p className="hint">Attachments to check · {mail.attachments}</p>}
    {mail.matchedAt && <p className="hint">Filed by you {dateTimeText(mail.matchedAt)}
      {mail.replyTo && " · Original Reply-To " + mail.replyTo}</p>}
    <p className="hint">{mail.byHand ? "Pasted by you" : "Sender and date are unverified"} · Saved {dateTimeText(mail.receivedAt)}</p>
  </>;
}

function Letter({ mail, label }: { mail: IncomingMail; label: string }) {
  return <section className="mail-prior stack">
    <b>{label} · {mail.sender}</b>
    {mail.subject && <b>{mail.subject}</b>}
    {mail.date && <p className="hint">Dated {dateTimeText(mail.date)}</p>}
    <Original mail={mail}/>
    {!!mail.attachments && !mail.fileReview &&
      <p className="hint">Verify every file with the original email.</p>}
  </section>;
}

export function CheckReplies({ plan, thread, save }: { plan: Plan; thread: Thread; save: Save }) {
  const [checked, confirm] = useState(false);
  const { busy, error, run } = useMailTask();
  const replies = pendingReplies(thread);
  const label = "Check " + replies.length + " replies";
  return <details className="mail-proof" aria-label={label}>
    <summary>{label}</summary>
    <div className="stack">
      <p>The latest saved reply appears first. Verify the order in your mailbox.
        If a condition still applies or anything conflicts, wait for one complete quote.</p>
      {replies.map((mail, i) => <Letter key={mail.id} mail={mail} label={i === 0 ? "Latest" : "Earlier"}/>)}
      <label className="check-field">
        <input type="checkbox" checked={checked} disabled={busy} onChange={(e) => confirm(e.target.checked)}/>
        <span>I checked {replies.length === 2 ? "both" : "all"} replies and any attachments.
          The latest reply contains the current terms for this car.</span>
      </label>
      <p className="hint">This lets you review the latest reply. No price is accepted and no message is sent.</p>
      {error && <Alert>{error}</Alert>}
      <button className="btn primary" disabled={busy || !checked} onClick={() => void run(async () => {
        await save(checkEarlier(plan, thread.listingId, replies.map((item) => item.id)));
      })}>Use latest reply</button>
    </div>
  </details>;
}

export function EarlierTerms({ thread }: { thread: Thread }) {
  const older = pendingReplies(thread).slice(1);
  if (!older.length) return null;
  return <details className="mail-proof">
    <summary>{older.length === 1 ? "Check the earlier reply" : "Check " + older.length + " earlier replies"}</summary>
    <div className="stack">
      <p>Check whether earlier conditions still apply. Adding this quote will mark these messages as replaced.</p>
      {older.map((mail) => <Letter key={mail.id} mail={mail} label="Earlier"/>)}
    </div>
  </details>;
}
