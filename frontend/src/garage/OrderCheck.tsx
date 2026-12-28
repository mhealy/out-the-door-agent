import { ArrowDown, ArrowUp, BadgeCheck, CircleAlert, ClipboardCheck, FileSearch } from "lucide-react";

import { money, MoneyField } from "./ui";
import { orderReference, type Sheet } from "./visit";
import { type Audit } from "./order";
import { OrderBreakdown } from "./OrderReview";
import { DeliveryNotice } from "./DeliveryNotice";
import type { DeliveryConcern } from "./deliveryTerms";
import { differingPositions, referenceKey, vinWarning } from "./vehicleReference";
import "./visit.css";

export function jumpTo(id: string) {
  const target = document.getElementById(id);
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "start" });
}

export function ReferenceMismatch({ quoted, supplied }: { quoted: string; supplied: string }) {
  const changed = differingPositions(quoted, supplied);
  const position = changed.length === 1 ? "Position " + changed[0] + " differs."
    : changed.length > 1 ? "Positions " + changed.join(", ") + " differ."
    : "Check the length. Compare VIN to VIN or stock number to stock number.";
  function marked(value: string) {
    return Array.from(referenceKey(value), (character, i) =>
      changed.includes(i + 1) ? <mark key={i}>{character}</mark> : character);
  }
  return <div className="id-check" role="group" aria-label="Vehicle ID comparison">
    <strong>Vehicle ID differs. Confirm the exact car.</strong>
    <dl>
      <div><dt>Quote</dt><dd>{marked(quoted)}</dd></div>
      <div><dt>Order</dt><dd>{marked(supplied)}</dd></div>
    </dl>
    <p>{position}</p>
  </div>;
}

export function OrderCheck({ sheet, audit, amount, setAmount, started, id, setId, read, clear, temporary, reportFirst, delivery }: {
  sheet: Sheet; audit: Audit; amount: string; setAmount: (value: string) => void; started: boolean;
  id: string; setId: (id: string) => void; read: () => void; clear?: () => void; temporary?: boolean; reportFirst?: boolean;
  delivery?: DeliveryConcern;
}) {
  const delta = audit.totalChange;
  const reference = orderReference(sheet.reference, id);
  const warning = vinWarning(id, sheet.vehicle);
  const incomplete = reference !== "same" || warning || audit.incomplete;
  const allMatch = delta === 0 && !incomplete && !audit.changes.length && audit.remainder === 0;
  const price = <div role="status">
    {amount && (delta === null ?
      <p className="visit-notice caution">Enter a positive amount with up to two decimal places.</p>
      : delta === 0 ? (audit.changes.length || audit.remainder ? null :
        <p className={incomplete ? "visit-notice caution" : "visit-notice"}>
          {incomplete ? <CircleAlert/> : <BadgeCheck/>}
          Totals match. {audit.incomplete ? "Still check each line." : reference !== "same" || warning ? "Check the vehicle ID." : "The entered lines match."}</p>)
        : <p className="visit-notice caution"><CircleAlert/>
            {money(Math.abs(delta) / 100, true)} {delta > 0 ? "above" : "below"} the quote. Ask what changed.
          </p>)}
  </div>;
  const vehicle = sheet.reference ? <div role="status">
    {reference === "same" ? <p className={warning ? "visit-notice caution" : "visit-notice"}>
      {warning ? <CircleAlert/> : <BadgeCheck/>}Vehicle ID matches.</p>
      : reference === "different" && <ReferenceMismatch quoted={sheet.reference} supplied={id}/>}
    {reference === "missing" && reportFirst && started &&
      <p className="visit-notice caution"><CircleAlert/>Check the VIN or stock number on the order against the car.</p>}
    {warning && <p className="visit-notice caution"><CircleAlert/>{warning}</p>}
  </div> : <p className="visit-notice caution"><CircleAlert/>No vehicle ID on file. Confirm the VIN on the car and the order.</p>;
  const report = (started || reference === "different" || !!delta) && <OrderBreakdown temporary={temporary} sheet={sheet} audit={audit}
    mismatch={reference === "different"}/>;
  return <section className="order-check card stack screen-only">
    <h2 id={temporary ? "temporary-total" : "order-total"} tabIndex={-1}><ClipboardCheck size={22}/>{temporary ? "Order details" : "Check the buyer’s order"}</h2>
    {delivery && <DeliveryNotice kind={delivery}/>}
    {sheet.financingRequired && <p className="example-note">This price assumes dealer financing. Verify the required lender, APR, term and payoff rules separately.</p>}
    {reportFirst && <>
      {allMatch ? <div className="order-match" role="status">
        <BadgeCheck size={18}/><span>Vehicle ID matches.</span><span>The entered lines match.</span>
      </div> : <>{price}{vehicle}</>}
      {report}
    </>}
    <p>Use the total with taxes and fees, before down payment, trade-in or interest.</p>
    <div className="button-line">
      <button className="btn tinted" onClick={read}><FileSearch/>Read an order</button>
      <span className="hint">Photo, PDF or text · On this device</span>
    </div>
    <MoneyField label="Buyer’s order total" positive value={amount} onChange={setAmount} placeholder="Enter total from order"/>
    {!reportFirst && price}
    {sheet.reference && <label className="field">VIN or stock number on order
      <input value={id} onChange={(event) => setId(event.target.value)} autoComplete="off" spellCheck={false}
        maxLength={60} placeholder="Enter ID from order"/>
    </label>}
    {!reportFirst && <>{vehicle}{report}</>}
    <button className="text-btn visit-jump" onClick={() => jumpTo(temporary ? "temporary-lines" : "order-lines")}>
      {temporary ? <ArrowDown/> : <ArrowUp/>}Review quote items
    </button>
    {!temporary && <p className="hint">Order entries stay in this tab until you clear them or reload. The quote copy and printout omit them. Open issues carry into the private contract check.</p>}
    {clear && <button type="button" className="text-btn" onClick={() => {
      if (window.confirm("Clear these order entries? Your saved quote will stay in the garage.")) clear();
    }}>Clear order check</button>}
  </section>;
}
