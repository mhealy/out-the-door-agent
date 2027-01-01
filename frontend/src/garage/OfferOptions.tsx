import { useState } from "react";
import { Link } from "react-router";
import { ChevronDown, History, Landmark } from "lucide-react";
import { useAction, type Commit } from "./actions";
import type { Listing, Plan } from "./model";
import { ConfirmPrices } from "./PaymentChoice";
import { activeOption, mayRecheck } from "./paymentOptions";
import { fileDealerOption, recheckOption } from "./paymentEdits";
import { blockingReason, optionCaution, pairLink } from "./pairedLoans";
import { QuoteFigures } from "./QuoteFigures";
import { SavedFinancingPrice } from "./SavedOffers";
import { Alert, dateText, dateTimeText, Modal, money } from "./ui";
import type { Entry } from "./workspace";
import "./payment-options.css";

export function PaymentAmounts({ entry }: { entry: Listing }) {
  return <div className="payment-amounts">
    <div>Dealer financing<strong>{money(entry.dealerOption?.quote.claimed_otd, true)}</strong></div>
    <div>My lender<strong>{money(entry.offer.quote?.claimed_otd, true)}</strong></div>
  </div>;
}

export function PairedSources({ entry }: { entry: Listing }) {
  const option = entry.dealerOption;
  const primary = entry.offer.quote;
  if (!option) return null;
  return <div className="stack">
    {primary && <div>
      <h4>My lender · {money(primary.claimed_otd)}</h4>
      {primary.source ? <blockquote className="quote-text">{primary.source}</blockquote> : <p className="hint">Entered by hand</p>}
    </div>}
    <div>
      <h4>Dealer financing · {money(option.quote.claimed_otd)}</h4>
      {option.quote.source ? <blockquote className="quote-text">{option.quote.source}</blockquote> : <p className="hint">Entered by hand</p>}
    </div>
  </div>;
}

export function OfferOptions({ entry, plan, pending, close, retire, resume }: {
  entry: Entry; plan: Plan; pending: boolean; close: () => void; retire: () => void; resume: () => void;
}) {
  const option = activeOption(entry);
  const prices = entry.check.lender_comparison;
  const blocked = pending || entry.checkLatest;
  const current = option && prices;
  const warning = prices?.dealer_issues.find(({ topic }) => topic === "linked_price");
  const waiver = prices?.dealer_issues.find(({ topic }) => topic === "waiver");
  const notice = warning ?? waiver;
  const dealerIssues = prices?.dealer_issues.filter((issue) => issue !== notice);
  const paused = blocked || prices?.reason;
  return <section className="stack paired-prices screen-only" aria-label="Lender prices">
    {current ? <>
      <h3>{warning ? "Both prices on hold" : waiver ? "Check the waiver" :
        paused ? "Loan comparison paused" : "Two prices, one car"}</h3>
      {notice ? <div className="stack">
        <p className="hint">From the dealer financing message</p>
        {notice.excerpts?.map((line) => <blockquote key={line} className="quote-text">{line}</blockquote>)}
        {!warning && <p>Ask for the dealer financing total without the waiver before comparing loans.</p>}
      </div> : !paused && <PaymentAmounts entry={entry}/>}
      {notice ? null : blocked ? <p className="example-note">Check recent replies before using the two prices.</p>
        : prices.reason ? <p className="example-note">{blockingReason[prices.reason]}</p> : <>
          <p>{optionCaution(entry)} Use these totals for estimates only.</p>
          <div><Link className="btn tinted" to={pairLink(plan.id, option.id)} onClick={close}>
            <Landmark/>Compare both prices
          </Link></div>
        </>}
      <details className="disclosure">
        <summary>Check both messages <ChevronDown size={16}/></summary>
        <div className="stack">
          <PairedSources entry={entry}/>
          <p className="hint">Dealer financing recorded {dateTimeText(option.at)}
            {prices.dealer_valid_through && " · Valid through " + dateText(prices.dealer_valid_through)}</p>
          <QuoteFigures quote={option.quote}/>
          {!!dealerIssues?.length && <ul className="bullet-list">
            {dealerIssues.map((issue, i) => <li key={i}>{issue.detail}</li>)}
          </ul>}
        </div>
      </details>
      {!warning && <p className="hint">Only the {money(entry.offer.quote?.claimed_otd)} quote can enter cash comparisons, after its own checks.</p>}
    </> : <>
      <h3>Loan comparison paused</h3>
      <p>The quote or vehicle changed. This earlier price stays out of calculations.</p>
      <SavedFinancingPrice item={entry}/>
      {!blocked && mayRecheck(entry) && <button className="btn tinted" onClick={resume}>Review both prices</button>}
    </>}
    <div><button className="text-btn" onClick={retire}><History/>File financing price in history</button></div>
  </section>;
}

export function ChangeOption({ plan, entry, commit, retire, stale, back }: {
  plan: Plan; entry: Entry; commit: Commit; retire: boolean; stale: boolean; back: () => void;
}) {
  const { pending, error, run } = useAction();
  const [checked, confirm] = useState(false);
  const full = retire && entry.history.length >= 20;
  const missing = !!activeOption(entry)?.quote.source && (!entry.check.lender_comparison ||
    entry.check.issues.some(({ topic }) => topic === "linked_price"));
  return <Modal title={retire ? "Move financing price to history?" : "Do both prices still apply?"}
    eyebrow={entry.dealer} busy={pending} onClose={back}>
    <div className="modal-body stack">
      <strong>{[entry.vehicle, entry.color, entry.offer.reference].filter(Boolean).join(" · ")}</strong>
      {retire ? <>
        <p>The {money(entry.dealerOption?.quote.claimed_otd)} financing price will leave this comparison.
          You can read the financing message in Previous quotes.</p>
        {missing ? <p className="example-note">{entry.dealer} will still need a new written quote.
          Filing the financing message won’t confirm the cash price.</p> : <p>The main offer stays unchanged.</p>}
        {full && <Alert>Quote history is full. Keep a backup before changing prices.</Alert>}
      </> : <>
        <PairedSources entry={entry}/>
        <ConfirmPrices checked={checked} change={confirm} disabled={pending || stale}/>
        <p className="hint">Recheck dates, fees and conditions. Linking creates a fresh loan comparison using both messages.</p>
      </>}
      {stale && <Alert>This offer has changed. Review the latest prices before saving.</Alert>}
      {error && <Alert>{error}</Alert>}
    </div>
    <footer className="modal-actions">
      <button className="btn ghost push-left" disabled={pending} onClick={back}>{retire ? "Keep both prices" : "Cancel"}</button>
      <button className="btn primary" disabled={stale || pending || full || (!retire && !checked)}
        onClick={() => void run(() => commit((retire ? fileDealerOption : recheckOption)(plan, entry.offer.id),
          retire ? "Financing price moved to history." : "Rechecking both prices."))}>
        {retire ? "Move to history" : "Link these prices"}
      </button>
    </footer>
  </Modal>;
}
