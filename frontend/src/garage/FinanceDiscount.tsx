import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, BadgeDollarSign, ChevronRight, Printer, RotateCcw } from "lucide-react";

import { discountCheck, type DiscountInput } from "./api";
import { DiscountResults } from "./DiscountResults";
import { amountSchema, cents } from "./model";
import { Alert, CopyButton, dateText, MoneyField, money, Pending } from "./ui";
import { useGarage } from "./workspace";
import "./discount.css";

const questions = [
  "Could you send two written, itemized out-the-door totals for this exact vehicle, one for cash and one with dealer financing?",
  "Please include taxes, fees and all required products before any down payment or trade.",
  "For the financed price, what APR, term and minimum amount financed are required? Are there any additional fees?",
  "How many payments must I make to keep the discount? Are there early payoff fees or any discounts I would have to repay?",
  "Please confirm the conditions and the expiration date in writing. Thank you!",
].join("\n\n");

const practice = { cash_price: "32000", finance_price: "30000", down: "3000", apr: "7.25", months: "60" };
const empty = { cash_price: "", finance_price: "", down: "", apr: "", months: "60" };
const term = (n: number) => Number.isInteger(n) && n >= 1 && n <= 120;

function problem(input: DiscountInput) {
  if (!input.cash_price || !input.finance_price || !input.apr) {
    return "Enter both out-the-door prices and the dealer’s APR to compare them.";
  }
  if (![input.cash_price, input.finance_price, input.down].every((v) => amountSchema.safeParse(v).success) ||
      !Number(input.finance_price) || !Number(input.cash_price)) return "Check the prices and cash down. Use up to two decimal places.";
  if (cents(input.down) >= cents(input.finance_price)) return "Cash down must leave a positive loan.";
  if (!/^\d{1,2}(\.\d{1,3})?$/.test(input.apr)) return "Enter an APR below 100% with up to three decimal places.";
  if (!term(input.months)) return "Use a loan term from 1 to 120 months.";
  return "";
}

