import { Activity, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ClipboardCheck, FolderPlus, MessageSquareReply, Pencil } from "lucide-react";

import { onDemand } from "./onDemand";
import type { Commit } from "./actions";
import { MailWarning } from "./MailWarning";
import type { Incoming } from "./incoming";
import { ReplyPicker } from "./ReplyPicker";
import { hasReplyTarget, pendingVehicles, type ReplyTarget } from "./inboxMatch";
import { mentionedReferences } from "./vehicleReference";
import { compare } from "./api";
import { amountSchema, blankListing, blankQuote, quoteSchema, type Listing, type Plan } from "./model";
import { ConfirmQuote } from "./ConfirmQuote";
import { needsOnlyReview } from "./review";
import type { TemporaryCheck } from "./TemporaryOrder";
import { prepareSheet } from "./visit";
import { emptyOrder, orderStarted } from "./visitSession";
import { QuickResult } from "./QuickResult";
import { QuickSave } from "./QuickSave";
import { QuoteFields } from "./QuoteFields";
import { QuoteSource } from "./QuoteSource";
import { Alert, Modal, MoneyField, Pending } from "./ui";
import { useCalendarDay } from "./useCalendarDay";
import "./quick.css";

const TemporaryOrder = onDemand("order check", () => import("./TemporaryOrder"));

const titles = {
  verify: "Review the quote",
  order: "Compare buyer’s order",
  text: "Check a quote",
  figures: "Check the figures",
  result: "Quote check",
  save: "Save to garage",
};
type Props = {
  messages: Incoming[]; ad?: boolean;
  original: Plan; plans: Plan[]; close: () => void; commit: Commit; inbox: () => void; incoming?: Incoming; replyTo?: ReplyTarget;
};

