import { useEffect, useRef, useState } from "react";
import { ChevronDown, ClipboardCheck, Download, FileText, LoaderCircle, Tag } from "lucide-react";

import { type Commit, useAction } from "./actions";
import { compare, type Check } from "./api";
import { saveRevision } from "./currentQuote";
import { closeRequest, currentRequest } from "./contact";
import { retainLinkedHolds } from "./linkedChanges";
import { backup, download } from "./library";
import { blankListing, blankQuote, hasQuotePrice, listingSchema, updateListing, type Listing, type Plan, type Quote } from "./model";
import { PaymentChoice, type PairChoice } from "./PaymentChoice";
import { activeOption, canPairWorksheet } from "./paymentOptions";
import { keepEnteredPrices } from "./paymentEdits";
import { QuoteFields } from "./QuoteFields";
import { QuoteSource } from "./QuoteSource";
import { ReviewIssues } from "./QuoteReview";
import { RevisionPreview } from "./RevisionPreview";
import { Alert, Modal, MoneyField } from "./ui";
import type { Panel } from "./workspace";
import { changed } from "./worksheet";
import { useCalendarDay } from "./useCalendarDay";
import { vinWarning } from "./vehicleReference";
import { missingTerms } from "./registrationZip";
import { clearHistoryText } from "./privacy";

type Props = {
  panel: Extract<Panel, { kind: "offer" }>;
  show: (panel: Panel | null) => void;
  commit: Commit;
};

function ListingFields({ listing, update }: { listing: Listing; update: (patch: Partial<Listing>) => void }) {
  const { offer } = listing;
  const warning = vinWarning(offer.reference, listing.vehicle);
  return <>
    <div className="fields two">
      <label className="field">Dealer name
        <input required autoFocus value={listing.dealer} placeholder="Dealership" maxLength={120} pattern=".*\S.*"
          onChange={(event) => update({ dealer: event.target.value })}/>
      </label>
      <label className="field">Vehicle
        <input required value={listing.vehicle} placeholder="Year, make, model and trim" maxLength={120} pattern=".*\S.*"
          onChange={(event) => update({ vehicle: event.target.value })} />
      </label>
      <MoneyField positive label="Listed price (optional)" value={offer.advertised_price} placeholder="Advertised amount"
        onChange={(value) => update({ offer: { ...offer, advertised_price: value || null } })}/>
      <label className="field">VIN or stock number (optional)
        <input value={offer.reference} placeholder="Vehicle ID" maxLength={60}
          aria-describedby={warning ? "vin-check" : undefined} spellCheck={false} autoComplete="off"
          onChange={(event) => update({ offer: { ...offer, reference: event.target.value } })} />
      </label>
    </div>
    {listing.inventory && <p className="hint">Changing the dealer, vehicle or reference disconnects this offer from the original dealer listing.</p>}
    {warning && <p role="status" className="example-note" id="vin-check">{warning}</p>}
    <details className="disclosure">
      <summary>Color, distance, listing link and notes <ChevronDown size={16}/></summary>
      <div className="stack">
        <div className="fields two">
          <label className="field">Color<input value={listing.color} maxLength={60} onChange={(e) => update({ color: e.target.value })}/></label>
          <label className="field">Distance (mi)
            <input type="number" min={0} max={100000} step="any" value={listing.miles_away ?? ""} inputMode="decimal"
              onChange={(e) => update({ miles_away: e.target.value === "" ? null : e.target.valueAsNumber })}/>
          </label>
        </div>
        <label className="field">Listing link
          <input type="url" value={listing.url} maxLength={2048} placeholder="https://…" onChange={(e) => update({ url: e.target.value.trim() })}/>
        </label>
        <label className="field">Private notes
          <textarea rows={3} value={listing.notes} maxLength={3000} onChange={(e) => update({ notes: e.target.value })} />
        </label>
      </div>
    </details>
  </>;
}

