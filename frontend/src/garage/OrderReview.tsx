import { BadgeCheck, ListChecks, ChevronDown, CircleAlert, MinusCircle, Pencil, Plus, RotateCcw, SquarePen } from "lucide-react";

import { dollars, orderQuestions, validAmount, type Addition, type Audit, type Mark } from "./order";
import { OrderSubtotal } from "./OrderSubtotal";
import { CopyButton, MoneyField, money } from "./ui";
import type { Sheet } from "./visit";

type LineProps = {
  titleId?: string;
  sheet: Sheet;
  marks: Mark[];
  additions: Addition[];
  checked: number;
  setMarks: (marks: Mark[]) => void;
  setAdditions: (items: Addition[]) => void;
};

export function OrderLines({ titleId = "order-lines", sheet, marks, additions, checked, setMarks, setAdditions }: LineProps) {
  function mark(index: number, next: Mark) {
    setMarks(marks.map((value, i) => i === index ? next : value));
  }

  function update(id: string, patch: Partial<Addition>) {
    setAdditions(additions.map((item) => item.id === id ? { ...item, ...patch } : item));
  }

  return <div className="visit-lines">
    <div className="split">
      <h3 id={titleId} tabIndex={-1}>Match each line</h3>
      <span className="hint screen-only" role="status">{checked} of {sheet.lines.length} checked</span>
    </div>
    <p className="hint screen-only">Tick a matching price. Use the pencil to enter a different amount.</p>
    {sheet.lines.map(({ name, detail, cost, credit }, i) => {
      const value = marks[i];
      const edit = value && value !== "same" ? value : null;
      return <div key={i} className="visit-line">
        <div className="quoted-line">
          <label>
            {edit?.parts ? <ListChecks className="screen-only" size={20} aria-label="Grouped amounts"/> :
              edit ? <SquarePen className="editing-line screen-only" size={20} aria-label="Different amount"/> :
              <input type="checkbox" className="screen-only" checked={value === "same"}
                onChange={(event) => mark(i, event.target.checked ? "same" : null)}/>}
            <span className="print-only blank-check"/>
            <span>{name}{detail && <span className="hint">{detail}</span>}</span>
            <strong>{cost}</strong>
          </label>
          <button className="icon-btn screen-only" onClick={() => mark(i, edit ? null : { amount: "" })}
            title={edit ? "Reset line" : "Enter different amount"}
            aria-label={edit ? `Reset ${name} on order` : `Change ${name} on order`}>
            {edit ? <RotateCcw/> : <Pencil/>}
          </button>
        </div>
        {edit?.parts ? <OrderSubtotal parts={edit.parts} amount={edit.amount}/> :
          edit && <div className="changed-line screen-only">
          <MoneyField label={`${name} on order`} autoFocus={!edit.amount} value={edit.amount} positive={i === 0}
            onChange={(amount) => mark(i, { amount })} placeholder="Enter amount" />
          <p className="hint">{edit.amount && !validAmount(edit.amount, i === 0)
            ? "Check this amount. Use up to two decimal places."
            : credit ? "Enter the discount as a positive amount. Use 0 if it was removed." :
              i ? "Enter 0 if the charge was removed." : "Before fees and taxes."}</p>
        </div>}
      </div>;
    })}
    <div className="order-additions screen-only">
      {additions.map(({ id, name, amount, credit }, i) => <div className="new-order-line" key={id}>
        <label className="field">
          <span>New item {i + 1} name</span>
          <input autoFocus={!name && !amount} value={name} maxLength={80} placeholder="e.g. Window tint"
            onChange={e => update(id, { name: e.target.value })}/>
        </label>
        <label className="field">
          <span>Type<span className="sr-only"> of new item {i + 1}</span></span>
          <select value={credit ? "credit" : "charge"} onChange={e => update(id, { credit: e.target.value === "credit" })}>
            <option value="charge">Charge</option><option value="credit">Discount</option>
          </select>
        </label>
        <MoneyField label={`New item ${i + 1} amount`} value={amount} positive placeholder="Amount"
          onChange={value => update(id, { amount: value })}/>
        <button className="icon-btn destructive" aria-label={`Remove new item ${i + 1}`}
          onClick={() => setAdditions(additions.filter(item => item.id !== id))}><MinusCircle/></button>
        {amount && !validAmount(amount, true) && <p className="hint">Enter a positive amount with up to two decimal places.</p>}
      </div>)}
      <button className="text-btn" disabled={additions.length >= 32} onClick={() =>
        setAdditions([...additions, { id: crypto.randomUUID(), amount: "", name: "", credit: false }])}>
        <Plus/>Add order item
      </button>
    </div>
    <div className="split sum">
      <span>{sheet.financingRequired ? "Total with dealer financing" : "Written quote total"}</span>
      <strong>{money(sheet.total, true)}</strong>
    </div>
    <p className="hint">Before trade-in, down payment or interest. {sheet.validity}</p>
    {sheet.excluded.length > 0 && <p className="hint">Optional products excluded · {sheet.excluded.join(", ")}</p>}
  </div>;
}

