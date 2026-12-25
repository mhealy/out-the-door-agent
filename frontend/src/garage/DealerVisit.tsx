import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ArrowLeft, BadgeCheck, CircleAlert, ClipboardCheck, Printer, ShieldCheck } from "lucide-react";

import { CopyButton, dateText, money, MoneyField } from "./ui";
import { orderDifference, orderReference, prepareSheet, sheetText, type Sheet } from "./visit";
import { useGarage } from "./workspace";
import "./visit.css";

function OrderCheck({ sheet }: { sheet: Sheet }) {
  const [id, setId] = useState("");
  const [amount, setAmount] = useState("");
  const delta = orderDifference(sheet.total, amount);
  const reference = orderReference(sheet.reference, id);
  return <section className="order-check card stack screen-only">
    <h2><ClipboardCheck size={22}/>Check the buyer’s order</h2>
    <p>Use the total with taxes and fees, before down payment, trade-in or interest.</p>
    <MoneyField label="Buyer’s order total" positive value={amount} onChange={setAmount} placeholder={money(sheet.total, true)}/>
    <div role="status">
      {amount && (delta === null ?
        <p className="visit-notice caution">Enter a positive amount with up to two decimal places.</p>
        : delta === 0 ?
          <p className="visit-notice"><BadgeCheck/>Totals match. Still check each line.</p>
          : <p className="visit-notice caution"><CircleAlert/>
              {money(Math.abs(delta) / 100, true)} {delta > 0 ? "above" : "below"} the quote. Ask what changed.
            </p>)}
    </div>
    {sheet.reference ? <>
      <label className="field">VIN or stock number on order
        <input value={id} onChange={(event) => setId(event.target.value)} autoComplete="off" spellCheck={false} placeholder={sheet.reference}/>
      </label>
      <div role="status">
        {reference === "same" ? <p className="visit-notice"><BadgeCheck/>Vehicle ID matches.</p>
          : reference === "different" && <p className="visit-notice caution"><CircleAlert/>Vehicle ID differs. Confirm the exact car.</p>}
      </div>
    </> : <p className="visit-notice caution"><CircleAlert/>No vehicle ID on file. Confirm the VIN on the car and the order.</p>}
    <p className="hint">These checks stay on this page. They don’t edit your quote or appear on the printout.</p>
  </section>;
}

function Visit({ sheet }: { sheet: Sheet }) {
  const [checked, setChecked] = useState<number[]>([]);
  const { link } = useGarage();
  return <div className="visit-page">
    <div className="page-heading">
      <div>
        <Link className="crumb screen-only" to={link("/")}><ArrowLeft/>Back to offers</Link>
        <h1>Dealer visit</h1>
      </div>
      <div className="button-line screen-only">
        <CopyButton label="Copy quote" value={sheetText(sheet)} className="btn ghost" />
        <button className="btn primary" onClick={() => window.print()}><Printer/>Print sheet</button>
      </div>
    </div>
    <div className="visit-grid">
      <section className="card visit-quote">
        <div className="visit-banner">
          <div>
            <p className="kicker">{sheet.sample && "Sample · "}As of {dateText(sheet.asOf)}</p>
            <h2>{sheet.dealer}</h2>
            <p>{[sheet.vehicle, sheet.color].filter(Boolean).join(" · ")}</p>
            {sheet.reference && <p className="visit-id">VIN or stock · {sheet.reference}</p>}
          </div>
          <div>
            <p className="kicker">Written cash total</p>
            <strong>{money(sheet.total, true)}</strong>
          </div>
        </div>
        <div className="visit-lines">
          <div className="split">
            <h3>Match each line</h3>
            <span className="hint screen-only" role="status">{checked.length} of {sheet.lines.length} checked</span>
          </div>
          {sheet.lines.map(({ name, detail, cost }, index) => <label key={index}>
            <input type="checkbox" checked={checked.includes(index)} className="screen-only"
              onChange={(e) => setChecked(e.target.checked ? [...checked, index] : checked.filter((n) => n !== index))}/>
            <span className="print-only blank-check"/>
            <span>{name}{detail && <span className="hint">{detail}</span>}</span>
            <strong>{cost}</strong>
          </label>)}
          <div className="split sum">
            <span>Out-the-door total</span>
            <strong>{money(sheet.total, true)}</strong>
          </div>
          <p className="hint">Before trade-in, down payment or interest. {sheet.validity}</p>
          {sheet.excluded.length > 0 && <p className="hint">Optional products excluded · {sheet.excluded.join(", ")}</p>}
        </div>
      </section>
      <OrderCheck sheet={sheet}/>
    </div>
    <section className="card visit-reminders">
      <h2>Before you sign</h2>
      <ol>
        <li>Match the VIN, trim, equipment and mileage on the car to the order.</li>
        <li>Check for added products and changed fees. Get every new condition in writing.</li>
        <li>Review trade value, payoff, APR and total payments separately. Keep a copy of every signed page.</li>
      </ol>
    </section>
    <p className="visit-private screen-only hint"><ShieldCheck size={17}/>The copy and printout omit your budget, other offers, notes and original message.</p>
  </div>;
}

export default function DealerVisit() {
  const { plan, entries, report, sample, link } = useGarage();
  const [params] = useSearchParams();
  const entry = plan.id === params.get("plan") ? entries.find((e) => e.offer.id === params.get("offer")) : null;
  const sheet = entry && prepareSheet(entry, report.as_of, sample);
  if (!sheet) return <section className="card empty-offers">
    <h1>No current visit sheet</h1>
    <p>Choose a current, reviewed cash quote in this browser. Expired and incomplete offers need a fresh review.</p>
    <Link className="btn primary" to={link("/")}>Back to offers</Link>
  </section>;
  return <Visit sheet={sheet} key={entry.offer.id + entry.updated}/>;
}