export default function OfferEditor({ panel, show, commit }: Props) {
  const { original, listing, revision, reply } = panel;
  const answering = reply && currentRequest(reply);
  const [initial] = useState(() => {
    if (!listing) return { ...blankListing(), vehicle: original.name };
    if (!revision) return listing;
    return { ...listing, offer: { ...listing.offer, quote: null } };
  });
  const [input, setInput] = useState(initial);
  const [withQuote, setWithQuote] = useState(!!listing?.offer.quote || !!panel.quote);
  const [busy, setBusy] = useState(false);
  const [clearEarlier, setClearEarlier] = useState(false);
  const [payment, setPayment] = useState<PairChoice>();
  const [checking, setChecking] = useState(false);
  const today = useCalendarDay("utc");
  const [checked, setCheck] = useState<{ day: string; result: Check }>();
  const check = checked?.day === today ? checked.result : undefined;
  const [unsaved, setUnsaved] = useState<Plan | null>(null);
  const { run, pending, error, setError } = useAction();
  const last = useRef<HTMLDivElement>(null);
  const hasChanges = input !== initial;
  const quote = input.offer.quote ?? blankQuote();
  const editedText = !!(withQuote && listing?.offer.quote && quote.source !== listing.offer.quote.source &&
    (listing.offer.quote.source || listing.history.some((item) => item.quote.source)));
  const worksheet = withQuote ? { ...input, offer: { ...input.offer, quote } } : input;
  const disabled = pending || busy || checking;
  const noFigures = !hasQuotePrice(quote);
  const untouchedRevision = (revision || !!reply) && noFigures;
  const canPair = revision && listing && canPairWorksheet(listing, worksheet);
  const pairing = canPair ? payment : undefined;
  const undecided = pairing && (!pairing.method || !pairing.checked);

  useEffect(() => {
    if (check || error) last.current?.scrollIntoView({ block: "nearest" });
  }, [check, error]);

  function close(back = false) {
    if (hasChanges && !window.confirm("Discard unsaved changes to this offer?")) return;
    show(back && reply ? { kind: "reply", original, entry: reply } : null);
  }

  function assign(choice?: PairChoice) {
    setUnsaved(null);
    setError("");
    setPayment(choice);
  }

  function replace(next: Listing, keepAssignment = false) {
    if (!keepAssignment) setPayment(undefined);
    setUnsaved(null);
    setInput(next);
    setError("");
    setCheck(undefined);
  }
  function changeQuote(patch: Partial<Quote>) {
    const next = { ...quote, reviewed: false, ...patch };
    const reviewOnly = Object.keys(patch).every((key) => key === "reviewed");
    replace({ ...input, offer: { ...input.offer, quote: next } }, reviewOnly);
  }
  function validEntry() {
    const parsed = listingSchema.safeParse(worksheet);
    if (!parsed.success) {
      const path = parsed.error.issues[0].path;
      setError(path.includes("url") ? "Use a web address starting with https:// or http:// without sign-in details." :
        path.includes("charges") ? "Check that each item has a name and valid amount, or leave its amount blank." :
          "Check the dealer, vehicle, dates and amounts before saving.");
      return null;
    }
    return parsed.data;
  }

  async function submit(reviewOnly: boolean) {
    if (disabled || untouchedRevision) return;
    const valid = validEntry();
    if (!valid) return;
    if (reviewOnly) {
      setChecking(true);
      setError("");
      try {
        const result = await compare({ ...original, listings: [{ ...valid, dealerOption: undefined }] });
        setCheck({ day: today, result: result.results[0] });
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Couldn’t check this quote.");
      } finally { setChecking(false); }
      return;
    }
    if (pairing) {
      const method = pairing.method;
      if (!method || !pairing.checked || (editedText && clearEarlier)) return;
      await run(() => save(keepEnteredPrices(original, valid, method, !!answering),
        answering ? "Both prices saved. Follow-up completed." : "Both prices saved on one offer."));
      return;
    }
    let saved: Listing;
    try {
      saved = revision && listing ? saveRevision(listing, valid) : updateListing(listing ?? initial, valid);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Check the new written quote.");
      return;
    }
    const updated = editedText && clearEarlier ? clearHistoryText(saved) : saved;
    if (answering && !currentRequest(updated)) {
      setError("This reply must be for the same dealer and vehicle as your request. Save a different car as a separate offer.");
      return;
    }
    const next = answering ? closeRequest(updated, "reply", updated.updated) : updated;
    const listings = listing ? original.listings.map((entry) => entry.offer.id === next.offer.id ? next : entry)
      : [...original.listings, next];
    await run(() => save({ ...original, listings },
      answering ? "Dealer reply saved. Follow-up completed." : listing ? "Offer updated." : "Offer saved."));
  }

  async function save(copy: Plan, message: string) {
    try {
      await commit(copy, message);
    } catch (reason) {
      setUnsaved(retainLinkedHolds(original, copy));
      throw reason;
    }
  }

  return <Modal eyebrow={original.name} title={reply ? "Enter dealer reply" : revision ? "Revised quote" : listing ? "Edit offer" : "Add offer"} onClose={() => close()} onBack={() => close(true)} busy={disabled} dirty={hasChanges} wide>
    <form onSubmit={(event) => {
      event.preventDefault();
      void submit(false);
    }}>
      <div className="modal-body stack editor">
        {answering && <p className="inset">Saving this reply completes the follow-up for {listing?.dealer}. Check the new figures against the written quote before comparing.</p>}
        {listing?.needsNewQuote ? <p className="example-note">{revision ?
          "Enter a new written quote for this dealer and car. Include the stock number or VIN and the labeled out-the-door total. Check the terms before saving. The older price stays in history." :
          missingTerms(listing) + " Edits keep the price on hold. Choose Add current quote on the offer to supply new written terms."}</p> :
          revision && <p className="example-note">Start with the new reply. Saving a revision moves the previous quote to history. If both prices still apply with different lenders, you can keep them together.</p>}
        <fieldset className="stack" disabled={disabled}>
          <ListingFields listing={input} update={(patch) => replace(changed(input, patch))}/>
          {!reply && !listing?.offer.quote && <div className="segment" role="group" aria-label="Offer type">
            <button type="button" aria-pressed={!withQuote} onClick={() => {
              if (input.offer.quote && !window.confirm("Remove the unsaved quote and keep just this listing?")) return;
              setWithQuote(false);
              if (input.offer.quote) replace({ ...input, offer: { ...input.offer, quote: null } });
            }}><Tag/> Listing only</button>
            <button type="button" aria-pressed={withQuote} onClick={() => setWithQuote(true)}>
              <FileText/> Written quote
            </button>
          </div>}
        </fieldset>
        {!withQuote ? <p className="hint">Track the listing now. You can request an itemized price and add the reply later.</p> :
          <>
            <QuoteSource listing={worksheet} shopping={!!original.shopping || listing?.needsNewQuote} sourceFirst={panel.sourceFirst} onText={(source) => changeQuote({ source })} onApply={(next) => replace(next)}
              busy={disabled} setBusy={setBusy} />
            {untouchedRevision && !!quote.source.trim() && <p className="example-note">
              No new price on the worksheet. Find or enter a selling price or total before saving.
              {reply && " You can go back to record a message."}
            </p>}
            {editedText ? <div className="history-option inset">
              <label className="check-field">
                <input type="checkbox" checked={clearEarlier} disabled={disabled || !!pairing}
                  aria-describedby="history-effect" onChange={(event) => setClearEarlier(event.target.checked)}/>
                Clear text from earlier quotes on save
              </label>
              <p className="hint" id="history-effect">Previous versions normally keep the original text, including details you removed.
                This permanently clears their dealer text for this offer. Figures, notes, messages and existing downloads stay intact.</p>
            </div> : listing?.offer.quote && <p className="hint">When figures change, we keep up to 20 earlier quotes with this offer.</p>}
            <fieldset className="stack" disabled={disabled}>
              <QuoteFields quote={quote} change={changeQuote} review={!listing?.needsNewQuote || !!revision} fresh={listing?.needsNewQuote}/>
              {revision && listing?.offer.quote && !noFigures && listingSchema.safeParse(worksheet).success && <>
                <RevisionPreview before={listing.offer.quote} after={quote} incoming={!!pairing}/>
                {canPair && <label className="check-field">
                  <input type="checkbox" checked={!!pairing} disabled={editedText && clearEarlier}
                    onChange={(event) => assign(event.target.checked ? {} : undefined)}/>
                  <span><strong>Both prices still apply</strong>
                    {editedText && clearEarlier ? "Keep the earlier text to compare these prices." :
                      "Keep both messages on this offer to compare dealer financing with my lender."}</span>
                </label>}
                {pairing && <PaymentChoice prior={listing} incoming={quote} value={pairing} change={assign}/>}
              </>}
              {listing && activeOption(listing) && !pairing && (revision || hasChanges) && <p className="hint">
                Changing the quote or car will pause the linked loan comparison.
              </p>}
            </fieldset>
          </>}
        <div ref={last} aria-live="polite">
          {check && <ReviewIssues check={check}/>}
          {error && <Alert>{error}</Alert>}
          {error && unsaved && <div className="inset stack">
            <p>Keep your edits in a backup. Restore it from My garage as a separate purchase.
              This file includes the entire purchase, including private notes.</p>
            <button type="button" className="btn ghost" onClick={() =>
              download(backup(unsaved), "outthedoor-unsaved.json", "application/json")}>
              <Download/>Download unsaved copy
            </button>
          </div>}
        </div>
      </div>
      <footer className="modal-actions">
        <button className="btn ghost push-left" type="button" disabled={disabled} onClick={() => close(true)}>{reply ? "Back" : "Cancel"}</button>
        {withQuote && <button className="btn tinted" type="button" disabled={disabled || untouchedRevision}
          onClick={(e) => { if (e.currentTarget.form?.reportValidity()) void submit(true); }}>
          {checking ? <LoaderCircle className="spin" /> : <ClipboardCheck/>}Check figures</button>}
        <button className="btn primary" type="submit" disabled={disabled || untouchedRevision || undecided || (listing?.needsNewQuote && revision && !quote.reviewed)}>
          {pairing ? "Save both prices" : reply ? "Save reply" : revision ? "Save revision" : listing ? "Save changes" : withQuote ? "Save offer" : "Save listing"}
        </button>
      </footer>
    </form>
  </Modal>;
}