export function OrderBreakdown({ sheet, audit, mismatch, temporary }: {
  temporary?: boolean;
  sheet: Sheet; audit: Audit; mismatch: boolean;
}) {
  const { changes, itemTotal, incomplete, remainder, totalChange, matchedGroups } = audit;
  const offset = changes.length > 0 && totalChange === 0 && remainder === 0;
  const differences = !!(mismatch || changes.length || remainder || totalChange);
  const split = matchedGroups.length > 0 && !differences && !incomplete && remainder === 0;
  const questions = orderQuestions(sheet, audit, mismatch);
  return <section className="order-breakdown" aria-label="Order breakdown" id={temporary ? "temporary-result" : undefined} tabIndex={-1}>
    <div aria-live="polite">
      <h3>{split ? "Split fees add up" : offset ? "Same total, different charges" : changes.length ?
        `${changes.length} ${changes.length === 1 ? "change" : "changes"} on the order` : "Order breakdown"}</h3>
      {changes.length > 0 && <dl>{changes.map((line, i) => <div key={i}>
        <dt>{line.name}<span>{line.separate ? "Listed separately on the order" : <>
          <span className="sr-only">Quoted </span>{dollars(line.original)}
          <span aria-hidden="true"> → </span><span className="sr-only">, on order </span>{dollars(line.actual)}
        </>}</span></dt>
        <dd className={line.delta > 0 ? "increase" : "decrease"}>
          {line.delta > 0 ? "+" : "−"}{dollars(Math.abs(line.delta))}
        </dd>
      </div>)}</dl>}
      {matchedGroups.map(({ name, parts, amount }, i) =>
        <p className="matched-fees" key={i}>Quoted together · {name}
          <strong>{parts.map(value => money(value, true)).join(" + ")} = {money(amount, true)}</strong>
        </p>
      )}
      {itemTotal === null ? <p className="hint">
        Complete {incomplete} more {incomplete === 1 ? "line" : "lines"} to reconcile the order.
      </p> : <div className="split audit-sum"><span>Order items total</span><strong>{dollars(itemTotal)}</strong></div>}
      {itemTotal !== null && itemTotal <= 0 ?
        <p className="visit-notice caution"><CircleAlert/>Check the prices and discounts. The order must have a positive total.</p>
      : remainder !== null ? remainder !== 0 ?
        <p className="visit-notice caution"><CircleAlert/>{dollars(Math.abs(remainder))} {remainder > 0
          ? "unexplained. Check for a missing charge or an overstated discount."
          : "higher than the order total. Check for a missing discount or duplicate charge."}</p>
        : <p className={`visit-notice${differences ? " caution" : ""}`}>
          {differences ? <CircleAlert/> : <BadgeCheck/>}
          {offset ? "These changes cancel out. Confirm each one before signing."
            : split ? "The separate lines equal the quoted fees. Confirm the registration address and tax rate."
            : "The entered items add up to the order total."}
        </p>
      : itemTotal !== null && <p className="hint">Enter the buyer’s order total to check the math.</p>}
    </div>
    {differences && <details>
      <summary>Questions for the dealer <ChevronDown size={16}/></summary>
      <blockquote>{questions}</blockquote>
      <CopyButton value={questions} label="Copy questions" className="btn ghost"/>
    </details>}
  </section>;
}
