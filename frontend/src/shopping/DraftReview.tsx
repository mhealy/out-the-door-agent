import { useState } from "react";
import type { Plan } from "../garage/model";
import { Modal, Pending } from "../garage/ui";
import type { DraftItem } from "./attention";
import { Composer } from "./Composer";
import type { PrivateMailbox, Save } from "./connector";
import { latest, mailbox, sendBlock, unresolved } from "./workflow";

type Props = {
  items: DraftItem[]; plan: Plan; save: Save; api?: PrivateMailbox; canSend: boolean;
  close: () => void; notice: (text: string) => void; visit: (id: string) => void;
};

export function DraftReview({ items, plan, save, api, canSend, close, notice, visit }: Props) {
  // Freeze the buyer's initial set. Replies during review must never add a
  // new recipient to it. Each keyed composer starts with no approval.
  const [queue] = useState(items);
  const [day] = useState(() => new Date().toISOString().slice(0, 10));
  const [step, advance] = useState({ index: 0, revision: plan.revision });
  const item = queue[step.index];
  const thread = mailbox(plan).threads.find((t) => t.listingId === item.listingId);
  const label = "Draft " + (step.index + 1) + " of " + queue.length;

  function complete(saved: Plan, sent: boolean) {
    const box = mailbox(saved);
    const current = box.threads.find((t) => t.listingId === item.listingId);
    const status = current?.outgoing[0]?.status;
    const blocked = sent && (!current || unresolved(current) || status === "refused" || status === "discarded");
    if (blocked) {
      close();
      visit(item.listingId);
      notice("Draft review paused. Check the last submission.");
      return;
    }
    const next = queue[step.index + 1];
    if (!next) {
      close();
      notice("All " + queue.length + " drafts reviewed. See each dealer for the outcome.");
      return;
    }
    const upcoming = box.threads.find((t) => t.listingId === next.listingId);
    if (!upcoming || (latest(upcoming)?.id ?? null) !== next.source || sendBlock(saved, upcoming)) {
      close();
      notice("This purchase changed. Check your inbox before reviewing more drafts.");
      return;
    }
    advance({ index: step.index + 1, revision: saved.revision });
  }

  if (plan.revision < step.revision) return <Pending>Opening the next draft…</Pending>;
  if (!thread) return <Modal title="This conversation changed" onClose={close}>
    <div className="modal-body">Close this list and review the latest purchase.</div>
  </Modal>;
  return <Composer key={item.listingId} plan={plan} thread={thread} question={item.question}
    save={save} api={api} canSend={canSend} close={close} notice={notice} series={{ label, day, revision: step.revision, complete }}/>;
}
