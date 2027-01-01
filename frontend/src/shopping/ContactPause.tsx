import { useState } from "react";
import type { Plan } from "../garage/model";
import { Alert, dateTimeText, Modal } from "../garage/ui";
import { Original } from "./ReplyEvidence";
import type { Save } from "./connector";
import type { IncomingMail, Thread } from "./schema";
import { useMailTask } from "./tasks";
import { resumeContact } from "./workflow";

type Props = { plan: Plan; thread: Thread; mail: IncomingMail; disabled: boolean; save: Save };

export function ContactPause({ plan, thread, mail, disabled, save }: Props) {
  const [open, show] = useState(false);
  const [checked, check] = useState(false);
  const { run, busy, error, setError } = useMailTask();
  function close() {
    check(false);
    setError("");
    show(false);
  }
  return <div className="mail-warning stack">
    <strong>Contact paused</strong>
    <p>The dealer may have limited when or why you can write. You can check prices while this waits.
      Nothing resumes automatically.</p>
    <div><button className="text-btn" disabled={disabled} onClick={() => show(true)}>Review contact limit</button></div>
    {open && <Modal title="Review contact limit" eyebrow={thread.dealer} onClose={close} busy={busy}>
      <div className="modal-body stack">
        <p>Saved address <strong>{thread.recipient}</strong> · {thread.reference}</p>
        <p className="hint">From {mail.sender} · {dateTimeText(mail.receivedAt)}</p>
        {mail.subject && <b>{mail.subject}</b>}
        <Original mail={mail}/>
        <p>Keep this paused if you’re unsure. For a permanent stop, choose Keep paused, then Stop seller.
          A reply cannot change the saved address.</p>
        <label className="check-field">
          <input type="checkbox" checked={checked} disabled={busy || disabled} onChange={(e) => check(e.target.checked)}/>
          <span>I checked the original and can email this address within the dealer’s limits now.</span>
        </label>
        <p className="hint">This clears only this instruction. It won’t send an email or approve a price.</p>
        {error && <Alert>{error}</Alert>}
      </div>
      <footer className="modal-actions">
        <button className="btn ghost" disabled={busy} onClick={close}>Keep paused</button>
        <button className="btn primary" disabled={!checked || busy || disabled} onClick={() => void run(async () => {
          await save(resumeContact(plan, thread.listingId, mail.id));
          close();
        })}>Resume this contact</button>
      </footer>
    </Modal>}
  </div>;
}
