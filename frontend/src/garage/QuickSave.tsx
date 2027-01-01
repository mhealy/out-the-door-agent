import { useRef, useState } from "react";
import { ArrowLeft, Download, FolderPlus, History, MessageSquareReply } from "lucide-react";

import { useAction, type Commit } from "./actions";
import { hasReplyTarget, linkRevision, type ReplyTarget } from "./inboxMatch";
import { currentRequest } from "./contact";
import { possibleRevision, revisionChoices } from "./identity";
import { portable } from "./edition";
import { retainLinkedHolds } from "./linkedChanges";
import { backup, download } from "./library";
import { adOnly, blankPlan, hasQuotePrice, offerLimit, writtenPrice, type Listing, type Plan, type Quote } from "./model";
import { fileEarlierQuote, keepQuote, keepRevision, otherDealer } from "./quick";
import { useVisits } from "./VisitMemory";
import { carryVisit, orderStarted, sessionFor, updateVisits, type OrderInputs } from "./visitSession";
import { missingTerms } from "./registrationZip";
import { activeOption, canPairQuotes, replacementCue } from "./paymentOptions";
import { keepBothPrices } from "./paymentEdits";
import { PaymentChoice, type PairChoice } from "./PaymentChoice";
import type { Check } from "./review";
import { ReviewTerms } from "./QuoteReview";
import { ReviewField } from "./QuoteFields";
import { RevisionPreview } from "./RevisionPreview";
import { Alert, dateTimeText, money } from "./ui";
import { referenceKey, vinWarning } from "./vehicleReference";

type Props = {
  item: Listing;
  check?: Check;
  order?: OrderInputs;
  replyTo?: ReplyTarget;
  keepReply: () => void;
  mailDate?: string;
  picture?: boolean;
  original: Plan;
  plans: Plan[];
  back: () => void;
  commit: Commit;
  setBusy: (busy: boolean) => void;
};

type Filing = "current" | "earlier" | "both";

function QuoteChoice({ saved, incoming, mailDate, value, change, fresh }: {
  fresh?: boolean; saved: Quote; incoming: Quote; mailDate?: string; value?: Filing; change: (choice: Filing) => void;
}) {
  const savedCue = replacementCue(saved);
  const incomingCue = replacementCue(incoming);
  return <fieldset className="quote-choice">
    <legend>Which quote is current?</legend>
    <p className="hint">Check dates and terms against the originals. Messages can arrive out of order.</p>
    {mailDate && <p className="hint">Incoming email · {dateTimeText(mailDate)} · Unverified</p>}
    {savedCue && <p className="hint">Saved · “{savedCue}”</p>}
    {incomingCue && <p className="hint">Incoming · “{incomingCue}”</p>}
    <label className="check-field">
      <input type="radio" name="filing" checked={value === "current"} onChange={() => change("current")}/>
      <span><strong>Use the incoming quote · {money(incoming.claimed_otd)}</strong>
        Move the saved quote to history. Review the new terms before comparing.</span>
    </label>
    <label className="check-field">
      <input type="radio" name="filing" checked={value === "earlier"} onChange={() => change("earlier")}/>
      <span><strong>Keep the saved quote · {money(saved.claimed_otd)}</strong>
        File the incoming quote as earlier. {fresh ? "The saved price stays on hold." : "Keep the current price, order check and reminders."}</span>
    </label>
    {!fresh && canPairQuotes(saved, incoming) && <label className="check-field">
      <input type="radio" name="filing" checked={value === "both"} onChange={() => change("both")}/>
      <span><strong>Both prices still apply</strong>
        Keep one car with two prices for different lenders.</span>
    </label>}
  </fieldset>;
}

