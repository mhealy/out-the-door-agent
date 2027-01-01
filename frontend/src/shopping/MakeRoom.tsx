import { useMemo, useState } from "react";
import { Inbox } from "lucide-react";
import { Alert, dateTimeText, Modal } from "../garage/ui";
import type { Plan } from "../garage/model";
import type { Save } from "./connector";
import { clearable, clearAside, textUsed } from "./mailSpace";
import { clearedLimit, heldLimit, replyLimit, textLimit, type Shopping } from "./schema";
import { useMailTask } from "./tasks";

export function MailSpace({ box, busy, open }: { box: Shopping; busy: boolean; open: () => void }) {
  if (box.mode !== "manual" && box.mode !== "connected") return null;
  const used = textUsed(box);
  const full = box.threads.find((t) => t.messages.length >= replyLimit);
  if (box.held.length < heldLimit - 12 && used < textLimit * .75 && !full) return null;
  const room = clearedLimit - (box.cleared?.records.length ?? 0);
  const count = clearable(box).length;
  return <section className="mail-warning mail-space" aria-label="Inbox space">
    <div className="mail-hold">
      <span><Inbox size={18}/> {box.held.length} of {heldLimit} held messages</span>
      {!!room && !!count && <button className="btn ghost" disabled={busy} onClick={open}>Make room</button>}
    </div>
    {full && <p>{full.dealer} has reached {replyLimit} replies. Read further replies in your original mailbox.</p>}
    {used >= textLimit * .75 && <p>Mail uses {Math.floor(used / textLimit * 100)}% of the 2 million character limit.</p>}
    {!!room && !!count ? <p>Clear local copies of unrelated mail you already set aside. Originals stay in your mailbox.</p>
      : <p>{room ? "No copies are eligible to clear. Review undecided mail first." :
        "This purchase already remembers 500 cleared messages."} Check remaining replies in your mail app.</p>}
  </section>;
}

export function MakeRoom({ plan, save, close, notice }: {
  plan: Plan; save: Save; close: () => void; notice: (message: string) => void;
}) {
  const [revision] = useState(plan.revision);
  const [picked, select] = useState<string[]>([]);
  const [checked, confirm] = useState(false);
  const { run, busy, error } = useMailTask();
  const box = plan.shopping!;
  const items = useMemo(() => clearable(box), [box]);
  const room = clearedLimit - (box.cleared?.records.length ?? 0);
  const stale = plan.revision !== revision;
  function choose(ids: string[]) {
    select(ids);
    confirm(false);
  }
  return <Modal title="Make room" eyebrow="Messages kept aside" busy={busy} onClose={close}>
    <div className="modal-body stack">
      <p>Clear selected copies from this purchase permanently. Originals in your mailbox and earlier backups stay as they are.</p>
      <p className="hint">Private codes stay in this purchase and future backups to recognize duplicates and protect addresses.
        Someone with a backup could test a guessed address.</p>
      {room < items.length && <p className="mail-warning">You can clear {room} more before reaching 500 for this purchase.</p>}
      <div className="mail-hold">
        <strong role="status">{picked.length} of {items.length} selected</strong>
        {picked.length ? <button className="text-btn" disabled={busy} onClick={() => choose([])}>Deselect all</button>
          : items.length <= room && <button className="text-btn" disabled={busy || stale}
            onClick={() => choose(items.map(({ message }) => message.id))}>Select all {items.length}</button>}
      </div>
      <fieldset className="mail-choices" disabled={busy || stale}>
        <legend className="sr-only">Check messages to clear</legend>
        {items.map(({ message: m }) => {
          const selected = picked.includes(m.id);
          return <div key={m.id}>
            <label className="check-field">
              <input type="checkbox" disabled={!selected && picked.length >= room} checked={selected}
                onChange={() => choose(selected ? picked.filter((id) => id !== m.id) : [...picked, m.id])}/>
              <span><strong>{m.subject || "No subject"}</strong>{m.sender}<br/>{dateTimeText(m.date ?? m.receivedAt)}</span>
            </label>
            <details><summary>Read copy</summary><p>{m.body}</p>{m.alternative && <p>Other version<br/>{m.alternative}</p>}</details>
          </div>;
        })}
      </fieldset>
      <label className="check-field">
        <input type="checkbox" disabled={!picked.length || busy || stale} checked={checked} onChange={(e) => confirm(e.target.checked)}/>
        <span>I checked the selected messages. They’re unrelated to this purchase and contain no contact requests.</span>
      </label>
      {stale && <Alert>The inbox changed. Close this window and review the latest messages.</Alert>}
      {error && <Alert>{error}</Alert>}
    </div>
    <footer className="modal-actions">
      <button className="btn ghost" disabled={busy} onClick={close}>Cancel</button>
      <button className="btn primary" disabled={busy || stale || !picked.length || !checked} onClick={() => void run(async () => {
        await save(clearAside(plan, picked));
        close();
        notice((picked.length === 1 ? "1 local copy cleared." : picked.length + " local copies cleared.") +
          (box.more ? " Check the next batch to finish." : ""));
      })}>Clear selected copies</button>
    </footer>
  </Modal>;
}
