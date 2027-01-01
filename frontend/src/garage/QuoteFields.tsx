import { MinusCircle, Plus } from "lucide-react";
import { chargeLabels, termsLabels, type Charge, type Quote } from "./model";
import { ReviewTerms } from "./QuoteReview";
import { MoneyField } from "./ui";

export function ReviewField({ reviewed, onChange, fresh, picture }: {
  reviewed: boolean; fresh?: boolean; picture?: boolean; onChange: (value: boolean) => void;
}) {
  return <label className="check-field">
    <input type="checkbox" checked={reviewed} onChange={(event) => onChange(event.target.checked)} />
    <span><strong>I reviewed the written quote</strong>
      {picture && "I checked the picture in the original email. All its terms are included here. "}
      {fresh && "I received new terms for my registration address. If a reply is missing, these terms came after the missing update. "}
      I checked the vehicle, amounts, required fees, discounts and conditions against the dealer’s offer.
    </span>
  </label>;
}

export function QuoteFields({ quote, change, review = true, fresh }: {
  quote: Quote; review?: boolean; fresh?: boolean; change: (patch: Partial<Quote>) => void;
}) {
  function line(index: number, patch: Partial<Charge>) {
    change({ charges: quote.charges.map((item, i) => index === i ? { ...item, ...patch } : item) });
  }
  return <div className="worksheet stack">
    <h3>Price breakdown</h3>
    <div className="fields two">
      <MoneyField positive label="Selling price" value={quote.selling_price} onChange={(value) => change({ selling_price: value || null })} />
      <MoneyField positive label="Written out-the-door total" value={quote.claimed_otd} onChange={(value) => change({ claimed_otd: value || null })} />
    </div>
    <p className="hint">Enter the sale price after included discounts. Only add a discount below if the dealer subtracts it separately.</p>
    <div className="charges">
      <div className="line-head" aria-hidden><span>Line item</span><span>Type</span><span>Amount</span></div>
      {quote.charges.map((item, index) => <div className="line-item" key={index}>
        <label className="field">
          <span className="sr-only">Item {index + 1} name</span>
          <input value={item.name} onChange={(event) => line(index, { name: event.target.value })}
            required pattern=".*\S.*" maxLength={120} placeholder="Item name" />
        </label>
        <label className="field">
          <span className="sr-only">Item {index + 1} type</span>
          <select value={item.kind} onChange={(event) => line(index, { kind: event.target.value as Charge["kind"] })}>
            {Object.entries(chargeLabels).map(([key, value]) => <option value={key} key={key}>{value}</option>)}
          </select>
        </label>
        <MoneyField label={`Item ${index + 1} amount`} value={item.amount} onChange={(v) => line(index, { amount: v || null })} placeholder="Unknown" />
        <button type="button" aria-label={`Remove item ${index + 1}`} className="icon-btn destructive"
          onClick={() => change({ charges: quote.charges.filter((_, i) => i !== index) })}><MinusCircle /></button>
      </div>)}
    </div>
    <div className="split">
      <button type="button" className="text-btn" disabled={quote.charges.length >= 32}
        onClick={() => change({ charges: [...quote.charges, { kind: "unknown", name: "", amount: null }] })}>
        <Plus />Add line item
      </button>
      <span className="hint">Leave unknown amounts blank. Enter 0 only if confirmed.</span>
    </div>
    <div className="fields two">
      <label className="field">Required add-ons
        <select value={quote.addons} onChange={(event) => change({ addons: event.target.value as Quote["addons"] })}>
          <option value="unknown">Not confirmed</option>
          <option value="none">None required</option>
          <option value="listed">All listed above</option>
        </select>
      </label>
      <label className="field">Purchase conditions
        <select value={quote.terms} onChange={(event) => change({ terms: event.target.value as Quote["terms"] })}>
          {Object.entries(termsLabels).map(([key, value]) => <option value={key} key={key}>{value}</option>)}
        </select>
      </label>
      <label className="field">Valid through (optional)
        <input type="date" min="1900-01-01" max="9999-12-31" value={quote.expires_on ?? ""}
          onChange={(event) => change({ expires_on: event.target.value || null })} />
      </label>
    </div>
    {review && <ReviewTerms source={quote.source}/>}
    {review && <ReviewField fresh={fresh} reviewed={quote.reviewed} onChange={(reviewed) => change({ reviewed })}/>}
  </div>;
}