export function QuickSave({ item, check, original, plans, back, commit, setBusy, order, replyTo, mailDate, keepReply, picture }: Props) {
  const [visits, setVisits] = useVisits();
  // Keep an immutable snapshot for optimistic concurrency. A different tab
  // changing this purchase must never change which version the buyer saw.
  const [choices] = useState(() => {
    const fresh = original.revision ? blankPlan() : original;
    return [fresh, ...plans.map((plan) => plan.id === original.id ? original : plan)];
  });
  const [plan, setPlan] = useState(original);
  const [dealer, setDealer] = useState("");
  const [vehicle, setVehicle] = useState(original.name);
  const [confirmed, setConfirmed] = useState(false);
  const linked = linkRevision(original, item, replyTo);
  const [selected, choose] = useState(linked);
  const [filing, setFiling] = useState<Filing>();
  const [payment, assign] = useState<PairChoice>({});
  const [reply, answer] = useState(false);
  const target = useRef<HTMLHeadingElement>(null);
  const [copy, setCopy] = useState<Plan>();
  const { error, setError, run, pending } = useAction();
  const prior = plan.listings.find(({ offer }) => offer.id === selected);
  const pairing = filing === "both";
  const undecided = !!prior?.offer.quote && (!filing || (pairing && (!payment.method || !payment.checked)));
  const historical = !!prior?.offer.quote && filing === "earlier";
  const waiting = prior && currentRequest(prior);
  const full = !prior && plan.listings.length >= offerLimit;
  const { reference, quote } = item.offer;
  const price = writtenPrice(item.offer);
  const canReview = !historical && hasQuotePrice(quote) && !adOnly(item);
  const reviewed = canReview && confirmed;
  const needsPicture = picture && !confirmed;
  const canRecord = !picture && !price.amount && !!quote?.source.trim() && hasReplyTarget(plans);
  const duplicate = otherDealer(plan, reference);
  const warning = vinWarning(reference || prior?.offer.reference || "", prior?.vehicle || vehicle);
  const separate = { ...item, dealer, vehicle };
  const matches = hasQuotePrice(quote) ? revisionChoices(plan.listings, reference) : [];
  const likely = matches.filter((other) =>
    (reference && referenceKey(reference) === referenceKey(other.offer.reference)) ||
    (dealer.trim() && possibleRevision(separate, other)));
  const remaining = matches.filter((other) => !likely.includes(other));
  const conflict = likely.some((other) => other.offer.quote && possibleRevision(separate, other));

  function chooseFiling(choice?: Filing) {
    changed();
    setFiling(choice);
    assign({});
    answer(false);
  }
  function select(id: string) {
    chooseFiling();
    choose(id);
    if (id) requestAnimationFrame(() => target.current?.focus());
  }
  function updateButton(entry: Listing) {
    return <button key={entry.offer.id} className="quick-update" type="button" onClick={() => select(entry.offer.id)}>
      <History size={18}/>
      <span><strong>Update {entry.dealer}</strong>
        <span>{[entry.vehicle, entry.color, entry.offer.reference].filter(Boolean).join(" · ")}</span>
      </span>
      <strong>{entry.offer.quote ? money(entry.offer.quote.claimed_otd) : "Listing"}</strong>
    </button>;
  }

  function changed() {
    setError("");
    setConfirmed(false);
    setCopy(undefined);
  }
  return <form onSubmit={(event) => {
    event.preventDefault();
    if (pending || full || undecided || needsPicture) return;
    void run(async () => {
      const saved = pairing && payment.method ? keepBothPrices(plan, selected, item, payment.method, reviewed, reply)
        : historical ? fileEarlierQuote(plan, selected, item)
        : prior ? keepRevision(plan, selected, item, reviewed, reply) : keepQuote(plan, separate, reviewed);
      const added = saved.listings.find((listing) => listing.offer.id === (prior ? selected : item.offer.id));
      const transfer = !historical && !(pairing && payment.method === "dealer") && order && added ? carryVisit(saved.id, added, item.offer, order) : null;
      if (order && orderStarted(order) && !transfer &&
          !window.confirm("This order can only follow a reviewed quote for the same vehicle. Save the quote and discard the order entries?")) return;
      if (transfer && sessionFor(visits, saved.id, transfer.offer) &&
          !window.confirm("Replace the order check already in this tab for this offer?")) return;
      setBusy(true);
      try {
        await commit(saved, pairing ? (reply ? "Both prices saved. Follow-up completed." : "Both prices saved on one offer.")
          : historical ? "Earlier quote filed. Current price unchanged."
          : reply ? "Dealer reply saved. Follow-up completed." : prior ? "Revision saved." : "Offer saved.");
        if (transfer) setVisits((current) => updateVisits(current, transfer));
      } catch (reason) {
        setCopy(retainLinkedHolds(plan, saved));
        throw reason;
      } finally { setBusy(false); }
    });
  }}>
    <div className="modal-body stack">
      {price.amount ? <p className="example-note">{price.label} <strong>{money(price.amount)}</strong>{reference && ` · ${reference}`}</p>
        : <div className="inset stack">
          <strong>No new price found{reference && ` · ${reference}`}</strong>
          {canRecord ? <>
            <p>Keep this message on an existing offer. You can save a note without changing the price.</p>
            <button type="button" className="btn tinted" disabled={pending} onClick={keepReply}>
              <MessageSquareReply/>Keep with offer
            </button>
          </> : <p>Save this as a lead and ask for the full price in writing.</p>}
        </div>}
      <fieldset className="stack" disabled={pending}>
        {canRecord && <h3>Or add a separate offer</h3>}
        {choices.length > 1 && <label className="field">Purchase
          <select value={plan.id} onChange={(event) => {
            const chosen = choices.find((option) => option.id === event.target.value)!;
            if (!vehicle || vehicle === plan.name) setVehicle(chosen.name);
            select("");
            setPlan(chosen);
          }}>
            {choices.map((option) => <option key={option.id} value={option.id}>
              {option.revision ? option.name + " · " + option.listings.length + " active" : "New purchase"}
            </option>)}
          </select>
        </label>}
        {replyTo && !!price.amount && !linked && plan.id === original.id && !prior && <p className="example-note">
          This price or vehicle ID does not match the chosen offer. Check the original. No reminder will close automatically.
        </p>}
        {quote && !adOnly(item) && <ReviewTerms source={quote.source} check={check}/>}
        {prior ? <>
          <div className="quick-target">
            <h3 ref={target} tabIndex={-1}>Updating {prior.dealer}</h3>
            <p>{[prior.vehicle, prior.color, prior.offer.reference].filter(Boolean).join(" · ")}</p>
            <button className="text-btn" type="button" onClick={() => select("")}>Choose another offer</button>
          </div>
          {!prior.offer.reference || !reference ? <p className="example-note">
            One or both quotes lack a vehicle ID. Confirm this is the same dealer and car before updating.
          </p> : null}
          {prior.offer.quote && quote && <>
            <RevisionPreview before={prior.offer.quote} after={quote} incoming/>
            <QuoteChoice fresh={prior.needsNewQuote} saved={prior.offer.quote} incoming={quote} mailDate={mailDate} value={filing} change={chooseFiling}/>
            {filing === "current" && activeOption(prior) && <p className="example-note">
              This revision will pause the linked loan comparison. Both earlier messages stay with this offer.
            </p>}
            {pairing && <PaymentChoice prior={prior} incoming={quote} value={payment} change={(choice) => {
              changed(); answer(false); assign(choice);
            }}/>}
          </>}
          {!historical && waiting && <label className="check-field">
            <input type="checkbox" disabled={undecided} checked={reply} onChange={(event) => { setCopy(undefined); answer(event.target.checked); }}/>
            <span><strong>This answers my last message</strong>Complete this offer’s follow-up when I save.</span>
          </label>}
        </> : <>
          {duplicate && <p role="status" className="example-note">
            {duplicate} already has this vehicle ID in this purchase.{!likely.length && hasQuotePrice(quote) && " Check Archived offers before saving."}
          </p>}
          {likely.length > 0 && <div className="quick-matches">
            <h3>Is this a new quote for the same car?</h3>
            {likely.map(updateButton)}
          </div>}
          {remaining.length > 0 && <details className="disclosure">
            <summary>Update an existing offer</summary>
            <div className="quick-matches">{remaining.map(updateButton)}</div>
          </details>}
          {full && <Alert>This purchase has {offerLimit} active offers. Update an existing offer or choose another purchase.</Alert>}
          {likely.length > 0 && <h3>Or add a separate offer</h3>}
          <div className="fields two">
            <label className="field">Dealer name
              <input required maxLength={120} pattern=".*\S.*" placeholder="Dealership" value={dealer}
                onChange={(event) => { changed(); setDealer(event.target.value); }}/>
            </label>
            <label className="field">Vehicle
              <input required maxLength={120} pattern=".*\S.*" placeholder="Year, make, model and trim" value={vehicle}
                onChange={(event) => { changed(); setVehicle(event.target.value); }}/>
            </label>
          </div>
          {conflict && <p role="status" className="example-note">If saved separately, both prices stay out of comparisons until you archive the old offer or correct the vehicle IDs.</p>}
        </>}
        {warning && <p className="example-note">{warning}</p>}
        {!plan.revision && <p className="hint">{plan.name ? `New purchase · ${plan.name}` :
          "We’ll name the new purchase after this vehicle. You can change it later."}</p>}
        {canReview ? <fieldset disabled={undecided}>
          <ReviewField picture={picture} fresh={prior?.needsNewQuote} reviewed={reviewed} onChange={(value) => { changed(); setConfirmed(value); }}/>
        </fieldset> : picture && <label className="check-field">
          <input type="checkbox" checked={confirmed} disabled={undecided}
            onChange={(event) => { changed(); setConfirmed(event.target.checked); }}/>
          <span>I checked the original picture and included all its terms here.</span>
        </label>}
      </fieldset>
      {order && orderStarted(order) && <p className="example-note">{historical ? "The temporary order check for this earlier quote will be discarded." :
        "Order entries stay in this tab only. Review this same quote to resume the check from the saved offer."}</p>}
      <p className="hint">{needsPicture ? "Check the picture first. If any conditions are missing, ask for the complete written quote." :
        historical ? "An earlier quote won’t enter comparisons." :
        !price.amount ? "This message has no price to compare." : adOnly(item) ? "Keep this ad and ask for an itemized quote. Ads stay out of price comparisons." :
        prior?.needsNewQuote ? missingTerms(prior) + " You’ll need a new written quote for this car, with the stock number or VIN and out-the-door total." :
        picture ? "Only checked and reviewed cash prices can rank." : "You can save before reviewing. Only checked and reviewed cash prices can rank."}
        {" "}{portable ? "Use Save copy before closing this tab." : "The figures and dealer text will be saved in this browser."}</p>
      {error && <Alert>{error}</Alert>}
      {copy && <div className="inset stack">
        <p>You can keep the purchase and this offer together in a private backup. Restore it as a copy from My garage.</p>
        <button className="btn ghost" type="button" onClick={() =>
          download(backup(copy), "outthedoor-unsaved.json", "application/json")}><Download/>Download unsaved copy</button>
      </div>}
    </div>
    <footer className="modal-actions">
      <button className="btn ghost push-left" type="button" disabled={pending} onClick={back}><ArrowLeft/>Back</button>
      <button className="btn primary" disabled={(!prior && (!dealer.trim() || !vehicle.trim())) || pending || full || undecided || needsPicture}>
        {prior ? <History/> : <FolderPlus/>}{pairing ? "Save both prices" : historical ? "File in history" : waiting ?
          (reply ? "Save and close follow-up" : "Save and keep waiting") :
          prior ? "Save revision" : duplicate || conflict ? "Save separate offer" : "Save offer"}
      </button>
    </footer>
  </form>;
}
