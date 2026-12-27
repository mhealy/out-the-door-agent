import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ClipboardCheck, FolderPlus, Mail, Pencil } from "lucide-react";

import type { Commit } from "./actions";
import type { Incoming } from "./incoming";
import { compare } from "./api";
import { blankListing, blankQuote, quoteSchema, type Listing, type Plan } from "./model";
import { QuickResult } from "./QuickResult";
import { QuickSave } from "./QuickSave";
import { QuoteFields } from "./QuoteFields";
import { QuoteSource } from "./QuoteSource";
import { Alert, Modal, Pending } from "./ui";
import { useCalendarDay } from "./useCalendarDay";
import "./quick.css";

const titles = {
  text: "Check a quote",
  figures: "Check the figures",
  result: "Quote check",
  save: "Save to garage",
};
type Props = {
  original: Plan; plans: Plan[]; close: () => void; commit: Commit; inbox: () => void; incoming?: Incoming;
};

export default function QuickCheck({ original, plans, close, commit, inbox, incoming }: Props) {
  const [stage, setStage] = useState<keyof typeof titles>("text");
  const [busy, setBusy] = useState(false);
  const [item, setItem] = useState(() => {
    const listing = blankListing();
    if (incoming) listing.offer.quote = { ...blankQuote(), source: incoming.text };
    return listing;
  });
  const [revision, setRevision] = useState(0);
  const [message, editMessage] = useState<string>();
  const [notes, setNotes] = useState<string[]>([]);
  const [error, setError] = useState("");
  const container = useRef<HTMLDivElement>(null);
  const quote = item.offer.quote ?? blankQuote();
  const dirty = incoming
    ? !!revision || !!item.offer.reference || item.offer.quote?.source !== incoming.text || stage === "figures"
    : !!(item.offer.quote || item.offer.reference);
  const day = useCalendarDay("utc");
  // Use a random ID and counter instead of dealer text as the cache key.
  const result = useQuery({
    queryKey: ["temporary-check", item.offer.id, revision, day],
    queryFn: ({ signal }) => compare({ ...original, listings: [item], budget: null }, signal),
    enabled: stage === "result", retry: false, gcTime: 0, staleTime: Infinity,
  });

  useEffect(() => {
    const modal = container.current?.closest("dialog");
    modal?.scrollTo(0, 0);
    modal?.focus({ preventScroll: true });
  }, [stage]);

  function go(next: keyof typeof titles) {
    setError("");
    setStage(next);
  }
  function check(next: Listing, remarks: string[]) {
    const parsed = quoteSchema.safeParse(next.offer.quote);
    if (!parsed.success) {
      setError("Check each amount, item name and date before continuing.");
      return;
    }
    setItem({ ...next, offer: { ...next.offer, quote: { ...parsed.data, reviewed: false } } });
    setNotes(remarks);
    editMessage(undefined);
    setRevision((current) => current + 1);
    go("result");
  }
  function toSource() {
    go("text");
  }

  function leave() {
    if (!dirty || window.confirm(incoming
      ? "Discard this check? The original message will stay in the inbox."
      : "Close and discard this temporary quote check?")) close();
  }
  return <Modal title={titles[stage]} eyebrow={incoming ? "Inbox · Review before saving" : "Temporary check"}
    busy={busy} dirty={dirty} wide={stage !== "save"}
    onBack={stage === "text" ? undefined : stage === "save" ? () => go("result") : toSource}
    onClose={leave}>
    {/* Keep the original scan and word coordinates available on Back. */}
    <div ref={container} hidden={stage !== "text"}>
      <div className="modal-body stack">
        {incoming ? <>
          <button className="text-btn" disabled={busy} onClick={leave}><ArrowLeft/>Back to inbox</button>
          <p>Check the text against the dealer’s original. Remove private details and keep all price conditions. Saving an offer will remove this message from the inbox.</p>
        </> : <p>Check the math and conditions in one dealer reply. Nothing is saved until you choose to keep the offer.</p>}
        <QuoteSource instant listing={{ ...item, offer: { ...item.offer, reference: "" } }}
          onText={(source) => {
            setError("");
            setItem({ ...item, offer: { ...item.offer, reference: "", quote: { ...blankQuote(), source } } });
            setNotes([]);
          }}
          onApply={(next, reading) => check(next, reading.notes)} busy={busy} setBusy={setBusy}/>
        {error && <Alert>{error}</Alert>}
        <div className="button-line">
          <button className="text-btn" disabled={busy} onClick={() => {
            if (container.current?.querySelector("textarea")?.reportValidity()) go("figures");
          }}><Pencil/>{revision ? "Edit figures" : "Enter figures manually"}</button>
          {!incoming && !dirty && (!!original.revision || (!original.name && !original.budget && !original.location)) &&
            <button className="text-btn" disabled={busy} onClick={inbox}><Mail/>Email or assistant update</button>}
          {revision > 0 && <p className="hint">Checking the text again replaces your worksheet with a fresh reading.</p>}
        </div>
      </div>
    </div>
    {stage === "figures" && <form onSubmit={(event) => {
      event.preventDefault();
      check(item, notes);
    }}>
      <div className="modal-body stack">
        <label className="field">VIN or stock number (optional)
          <input maxLength={60} autoComplete="off" value={item.offer.reference}
            onChange={(event) => setItem({ ...item, offer: { ...item.offer, reference: event.target.value } })}/>
        </label>
        <QuoteFields review={false} quote={quote} change={(patch) => {
          setError("");
          setItem({ ...item, offer: { ...item.offer, quote: { ...quote, ...patch, reviewed: false } } });
        }}/>
        {quote.source && <details className="disclosure">
          <summary>Dealer text</summary><blockquote className="quote-text">{quote.source}</blockquote>
        </details>}
        {error && <Alert>{error}</Alert>}
      </div>
      <footer className="modal-actions">
        <button className="btn ghost push-left" type="button" onClick={toSource}><ArrowLeft/>Back to text</button>
        <button className="btn primary" disabled={!item.offer.quote}><ClipboardCheck/>Check figures</button>
      </footer>
    </form>}
    {stage === "result" && <>
      <div className="modal-body stack" aria-live="polite">
        {result.isPending ? <Pending>Checking this quote…</Pending> : result.error ? <>
          <Alert>{result.error.message}</Alert>
          <button className="btn tinted" disabled={result.isFetching} onClick={() => void result.refetch()}>Try again</button>
        </> : <QuickResult item={item} check={result.data.results[0]} notes={notes}
            message={message} editMessage={editMessage}/>}
      </div>
      <footer className="modal-actions quick-actions">
        <button className="text-btn push-left" onClick={toSource}><ArrowLeft/>Back to text</button>
        <button className="btn ghost" onClick={() => go("figures")}>Edit figures</button>
        {result.data && !result.error &&
          <button className="btn primary" onClick={() => go("save")}><FolderPlus/>Save to garage</button>}
      </footer>
    </>}
    {revision > 0 && <div hidden={stage !== "save"} key={revision}>
      <QuickSave item={item} original={original} plans={plans}
        back={() => go("result")} commit={commit} setBusy={setBusy}/>
    </div>}
  </Modal>;
}
