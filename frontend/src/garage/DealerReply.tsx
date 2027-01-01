import { useState } from "react";
import { ArrowLeft, Archive, CalendarClock, Check, ChevronRight, FilePenLine, MessageSquare, NotebookPen, PauseCircle } from "lucide-react";

import { useAction, type Commit } from "./actions";
import { canConfirm, currentRequest, recordResponse, trackedTarget, type ResponseKind } from "./contact";
import { recordDealerReply, replyWarning } from "./dealerNotes";
import { portable } from "./edition";
import { hasQuotePrice, noteLimit, offerLimit, type Listing, type Plan } from "./model";
import { Alert, Modal, money } from "./ui";
import { replyEvidence, replyReference } from "./replyIdentity";

type Props = {
  original: Plan; plans: Plan[]; entry: Listing; commit: Commit; stale: boolean;
  enterQuote?: () => void; exit: () => void; incoming?: string;
  exitLabel?: string; reselect?: () => void;
};

type Choice = ResponseKind | "note";

const options = {
  note: {
    Icon: NotebookPen, label: "Keep as private note", action: "Save private note",
    effect: "Leave the price and reminders unchanged.", notice: "Private note saved. Price unchanged.",
  },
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

export function DealerReply({ original, plans, entry, enterQuote, exit, incoming, commit, stale, exitLabel, reselect }: Props) {
  const [kind, choose] = useState<Choice>();
  const [note, edit] = useState("");
  const [verified, verify] = useState("");
  const { run, pending, error, setError } = useAction();
  const request = currentRequest(entry);
  const { quote } = entry.offer;
  const reference = replyReference(entry);
  const current = quote?.claimed_otd;
  const result = kind && options[kind];
  const full = kind === "sold" && (original.archive?.length ?? 0) >= offerLimit;
  const privateNote = kind === "note";
  const limit = privateNote || !request ? noteLimit : 500;
  const prefill = incoming && incoming.length <= noteLimit ? incoming : "";
  const dirty = note !== (privateNote ? prefill : "");
  const warning = kind && kind !== "closed" && (privateNote || !request) ? replyWarning(entry, kind, note) : "";
  const { conflicts, stockOnly, reused } = replyEvidence(plans, original.id, entry, incoming ?? "", note);
  const checkStock = !!stockOnly && !!kind && !privateNote;
  const checkIdentity = conflicts.length > 0 || reused || checkStock;
  const conflictKey = JSON.stringify([conflicts, reused, stockOnly]);
  const mismatched = checkIdentity && verified !== conflictKey;
  const blocked = pending || stale || full || mismatched || !!warning ||
    note.length > limit || (privateNote && !note.trim());
  const closing = kind === "closed" && !note.trim();

  function close(back: boolean) {
    if (dirty && !window.confirm("Discard the unsaved reply note?")) return;
    if (back && kind) {
      edit("");
      setError("");
      choose(undefined);
    } else if (back && reselect) reselect();
    else exit();
  }

  function save() {
    if (!kind || blocked) return;
    void run(async () => {
      const next = kind === "closed" || (request && kind !== "note")
        ? recordResponse(original, entry.offer.id, kind, note)
        : recordDealerReply(original, entry.offer.id, kind, note);
      await commit(next, closing ? "Follow-up closed. No reply text saved." : options[kind].notice);
    });
  }

  return <Modal key={kind ?? "choice"} eyebrow={entry.dealer} title={result?.label ?? "What did the dealer say?"}
    onClose={() => close(false)} onBack={() => close(true)} busy={pending} dirty={dirty}>
    <div className="modal-body stack">
      <div className="reply-car">
        <strong>{[entry.vehicle, entry.color, reference].filter(Boolean).join(" · ")}</strong>
        <span>{current ? `Current written total · ${money(current)}` : "No written total yet"}</span>
        {trackedTarget(request) && <span>You asked for {money(request?.target)}. A new price needs a revised quote.</span>}
      </div>
      {!kind && reselect && <button className="text-btn" onClick={reselect}>Choose another offer</button>}
      {incoming && <>
        <div className="stack reply-evidence">
          {privateNote && prefill ? <details className="disclosure"><summary>Incoming message</summary>
            <blockquote className="quote-text">{incoming}</blockquote>
          </details> : <div>
            <strong>Incoming message</strong>
            <blockquote className="quote-text">{incoming}</blockquote>
          </div>}
          {request && <details className="disclosure"><summary>Your request</summary>
            <blockquote className="quote-text">{request.body}</blockquote>
          </details>}
        </div>
        {!kind && <p className="hint">Check the dealer and vehicle. Use a revised quote for any change in price, dates, fees or conditions.</p>}
      </>}
      {original.shopping?.threads.some((t) => t.listingId === entry.offer.id && !t.closed) &&
        <p className="hint">Private notes don’t stop email. If this dealer asked for no more mail, choose Stop seller in Shopping inbox.</p>}
      {stale && <Alert>This {request ? "request" : "offer"} has changed. Reopen the offer before recording the reply.</Alert>}
      {kind && result && <>
        <p>{result.effect}{request && (privateNote ? " Keep waiting for a full reply." : " This completes your follow-up.")}</p>
        {privateNote && current && <p className="hint">Your saved {money(current)} stays in place. Use a revised quote to change the price.</p>}
        {kind === "confirmed" && <p className="hint">A confirmation doesn’t extend the price or verify missing details. Save any changed terms as a revised quote.</p>}
        {kind === "sold" && <p className="hint">Your quote and messages stay together. You can undo this from Archived offers.</p>}
        {kind === "withdrawn" && <p className="hint">The price leaves all comparisons, estimates and visit sheets. Request a new written price before using it again.</p>}
        {full && <Alert>The archive holds {offerLimit} vehicles. Free a spot in Archived offers first.</Alert>}
        {closing && <p className="example-note">You’re closing the follow-up without keeping the reply. Add a note to save the message.{incoming && " It will leave this inbox either way."}</p>}
        {incoming && (!note.trim() && incoming.length <= limit ?
          <button type="button" className="text-btn" disabled={pending}
            onClick={() => edit(incoming)}>Use message as note</button> :
          incoming.length > limit && <p className="hint">This message is longer than {limit.toLocaleString("en-US")} characters. Write a short note if needed. We won’t save a partial copy.</p>)}
        <label className="field">Private reply or note{!privateNote && " (optional)"}
          <textarea rows={5} value={note} disabled={pending} onChange={(event) => edit(event.target.value)}/>
        </label>
        {warning && <Alert>{warning}</Alert>}
        {note.length > limit && !warning && <Alert>Shorten this note to {limit} characters before saving.</Alert>}
        <p className="hint">Only this field goes into {privateNote || !request ? "private replies" : "message history"} and private backups.
          {" "}{portable ? "Use Save copy before closing this tab." : "This note stays on your device."} {note.length} of {limit.toLocaleString("en-US")} characters.</p>
      </>}
      {checkIdentity && <>
        <Alert>{conflicts.length ? <>Vehicle ID differs. The message mentions {conflicts.slice(0, 3).join(", ")}. Your {request ? "request" : "offer"} is for {reference}.</>
          : reused ? <>Another saved offer uses this stock number. Check the dealer and VIN before saving.</>
          : <>Stock {stockOnly} matches the ad. Check the dealer and VIN before changing this offer.</>}</Alert>
        <label className="check-field">
          <input type="checkbox" checked={!mismatched} disabled={pending}
            onChange={(e) => verify(e.target.checked ? conflictKey : "")}/>
          <span><strong>I checked the dealer and car</strong>I verified that this reply belongs to this offer.</span>
        </label>
      </>}
      {!kind && <div className="response-choices">
        {enterQuote && <button disabled={stale} onClick={enterQuote}>
          <FilePenLine/><span><strong>New or revised quote</strong>Check a written price and its conditions.</span><ChevronRight/>
        </button>}
        {(Object.keys(options) as Choice[]).map((value) => {
          if (value === "closed" && !request) return null;
          if (value === "confirmed" && !(request ? canConfirm(entry) : current)) return null;
          if (value === "withdrawn" && !hasQuotePrice(quote)) return null;
          const { Icon, label, effect } = options[value];
          return <button disabled={stale || mismatched} key={value} onClick={() => {
            edit(value === "note" ? prefill : "");
            choose(value);
          }}>
            <Icon/><span><strong>{label}</strong>{effect}</span><ChevronRight/>
          </button>;
        })}
      </div>}
      {error && <Alert>{error}</Alert>}
    </div>
    <footer className="modal-actions">
      {result ? <>
        <button className="btn ghost push-left" disabled={pending} onClick={() => close(true)}><ArrowLeft/>Back</button>
        <button className="btn primary" disabled={blocked} onClick={save}>
          {closing ? "Close without saving text" : result.action}
        </button>
      </> : <button className="btn ghost" onClick={() => close(false)}>
        {exitLabel || !request ? <><ArrowLeft/>{exitLabel ?? "Back to offer"}</> : <><CalendarClock/>Keep waiting</>}
      </button>}
    </footer>
  </Modal>;
}
