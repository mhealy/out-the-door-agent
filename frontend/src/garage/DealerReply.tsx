import { useState } from "react";
import { ArrowLeft, Archive, CalendarClock, Check, ChevronRight, FilePenLine, MessageSquare, PauseCircle } from "lucide-react";

import { useAction, type Commit } from "./actions";
import { canConfirm, currentRequest, recordResponse, trackedTarget, type ResponseKind } from "./contact";
import { offerLimit, type Listing, type Plan } from "./model";
import { Alert, Modal, money } from "./ui";
import { mentionedReferences, referenceKey } from "./vehicleReference";

type Props = {
  original: Plan; entry: Listing; commit: Commit; stale: boolean;
  enterQuote: () => void; exit: () => void; incoming?: string;
};

const options = {
  confirmed: {
    Icon: Check, label: "Same terms", action: "Record confirmation",
    effect: "Keep the current quote, review status and expiry.", notice: "Confirmation saved. Quote unchanged.",
  },
  closed: {
    Icon: MessageSquare, label: "Message only", action: "Save message",
    effect: "Close the reminder without changing the listing or quote.", notice: "Message recorded. Follow-up closed.",
  },
  withdrawn: {
    Icon: PauseCircle, label: "Price withdrawn", action: "Withdraw price",
    effect: "Move the quote into history. Keep the car as a listing.", notice: "Price moved to history. Listing kept.",
  },
  sold: {
    Icon: Archive, label: "Vehicle sold", action: "Archive sold vehicle",
    effect: "Archive this vehicle and remove it from comparisons.", notice: "Sold vehicle archived. Restore it from Archived offers.",
  },
};

export function DealerReply({ original, entry, enterQuote, exit, incoming, commit, stale }: Props) {
  const [kind, choose] = useState<ResponseKind>();
  const [note, edit] = useState("");
  const [verified, verify] = useState(false);
  const { run, pending, error, setError } = useAction();
  const request = currentRequest(entry);
  const { quote, reference } = entry.offer;
  const current = quote?.claimed_otd;
  const result = kind && options[kind];
  const full = kind === "sold" && (original.archive?.length ?? 0) >= offerLimit;
  const conflicts = incoming && reference ? mentionedReferences(incoming).filter((id) => id !== referenceKey(reference)) : [];
  const mismatched = conflicts.length > 0 && !verified;
  const changed = !request || stale;
  const closing = kind === "closed" && !note.trim();
  function close(back: boolean) {
    if (note && !window.confirm("Discard the unsaved reply note?")) return;
    if (back && kind) {
      edit("");
      setError("");
      choose(undefined);
    } else exit();
  }
  function save() {
    if (!kind || changed || pending || full || mismatched) return;
    void run(async () => commit(recordResponse(original, entry.offer.id, kind, note),
      closing ? "Follow-up closed. No reply text saved." : options[kind].notice));
  }

  return <Modal key={kind ?? "choice"} eyebrow={entry.dealer} title={result?.label ?? "What did the dealer say?"}
    onClose={() => close(false)} onBack={() => close(true)} busy={pending} dirty={!!note}>
    <div className="modal-body stack">
      <div className="reply-car">
        <strong>{[entry.vehicle, entry.color, reference].filter(Boolean).join(" · ")}</strong>
        <span>{current ? `Current written total · ${money(current)}` : "No written total yet"}</span>
        {trackedTarget(request) && <span>You asked for {money(request?.target)}. A new price needs a revised quote.</span>}
      </div>
      {incoming && <>
        <div className="stack reply-evidence">
          <div>
            <strong>Incoming message</strong>
            <blockquote className="quote-text">{incoming}</blockquote>
          </div>
          {request && <details className="disclosure"><summary>Your request</summary>
            <blockquote className="quote-text">{request.body}</blockquote>
          </details>}
        </div>
        {conflicts.length > 0 && <>
          <Alert>Vehicle ID differs. The message mentions {conflicts.slice(0, 3).join(", ")}. Your request is for {reference}.</Alert>
          {!kind && <label className="check-field">
            <input type="checkbox" checked={verified} onChange={(e) => verify(e.target.checked)}/>
            <span><strong>I checked the dealer and car</strong>I verified that this reply belongs to this request.</span>
          </label>}
        </>}
        {!kind && <p className="hint">Check the original and confirm the dealer and vehicle. Use a revised quote for any change in price, dates, fees or conditions.</p>}
      </>}
      {changed && <Alert>This request has changed. Reopen the offer before recording the reply.</Alert>}
      {kind && result ? <>
        <p>{result.effect} This completes your follow-up.</p>
        {kind === "confirmed" && <p className="hint">A confirmation doesn’t extend the price or verify missing details. Save any changed terms as a revised quote.</p>}
        {kind === "sold" && <p className="hint">Your quote and messages stay together. You can undo this from Archived offers.</p>}
        {kind === "withdrawn" && <p className="hint">The price leaves all comparisons, estimates and visit sheets. Request a new written price before using it again.</p>}
        {full && <Alert>The archive holds {offerLimit} vehicles. Free a spot in Archived offers first.</Alert>}
        {closing && <p className="example-note">You’re closing the follow-up without keeping the reply. Add a note to save the message.{incoming && " It will leave this inbox either way."}</p>}
        {incoming && (!note.trim() && incoming.length <= 500 ?
          <button type="button" className="text-btn" disabled={pending}
            onClick={() => edit(incoming)}>Use message as note</button> :
          incoming.length > 500 && <p className="hint">This message is longer than 500 characters. Write a short note if needed. We won’t save a partial copy.</p>)}
        <label className="field">Private reply or note (optional)
          <textarea rows={4} maxLength={500} value={note} disabled={pending} onChange={(event) => edit(event.target.value)}/>
        </label>
        <p className="hint">Only text in this field goes into message history and private backups. This note stays on your device. {note.length} of 500 characters.</p>
      </> : <div className="response-choices">
        <button disabled={changed} onClick={enterQuote}>
          <FilePenLine/><span><strong>New or revised quote</strong>Check a written price and its conditions.</span><ChevronRight/>
        </button>
        {(Object.keys(options) as ResponseKind[]).map((value) => {
          if (value === "confirmed" && !canConfirm(entry) || value === "withdrawn" && !quote) return null;
          const { Icon, label, effect } = options[value];
          return <button disabled={changed || mismatched} key={value} onClick={() => choose(value)}>
            <Icon/><span><strong>{label}</strong>{effect}</span><ChevronRight/>
          </button>;
        })}
      </div>}
      {error && <Alert>{error}</Alert>}
    </div>
    <footer className="modal-actions">
      {result ? <>
        <button className="btn ghost push-left" disabled={pending} onClick={() => close(true)}><ArrowLeft/>Back</button>
        <button className="btn primary" disabled={pending || changed || full || mismatched} onClick={save}>
          {closing ? "Close without saving text" : result.action}
        </button>
      </> : <button className="btn ghost" onClick={() => close(false)}>{incoming ? <><ArrowLeft/>Back to inbox</> : <><CalendarClock/>Keep waiting</>}</button>}
    </footer>
  </Modal>;
}
