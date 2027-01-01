import { useState } from "react";
import { MailWarning } from "../garage/MailWarning";
import { ReferenceMismatch } from "../garage/ReferenceMismatch";
import type { Decision } from "./review";
import { MailText } from "./MailText";
import type { Plan } from "../garage/model";
import { Alert, dateTimeText } from "../garage/ui";
import type { Save } from "./connector";
import type { IncomingMail, Thread } from "./schema";
import { useMailTask } from "./tasks";
import { missingFile } from "./fileHint";
import { fileSections } from "./fileSections";
import { versionCandidate } from "./versions";
import { checkEarlier, checkVersions, pendingReplies } from "./workflow";

export function ReplyMismatch({ decision, zip }: { decision?: Decision; zip?: string }) {
  if (decision?.vinChange) return <ReferenceMismatch inbox {...decision.vinChange}/>;
  const other = decision?.otherZip;
  if (!zip || !other) return null;
  const marked = (value: string) => [...value].map((digit, index) =>
    zip[index] === other[index] ? digit : <mark key={index}>{digit}</mark>);
  return <div className="mail-zip" role="group" aria-label="ZIP comparison">
    <dl>
      <div><dt>Your ZIP</dt><dd>{marked(zip)}</dd></div>
      <div><dt>In the reply</dt><dd>{marked(other)}</dd></div>
    </dl>
  </div>;
}

export function AsideButton({ disabled, open }: { disabled: boolean; open: () => void }) {
  return <button type="button" disabled={disabled} className="text-btn" onClick={open}>
    Review before setting aside
  </button>;
}

export function Original({ mail }: { mail: IncomingMail }) {
  const parts = fileSections(mail);
  return <>
    {mail.autoReply && <p className="hint">The sender marked this as an automatic reply.</p>}
    {mail.htmlWarning && <p className="mail-warning"><MailWarning warning={mail.htmlWarning}/></p>}
    {mail.body && <MailText label="Original email text">{mail.body}</MailText>}
    {mail.alternative && <>
      <strong>Other version of this email</strong>
      <MailText label="Other version of email">{mail.alternative}</MailText>
    </>}
    {mail.versionsCheckedAt && <p className="hint">Email versions checked by you · {dateTimeText(mail.versionsCheckedAt)}</p>}
    {mail.fileReview ? <>
      <strong>{mail.fileReview.text ? "Attachment text checked by you" : "You confirmed no terms in the attachments"}</strong>
      {parts ? parts.map((value, index) => <div className="mail-prior stack" key={index}>
        <b>File {index + 1}{!value && " · No terms"}</b>
        {value && <MailText label="Checked file text">{value}</MailText>}
      </div>) : mail.fileReview.text && <MailText label="Checked attachment text">{mail.fileReview.text}</MailText>}
      <p className="hint">{!mail.attachments ? "Missing file supplied by you" : mail.byHand ? "Checked with original" : mail.attachments + " checked"} · {dateTimeText(mail.fileReview.at)}</p>
    </> : missingFile(mail) ? <p className="hint">This email mentions an attachment. No file arrived with it.</p> :
      !!mail.attachments && <p className="hint">{mail.byHand
      ? "Check the original for files. Pasting only saved the text." : "Attachments to check · " + mail.attachments}</p>}
    {mail.matchedAt && <p className="hint">Filed by you {dateTimeText(mail.matchedAt)}
      {mail.replyTo && " · Original Reply-To " + mail.replyTo}</p>}
    <p className="hint">{mail.byHand ? "Pasted by you" : "Sender and date are unverified"} · Saved {dateTimeText(mail.receivedAt)}</p>
  </>;
}

export function CheckVersions({ plan, thread, mail, save, allowed, aside }: {
  plan: Plan; thread: Thread; mail: IncomingMail; save: Save;
  allowed: boolean; aside: () => void;
}) {
  const [checked, confirm] = useState(false);
  const { busy, error, run } = useMailTask();
  const candidate = versionCandidate(mail);
  const files = !!mail.attachments || missingFile(mail);
  if (mail.htmlWarning) return <section className="mail-focus stack is-held">
    <h3>Check the original email</h3>
    <p>This price is on hold. Check your mailbox, then add a new reply with the complete current terms in plain text.</p>
    <b>{mail.subject || "No subject"} · {mail.sender}</b>
    <Original mail={mail}/>
    {!missingFile(mail) && <AsideButton disabled={busy} open={aside}/>}
  </section>;
  return <section className="mail-focus stack is-held">
    <h3>Check both versions</h3>
    <p>The plain text and HTML in this email differ. This price is on hold.</p>
    <b>{mail.subject || "No subject"} · {mail.sender}</b>
    <strong>Plain text</strong>
    <MailText label="Plain email text">{mail.body}</MailText>
    <strong>Text from HTML</strong>
    <MailText label="Email text from HTML">{mail.alternative ?? ""}</MailText>
    {candidate && allowed ? <>
      {candidate.kind === "current" ? <>
        <strong>Matching reply above the quoted messages</strong>
        <MailText label="Matching top reply">{candidate.text}</MailText>
      </> : candidate.kind === "wrapped" ? <p>The same words wrap differently. We’ll check the plain text with the quoted messages included.</p>
        : candidate.kind === "formatted" ? <p>The formatting differs. We’ll keep the full plain text, including all signs and links.</p>
        : <p>The {candidate.kind === "html" ? "HTML" : "plain text"} version includes all the lines in the other version.
        We’ll use the longer text, including any extra conditions.</p>}
      <label className="check-field">
        <input type="checkbox" disabled={busy} checked={checked} onChange={(event) => confirm(event.target.checked)}/>
        <span>I checked both versions against the original. The selected text has all current terms from the email.</span>
      </label>
      <p className="hint">{files ? "You’ll check the attachments next." :
        "The app server will check this text and the subject."} No message is sent.</p>
      <button className="btn primary" disabled={busy || !checked} onClick={() => void run(async () => {
        await save(checkVersions(plan, thread.listingId, mail.id));
      })}>{files ? "Confirm email text" : "Check complete text"}</button>
    </> : <p>Verify the terms in the original mailbox. If they disagree, get one complete quote from the dealer.
      Add it as a new reply before relying on a price.</p>}
    {error && <Alert>{error}</Alert>}
    {!missingFile(mail) && <AsideButton disabled={busy} open={aside}/>}
  </section>;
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
