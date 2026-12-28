import { useState } from "react";
import { CalendarCheck, ChevronLeft, Save } from "lucide-react";
import { useAction, type Commit } from "./actions";
import { addDays, counterAmount, currentDraft, currentRequest, dayHere, draftSnapshot, logSent, saveDraft, withMessage } from "./contact";
import { amountSchema, cents, exampleId, messageLimit, type Draft } from "./model";
import { DraftDownload } from "./DraftDownload";
import { savedMatchCurrent } from "./priceGap";
import { useCalendarDay } from "./useCalendarDay";
import { Alert, CopyButton, Modal, MoneyField, money } from "./ui";
import { dealerMessage } from "./dealerMessage";
import { eligibleTotal, type Entry, type Panel } from "./workspace";

type Props = {
  panel: Extract<Panel, { entry: Entry }>;
  entries: Entry[];
  show: (panel: Panel | null) => void;
  commit: Commit;
  affected: string[];
  stale: boolean;
};

export default function DraftMessage({ panel, show, stale, commit, entries, affected }: Props) {
  const { entry, original } = panel;
  const sample = original.id === exampleId;
  const total = eligibleTotal(entry.check);
  const existing = currentDraft(entry, total);
  const match = entry.draft ? undefined : panel.priceMatch;
  const source = match && original.listings.find(({ offer }) => offer.id === match.id);
  const reference = existing?.match ?? (source && { id: source.offer.id, basis: source.quoteAt ?? source.updated });
  const [own, detach] = useState(false);
  const waiting = currentRequest(entry);
  const initial = !entry.offer.quote;
  const goal = match ? "counter" : waiting ? "followup" : initial || entry.check.issues.length ? "clarify" :
    Number(entry.check.subtotals.addon) || Number(entry.check.budget_remaining) < 0 ? "negotiate" : "confirm";
  const [purpose, setPurpose] = useState<Draft["goal"]>(existing?.goal ?? goal);
  const initialTarget = existing?.target ?? match?.total ?? "";
  const [target, setTarget] = useState(initialTarget);
  const [edited, setEdited] = useState<string | undefined>(existing?.body);
  const [sent, setSent] = useState(false);
  const today = useCalendarDay("local");
  const [due, setDue] = useState(() => addDays(today, 2));
  const { run, pending, error } = useAction();
  const counter = purpose === "counter";
  const template = dealerMessage(entry, purpose, target);
  const body = edited ?? template;
  const dirty = own || edited !== existing?.body || target !== initialTarget || purpose !== (existing?.goal ?? goal);
  const candidate = counter ? counterAmount(body, total) : null;
  const mismatch = counter && !!template && !!body.trim() && (!candidate || cents(candidate) !== cents(target));
  const matching = !own && counter && !!reference && amountSchema.safeParse(target).success && cents(target) === cents(initialTarget);
  const pendingReply = affected.includes(entry.offer.id) || !!(reference && affected.includes(reference.id));
  const recheck = matching && (pendingReply || savedMatchCurrent(entry, entries, original.budget) === false);
  const valid = !!template && !!body.trim() && body.length <= 6000 && !mismatch && !recheck;
  const full = entry.messages?.length === messageLimit;

  function exit(back: boolean) {
    if (dirty && !window.confirm("Discard unsaved edits to this draft?")) return;
    show(back ? { kind: "details", original, entry } : null);
  }
  function resetTemplate() {
    if (edited !== undefined && edited !== template &&
        !window.confirm("Replace the text in the editor with a new draft?")) return false;
    setEdited(undefined);
    setSent(false);
    return true;
  }
  function store() {
    if (stale || sample || !valid || pending || (sent && (full || !due || due < dayHere()))) return;
    if (entry.draft && !existing && !window.confirm("Replace the draft saved for the earlier offer?")) return;
    void run(async () => {
      const snapshot = draftSnapshot(entry, total, purpose, body, counter ? target : null);
      const updated = sent ? logSent(entry, snapshot, due) : saveDraft(entry,
        matching ? { ...snapshot, match: reference } : snapshot);
      await commit(withMessage(original, updated), sent ? "Message recorded. Follow-up added." : "Draft saved.");
    });
  }

  return <Modal title={existing ? "Resume draft" : initial && !waiting ? "Request a quote" : "Draft a message"}
    eyebrow={entry.dealer} onClose={() => exit(false)} dirty={dirty} busy={pending} wide>
    <div className="modal-body stack message-editor">
      {sample && <p className="example-note">Sample dealer · Practice draft</p>}
      {stale && <Alert>The offer has changed or its checks are out of date. Reopen the offer before using this draft.</Alert>}
      {entry.draft && !existing && <p className="example-note">The saved draft used an earlier offer. You can review it in the offer history.</p>}
      {(!initial || waiting || purpose === "followup") &&
        <div className={counter ? "fields two" : ""}>
          <label className="field">Message goal
            <select value={purpose} disabled={pending || stale} onChange={(e) => {
              if (resetTemplate()) setPurpose(e.target.value as Draft["goal"]);
            }}>
              {(initial || entry.check.issues.length > 0 || purpose === "clarify") &&
                <option value="clarify">{initial ? "Request an itemized quote" : "Clarify missing details"}</option>}
              {!initial && <option value="negotiate">Negotiate the price</option>}
              {total && <option value="counter">Make a counteroffer</option>}
              {!initial && <option value="confirm">Confirm final terms</option>}
              {(waiting || purpose === "followup") && <option value="followup">Follow up on my request</option>}
            </select>
          </label>
          {counter && <MoneyField label="My out-the-door offer" value={target} positive required
            disabled={pending || stale} placeholder="Choose a lower amount" onChange={(amount) => {
              if (resetTemplate()) setTarget(amount);
            }}/>}
        </div>}
      {pendingReply && <p className="example-note">A reply may affect these figures. Review it before using this message.</p>}
      {counter && !mismatch && !recheck && <p className="hint">{matching
        ? (existing ? "This still matches the other written price." : "This matches the other written price.") +
          " You can change it. The draft leaves out the other dealer and your budget."
        : `Enter an amount below the reviewed total of ${money(total, true)}. Your budget stays out of the draft.`}</p>}
      {recheck && !stale && !mismatch && <section className="inset stack" role="status">
        <h3>Recheck this price match</h3>
        <p>{pendingReply ? "Check the outstanding reply before matching prices." : "The competing quote changed or no longer qualifies."} Your draft is intact. Compare the latest offers, enter a different amount or keep this as your own proposal.</p>
        <button type="button" className="btn tinted" disabled={pending}
          onClick={() => { detach(true); setSent(false); }}>Use {money(target, true)} as my own offer</button>
      </section>}
      {counter && existing && !reference && <p className="example-note">Saved counteroffers keep your chosen amount. Recheck any price you were matching against the latest quotes.</p>}
      {counter && !mismatch && original.budget && amountSchema.safeParse(target).success && cents(target) > cents(original.budget) &&
        <p className="example-note">This counteroffer would still be {money((cents(target) - cents(original.budget)) / 100)} over your budget.</p>}
      {template && <label className="field">Your draft
        <textarea rows={12} value={body} maxLength={6000} readOnly={pending || stale}
          onChange={(event) => { setEdited(event.target.value); setSent(false); }} />
      </label>}
      {mismatch && <section className="inset stack" role="status" id="draft-amount" tabIndex={-1}>
        <h3>Check the amount</h3>
        <p>The amount to track is {money(target, true)}. {candidate
          ? "The draft shows a different price. Choose which amount to use or edit the message."
          : "Use one clear dollar amount below the quote, or keep the message without tracking a price."}</p>
        <div className="button-line">
          {candidate && <button type="button" className="btn tinted" disabled={pending || stale}
            onClick={() => { setTarget(candidate); setSent(false); }}>Track {money(candidate, true)}</button>}
          <button type="button" className="text-btn" disabled={pending || stale}
            onClick={() => { setEdited(body); setPurpose("negotiate"); setSent(false); }}>
            Keep text without tracking a price
          </button>
        </div>
      </section>}
      <p className="hint">Edit and copy the message to your own email or texts. OutTheDoor never sends it.{!sample && " Saved messages are private to this purchase and its backups."}</p>
      {valid && !stale && !sent && <DraftDownload body={body} disabled={pending}/>}
      {!sample && full && <p className="example-note">This offer has {messageLimit} recorded messages. Delete an old message in its history to record another.</p>}
      {!sample && !stale && valid && !full && <>
        <label className="check-field">
          <input type="checkbox" checked={sent} disabled={pending} onChange={(e) => setSent(e.target.checked)}/>
          <span><strong>I sent this message myself</strong>Record it and add a follow-up in the garage.</span>
        </label>
        {sent && <div className="inset stack">
          <label className="field">Follow-up date
            <input type="date" min={today} max="9999-12-31" value={due} required disabled={pending} onChange={(e) => setDue(e.target.value)}/>
          </label>
          {due && due < today && <Alert>Choose today or a later follow-up date.</Alert>}
          <p className="hint">{waiting && "This replaces the previous reminder. "}Check the garage for replies you need to follow up on. No notifications are sent.</p>
        </div>}
      </>}
      {error && <Alert>{error}</Alert>}
    </div>
    <footer className="modal-actions">
      <button className="btn ghost push-left" disabled={pending} onClick={() => exit(true)}><ChevronLeft />Offer</button>
      {!stale && mismatch && <button className="btn primary" onClick={() => {
        const notice = document.getElementById("draft-amount");
        notice?.focus({ preventScroll: true });
        notice?.scrollIntoView({ block: "center" });
      }}>Check amount</button>}
      {!stale && valid && <>
        {!sample && <button className={sent ? "btn primary" : "btn tinted"} disabled={pending || (sent && (!due || due < today || full))} onClick={store}>
          {sent ? <><CalendarCheck/>Record as sent</> : <><Save/>Save draft</>}
        </button>}
        {!sent && <CopyButton value={body} label="Copy message"/>}
      </>}
    </footer>
  </Modal>;
}
