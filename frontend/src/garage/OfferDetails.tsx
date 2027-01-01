import { areaWarning, differentArea } from "./registrationZip";
import { vehicleConflict, vehicleWarning } from "./vehicleConflict";
import { useState } from "react";
import { garageBlock } from "./outreach";
import { removalNotice } from "../shopping/contactLimits";
import { Link } from "react-router";
import { holdPrice } from "../shopping/schema";
import { portable } from "./edition";
import { Archive, Calculator, ChevronDown, ClipboardCheck, ExternalLink, FileText, History, MessageSquareText, Pencil, Tag, Trash2 } from "lucide-react";
import { useAction, type Commit } from "./actions";
import { archiveOffer, removeOffer } from "./archive";
import { archiveReasons, exampleId, firstPrice, offerLimit, updateListing, type ArchiveReason, type Plan } from "./model";
import { DealerRequests, QuoteBreakdown, ReviewIssues } from "./QuoteReview";
import { QuoteFigures, WrittenSource } from "./QuoteFigures";
import { ConfirmQuote } from "./ConfirmQuote";
import { needsOnlyReview } from "./review";
import { RevisionReview } from "./RevisionReview";
import { dateOfPrice, priceAge } from "./priceDate";
import { Alert, dateText, dateTimeText, Modal, money, Pending, Status } from "./ui";
import { eligibleTotal, type Entry, type Panel } from "./workspace";
import { DealerReply } from "./DealerReply";
import DraftMessage from "./DraftMessage";
import { ChangeOption, OfferOptions } from "./OfferOptions";
import { activeOption } from "./paymentOptions";
import { ContactHistory } from "./ContactHistory";
import { currentDraft, currentRequest } from "./contact";
import { visitPath } from "./visit";
import { clearHistoryText } from "./privacy";
import { PocketDisclosure } from "./Pocket";
import { MissingReply } from "./MissingReply";
import { questionCard } from "./pocket";

type Props = {
  panel: Extract<Panel, { entry: Entry }>;
  entries: Entry[];
  plans: Plan[];
  asOf?: string;
  show: (panel: Panel | null) => void;
  commit: Commit;
  affected: string[];
  stale: boolean;
};

