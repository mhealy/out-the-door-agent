import { useState } from "react";
import { createPortal } from "react-dom";
import { Pencil } from "lucide-react";
import type { Plan } from "../garage/model";
import { Alert, Modal } from "../garage/ui";
import { canCorrectEmail, correctEmail } from "./addresses";
import type { PrivateMailbox, Save } from "./connector";
import { useMailTask } from "./tasks";
import { getThread, mailbox } from "./workflow";

type Props = {
  plan: Plan; id?: string; api?: PrivateMailbox; disabled: boolean;
  save: Save; notice: (text: string) => void;
};

export function AddressEdit({ plan, id, api, save, notice, disabled }: Props) {
  const [version, open] = useState<number>();
  const [next, edit] = useState("");
  const [confirmed, confirm] = useState(false);
  const { busy, error, setError, run } = useMailTask();
  const box = mailbox(plan);
  const thread = id ? getThread(plan, id) : undefined;
  if (!canCorrectEmail(plan, id) || (box.mode === "connected" && !api)) return null;
  const saved = thread?.recipient ?? box.address;
  const changed = version !== plan.revision;
  const close = () => open(undefined);
  const title = thread ? "Edit dealer email" : "Edit shopping email";
  return <>
    <button type="button" className="text-btn mail-address-edit" aria-label={title} disabled={disabled}
      onClick={() => { edit(""); confirm(false); setError(""); open(plan.revision); }}>
      <Pencil aria-hidden/>Edit
    </button>
    {version !== undefined && createPortal(
      <Modal title={title} eyebrow={thread ? thread.dealer + " · " + thread.reference : plan.name} busy={busy} onClose={close}>
        <form onSubmit={(e) => {
          e.preventDefault();
          if (busy || disabled || changed || !confirmed) return;
          void run(async () => {
            const updated = await correctEmail(plan, next, id, api?.status);
            await save(updated);
            close();
            notice("Address saved. Review the address on any draft before sending.");
          });
        }}>
          <div className="modal-body stack">
            <div><p className="hint">Current address</p><strong>{saved}</strong></div>
            <label className="field">New email address
              <input type="email" required maxLength={254} autoComplete="off" disabled={busy}
                value={next} onChange={(event) => { edit(event.target.value); confirm(false); setError(""); }}/>
            </label>
            <p>{thread ? "Verify the address on the dealer’s own site." :
              "Use a separate mailbox you own. Once paired, this account stays with your purchase."}
              {api && " If you already chose Check before sending, the server has locked this address."}</p>
            <p className="hint">Saved draft text stays the same. Downloaded files still use the old address.</p>
            <label className="check-field"><input type="checkbox" checked={confirmed} disabled={busy || !next.trim()}
              onChange={(event) => confirm(event.target.checked)}/>
              <span>{thread ? "I verified this address independently and haven’t contacted this seller yet." :
                "I own this mailbox and haven’t started emailing dealers for this purchase."}</span>
            </label>
            {changed ? <Alert>The purchase changed. Close and check the latest address.</Alert> : error && <Alert>{error}</Alert>}
          </div>
          <footer className="modal-actions">
            <button type="button" disabled={busy} className="btn ghost" onClick={close}>Cancel</button>
            <button type="submit" disabled={busy || disabled || changed || !confirmed} className="btn primary">
              {busy ? "Checking…" : "Save address"}
            </button>
          </footer>
        </form>
      </Modal>, document.body)}
  </>;
}
