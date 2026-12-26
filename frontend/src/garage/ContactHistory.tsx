import { useState } from "react";
import { CalendarClock, ChevronDown, MailCheck, MessageSquareReply, Trash2 } from "lucide-react";
import { useAction, type Commit } from "./actions";
import {
  closeRequest, currentDraft, currentRequest, latestReply, moveReminder, replyResult, withMessage,
} from "./contact";
import type { Listing, Plan, Sent } from "./model";
import { useCalendarDay } from "./useCalendarDay";
import { Alert, dateText, money } from "./ui";
import { eligibleTotal, type Entry, type Panel } from "./workspace";

type Props = {
  entry: Entry; original: Plan; show: (panel: Panel | null) => void; commit: Commit;
};

function outcomeText(message: Sent, active: boolean) {
  switch (message.outcome?.kind) {
    case "reply": return "Reply saved";
    case "closed": return "Closed";
    case "replaced": return "Followed up";
    default: return active ? "Waiting for reply" : "Earlier vehicle";
  }
}

function ReplySummary({ entry }: { entry: Entry }) {
  const last = latestReply(entry);
  if (!last) return null;
  const result = replyResult(entry, eligibleTotal(entry.check));
  if (!result) return <p className="hint">{last.basePrice
    ? "Reply saved. Resolve the quote checks before comparing it with the earlier total."
    : "Reply saved. There was no comparable cash price when you made this request."}</p>;
  const { priceChange, targetGap } = result;
  return <section className="reply-summary">
    <h3><MailCheck size={18}/>Dealer reply</h3>
    <div className="detail-metrics">
      <span>Previous total<strong>{money(last.basePrice, true)}</strong></span>
      {last.target && <span>You offered<strong>{money(last.target, true)}</strong></span>}
      <span>New total<strong>{money(entry.check.calculated_total, true)}</strong></span>
    </div>
    <p>{priceChange === 0 ? "Same total" :
      `${money(Math.abs(priceChange) / 100, true)} ${priceChange < 0 ? "lower" : "higher"}`}
      {targetGap != null && ` · ${targetGap === 0 ? "Matches your offer" :
        money(Math.abs(targetGap) / 100, true) + (targetGap < 0 ? " below" : " above") + " your offer"}`}</p>
  </section>;
}

export function ContactHistory({ entry, original, show, commit }: Props) {
  const open = currentRequest(entry);
  const draft = currentDraft(entry, eligibleTotal(entry.check));
  const [due, setDue] = useState(open?.due ?? "");
  const [note, setNote] = useState("");
  const { run, pending, error } = useAction();
  const today = useCalendarDay("local");
  if (!entry.draft && !entry.messages?.length) return null;
  function store(next: Listing, message: string) {
    void run(() => commit(withMessage(original, next), message));
  }
  function remove(message?: Sent) {
    if (!window.confirm(message ? "Delete this recorded message and its reminder from the purchase?" :
      "Discard the saved draft?")) return;
    if (message) {
      store({ ...entry, messages: entry.messages!.filter((m) => m.id !== message.id) }, "Message deleted.");
    } else {
      store({ ...entry, draft: undefined }, "Draft discarded.");
    }
  }
  return <section className="stack correspondence">
    <ReplySummary entry={entry}/>
    {open && <div className="inset stack">
      <div className="split">
        <h3><CalendarClock size={18}/>Waiting for a reply</h3>
        <button className="text-btn" disabled={pending} onClick={() => show({
          kind: "offer", listing: entry, original, revision: !!entry.offer.quote, quote: true, reply: true,
        })}><MessageSquareReply/>Enter dealer reply</button>
      </div>
      <p className="hint">Sent {dateText(open.sentAt)}{open.target ? ` · Asked for ${money(open.target, true)} out the door` : ""}</p>
      <div className="button-line">
        <label className="field">Follow-up date
          <input type="date" value={due} min={today} max="9999-12-31" disabled={pending}
            onChange={(e) => setDue(e.target.value)}/>
        </label>
        <button className="btn ghost" disabled={pending || !due || due < today || due === open.due}
          onClick={() => store(moveReminder(entry, due), "Follow-up date updated.")}>Move reminder</button>
      </div>
      <details className="disclosure">
        <summary>Close without a new quote <ChevronDown size={16}/></summary>
        <div className="stack">
          <label className="field">Private note (optional)
            <textarea maxLength={500} rows={2} placeholder="For example, the vehicle sold." value={note}
              onChange={(e) => setNote(e.target.value)}/>
          </label>
          <button className="btn ghost" disabled={pending} onClick={() =>
            store(closeRequest(entry, "closed", new Date().toISOString(), note.trim()), "Follow-up closed.")}>Close follow-up</button>
        </div>
      </details>
    </div>}
    {entry.draft && <details className="disclosure">
      <summary>{draft ? "Saved draft" : "Earlier draft · Offer has changed"} <ChevronDown size={16}/></summary>
      <div className="stack">
        <p className="hint">{entry.draft.dealer} · {entry.draft.vehicle} · {dateText(entry.draft.at)}</p>
        <p className="quote-text">{entry.draft.body}</p>
        <button className="text-btn" disabled={pending} onClick={() => remove()}><Trash2/>Discard draft</button>
      </div>
    </details>}
    {!!entry.messages?.length && <details className="disclosure">
      <summary>Message history ({entry.messages.length}) <ChevronDown size={16}/></summary>
      <div className="stack">{entry.messages.map((message) => <article className="stack" key={message.id}>
        <h4>{dateText(message.sentAt)} · {outcomeText(message, open?.id === message.id)}</h4>
        <p className="hint">{[message.dealer, message.vehicle, message.reference].filter(Boolean).join(" · ")}</p>
        <p className="quote-text">{message.body}</p>
        {message.outcome?.note && <p className="notes">Private note · {message.outcome.note}</p>}
        <button className="text-btn" disabled={pending} onClick={() => remove(message)}><Trash2/>Delete message</button>
      </article>)}</div>
    </details>}
    {error && <Alert>{error}</Alert>}
  </section>;
}