export default function OfferDetails({ panel, show, commit, stale, entries, asOf, affected, plans }: Props) {
  const { entry, original } = panel;
  const { offer, check } = entry;
  const { quote } = offer;
  const mismatch = vehicleConflict(entry);
  const pendingReply = affected.includes(offer.id);
  const onHold = holdPrice(original, offer.id);
  const restriction = garageBlock(original, entry);
  const sample = original.id === exampleId;
  const detachedText = !activeOption(entry) && !!entry.dealerOption?.quote.source;
  const oldTexts = entry.history.filter((item) => item.quote.source).length + Number(detachedText);
  const { pending, error, run } = useAction();
  const [reason, setReason] = useState<ArchiveReason>("paused");
  const close = () => show(null);
  if (panel.kind === "relink" || panel.kind === "retire") return <ChangeOption plan={original} entry={entry}
    stale={stale || (panel.kind === "relink" && pendingReply)} retire={panel.kind === "retire"} commit={commit}
    back={() => show({ ...panel, kind: "details" })}/>;
  if (panel.kind === "reply") return <DealerReply original={original} plans={plans} entry={entry} stale={stale}
    exit={currentRequest(entry) ? close : () => show({ ...panel, kind: "details" })}
    commit={commit} enterQuote={() => show({
      kind: "offer", listing: entry, original, revision: !!quote || entry.needsNewQuote, quote: true, reply: entry,
    })}/>;
  if (panel.kind === "draft" && !onHold && !restriction) return <DraftMessage panel={panel} show={show} affected={affected} entries={entries} stale={stale} commit={commit}/>;
  const finish = !sample && !onHold && (needsOnlyReview(offer, check) || !!check.finance_review);
  if ((panel.kind === "details" || panel.kind === "verify") && stale) return <Modal title={entry.dealer} onClose={close}>
    <div className="modal-body stack"><Pending>Rechecking this offer…</Pending>
      <p>Close and reopen the offer if you changed it in another tab.</p>
      <button className="btn ghost" onClick={close}>Back to offers</button>
    </div>
  </Modal>;
  if (panel.kind === "verify" && finish && quote) {
    const back = () => show({ ...panel, kind: "details" });
    return <Modal title="Review the quote" eyebrow={entry.dealer} onClose={close} onBack={back} busy={pending} wide>
      <ConfirmQuote item={entry} check={check} busy={pending} error={error} back={back}
        confirm={() => void run(() => {
          const listings = original.listings.map((item) => item.offer.id !== offer.id ? item :
            updateListing(item, { ...item, offer: { ...item.offer, quote: { ...quote, reviewed: true } } }));
          return commit({ ...original, listings }, "Review saved. Rechecking the offer.");
        })}/>
    </Modal>;
  }
  if (panel.kind === "archive") {
    const full = (original.archive?.length ?? 0) >= offerLimit;
    return <Modal title={`Archive ${entry.dealer}?`} eyebrow={entry.vehicle} onClose={close} busy={pending}>
      <div className="modal-body stack">
        <p>Remove this offer from comparisons and pause its follow-ups. Your quotes, notes and messages stay in <strong>Archived offers</strong>.</p>
        <label className="field">Reason
          <select value={reason} onChange={(event) => setReason(event.target.value as ArchiveReason)}>
            {Object.entries(archiveReasons).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </label>
        {full && <Alert>The archive holds up to {offerLimit} offers. Free a spot in Archived offers first.</Alert>}
        {error && <Alert>{error}</Alert>}
      </div>
      <footer className="modal-actions">
        <button className="btn ghost" disabled={pending} onClick={() => show({ ...panel, kind: "details" })}>Keep active</button>
        <button className="btn primary" disabled={pending || sample || full} onClick={() => void run(() =>
          commit(archiveOffer(original, offer.id, reason), "Offer archived. You can restore it anytime."))}>
          <Archive/>Move to archive
        </button>
      </footer>
    </Modal>;
  }
  if (panel.kind === "remove") return <Modal title={`Remove ${entry.dealer}?`} onClose={close} busy={pending}>
    <div className="modal-body stack">
      <p>This removes the {entry.vehicle} offer, quote history and messages from this purchase.</p>
      <p className="hint">{removalNotice(original, offer.id)}</p>
      {error && <Alert>{error}</Alert>}
    </div>
    <footer className="modal-actions">
      <button className="btn ghost" disabled={pending} onClick={() => show({ ...panel, kind: "details" })}>Keep offer</button>
      <button className="btn danger" disabled={pending || sample} onClick={() => void run(() =>
        commit(removeOffer(original, offer.id), "Offer removed."))}>Remove offer</button>
    </footer>
  </Modal>;

  const meta = [entry.color, offer.reference, entry.miles_away !== null
    ? entry.inventory ? `About ${entry.miles_away} mi from search ZIP` : `${entry.miles_away} mi away` : ""].filter(Boolean);
  function clearEarlierText() {
    if (pending || sample || !window.confirm(
      `Permanently clear dealer text from ${oldTexts} earlier ${oldTexts === 1 ? "quote" : "quotes"} for ${entry.dealer}? ` +
      "This keeps the current quote, all figures, private notes and messages. It cannot change previous downloads.",
    )) return;
    const listings = original.listings.map((item) => item.offer.id === offer.id ? clearHistoryText(item) : item);
    void run(() => commit({ ...original, listings }, "Earlier dealer text cleared."));
  }
  return <Modal title={entry.dealer} eyebrow={sample ? "Sample offer" : `Updated ${dateText(entry.updated)}`} onClose={close} busy={pending} wide>
    <div className="modal-body stack offer-detail">
      {entry.needsNewQuote ? <section className="inset"><MissingReply plan={original} entry={entry} show={show}/></section> :
        mismatch ? <p className="example-note"><strong>Check the car.</strong> {vehicleWarning(entry, mismatch)}</p> :
        differentArea(entry, original.shopping?.zip) ? <p className="example-note"><strong>Check the ZIP.</strong> {areaWarning}</p> :
        pendingReply && <p className="example-note"><strong>Check recent replies.</strong> A reply may refer to this car. Check the original before relying on the saved price.</p>}
      <div className="split">
        <div><h3>{entry.vehicle}</h3>{meta.length > 0 && <p className="hint">{meta.join(" · ")}</p>}</div>
        <Status check={check} />
      </div>
      {!sample && quote?.claimed_otd && !check.valid_through && <p className="hint">
        {priceAge(dateOfPrice(original, entry), asOf)}. Confirm when this price expires.
      </p>}
      {restriction && <p className="hint"><strong>{restriction}.</strong> {portable ?
        "Check the original purchase and its contact history." : "Check the conversation in Shopping inbox."}</p>}
      {(entry.url || !sample) && <div className="button-line">
        {!portable && !sample && <Link className="text-btn" to={"/inbox?plan=" + original.id + "&offer=" + offer.id} onClick={close}>
          <MessageSquareText/>Shopping inbox
        </Link>}
        {!sample && !quote && <button className="text-btn"
          onClick={() => show({ kind: "offer", original, listing: entry })}><Pencil/>Edit listing</button>}
        {entry.url && <a href={entry.url} target="_blank" rel="noreferrer noopener" className="text-btn">Open listing <ExternalLink /></a>}
        {!sample && <button className="text-btn" onClick={() => {
          setReason("paused");
          show({ ...panel, kind: "archive" });
        }}><Archive/>Archive offer</button>}
      </div>}
      {entry.inventory && <section className="inset screen-only">
        <h3>Original dealer listing</h3>
        <p>{[entry.inventory.stock && "Stock " + entry.inventory.stock, entry.inventory.price && money(entry.inventory.price),
          entry.inventory.terms === "conditional" ? "Conditional price" :
            entry.inventory.terms === "unknown" ? "Conditions unknown" : "No conditions listed"]
          .filter(Boolean).join(" · ")}</p>
        {entry.inventory.note && <p>{entry.inventory.note}</p>}
        <p className="hint">Updated {dateTimeText(entry.inventory.updated)}. Saved from the dealer feed {dateTimeText(entry.inventory.observed)}.</p>
        <p className="hint">This copy doesn’t track availability. Confirm the price with the dealer.</p>
      </section>}
      <div className="detail-metrics">
        <span>{firstPrice(offer).label}<strong>{money(firstPrice(offer).amount)}</strong></span>
        <span>Written total<strong>{money(quote?.claimed_otd)}</strong></span>
        <span>{check.budget_remaining != null && Number(check.budget_remaining) < 0 ? "Over budget" : "Budget left"}
          <strong>{check.budget_remaining == null ? "—" : money(Math.abs(Number(check.budget_remaining)))}</strong>
        </span>
      </div>
      {entry.dealerOption && <OfferOptions plan={original} entry={entry} close={close} pending={pendingReply}
        resume={() => show({ ...panel, kind: "relink" })} retire={() => show({ ...panel, kind: "retire" })}/>}
      {!onHold && <DealerRequests check={check}/>}
      {finish ? <section className="inset stack">
        <h3>{check.finance_review ? "Dealer financing required" : "One check left"}</h3>
        <p>{check.finance_review
          ? "Review the original to check a buyer’s order under this condition. This price stays out of cash rankings."
          : "The figures add up. Check the original quote before including this price in comparisons."}</p>
        <button className="btn primary" onClick={() => show({ ...panel, kind: "verify" })}>
          <ClipboardCheck/>Review and confirm
        </button>
      </section> : !entry.needsNewQuote && <ReviewIssues check={check}/>}
      {!sample && <ContactHistory entry={entry} original={original} show={show} commit={commit} key={original.revision}/> }
      {!onHold && !check.rank && asOf && <PocketDisclosure card={questionCard(sample, asOf, check)}/>}
      {check.finance_price && !pendingReply && <section className="inset stack">
        <h3>Dealer financing required</h3>
        <p>Compare the order at {money(check.finance_price, true)} only if you plan to use the dealer’s lender. Interest and loan fees are separate.</p>
        <div className="button-line">
          <Link className="btn tinted" to={visitPath(original.id, offer.id)} onClick={close}>
            <ClipboardCheck/>Check financing-only order
          </Link>
          <Link className="text-btn" to={`/financing/discount?plan=${original.id}&offer=${offer.id}`} onClick={close}>
            <Tag/>Check the financing discount
          </Link>
        </div>
      </section>}
      {entry.history.length > 0 && <RevisionReview key={"history-" + entry.updated} entry={entry}/>}
      {quote && <QuoteBreakdown quote={quote} check={check} key={entry.updated}
        revision={!sample && !entry.needsNewQuote && <button className="text-btn" onClick={() => show({
          kind: "offer", original, listing: entry, revision: true,
        })}><FileText/>Enter revised quote</button>}/>}
      {entry.notes && <section className="screen-only"><h3>Private notes</h3><p className="notes">{entry.notes}</p></section>}
      {(entry.history.length > 0 || detachedText) && <section className="stack">
        <h3><History size={18}/> Previous quotes</h3>
        {entry.history.map(({ at, quote: old, dealer, vehicle, reference, filedEarlier, dealerFinance }, index) => <details className="disclosure" key={index}>
          <summary>{dealerFinance ? "Earlier financing price" : filedEarlier ? "Filed as earlier" : "#" + entry.history.slice(index).filter((row) => !row.filedEarlier).length} · {dateText(at)} · {money(old.claimed_otd)} written total <ChevronDown size={16}/></summary>
          <div className="stack">
            {filedEarlier && !dealerFinance && <p className="hint">This date is when you filed the quote. Its exact place in the negotiation is unknown.</p>}
            {dealer && <p className="hint">{[dealer, vehicle, reference].filter(Boolean).join(" · ")}</p>}
            <QuoteFigures quote={old}/>
            <WrittenSource text={old.source}/>
          </div>
        </details>)}
        {!sample && oldTexts > 0 && <div>
          <button type="button" className="text-btn destructive" disabled={pending} onClick={clearEarlierText}>
            <Trash2/>Clear earlier dealer text
          </button>
          <p className="hint">Keep the price history and remove old wording for this offer.</p>
          {error && <Alert>{error}</Alert>}
        </div>}
      </section>}
      {check.rank && !pendingReply && <Link className="text-btn" to={`/financing?plan=${original.id}&offer=${offer.id}`} onClick={close}>
        <Calculator/>Estimate payments for this quote
      </Link>}
      {check.rank && !pendingReply && <Link className="text-btn" to={visitPath(original.id, offer.id)} onClick={close}>
        <ClipboardCheck/>Dealer visit sheet
      </Link>}
    </div>
    <footer className="modal-actions">
      {!sample && <button className="icon-btn destructive push-left" aria-label="Remove offer" title="Remove offer"
        onClick={() => show({ ...panel, kind: "remove" })}><Trash2/></button>}
      {!onHold && !restriction && <button className={`btn ${sample ? "primary" : "ghost"}`} onClick={() => show({ ...panel, kind: "draft" })}>
        <MessageSquareText/>{currentDraft(entry, eligibleTotal(check)) ? "Resume draft" : currentRequest(entry) ? "Follow up" : quote ? "Draft message" : "Request quote"}
      </button>}
      {!sample && <button className="btn primary" onClick={() => show({ kind: "offer", original, listing: entry, quote: !quote, revision: !quote && entry.needsNewQuote })}>
        {quote ? <><Pencil />Edit offer</> : <><FileText />Add quote</>}
      </button>}
    </footer>
  </Modal>;
}