export default function FinanceDiscount() {
  const { entries, link, sample, report: review } = useGarage();
  const [params] = useSearchParams();
  const id = params.get("offer");
  const choices = entries.filter((entry) => entry.check.finance_price);
  const offer = choices.find((entry) => entry.offer.id === id);
  const missing = !!id && !offer;
  const initial = sample && !id ? practice : empty;
  const [terms, setTerms] = useState(initial);
  const [confirmed, confirm] = useState(false);
  const [after, setAfter] = useState("");
  const [fee, setFee] = useState("");
  function update(part: Partial<typeof empty>) {
    // Payoff terms are specific to the financing arrangement.
    if (!("cash_price" in part)) clearPayoff();
    setTerms({ ...terms, ...part });
  }
  const validEarly = term(Number(after)) && Number(after) <= Number(terms.months) && amountSchema.safeParse(fee).success;
  const input: DiscountInput = {
    ...terms, down: terms.down || "0", months: Number(terms.months),
    finance_price: offer?.check.finance_price ?? terms.finance_price,
    early: confirmed && validEarly ? { after: Number(after), fee } : null,
  };
  const message = problem(input);
  const key = JSON.stringify(input);
  const [settled, settle] = useState(key);
  useEffect(() => {
    const timer = setTimeout(() => settle(key), 200);
    return () => clearTimeout(timer);
  }, [key]);
  const report = useQuery({
    queryKey: ["discount", key], queryFn: ({ signal }) => discountCheck(input, signal),
    enabled: !missing && !message && key === settled, retry: false, gcTime: 60_000, staleTime: 60_000,
  });
  const result = !missing && !message && !report.isFetching && !report.error && report.data;
  function clearPayoff() {
    confirm(false);
    setAfter("");
    setFee("");
  }
  function reset() {
    clearPayoff();
    setTerms(initial);
  }

  return <div className="finance-page discount-page">
    <div className="page-heading">
      <div>
        <Link className="crumb" to={link("/financing")}><ArrowLeft/>Financing{sample && " · Sample"}</Link>
        <h1>Cash or dealer financing?</h1>
      </div>
      {!missing && <div className="button-line screen-only">
        <button className="btn ghost" onClick={reset}><RotateCcw/>Reset</button>
        <button className="btn ghost" disabled={!result} onClick={() => window.print()}><Printer/>Print comparison</button>
      </div>}
    </div>
    {missing ? <section className="card pause">
      <Alert>This offer is unavailable. Only current, reviewed quotes with dealer financing as their sole restriction can supply a price here.</Alert>
      <Link className="btn ghost" to={link("/financing/discount")}>Enter separate prices</Link>
    </section> : <>
      <p className="print-only discount-context">
        <strong>{sample ? "Practice figures" : "Buyer estimate"}</strong>
        {offer && <> · {[offer.dealer, offer.vehicle, offer.offer.reference].filter(Boolean).join(" · ")}
          {" · "}Requires dealer financing · Checked {dateText(review.as_of)}
          {offer.check.valid_through && <> · Valid through {dateText(offer.check.valid_through)}</>}</>}
      </p>
      <div className="finance-grid">
        <div className="stack">
          <section className="card loan-inputs stack">
            <h2>Two prices, one car</h2>
            <p className="hint">Use itemized totals including taxes, fees and required products. Enter prices before any down payment or trade.</p>
            {sample && <p className="example-note">Practice figures · Replace them to try your own numbers.</p>}
            {offer && <div className="inset discount-quote">
              <div><strong>{offer.dealer}</strong>
                <p className="hint">{[offer.vehicle, offer.offer.reference].filter(Boolean).join(" · ")}</p>
                <span>Requires dealer financing</span>
              </div>
              <strong>{money(offer.check.finance_price, true)}</strong>
            </div>}
            <div className={offer ? "field" : "fields two"}>
              <MoneyField label="Cash total" value={terms.cash_price} placeholder="All-in cash price" positive required
                onChange={(cash_price) => update({ cash_price })}/>
              {!offer && <MoneyField label="Finance-only total" value={terms.finance_price} placeholder="Before interest" positive required
                onChange={(finance_price) => update({ finance_price })}/>}
            </div>
            <div className="fields two">
              <label className="field">Dealer APR (%)
                <input inputMode="decimal" value={terms.apr} placeholder="Annual rate" maxLength={8}
                  onChange={(event) => update({ apr: event.target.value.replace(/%$/, "") })}/>
              </label>
              <label className="field">Loan term (months)
                <input type="number" value={terms.months} min={1} max={120} inputMode="numeric"
                  onChange={(event) => update({ months: event.target.value })}/>
              </label>
            </div>
            <MoneyField label="Cash down" value={terms.down} placeholder="0" onChange={(down) => update({ down })}/>
            <label className="check-field">
              <input type="checkbox" checked={confirmed} onChange={(event) => confirm(event.target.checked)}/>
              <span><strong>I confirmed the payoff terms</strong>I know how long I need to keep the loan for the discount and what an early payoff costs.</span>
            </label>
            {confirmed && <>
              <div className="fields two">
                <label className="field">Required payments
                  <input type="number" min={1} max={input.months} inputMode="numeric" value={after} placeholder="At least 1"
                    onChange={(e) => setAfter(e.target.value)}/>
                </label>
                <MoneyField label="Flat early payoff fee" value={fee} placeholder="Enter 0 if none" required onChange={setFee}/>
              </div>
              <p className="hint">Use the first payment after which you can keep the discount. Enter 1 if permitted immediately after the first payment.</p>
              {!validEarly && <p className="example-note">Enter a payment number within the term and the fee, even if zero, to explore early payoff.</p>}
            </>}
          </section>
          <section className="card stack payoff-questions screen-only">
            <h2>Get the terms in writing</h2>
            <details className="disclosure"><summary>Preview questions <ChevronRight size={15}/></summary>
              <div className="stack"><p className="notes">{questions}</p></div>
            </details>
            <CopyButton value={questions} label="Copy dealer questions" className="btn ghost"/>
          </section>
        </div>
        <div className="loan-output">
          {result ? <DiscountResults result={result} input={input} key={key}/> :
            <div className="card pause" role="status">
              {message ? <><BadgeDollarSign size={35}/><p>{message}</p></> :
                report.error ? <>
                  <Alert>{report.error.message}</Alert>
                  <button className="btn ghost" onClick={() => void report.refetch()}>Recalculate</button>
                </> : <Pending>Comparing prices…</Pending>}
            </div>}
        </div>
      </div>
      {offer && <Link className="text-btn screen-only" to={link("/financing/discount")}>Compare other prices <ChevronRight/></Link>}
      {!offer && choices.length > 0 && <section className="card payoff-questions stack screen-only">
        <h2>Start from a reviewed financing price</h2>
        {choices.map((item) => <Link className="text-btn" key={item.offer.id}
          to={link("/financing/discount") + "&offer=" + item.offer.id}>
          {item.dealer} · {money(item.check.finance_price)} <ChevronRight/></Link>)}
      </section>}
      <p className="hint discount-limits">
        These estimates compare total dollars for the same vehicle. They assume fixed monthly interest, no trade-in, no fees outside the totals and any flat payoff fee you entered. They don’t account for interest earned on cash. Check the minimum amount financed, discount agreement and actual payoff with the lender. No cash rankings change.
      </p>
    </>}
  </div>;
}