export default function QuickCheck({ original, plans, close, commit, inbox, incoming, messages, replyTo, ad: checkingAd }: Props) {
  const [stage, setStage] = useState<keyof typeof titles>("text");
  const [busy, setBusy] = useState(false);
  const [item, setItem] = useState(() => {
    const listing = blankListing();
    if (incoming) listing.offer.quote = { ...blankQuote(), source: incoming.text };
    return listing;
  });
  const [recording, record] = useState(false);
  const [revision, setRevision] = useState(0);
  const [order, setOrder] = useState<TemporaryCheck>();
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

  const report = result.data?.results[0];
  const related = useMemo(() => {
    const others = messages.filter((item) => item.id !== incoming?.id);
    if (!others.length) return false;
    return !!pendingVehicles(others, [item.offer.reference, ...mentionedReferences(quote.source)]).length;
  }, [item.offer.reference, quote.source, incoming, messages]);
  const financeReview = !!report?.finance_review;
  const canCheckOrder = !incoming?.htmlWarning && !related && report && !result.error && (financeReview || needsOnlyReview(item.offer, report));
  function go(next: keyof typeof titles) {
    if ((next === "text" || next === "figures") && order) {
      if (orderStarted(order.inputs) && !window.confirm("Going back to edit the quote will clear your order check. Continue?")) return;
      setOrder(undefined);
    }
    setError("");
    setStage(next);
  }
  function check(next: Listing, remarks: string[]) {
    const parsed = quoteSchema.safeParse(next.offer.quote);
    const ad = next.offer.advertised_price;
    if (ad != null && (!amountSchema.safeParse(ad).success || Number(ad) <= 0)) {
      setError("Check the advertised price or leave it blank.");
      return;
    }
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
  function validSource() {
    return container.current?.querySelector("textarea")?.reportValidity();
  }
  function toSource() {
    go("text");
  }

  async function verify() {
    if (busy || !canCheckOrder) return;
    setError("");
    setBusy(true);
    try {
      // Send only the quote for a fresh comparison after explicit review.
      // Keep the original worksheet unreviewed for any later garage save.
      const verified = { ...item, quoteAt: new Date().toISOString(), offer: { ...item.offer, quote: { ...quote, reviewed: true } } };
      const checked = await compare({ ...original, listings: [verified], budget: null });
      const sheet = prepareSheet({ ...verified, check: checked.results[0] }, checked.as_of, false,
        financeReview ? "finance" : "cash");
      if (!sheet || sheet.asOf !== day) {
        setError("This price needs a fresh check. Return to the original quote and verify the payment terms and date.");
        return;
      }
      setOrder({ sheet, inputs: order?.inputs ?? emptyOrder(sheet) });
      go("order");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn’t recheck the quote. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function leave() {
    if (order && orderStarted(order.inputs)) {
      if (window.confirm("Close and discard this temporary quote and order check?")) close();
      return;
    }
    if (!dirty || window.confirm(incoming
      ? "Discard this check? The original message will stay in the inbox."
      : "Close and discard this temporary quote check?")) close();
  }
  const resume = !!order && order.sheet.asOf === day;
  const comparing = stage === "order" && resume && !!order;
  const back = stage === "text" ? undefined : stage === "save" || stage === "verify" || stage === "order"
    ? () => go("result") : toSource;
  return <>
    {comparing && <TemporaryOrder exit={{ label: "Back to quote", back: () => go("result"), dialog: true, dirty: true }}
      order={order} back={() => go("result")} save={() => go("save")} close={leave}
      update={(inputs) => setOrder({ ...order, inputs })}/>}
    {recording && <ReplyPicker plans={plans} incoming={quote.source} commit={commit} exit={() => record(false)}/>}
    <Activity mode={comparing || recording ? "hidden" : "visible"}>
      <Modal title={checkingAd && stage === "text" ? "Check an ad" : titles[stage]} eyebrow={incoming ? "Inbox · Review before saving" : "Temporary check"}
        busy={busy} dirty={dirty} wide={stage !== "save"}
        onBack={back}
        onClose={leave}>
        {incoming?.htmlWarning && <p className="example-note picture-note"><span><MailWarning warning={incoming.htmlWarning}/>
          Check the original picture before relying on these figures.</span></p>}
        {/* Keep the original scan and word coordinates available on Back. */}
        <div ref={container} hidden={stage !== "text"}>
          <div className="modal-body stack">
            {incoming ? <>
              <button className="text-btn" disabled={busy} onClick={leave}><ArrowLeft/>Back to inbox</button>
              <p>Check the text against the dealer’s original. Remove private details and keep all price conditions. Saving an offer will remove this message from the inbox.</p>
            </> : checkingAd ? <p>Include the advertised price and any conditions or discounts. Check the figures before saving. An ad alone can’t establish your final price.</p> :
              <p>Check the math and conditions in one dealer reply. Nothing is saved until you choose to keep the offer.</p>}
            <QuoteSource instant ad={checkingAd} listing={{ ...item, offer: { ...item.offer, reference: "", advertised_price: null } }}
              inbox={!incoming && !revision && (!!original.revision || (!original.name && !original.budget && !original.location)) ? inbox : undefined}
              onText={(source) => {
                setError("");
                setItem({ ...item, offer: { ...item.offer, reference: "", advertised_price: null, quote: { ...blankQuote(), source } } });
                setNotes([]);
              }}
              onApply={(next, reading) => check(next, reading.notes)} busy={busy} setBusy={setBusy}/>
            {error && <Alert>{error}</Alert>}
            <div className="button-line">
              <button className="text-btn" disabled={busy} onClick={() => {
                if (validSource()) go("figures");
              }}><Pencil/>{revision ? "Edit figures" : "Enter figures manually"}</button>
              {!revision && !incoming?.htmlWarning && !!quote.source.trim() && hasReplyTarget(plans) && <div className="button-line">
                <button type="button" className="text-btn" disabled={busy} onClick={() => { if (validSource()) record(true); }}>
                  <MessageSquareReply/>Keep with offer
                </button>
                <p className="hint">Save a private note without sending this text for a quote check.</p>
              </div>}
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
            <MoneyField positive label="Advertised price (optional)" value={item.offer.advertised_price}
              onChange={(value) => setItem({ ...item, offer: { ...item.offer, advertised_price: value || null } })}/>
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
        {(stage === "verify" || (stage === "order" && !comparing)) && (canCheckOrder && stage === "verify" ?
          <ConfirmQuote temporary item={item} check={report} busy={busy} error={error} back={() => go("result")}
            confirm={() => void verify()}/> :
          <div className="modal-body stack">
            <Alert>Check the quote again before continuing. The date or terms may have changed.</Alert>
            <button className="btn primary" onClick={() => go("result")}>Back to quote</button>
          </div>)}
        {stage === "result" && <>
          <div className="modal-body stack" aria-live="polite">
            {result.isPending ? <Pending>Checking this quote…</Pending> : result.error ? <>
              <Alert>{result.error.message}</Alert>
              <button className="btn tinted" disabled={result.isFetching} onClick={() => void result.refetch()}>Try again</button>
            </> : <QuickResult item={item} check={result.data.results[0]} notes={notes} asOf={result.data.as_of}
                message={message} editMessage={editMessage}
                confirmTerms={(patch) => check({ ...item, offer: { ...item.offer, quote: { ...quote, ...patch } } }, notes)}
                orderAction={related ? <p className="example-note"><strong>Another reply mentions this vehicle.</strong> Check the latest terms before comparing an order. You can save this version and continue reviewing.</p>
                  : canCheckOrder && <div className="order-start">
                  <button className="btn tinted" onClick={() => go(resume ? "order" : "verify")}>
                    <ClipboardCheck/>{resume ? "Resume order check" : financeReview ? "Check financing-only order" : "Check buyer’s order"}
                  </button>
                  <p className="hint">{financeReview
                    ? "Compare these charges only if you plan to use dealer financing."
                    : "Compare each line before signing, even if the totals match."}</p>
                </div>}/>}
          </div>
          <footer className="modal-actions quick-actions">
            <button className="text-btn push-left" onClick={toSource}><ArrowLeft/>Back to text</button>
            <button className="btn ghost" onClick={() => go("figures")}>Edit figures</button>
            {result.data && !result.error &&
              <button className="btn primary" onClick={() => go("save")}><FolderPlus/>Save to garage</button>}
          </footer>
        </>}
        {revision > 0 && <div hidden={stage !== "save"} key={revision}>
          <QuickSave picture={!!incoming?.htmlWarning} check={report} keepReply={() => record(true)} replyTo={replyTo} item={item} order={order?.inputs} original={original} plans={plans} mailDate={incoming?.mailDate}
            back={() => go("result")} commit={commit} setBusy={setBusy}/>
        </div>}
      </Modal>
    </Activity>
  </>;
}
