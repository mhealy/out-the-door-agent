import { useState } from "react";
import { ArrowLeft, Check } from "lucide-react";
import type { Listing } from "./model";
import type { Check as QuoteCheck } from "./review";
import { QuoteBreakdown, ReviewTerms } from "./QuoteReview";
import { ReviewField } from "./QuoteFields";
import { Alert } from "./ui";

type Props = {
  item: Listing;
  check: QuoteCheck;
  busy: boolean;
  error?: string;
  back: () => void;
  confirm: () => void;
  temporary?: boolean;
};

export function ConfirmQuote({ item, check, busy, error, back, confirm, temporary }: Props) {
  const [reviewed, setReviewed] = useState(false);
  const { reference, quote } = item.offer;
  if (!quote) return null;
  const identity = [item.vehicle, item.color, reference].filter(Boolean).join(" · ");
  return <>
    <div className="modal-body stack">
      {identity && <strong>{identity}</strong>}
      {check.finance_review ? <div className="example-note">
        <strong>Dealer financing required</strong>
        <p>Check the vehicle, fees and financing condition against the written quote. The comparison assumes you use the dealer’s lender. It won’t establish loan eligibility or enter cash rankings.</p>
      </div> : <p>Check these figures against the original quote. Make sure the cash price applies to you, for the right car and registration address.</p>}
      <QuoteBreakdown quote={quote} check={check} revision={null}/>
      <ReviewTerms source={quote.source} check={check}/>
      <fieldset disabled={busy}>
        <ReviewField reviewed={reviewed} onChange={setReviewed}/>
      </fieldset>
      <p className="hint">{temporary ?
        "We’ll recheck this quote. Order details stay in this tab. Nothing is saved to your garage." :
        "OutTheDoor will recheck this offer for comparison. Your original price and reply history stay the same."}</p>
      {error && <Alert>{error}</Alert>}
    </div>
    <footer className="modal-actions">
      <button type="button" className="btn ghost push-left" disabled={busy} onClick={back}>
        <ArrowLeft/>{temporary ? "Back to quote" : "Back to offer"}
      </button>
      <button type="button" className="btn primary" disabled={!reviewed || busy}
        onClick={() => { if (reviewed && !busy) confirm(); }}><Check/>
        {busy ? "Checking…" : !temporary ? "Confirm review" : check.finance_review ? "Compare under this condition" : "Continue to order"}
      </button>
    </footer>
  </>;
}
