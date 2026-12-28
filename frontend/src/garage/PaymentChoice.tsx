import type { Listing, Quote } from "./model";
import type { PaymentMethod } from "./paymentOptions";
import { money } from "./ui";

export type PairChoice = { method?: PaymentMethod; checked?: boolean };

export function ConfirmPrices({ checked, change, disabled }: {
  checked?: boolean; change: (checked: boolean) => void; disabled?: boolean;
}) {
  return <label className="check-field">
    <input type="checkbox" disabled={disabled} checked={!!checked} onChange={(e) => change(e.target.checked)}/>
    <span><strong>I checked both prices</strong>
      Both still apply to this dealer and car, before any deposit, down payment or trade.</span>
  </label>;
}

export function PaymentChoice({ prior, incoming, value, change }: {
  prior: Listing; incoming: Quote; value: PairChoice; change: (value: PairChoice) => void;
}) {
  const saved = prior.offer.quote!;
  const full = !!prior.dealerOption && prior.history.length >= 20;
  function choice(method: PaymentMethod, label: string, dealer: Quote, bank: Quote) {
    const restricted = bank.terms === "finance";
    return <label className="check-field">
      <input type="radio" name="dealer-credit" disabled={restricted} checked={value.method === method}
        onChange={() => change({ method })}/>
      {restricted ? <span><strong>{label} · Unavailable</strong>
        The other price of {money(bank.claimed_otd)} requires dealer financing.</span>
        : <span><strong>{label} · {money(dealer.claimed_otd)} with dealer financing</strong>
          {money(bank.claimed_otd)} with my lender</span>}
    </label>;
  }
  return <fieldset className="quote-choice" disabled={full}>
    <legend>Which price needs dealer financing?</legend>
    {choice("dealer", "Incoming", incoming, saved)}
    {choice("outside", "Saved", saved, incoming)}
    {full ? <p className="example-note">Quote history is full. Keep a backup before replacing a financing price.</p> : <>
      {prior.dealerOption && <p className="example-note">The previous financing price of {money(prior.dealerOption.quote.claimed_otd)} will move to history.</p>}
      <ConfirmPrices checked={value.checked} disabled={!value.method} change={(checked) => change({ ...value, checked })}/>
      <p className="hint">The dealer financing price is for loan estimates only. The other price still needs its own cash checks.</p>
    </>}
  </fieldset>;
}
